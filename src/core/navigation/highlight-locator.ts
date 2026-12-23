/**
 * Finds highlighted words again.
 *
 * A highlight is stored as its text plus a little of what surrounds it. The same article
 * can be split into other pages later (paragraphs or sections, another window size), and
 * short words occur many times, so neither a page number nor the text alone is enough.
 *
 * Everything here works on "compact" text, without any whitespace: a selection, the page's
 * markup and the rendered page all put different spaces and line breaks between blocks.
 */

export interface HighlightAnchor {
  paragraphIndex: number;
  selectedText: string;
  before?: string;
  after?: string;
}

/** Characters [start, end) of a page's compact text. */
export interface HighlightSpan {
  page: number;
  start: number;
  end: number;
}

/** How much of the surrounding text is stored, in compact characters. */
export const CONTEXT_LENGTH = 24;
/** Fewer characters than this do not show that a highlight runs on to the next page */
const MIN_OVERLAP = 4;
/** Bullets and numbers the serializer puts in front of list items as text */
const LIST_MARKER = /^(?:[•\-*]|\d+[.)])/;

export const compactText = (text: string): string => text.replace(/\s+/g, '');

/** The page and characters of a highlight; several spans if it now runs over pages. */
export function locateHighlight(compactPages: string[], anchor: HighlightAnchor): HighlightSpan[] {
  const needle = compactText(anchor.selectedText);
  if (!needle) return [];
  const withoutMarker = needle.replace(LIST_MARKER, '');
  for (const text of new Set([needle, withoutMarker])) {
    if (!text) continue;
    const span = findWhole(compactPages, text, anchor);
    if (span) return [span];
  }
  return findAcrossPages(compactPages, needle, anchor.paragraphIndex);
}

function findWhole(
  pages: string[],
  needle: string,
  { paragraphIndex, before = '', after = '' }: HighlightAnchor
): HighlightSpan | null {
  let best: HighlightSpan | null = null;
  let bestScore = -1;
  pages.forEach((page, index) => {
    for (let at = page.indexOf(needle); at >= 0; at = page.indexOf(needle, at + 1)) {
      const end = at + needle.length;
      // Whole characters of matching context; the page it was made on settles a tie
      const score =
        commonSuffix(page.slice(0, at), before) +
        commonPrefix(page.slice(end), after) +
        (index === paragraphIndex ? 0.5 : 0);
      if (score > bestScore) {
        best = { page: index, start: at, end };
        bestScore = score;
      }
    }
  });
  return best;
}

/** A highlight made on a large page that has since been split into smaller ones. */
function findAcrossPages(pages: string[], needle: string, preferred: number): HighlightSpan[] {
  let best: HighlightSpan[] = [];
  for (let first = 0; first < pages.length; first++) {
    const spans = followFrom(pages, first, needle);
    if (
      spans.length > 0 &&
      (best.length === 0 || Math.abs(first - preferred) < Math.abs(best[0].page - preferred))
    ) {
      best = spans;
    }
  }
  return best;
}

function followFrom(pages: string[], first: number, needle: string): HighlightSpan[] {
  const page = pages[first];
  let overlap = Math.min(page.length, needle.length);
  while (overlap > 0 && !page.endsWith(needle.slice(0, overlap))) overlap--;
  const isWholePage = overlap > 0 && page.replace(LIST_MARKER, '').length <= overlap;
  if (overlap < MIN_OVERLAP && !isWholePage) return [];

  const spans = [{ page: first, start: page.length - overlap, end: page.length }];
  let rest = needle.slice(overlap);
  for (let index = first + 1; rest && index < pages.length; index++) {
    const text = pages[index];
    const marker = text.length - text.replace(LIST_MARKER, '').length;
    // The marker is part of the page here, but perhaps not of the highlighted text
    const start = [0, marker].find((from) => {
      const body = text.slice(from);
      return rest.startsWith(body) || body.startsWith(rest);
    });
    if (start === undefined) return [];
    const length = Math.min(rest.length, text.length - start);
    if (length > 0) spans.push({ page: index, start, end: start + length });
    rest = rest.slice(length);
  }
  return rest ? [] : spans;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
