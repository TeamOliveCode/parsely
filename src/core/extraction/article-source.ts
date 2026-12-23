import type { ExtractedArticle } from '../../types';
import { ArticleExtractor } from './article-extractor';
import { isNaverPostParsed, isolateNaverPost, naverPostUrl } from './naver-post';

export interface ArticleSource {
  article: ExtractedArticle;
  /** Document the article came from: the page itself, or one of its frames. */
  doc: Document;
  /** Address that identifies the article. Progress, bookmarks and memos are stored under it. */
  url: string;
}

// Smaller frames are ads, players and widgets
const MIN_FRAME_WIDTH = 400;
const MIN_FRAME_HEIGHT = 300;
// A frame replaces the page's own article only if it has this many times more text
// and takes up at least this share of the page's height (an embedded demo doesn't)
const MIN_TEXT_RATIO = 2;
const MIN_HEIGHT_SHARE = 0.5;
// Naver cafe always shows the post in this frame, next to menus that can be longer than it
const POST_FRAME_ID = 'cafe_main';
// How long to wait for the article's frame when the reader is opened before it has loaded
const LOAD_TIMEOUT = 10_000;
const LOAD_CHECK_INTERVAL = 150;

/**
 * Like `findArticleSource`, but gives the frame that should hold the article time to load.
 * The dashboard opens the reader shortly after the page, when the frame is often still empty.
 */
export async function loadArticleSource(page: Document = document): Promise<ArticleSource | null> {
  const source = findArticleSource(page);
  const pageHasArticle = source?.doc === page;
  const isWaiting = () =>
    Array.from(page.querySelectorAll('iframe')).some(
      (frame) => isMainFrame(frame, pageHasArticle) && isLoading(frame)
    );
  if (!isWaiting()) return source;

  const deadline = Date.now() + LOAD_TIMEOUT;
  while (isWaiting() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, LOAD_CHECK_INTERVAL));
  }
  return findArticleSource(page);
}

/**
 * Finds the article to read on a page.
 *
 * Usually that is the page itself. Some sites (Naver blog and cafe) show the post in a
 * same-origin iframe, and the page around it holds only menus or nothing at all.
 */
export function findArticleSource(page: Document = document): ArticleSource | null {
  const own = ArticleExtractor.extract(page);
  const pageUrl = page.location.href;
  let best: ArticleSource | null = own && { article: own, doc: page, url: pageUrl };
  let textToBeat = own ? textLength(own.textContent) * MIN_TEXT_RATIO : 0;

  for (const frame of page.querySelectorAll('iframe')) {
    const doc = readFrame(frame);
    if (!doc || !isMainFrame(frame, own !== null)) continue;
    const isPostFrame = frame.id === POST_FRAME_ID;
    // Cheap check first: extraction copies the whole document
    if (!isPostFrame && bodyTextLength(doc) <= textToBeat) continue;

    const article = extractFromFrame(doc);
    if (!article) continue;
    const found = { article, doc, url: frameArticleUrl(doc.location.href, pageUrl) };
    if (isPostFrame) return found;
    if (textLength(article.textContent) <= textToBeat) continue;
    best = found;
    textToBeat = textLength(article.textContent);
  }

  return best;
}

/**
 * Address of an article shown in a frame. Opening it must lead back to the same article
 * under the same address, since the dashboard reopens articles by it.
 */
export function frameArticleUrl(frameUrl: string, pageUrl: string): string {
  // Frames filled by script (about:blank, srcdoc, blob:) have no address of their own
  if (!/^https?:/i.test(frameUrl)) return pageUrl;

  return naverPostUrl(frameUrl) ?? frameUrl;
}

/**
 * The text selected on the page or in one of its frames. Every frame keeps its own
 * selection, so the one being used (the focused one) comes first.
 */
export function findSelection(page: Document = document): Selection | null {
  const focused = page.activeElement;
  const frames = Array.from(page.querySelectorAll('iframe'));
  const focusedFrame = frames.find((frame) => frame === focused);

  if (focusedFrame) {
    const doc = readFrame(focusedFrame);
    const selection = doc && findSelection(doc);
    if (selection) return selection;
  }

  const own = page.getSelection();
  if (own && own.rangeCount > 0 && own.toString().trim()) return own;

  for (const frame of frames) {
    if (frame === focusedFrame) continue;
    const doc = readFrame(frame);
    const selection = doc && findSelection(doc);
    if (selection) return selection;
  }
  return null;
}

/** HTML of the selected content, with links and images that work outside its document. */
export function selectionHtml(selection: Selection): string {
  const fragment = selection.getRangeAt(0).cloneContents();
  const base = fragment.ownerDocument.baseURI;
  if (base !== document.baseURI) {
    for (const [selector, attr] of [
      ['a[href]', 'href'],
      ['img[src]', 'src'],
    ]) {
      fragment.querySelectorAll(selector).forEach((el) => {
        try {
          el.setAttribute(attr, new URL(el.getAttribute(attr) || '', base).href);
        } catch {
          // Not a valid address: leave it as it is
        }
      });
    }
  }
  const container = document.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
}

function extractFromFrame(doc: Document): ExtractedArticle | null {
  const post = isolateNaverPost(doc);
  return (post && ArticleExtractor.extract(post)) || ArticleExtractor.extract(doc);
}

/** The frame's document, or null if it belongs to another site or isn't loaded. */
function readFrame(frame: HTMLIFrameElement): Document | null {
  try {
    const doc = frame.contentDocument;
    return doc?.body ? doc : null;
  } catch {
    return null;
  }
}

/** Whether a frame of this site is still on its way: no text yet, or the post cut short. */
function isLoading(frame: HTMLIFrameElement): boolean {
  try {
    const doc = frame.contentDocument;
    if (!doc) return false;
    if (doc.readyState === 'loading') return !isNaverPostParsed(doc);
    // Before a frame opens its address it holds an empty page, and some sites fill
    // theirs by script. One without an address of this site will stay empty.
    const src = frame.getAttribute('src');
    if (!src || bodyTextLength(doc) > 0) return false;
    const page = frame.ownerDocument;
    return new URL(src, page.baseURI).origin === page.location.origin;
  } catch {
    return false;
  }
}

/** Whether a frame is large and visible enough to hold what the page is about. */
function isMainFrame(frame: HTMLIFrameElement, pageHasArticle: boolean): boolean {
  const rect = frame.getBoundingClientRect();
  if (rect.width < MIN_FRAME_WIDTH || rect.height < MIN_FRAME_HEIGHT) return false;

  const page = frame.ownerDocument;
  const view = page.defaultView;
  if (!view) return false;
  if (rect.right <= 0 || rect.left >= view.innerWidth) return false;
  const style = view.getComputedStyle(frame);
  if (style.visibility === 'hidden' || style.opacity === '0') return false;

  if (!pageHasArticle || frame.id === POST_FRAME_ID) return true;
  const pageHeight = Math.max(page.documentElement.scrollHeight, view.innerHeight);
  return rect.height >= pageHeight * MIN_HEIGHT_SHARE;
}

function bodyTextLength(doc: Document): number {
  return doc.body ? textLength(doc.body.innerText ?? doc.body.textContent) : 0;
}

/** Length without the runs of whitespace that markup leaves in textContent. */
function textLength(text: string | null): number {
  return (text ?? '').replace(/\s+/g, ' ').trim().length;
}
