import type {
  Memo,
  Bookmark,
  HighlightNote,
  UserPreferences,
  SubscriptionStatus,
  OnboardingStatus,
  ArticleEntry,
  PageMemo,
} from '../../types';

export class ProgressStorage {
  private static readonly KEY_PREFIX = 'reader_progress:';
  private static readonly ANCHOR_PREFIX = 'reader_progress_anchor:';
  private static readonly MEMO_PREFIX = 'reader_memos:';
  private static readonly NOTES_PREFIX = 'reader_notes:';
  private static readonly BOOKMARKS_KEY = 'reader_bookmarks';
  private static readonly PREFS_KEY = 'reader_preferences';
  private static readonly SUBSCRIPTION_KEY = 'reader_subscription';
  private static readonly ONBOARDING_KEY = 'reader_onboarding';
  private static readonly ARTICLE_INDEX_KEY = 'article_index';
  private static readonly PAGE_MEMO_PREFIX = 'page_memos:';

  /**
   * Save reading position. `anchor` is the start of the page's text; it lets the
   * position be found again when the same article is split differently later
   * (page unit changed, or the article itself changed).
   */
  public static async saveProgress(url: string, index: number, anchor?: string): Promise<void> {
    const key = this.getKey(url);
    const items: Record<string, unknown> = { [key]: index };
    const anchorKey = `${this.ANCHOR_PREFIX}${url}`;
    if (anchor) items[anchorKey] = anchor;
    await browser.storage.local.set(items);
    // A page without text (an image) has no anchor: drop the old one so it can't
    // pull the position back to a page read earlier
    if (anchor === '') await browser.storage.local.remove(anchorKey);
  }

  public static async getProgressAnchor(url: string): Promise<string | null> {
    const key = `${this.ANCHOR_PREFIX}${url}`;
    const result = await browser.storage.local.get(key);
    const anchor = result[key];
    return typeof anchor === 'string' ? anchor : null;
  }

  public static async getProgress(url: string): Promise<number | null> {
    const key = this.getKey(url);
    const result = await browser.storage.local.get(key);
    const progress = result[key];
    return typeof progress === 'number' ? progress : null;
  }

  // Memo functions
  public static async saveMemo(url: string, paragraphIndex: number, text: string): Promise<void> {
    const memos = await this.getMemos(url);
    const existingIndex = memos.findIndex((m) => m.paragraphIndex === paragraphIndex);

    if (text.trim()) {
      const memo: Memo = { paragraphIndex, text, createdAt: Date.now() };
      if (existingIndex >= 0) {
        memos[existingIndex] = memo;
      } else {
        memos.push(memo);
      }
    } else if (existingIndex >= 0) {
      memos.splice(existingIndex, 1);
    }

    const key = `${this.MEMO_PREFIX}${url}`;
    await browser.storage.local.set({ [key]: memos });
  }

  /** Replace all memos of an article (the caller decides which page each belongs to). */
  public static async setMemos(url: string, memos: Memo[]): Promise<void> {
    const key = `${this.MEMO_PREFIX}${url}`;
    await browser.storage.local.set({ [key]: memos });
  }

  public static async getMemos(url: string): Promise<Memo[]> {
    const key = `${this.MEMO_PREFIX}${url}`;
    const result = await browser.storage.local.get(key);
    return (result[key] as Memo[]) || [];
  }

  public static async getMemo(url: string, paragraphIndex: number): Promise<Memo | null> {
    const memos = await this.getMemos(url);
    return memos.find((m) => m.paragraphIndex === paragraphIndex) || null;
  }

  // Bookmark functions
  public static async addBookmark(bookmark: Bookmark): Promise<void> {
    const bookmarks = await this.getBookmarks();
    const existingIndex = bookmarks.findIndex(
      (b) => b.url === bookmark.url && b.paragraphIndex === bookmark.paragraphIndex
    );

    if (existingIndex >= 0) {
      bookmarks[existingIndex] = bookmark;
    } else {
      bookmarks.push(bookmark);
    }

    await browser.storage.local.set({ [this.BOOKMARKS_KEY]: bookmarks });
  }

  public static async removeBookmark(url: string, paragraphIndex: number): Promise<void> {
    const bookmarks = await this.getBookmarks();
    const filtered = bookmarks.filter(
      (b) => !(b.url === url && b.paragraphIndex === paragraphIndex)
    );
    await browser.storage.local.set({ [this.BOOKMARKS_KEY]: filtered });
  }

