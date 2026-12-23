import { CONTEXT_LENGTH, compactText } from '../../core/navigation/highlight-locator';

/** Puts <mark> elements around highlighted words in a rendered page, and reads selections. */

const MARK_CLASS = 'reader-mark';

interface TextPiece {
  node: Text;
  /** Position of the node's text in the page's compact text */
  start: number;
  /** Index in the node of each compact character */
  offsets: number[];
}

function readPieces(root: HTMLElement): { text: string; pieces: TextPiece[] } {
  const pieces: TextPiece[] = [];
  let text = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const offsets: number[] = [];
    for (let i = 0; i < node.data.length; i++) if (/\S/.test(node.data[i])) offsets.push(i);
    pieces.push({ node, start: text.length, offsets });
    text += compactText(node.data);
  }
  return { text, pieces };
}

export function clearMarks(root: HTMLElement): void {
  const marks = root.querySelectorAll(`mark.${MARK_CLASS}`);
  marks.forEach((mark) => mark.replaceWith(...Array.from(mark.childNodes)));
  if (marks.length > 0) root.normalize();
}

/**
 * Mark the compact characters [start, end), which should read `expected`. If the rendered
 * page differs from the text the span was measured on, the words are looked up instead.
 */
export function markSpan(
  root: HTMLElement,
  start: number,
  end: number,
  expected: string,
  id: string,
  title: string
): void {
  const { text, pieces } = readPieces(root);
  if (text.slice(start, end) !== expected) {
    start = text.indexOf(expected);
    if (start < 0) return;
    end = start + expected.length;
  }
  for (const { node, start: nodeStart, offsets } of pieces) {
    const nodeEnd = nodeStart + offsets.length;
    if (nodeEnd < start || nodeStart > end || start === nodeEnd || nodeStart === end) continue;
    if (offsets.length === 0 && !isSpaceBetweenWords(node)) continue;
    // Formulas have their own markup, which an HTML element would break
    if (node.parentElement?.closest('math')) continue;
    // Spaces inside the highlight are marked too, also where the markup changes
    const from = nodeStart >= start ? 0 : offsets[start - nodeStart];
    const to = nodeEnd <= end ? node.data.length : offsets[end - 1 - nodeStart] + 1;
    const first = nodeStart === start ? offsets[0] : from;
    const last = nodeEnd === end ? offsets[offsets.length - 1] + 1 : to;
    const words = first > 0 ? node.splitText(first) : node;
    if (last - first < words.data.length) words.splitText(last - first);
    const mark = document.createElement('mark');
    mark.className = MARK_CLASS;
    mark.dataset.highlight = id;
    if (title) mark.title = title;
    words.replaceWith(mark);
    mark.appendChild(words);
  }
}

/** Whether a node of only whitespace separates words, rather than blocks of the page. */
function isSpaceBetweenWords(node: Text): boolean {
  const isInline = (sibling: Node | null) =>
    !!sibling &&
    (sibling.nodeType === Node.TEXT_NODE ||
      /^(A|B|I|EM|STRONG|CODE|MARK|SUP|SUB|SPAN|S|U|SMALL|Q|CITE|MATH)$/i.test(sibling.nodeName));
  return isInline(node.previousSibling) && isInline(node.nextSibling);
}

export function markIdAt(target: EventTarget | null): string | null {
  const mark = (target as Element | null)?.closest?.<HTMLElement>(`mark.${MARK_CLASS}`);
  return mark?.dataset.highlight ?? null;
}

/** Selected characters and the text around them, in compact form. */
export function readSelection(
  root: HTMLElement,
  range: Range
): { start: number; end: number; text: string; before: string; after: string } {
  const { text, pieces } = readPieces(root);
  const positionOf = (container: Node, offset: number): number => {
    const point = document.createRange();
    point.setStart(container, offset);
    point.collapse(true);
    let position = 0;
    for (const { node, start, offsets } of pieces) {
      if (node === container) return start + offsets.filter((i) => i < offset).length;
      if (point.comparePoint(node, 0) >= 0) break;
      position = start + offsets.length;
    }
    return position;
  };
  const start = positionOf(range.startContainer, range.startOffset);
  const end = positionOf(range.endContainer, range.endOffset);
  return {
    start,
    end,
    text: text.slice(start, end),
    before: text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    after: text.slice(end, end + CONTEXT_LENGTH),
  };
}
