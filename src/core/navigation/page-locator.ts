import { htmlToPlainText } from '../extraction/html-utils';

/**
 * Finds a page by its text rather than its index.
 *
 * Positions are saved as page indexes, but the same article splits into a
 * different number of pages depending on the page unit (paragraph / section).
 * Matching on text keeps the reader on the same passage when that happens.
 */

const ANCHOR_LENGTH = 60;
const MIN_NEEDLE_LENGTH = 8;

function normalize(text: string): string {
  // The repeated section heading on continuation pages is not the page's own text
  const withoutLabel = text.replace(/<p class="parsely-section-label">[\s\S]*?<\/p>/g, '');
  return htmlToPlainText(withoutLabel)
    .replace(/^(?:[•\-*]|\d+[.)])\s+/, '') // list markers added by the serializer
    .toLowerCase();
}

/** Short text identifying a page, to store next to its index. */
export function pageAnchor(pageHtml: string): string {
  return normalize(pageHtml).slice(0, ANCHOR_LENGTH);
}

/**
 * Index of the page containing `text` (only its start is compared).
 * `preferredIndex` wins when it matches, so repeated passages resolve to the
 * expected page. Returns null when no page matches.
 */
export function findPageIndex(
  pages: string[],
  text: string,
  preferredIndex?: number | null
): number | null {
  const needle = normalize(text).slice(0, 40);
  if (needle.length < MIN_NEEDLE_LENGTH) return null;

  const plainPages = pages.map(normalize);
  if (
    preferredIndex != null &&
    preferredIndex >= 0 &&
    preferredIndex < plainPages.length &&
    plainPages[preferredIndex].includes(needle)
  ) {
    return preferredIndex;
  }

  const index = plainPages.findIndex((page) => page.includes(needle));
  if (index >= 0) return index;

  // The text was a larger page that now starts with a smaller one (e.g. a section
  // page whose heading is now a page of its own)
  const prefixIndex = plainPages.findIndex((page) => {
    const start = page.slice(0, 40);
    return start.length >= MIN_NEEDLE_LENGTH && needle.startsWith(start);
  });
  if (prefixIndex >= 0) return prefixIndex;

  // The text may span two pages (it was one large page before): match its start
  const shortNeedle = needle.slice(0, 20);
  if (shortNeedle.length >= MIN_NEEDLE_LENGTH) {
    const partial = plainPages.findIndex((page) => page.includes(shortNeedle));
    if (partial >= 0) return partial;
  }
  return null;
}

/**
 * Current page of something saved on page `storedIndex` with text `anchor`.
 * Without a usable anchor (old data, image pages) the stored index is trusted.
 * Returns -1 when the anchored text is no longer in the article.
 */
export function locatePage(pages: string[], anchor: string, storedIndex: number): number {
  if (normalize(anchor).length < MIN_NEEDLE_LENGTH) {
    return storedIndex >= 0 && storedIndex < pages.length ? storedIndex : -1;
  }
  return findPageIndex(pages, anchor, storedIndex) ?? -1;
}

/**
 * Page in `newPages` at the same reading position (share of text read so far)
 * as `oldIndex` in `oldPages`. Fallback for pages with little or no text, such
 * as images or one-word headings.
 */
export function findPageByPosition(
  oldPages: string[],
  oldIndex: number,
  newPages: string[]
): number {
  if (newPages.length === 0) return 0;
  const length = (page: string) => normalize(page).length;
  const oldLengths = oldPages.map(length);
  const oldTotal = oldLengths.reduce((a, b) => a + b, 0);
  const before = oldLengths.slice(0, oldIndex).reduce((a, b) => a + b, 0);
  const newLengths = newPages.map(length);
  const target = oldTotal > 0 ? (before / oldTotal) * newLengths.reduce((a, b) => a + b, 0) : 0;

  let read = 0;
  for (let i = 0; i < newPages.length; i++) {
    const len = newLengths[i];
    if (len === 0 ? read >= target : read + len > target) return i;
    read += len;
  }
  return newPages.length - 1;
}