  /** Replace the bookmarks of one article, keeping every other article's. */
  public static async setBookmarksForUrl(url: string, bookmarks: Bookmark[]): Promise<void> {
    const others = (await this.getBookmarks()).filter((b) => b.url !== url);
    await browser.storage.local.set({ [this.BOOKMARKS_KEY]: [...others, ...bookmarks] });
  }

  public static async getBookmarks(): Promise<Bookmark[]> {
    const result = await browser.storage.local.get(this.BOOKMARKS_KEY);
    return (result[this.BOOKMARKS_KEY] as Bookmark[]) || [];
  }

  public static async isBookmarked(url: string, paragraphIndex: number): Promise<boolean> {
    const bookmarks = await this.getBookmarks();
    return bookmarks.some((b) => b.url === url && b.paragraphIndex === paragraphIndex);
  }

  // Highlight notes functions
  private static isSameHighlight(
    a: Omit<HighlightNote, 'createdAt' | 'note'>,
    b: Omit<HighlightNote, 'createdAt' | 'note'>
  ): boolean {
    return (
      a.paragraphIndex === b.paragraphIndex &&
      a.selectedText === b.selectedText &&
      (a.before ?? '') === (b.before ?? '') &&
      (a.after ?? '') === (b.after ?? '')
    );
  }

  /** Add a highlight, or replace the note of the same one. The note may be empty. */
  public static async saveHighlightNote(
    url: string,
    highlight: Omit<HighlightNote, 'createdAt'>
  ): Promise<void> {
    const notes = await this.getHighlightNotes(url);
    const saved: HighlightNote = { ...highlight, createdAt: Date.now() };
    const existing = notes.findIndex((n) => this.isSameHighlight(n, highlight));
    if (existing >= 0) notes[existing] = saved;
    else notes.push(saved);
    await browser.storage.local.set({ [`${this.NOTES_PREFIX}${url}`]: notes });
  }

  public static async getHighlightNotes(url: string): Promise<HighlightNote[]> {
    const key = `${this.NOTES_PREFIX}${url}`;
    const result = await browser.storage.local.get(key);
    return (result[key] as HighlightNote[]) || [];
  }

  public static async deleteHighlightNote(
    url: string,
    highlight: Omit<HighlightNote, 'createdAt' | 'note'>
  ): Promise<void> {
    const notes = await this.getHighlightNotes(url);
    const filtered = notes.filter((n) => !this.isSameHighlight(n, highlight));
    const key = `${this.NOTES_PREFIX}${url}`;
    await browser.storage.local.set({ [key]: filtered });
  }

  // Preferences functions
  public static async savePreferences(prefs: Partial<UserPreferences>): Promise<void> {
    const current = await this.getPreferences();
    const updated = { ...current, ...prefs };
    await browser.storage.local.set({ [this.PREFS_KEY]: updated });
  }

  public static async getPreferences(): Promise<UserPreferences> {
    const result = await browser.storage.local.get(this.PREFS_KEY);
    const defaults: UserPreferences = {
      fontFamily: 'Charter',
      opacityLevel: 1,
      fontSize: 21,
      paragraphCount: 3,
      paragraphSpacing: 1,
      pageMemosEnabled: false,
      pageUnit: 'paragraph',
      contentWidth: 680,
    };
    return { ...defaults, ...(result[this.PREFS_KEY] as Partial<UserPreferences>) };
  }

  private static getKey(url: string): string {
    return `${this.KEY_PREFIX}${url}`;
  }

  // Subscription functions
  public static async getSubscriptionStatus(): Promise<SubscriptionStatus> {
    const result = await browser.storage.local.get(this.SUBSCRIPTION_KEY);
    return (
      (result[this.SUBSCRIPTION_KEY] as SubscriptionStatus) || { useCount: 0, hasSubscribed: false }
    );
  }

  public static async incrementUseCount(): Promise<number> {
    const status = await this.getSubscriptionStatus();
    status.useCount += 1;
    await browser.storage.local.set({ [this.SUBSCRIPTION_KEY]: status });
    return status.useCount;
  }

  public static async setSubscribed(): Promise<void> {
    const status = await this.getSubscriptionStatus();
    status.hasSubscribed = true;
    await browser.storage.local.set({ [this.SUBSCRIPTION_KEY]: status });
  }

  public static async setDismissed(): Promise<void> {
    const status = await this.getSubscriptionStatus();
    status.dismissedAt = Date.now();
    await browser.storage.local.set({ [this.SUBSCRIPTION_KEY]: status });
  }

