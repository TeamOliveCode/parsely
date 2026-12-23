import { ReaderUI } from '../components/reader/reader-ui';
import { SourceHighlighter } from '../components/reader/source-highlighter';
import { PageMemoUI } from '../components/page-memo/page-memo-ui';
import { findSelection, loadArticleSource, selectionHtml } from '../core/extraction/article-source';
import { Serializer } from '../core/extraction/serializer';
import { SectionGrouper } from '../core/extraction/section-grouper';
import { htmlToPlainText } from '../core/extraction/html-utils';
import {
  findPageByPosition,
  findPageIndex,
  locatePage,
  pageAnchor,
} from '../core/navigation/page-locator';
import { TextSplitter } from '../core/extraction/text-splitter';
import { ReaderState } from '../core/state/reader-state';
import { KeyboardController } from '../core/navigation/keyboard-controller';
import { ScrollController } from '../core/navigation/scroll-controller';
import { ProgressStorage } from '../features/storage/progress-storage';
import { AnalyticsTracker } from '../features/analytics/tracker';
import { EmailCollector } from '../features/subscription/email-collector';
import type { Bookmark, Memo, PageMemo, PageUnit } from '../types';

/** Split article HTML into reader pages for the chosen page unit. */
function splitArticle(html: string, unit: PageUnit, pageCapacity?: number): string[] {
  if (unit === 'section') {
    const pages = SectionGrouper.group(html, pageCapacity);
    if (pages.length > 0) return pages;
  }
  return Serializer.serialize(html);
}

// Helper to safely execute storage operations that may fail if extension context is invalidated
async function safeStorageOp<T>(operation: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    // Extension context invalidated - silently fail
    if (error instanceof Error && error.message.includes('Extension context invalidated')) {
      return fallback;
    }
    throw error;
  }
}