  /**
   * Check if we should show the subscription prompt
   * Shows on 3rd use if not subscribed and not recently dismissed
   */
  public static async shouldShowSubscriptionPrompt(): Promise<boolean> {
    const status = await this.getSubscriptionStatus();

    // Already subscribed
    if (status.hasSubscribed) return false;

    // Show on 3rd use and beyond
    if (status.useCount < 3) return false;

    // If dismissed, wait 7 days before showing again
    if (status.dismissedAt) {
      const sevenDays = 7 * 24 * 60 * 60 * 1000;
      if (Date.now() - status.dismissedAt < sevenDays) return false;
    }

    return true;
  }

  // Onboarding functions
  public static async getOnboardingStatus(): Promise<OnboardingStatus> {
    const result = await browser.storage.local.get(this.ONBOARDING_KEY);
    return (result[this.ONBOARDING_KEY] as OnboardingStatus) || { hasSeenOnboarding: false };
  }

  public static async setOnboardingCompleted(): Promise<void> {
    const status: OnboardingStatus = {
      hasSeenOnboarding: true,
      completedAt: Date.now(),
    };
    await browser.storage.local.set({ [this.ONBOARDING_KEY]: status });
  }

  public static async shouldShowOnboarding(): Promise<boolean> {
    const status = await this.getOnboardingStatus();
    return !status.hasSeenOnboarding;
  }

  // Article Index functions
  public static async getArticleIndex(): Promise<ArticleEntry[]> {
    const result = await browser.storage.local.get(this.ARTICLE_INDEX_KEY);
    return (result[this.ARTICLE_INDEX_KEY] as ArticleEntry[]) || [];
  }

  public static async upsertArticleEntry(
    entry: Partial<ArticleEntry> & { url: string }
  ): Promise<void> {
    const index = await this.getArticleIndex();
    const existingIdx = index.findIndex((e) => e.url === entry.url);

    if (existingIdx >= 0) {
      index[existingIdx] = { ...index[existingIdx], ...entry };
    } else {
      const newEntry: ArticleEntry = {
        url: entry.url,
        title: entry.title || '',
        siteName: entry.siteName ?? null,
        firstReadAt: entry.firstReadAt || Date.now(),
        lastActivityAt: entry.lastActivityAt || Date.now(),
        totalParagraphs: entry.totalParagraphs || 0,
        memoCount: entry.memoCount || 0,
        bookmarkCount: entry.bookmarkCount || 0,
        noteCount: entry.noteCount || 0,
      };
      index.push(newEntry);
    }

    await browser.storage.local.set({ [this.ARTICLE_INDEX_KEY]: index });
  }

  public static async removeArticleEntry(url: string): Promise<void> {
    const index = await this.getArticleIndex();
    const filtered = index.filter((e) => e.url !== url);
    await browser.storage.local.set({ [this.ARTICLE_INDEX_KEY]: filtered });
  }

  public static async getArticleData(
    url: string
  ): Promise<{
    memos: Memo[];
    notes: HighlightNote[];
    bookmarks: Bookmark[];
    progress: number | null;
    pageMemos: PageMemo[];
  }> {
    const memos = await this.getMemos(url);
    const notes = await this.getHighlightNotes(url);
    const allBookmarks = await this.getBookmarks();
    const bookmarks = allBookmarks.filter((b) => b.url === url);
    const progress = await this.getProgress(url);
    const pageMemos = await this.getPageMemos(url);
    return { memos, notes, bookmarks, progress, pageMemos };
  }

  // Update article entry counts from actual data
  public static async refreshArticleEntryCounts(url: string): Promise<void> {
    const data = await this.getArticleData(url);
    await this.upsertArticleEntry({
      url,
      memoCount: data.memos.length,
      bookmarkCount: data.bookmarks.length,
      noteCount: data.notes.length + data.pageMemos.length,
      lastActivityAt: Date.now(),
    });
  }

  // Page Memo functions
  public static async savePageMemo(url: string, memo: PageMemo): Promise<void> {
    const memos = await this.getPageMemos(url);
    memos.push(memo);
    const key = `${this.PAGE_MEMO_PREFIX}${url}`;
    await browser.storage.local.set({ [key]: memos });
  }

  public static async getPageMemos(url: string): Promise<PageMemo[]> {
    const key = `${this.PAGE_MEMO_PREFIX}${url}`;
    const result = await browser.storage.local.get(key);
    return (result[key] as PageMemo[]) || [];
  }

  public static async deletePageMemo(url: string, id: string): Promise<void> {
    const memos = await this.getPageMemos(url);
    const filtered = memos.filter((m) => m.id !== id);
    const key = `${this.PAGE_MEMO_PREFIX}${url}`;
    await browser.storage.local.set({ [key]: filtered });
  }
}