export default defineContentScript({
  matches: ['<all_urls>'],
  main() {
    // Prevent duplicate content script execution (Safari issue)
    const PARSELY_INITIALIZED = '__parsely_initialized__';
    if ((window as unknown as Record<string, boolean>)[PARSELY_INITIALIZED]) {
      return; // Already initialized, silently exit
    }
    (window as unknown as Record<string, boolean>)[PARSELY_INITIALIZED] = true;

    let reader: ReaderUI | null = null;
    let highlighter: SourceHighlighter | null = null;
    let unsubscribe: (() => void) | null = null;
    let pageMemoUI: PageMemoUI | null = null;

    async function initPageMemo() {
      try {
        const prefs = await ProgressStorage.getPreferences();
        if (prefs.pageMemosEnabled) {
          pageMemoUI = new PageMemoUI();
          pageMemoUI.mount();
          pageMemoUI.onSave(async (selectedText: string, note: string) => {
            const memo: PageMemo = {
              id: crypto.randomUUID(),
              selectedText,
              note,
              createdAt: Date.now(),
            };
            await ProgressStorage.savePageMemo(window.location.href, memo);
            await ProgressStorage.upsertArticleEntry({
              url: window.location.href,
              title: document.title,
              siteName: window.location.hostname,
              lastActivityAt: Date.now(),
            });
            await ProgressStorage.refreshArticleEntryCounts(window.location.href);
          });
        }
      } catch {
        // Extension context invalidated
      }
    }

    // Initialize page memos on load
    initPageMemo();

    browser.runtime.onMessage.addListener(async (message) => {
      if (message.type === 'TOGGLE_READER') {
        if (reader) {
          if (unsubscribe) unsubscribe();
          highlighter?.unmount();
          highlighter = null;
          reader.unmount();
          reader = null;
          // Re-initialize page memos when reader closes
          initPageMemo();
        } else {
          // Unmount page memos when reader opens
          pageMemoUI?.unmount();
          pageMemoUI = null;
          const opened = new ReaderUI();
          reader = opened;
          reader.mount();
          reader.setVisible(true);

          // Handle exit from ESC key inside ReaderUI
          reader.onExitRequested(() => {
            if (unsubscribe) unsubscribe();
            highlighter?.unmount();
            highlighter = null;
            reader?.unmount();
            reader = null;
          });

          // The article may be in a frame that is still loading
          const loadingTimer = setTimeout(() => opened.showLoading(), 400);
          const source = await loadArticleSource();
          clearTimeout(loadingTimer);
          if (reader !== opened) return; // Closed while waiting

          // Draws in the document the article was found in
          highlighter = new SourceHighlighter(source?.doc);
          highlighter.mount();

          if (source) {
            const { article, url: currentUrl } = source;
            const articleTitle = article.title;
            const savedIndex = await ProgressStorage.getProgress(currentUrl);
            const savedAnchor = await safeStorageOp(
              () => ProgressStorage.getProgressAnchor(currentUrl),
              null
            );
            const prefs = await ProgressStorage.getPreferences();

            // We use article.content (HTML) instead of textContent because textContent
            // strips <br> tags and merges lines, causing "mashed" paragraphs.
            // Apply saved preferences first: section pages are sized to fit the
            // reading area, which depends on font size and width
            reader.applyPreferences(
              prefs.fontFamily,
              prefs.opacityLevel,
              prefs.fontSize,
              prefs.paragraphCount,
              prefs.paragraphSpacing
            );
            reader.setContentWidth(prefs.contentWidth);
            reader.setPageUnit(prefs.pageUnit);
            let pageUnit = prefs.pageUnit;

            // Reassigned when the page unit or page size changes while reading.
            let paragraphs = splitArticle(article.content, pageUnit, reader.getPageCapacity());

            // Map paragraphs to source DOM elements for highlighting
            highlighter.mapParagraphs(paragraphs);

            // Update article index
            await safeStorageOp(
              () =>
                ProgressStorage.upsertArticleEntry({
                  url: currentUrl,
                  title: articleTitle,
                  siteName: article.siteName,
                  totalParagraphs: paragraphs.length,
                  lastActivityAt: Date.now(),
                }),
              undefined
            );

            // Determine starting position:
            // 1. If user has text selected, start from that paragraph
            // 2. If saved progress exists, use that
            // 3. Otherwise, start from beginning
            let startingIndex = savedIndex ?? 0;
            // The saved index may point elsewhere if pages were split differently then
            if (savedIndex !== null && savedAnchor) {
              startingIndex = findPageIndex(paragraphs, savedAnchor, savedIndex) ?? savedIndex;
            }
            const selectedText = source.doc.getSelection()?.toString().trim();
            if (selectedText && selectedText.length > 0) {
              const selectionIndex =
                highlighter.findParagraphBySelection(selectedText) ??
                findPageIndex(paragraphs, selectedText);
              if (selectionIndex !== null) {
                startingIndex = selectionIndex;
              }
            }

            const state = new ReaderState(paragraphs, startingIndex);
            const controller = new KeyboardController(state);
            const scrollController = new ScrollController(state);

            reader.setKeyboardController(controller);
            reader.setScrollController(scrollController);
            reader.setParagraphs(articleTitle, paragraphs);

            // Track daily/weekly active user and reader open
            AnalyticsTracker.trackActivity();
            AnalyticsTracker.trackOpen(currentUrl, articleTitle, paragraphs.length);

            // Initialize with starting position
            reader.updateMinimap(startingIndex);
            highlighter.highlight(startingIndex);

            // Memos and bookmarks are stored with the page index they were made on and
            // the start of that page's text. The same article splits into different
            // pages (page unit, width, font size), so their page is found by text.
            const memoPage = (memo: Memo) =>
              locatePage(paragraphs, memo.anchor || '', memo.paragraphIndex);
            const bookmarkPage = (bookmark: Bookmark) =>
              locatePage(paragraphs, bookmark.paragraphPreview, bookmark.paragraphIndex);
            const getMemos = () => safeStorageOp(() => ProgressStorage.getMemos(currentUrl), []);
            const getOwnBookmarks = async () =>
              (await safeStorageOp(() => ProgressStorage.getBookmarks(), [])).filter(
                (b) => b.url === currentUrl
              );

            // Helper to update paragraph state (memo + bookmark)
            const updateParagraphState = async (index: number, text: string) => {
              const memo = (await getMemos()).find((m) => memoPage(m) === index);
              const isBookmarked = (await getOwnBookmarks()).some((b) => bookmarkPage(b) === index);
              reader?.setCurrentParagraphState(index, text, memo?.text || '', isBookmarked);
            };

            // Initialize first paragraph state
            await updateParagraphState(startingIndex, paragraphs[startingIndex] || '');

            // Helper to refresh bookmarks and notes lists
            const refreshLists = async () => {
              const bookmarks = await safeStorageOp(() => ProgressStorage.getBookmarks(), []);
              const notes = await safeStorageOp(
                () => ProgressStorage.getHighlightNotes(currentUrl),
                []
              );
              // Show this article's bookmarks at their current page numbers
              const shown = bookmarks.map((b) => {
                if (b.url !== currentUrl) return b;
                const page = bookmarkPage(b);
                return page >= 0 ? { ...b, paragraphIndex: page } : b;
              });
              reader?.updateBookmarksList(shown, currentUrl);
              reader?.updateNotesList(notes);
            };

            // Setup memo callback
            reader.onMemoSave(async (paragraphIndex, text) => {
              const memos = (await getMemos()).filter((m) => memoPage(m) !== paragraphIndex);
              if (text.trim()) {
                memos.push({
                  paragraphIndex,
                  text,
                  createdAt: Date.now(),
                  anchor: pageAnchor(paragraphs[paragraphIndex] || ''),
                });
              }
              await safeStorageOp(() => ProgressStorage.setMemos(currentUrl, memos), undefined);
              await safeStorageOp(
                () => ProgressStorage.refreshArticleEntryCounts(currentUrl),
                undefined
              );
              AnalyticsTracker.trackFeature('memo');
            });

            // Setup bookmark callback
            reader.onBookmarkToggle(async (paragraphIndex, paragraphText) => {
              const own = await getOwnBookmarks();
              const onThisPage = own.filter((b) => bookmarkPage(b) === paragraphIndex);
              if (onThisPage.length > 0) {
                await safeStorageOp(
                  () =>
                    ProgressStorage.setBookmarksForUrl(
                      currentUrl,
                      own.filter((b) => !onThisPage.includes(b))
                    ),
                  undefined
                );
                reader?.setBookmarkState(false);
              } else {
                const bookmark: Bookmark = {
                  url: currentUrl,
                  title: articleTitle,
                  paragraphIndex,
                  paragraphPreview: htmlToPlainText(paragraphText).slice(0, 100),
                  createdAt: Date.now(),
                };
                await safeStorageOp(
                  () => ProgressStorage.setBookmarksForUrl(currentUrl, [...own, bookmark]),
                  undefined
                );
                reader?.setBookmarkState(true);
                AnalyticsTracker.trackFeature('bookmark');
              }
              // Refresh bookmarks list and article index
              await refreshLists();
              await safeStorageOp(
                () => ProgressStorage.refreshArticleEntryCounts(currentUrl),
                undefined
              );
            });

            // Delete from the Library list: exactly that bookmark, wherever it points
            reader.onBookmarkDelete(async (bookmark) => {
              const own = await getOwnBookmarks();
              await safeStorageOp(
                () =>
                  ProgressStorage.setBookmarksForUrl(
                    currentUrl,
                    own.filter((b) => b.createdAt !== bookmark.createdAt)
                  ),
                undefined
              );
              await refreshLists();
              await updateParagraphState(state.getCurrentIndex(), state.getCurrentText());
              await safeStorageOp(
                () => ProgressStorage.refreshArticleEntryCounts(currentUrl),
                undefined
              );
            });

            // Setup font change callback
            reader.onFontChange(async (fontFamily) => {
              await ProgressStorage.savePreferences({ fontFamily });
              AnalyticsTracker.trackFeature('font_change');
            });

            // Setup opacity change callback
            reader.onOpacityChange(async (level) => {
              await ProgressStorage.savePreferences({ opacityLevel: level });
            });

            // Setup font size change callback
            reader.onFontSizeChange(async (fontSize) => {
              resplitSoon();
              await ProgressStorage.savePreferences({ fontSize });
            });

            // Setup paragraph count change callback
            reader.onParagraphCountChange(async (count) => {
              await ProgressStorage.savePreferences({ paragraphCount: count });
            });

            // Setup paragraph spacing change callback
            reader.onParagraphSpacingChange(async (spacing) => {
              await ProgressStorage.savePreferences({ paragraphSpacing: spacing });
            });

            // Setup email subscription callback
            reader.onEmailSubscribe(async (email) => {
              const result = await EmailCollector.subscribe(email);
              if (result.success) {
                await ProgressStorage.setSubscribed();
                AnalyticsTracker.trackFeature('email_subscribe');
              }
              return result;
            });

            // Setup highlight callbacks
            const refreshHighlights = async () => {
              await refreshLists();
              await safeStorageOp(
                () => ProgressStorage.refreshArticleEntryCounts(currentUrl),
                undefined
              );
            };
            reader.onHighlightNote(async (highlight) => {
              await safeStorageOp(
                () => ProgressStorage.saveHighlightNote(currentUrl, highlight),
                undefined
              );
              await refreshHighlights();
              AnalyticsTracker.trackFeature('highlight_note');
            });
            reader.onHighlightDelete(async (highlight) => {
              await safeStorageOp(
                () => ProgressStorage.deleteHighlightNote(currentUrl, highlight),
                undefined
              );
              await refreshHighlights();
            });

            // Setup go to paragraph callback. The hint (bookmark preview / noted text)
            // finds the right page if the article was split differently when it was saved.
            reader.onGoToParagraph((index, hintText) => {
              const target = hintText ? findPageIndex(paragraphs, hintText, index) : null;
              state.goTo(target ?? index);
            });

            // Re-split the article, staying on the same passage. `returnTo` is a page to
            // go back to, used only if the new split still has it at that index.
            const resplit = async (returnTo?: { index: number; page: string }) => {
              if (!reader) return;
              const nextPages = splitArticle(article.content, pageUnit, reader.getPageCapacity());
              if (nextPages.length === 0) return;
              // By text; pages with little text (images, short headings) by position
              const nextIndex =
                (returnTo && nextPages[returnTo.index] === returnTo.page ? returnTo.index : null) ??
                findPageIndex(nextPages, state.getCurrentText()) ??
                findPageByPosition(paragraphs, state.getCurrentIndex(), nextPages);
              const unchanged =
                nextPages.length === paragraphs.length &&
                nextPages.every((page, i) => page === paragraphs[i]);
              if (unchanged) return;

              paragraphs = nextPages;
              highlighter?.mapParagraphs(paragraphs);
              reader.setParagraphs(articleTitle, paragraphs);
              state.setParagraphs(paragraphs, nextIndex, true);
              await refreshLists();
              await safeStorageOp(
                () =>
                  ProgressStorage.upsertArticleEntry({
                    url: currentUrl,
                    title: articleTitle,
                    siteName: article.siteName,
                    totalParagraphs: paragraphs.length,
                    lastActivityAt: Date.now(),
                  }),
                undefined
              );
            };

            // Where the last unit switch left from and landed. A section page covers many
            // paragraphs, so switching to it and straight back returns to the exact one.
            let lastSwitch: { index: number; page: string; landedOn: string } | null = null;

            reader.onPageUnitChange(async (unit) => {
              const from = { index: state.getCurrentIndex(), page: state.getCurrentText() };
              const returnTo = lastSwitch?.landedOn === from.page ? lastSwitch : undefined;
              pageUnit = unit;
              const done = resplit(returnTo);
              // The state has moved by now; only the storage updates are still pending
              lastSwitch = { ...from, landedOn: state.getCurrentText() };
              await done;
              await safeStorageOp(
                () => ProgressStorage.savePreferences({ pageUnit: unit }),
                undefined
              );
              AnalyticsTracker.trackFeature(`page_unit_${unit}`);
            });

            // Section pages hold as much as fits: re-pack when the page size changes
            let resplitTimer: ReturnType<typeof setTimeout> | null = null;
            const resplitSoon = () => {
              if (pageUnit !== 'section') return;
              if (resplitTimer) clearTimeout(resplitTimer);
              resplitTimer = setTimeout(() => resplit(), 400);
            };
            // A resized window changes how much fits on a page too
            window.addEventListener('resize', resplitSoon);

            reader.onContentWidthChange(async (contentWidth) => {
              resplitSoon();
              await safeStorageOp(
                () => ProgressStorage.savePreferences({ contentWidth }),
                undefined
              );
            });

            // Initial load of bookmarks and notes
            await refreshLists();

            // Check if we should show subscription prompt and increment use count
            const shouldShowPrompt = await ProgressStorage.shouldShowSubscriptionPrompt();
            reader.setShowSubscriptionPrompt(shouldShowPrompt);
            await ProgressStorage.incrementUseCount();

            // Show onboarding for first-time users
            const shouldShowOnboarding = await ProgressStorage.shouldShowOnboarding();
            if (shouldShowOnboarding) {
              reader.onOnboardingComplete(async () => {
                await ProgressStorage.setOnboardingCompleted();
              });
              reader.showOnboarding();
            }

            // Link state to UI and Storage
            const stopStateUpdates = state.subscribe(
              async (index, text, remaining, isCompleted) => {
                if (isCompleted) {
                  const stats = state.getSessionStats();
                  reader?.showCompletion(stats);
                  highlighter?.hide();
                  // Track session completion
                  AnalyticsTracker.trackSession(
                    currentUrl,
                    Math.round(stats.timeSpentMs / 1000),
                    stats.paragraphsRead,
                    paragraphs.length
                  );
                  // Show subscription prompt after completion (with delay)
                  setTimeout(() => {
                    reader?.openSubscribeModal();
                  }, 2000);
                } else {
                  const prevText = state.getPreviousText();
                  const nextText = state.getNextText();
                  const prev2Text = state.getPrev2Text();
                  const next2Text = state.getNext2Text();
                  reader?.updateParagraph(text, prevText, nextText, prev2Text, next2Text);
                  reader?.setTimeLeft(remaining);
                  reader?.updateMinimap(index);
                  highlighter?.highlight(index);
                  await updateParagraphState(index, text);
                }
                reader?.setProgressBar(index, state.getTotal(), isCompleted);
                safeStorageOp(
                  () =>
                    ProgressStorage.saveProgress(
                      currentUrl,
                      index,
                      pageAnchor(paragraphs[index] || '')
                    ),
                  undefined
                );
              }
            );
            unsubscribe = () => {
              stopStateUpdates();
              if (resplitTimer) clearTimeout(resplitTimer);
              window.removeEventListener('resize', resplitSoon);
            };
          } else {
            reader.setError('Text not found');
            setTimeout(() => {
              if (reader) {
                highlighter?.unmount();
                highlighter = null;
                reader.unmount();
                reader = null;
              }
            }, 1000);
          }
        }
      }

      // Handle reading selected text from context menu
      if (message.type === 'READ_SELECTION') {
        // Get selection from the page, or from the frame it was made in
        const selection = findSelection();
        if (!selection) {
          return;
        }

        const selectedText = selection.toString().trim();

        if (!selectedText) {
          return;
        }

        // Close existing reader if open
        if (reader) {
          if (unsubscribe) unsubscribe();
          highlighter?.unmount();
          highlighter = null;
          reader.unmount();
          reader = null;
        }

        // Try to extract HTML and use Serializer for better paragraph splitting
        let paragraphs: string[] = [];

        try {
          const html = selectionHtml(selection);

          // Try Serializer first (HTML-aware paragraphing)
          if (html && html.trim()) {
            paragraphs = Serializer.serialize(html);
          }
        } catch {
          // If HTML extraction fails, fall back to text
        }

        // Fall back to TextSplitter if Serializer didn't work
        if (paragraphs.length === 0) {
          // Pages are rendered as HTML: escape the plain text
          paragraphs = TextSplitter.split(selectedText).map((p) =>
            p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          );
        }

        if (paragraphs.length === 0) {
          return;
        }

        reader = new ReaderUI();
        // No highlighter for selected text
        reader.mount();
        reader.setVisible(true);

        const prefs = await ProgressStorage.getPreferences();

        const state = new ReaderState(paragraphs, 0);
        const controller = new KeyboardController(state);
        const scrollController = new ScrollController(state);

        reader.setKeyboardController(controller);
        reader.setScrollController(scrollController);
        reader.setParagraphs('Selected Text', paragraphs);

        // Apply saved preferences
        reader.applyPreferences(
          prefs.fontFamily,
          prefs.opacityLevel,
          prefs.fontSize,
          prefs.paragraphCount,
          prefs.paragraphSpacing
        );

        reader.setContentWidth(prefs.contentWidth);
        reader.onContentWidthChange(async (contentWidth) => {
          await ProgressStorage.savePreferences({ contentWidth });
        });

        // Initialize
        reader.updateMinimap(0);

        // Setup preference callbacks (no saving progress for selected text)
        reader.onFontChange(async (fontFamily) => {
          await ProgressStorage.savePreferences({ fontFamily });
        });

        reader.onOpacityChange(async (level) => {
          await ProgressStorage.savePreferences({ opacityLevel: level });
        });

        reader.onFontSizeChange(async (fontSize) => {
          await ProgressStorage.savePreferences({ fontSize });
        });

        reader.onParagraphCountChange(async (count) => {
          await ProgressStorage.savePreferences({ paragraphCount: count });
        });

        reader.onParagraphSpacingChange(async (spacing) => {
          await ProgressStorage.savePreferences({ paragraphSpacing: spacing });
        });

        // Link state to UI
        unsubscribe = state.subscribe(async (index, text, remaining, isCompleted) => {
          if (isCompleted) {
            const stats = state.getSessionStats();
            reader?.showCompletion(stats);
          } else {
            const prevText = state.getPreviousText();
            const nextText = state.getNextText();
            const prev2Text = state.getPrev2Text();
            const next2Text = state.getNext2Text();
            reader?.updateParagraph(text, prevText, nextText, prev2Text, next2Text);
            reader?.setTimeLeft(remaining);
            reader?.updateMinimap(index);
          }
          reader?.setProgressBar(index, state.getTotal(), isCompleted);
        });

        // Handle exit
        reader.onExitRequested(() => {
          if (unsubscribe) unsubscribe();
          reader?.unmount();
          reader = null;
        });
      }

      // Handle page memo toggle from context menu or settings
      if (message.type === 'TOGGLE_PAGE_MEMOS') {
        const prefs = await ProgressStorage.getPreferences();
        const newEnabled = !prefs.pageMemosEnabled;
        await ProgressStorage.savePreferences({ pageMemosEnabled: newEnabled });

        if (newEnabled && !reader) {
          await initPageMemo();
        } else if (!newEnabled && pageMemoUI) {
          pageMemoUI.unmount();
          pageMemoUI = null;
        }
      }
    });
  },
});
