import { cleanMath } from './mathml';

/**
 * Shared HTML helpers for reader content.
 *
 * Reader pages are HTML strings built from page content we don't control, so
 * everything here parses into an inert document (no resource loads, no event
 * handlers) and only lets a small, known-safe tag/attribute set through.
 */

let inertDoc: Document | null = null;

/** A detached document: images in it are not fetched and handlers never run. */
export function getInertDocument(): Document {
  if (!inertDoc) inertDoc = document.implementation.createHTMLDocument('');
  return inertDoc;
}

/** Parse an HTML fragment into a container element of the inert document. */
export function parseHtmlInert(html: string): HTMLElement {
  const container = getInertDocument().createElement('div');
  container.innerHTML = html;
  return container;
}

const BLOCK_END = /<\/(p|div|li|ul|ol|h[1-6]|blockquote|pre|figure|figcaption|tr|td|th|dt|dd)>/gi;

/** Visible text of an HTML fragment, whitespace collapsed. */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (!/[<&]/.test(html)) return html.replace(/\s+/g, ' ').trim();
  // Keep a space between blocks so "<h2>Title</h2><p>Body" reads "Title Body"
  const spaced = html.replace(BLOCK_END, '$& ').replace(/<br\s*\/?>/gi, ' ');
  return (parseHtmlInert(spaced).textContent || '').replace(/\s+/g, ' ').trim();
}

const WIDE_CHAR = /[\u1100-\u11FF\u3000-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;

/**
 * Visual width of text in "narrow character" units: CJK characters are about
 * twice as wide as Latin ones, so they count double. Used to size pages so a
 * Korean page and an English page take up a similar amount of screen.
 */
export function textWeight(text: string): number {
  let weight = 0;
  for (const char of text.replace(/\s+/g, ' ').trim()) {
    weight += WIDE_CHAR.test(char) ? 2 : 1;
  }
  return weight;
}

// Tags kept as-is (attributes filtered). Anything else is unwrapped to its children.
const ALLOWED_TAGS = new Set([
  'a',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'mark',
  'small',
  'sup',
  'sub',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'figure',
  'figcaption',
  'img',
  'div',
  'span',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'dl',
  'dt',
  'dd',
]);

// Tags dropped together with their content.
const DROPPED_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'object',
  'embed',
  'svg',
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
]);

// Classes the reader's own markup uses; page classes are never kept.
const ALLOWED_CLASSES = new Set([
  'parsely-figure',
  'parsely-section-label',
  'parsely-table',
  'parsely-embed',
]);

export function isSafeLinkHref(href: string): boolean {
  // Browsers ignore control characters and whitespace inside a URL scheme
  // ("java\tscript:", "\x01javascript:"), so strip them before checking it
  // eslint-disable-next-line no-control-regex
  const value = href.replace(/[\u0000-\u0020\u007F-\u009F]/g, '').toLowerCase();
  if (!value) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(value);
  if (!scheme) return true; // relative URL
  return ['http', 'https', 'mailto', 'tel'].includes(scheme[1]);
}

export const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i;

/**
 * How the address of a drawing made by svg-diagram.ts begins. Other SVG data addresses
 * are turned away: on a page, those are the empty boxes that lazy loaders put in place
 * of an image.
 */
export const DIAGRAM_SRC_PREFIX =
  'data:image/svg+xml;charset=utf-8,%3Csvg data-parsely-diagram=%221%22 xmlns=%22http://www.w3.org/2000/svg%22';

export function isDiagramSrc(src: string): boolean {
  return src.startsWith(DIAGRAM_SRC_PREFIX);
}

export function isSafeImageSrc(src: string): boolean {
  const value = src.trim();
  return /^https?:\/\//i.test(value) || SAFE_DATA_IMAGE.test(value) || isDiagramSrc(value);
}

/**
 * Keep only reader-safe markup: structure (paragraphs, lists, headings, quotes),
 * inline emphasis, links, images and formulas. Event handlers, styles, ids and page
 * classes are all removed.
 */
export function sanitizeReaderHtml(html: string): string {
  if (!html) return '';
  const doc = getInertDocument();
  const source = parseHtmlInert(html);
  const output = doc.createElement('div');

  const copyChildren = (from: Node, to: Node) => {
    from.childNodes.forEach((child) => {
      const cleaned = cleanNode(child);
      if (cleaned) to.appendChild(cleaned);
    });
  };

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return doc.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;

    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) return null;
    if (tag === 'math') return cleanMath(el, doc);

    if (!ALLOWED_TAGS.has(tag)) {
      const fragment = doc.createDocumentFragment();
      copyChildren(el, fragment);
      return fragment;
    }

    if (tag === 'img') {
      const src = el.getAttribute('src') || '';
      if (!isSafeImageSrc(src)) return null;
      const img = doc.createElement('img');
      img.setAttribute('src', src);
      img.setAttribute('alt', el.getAttribute('alt') || '');
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
      return img;
    }

    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      if (!isSafeLinkHref(href)) {
        const fragment = doc.createDocumentFragment();
        copyChildren(el, fragment);
        return fragment;
      }
      const a = doc.createElement('a');
      a.setAttribute('href', href);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      copyChildren(el, a);
      return a;
    }

    const clean = doc.createElement(tag);
    if (tag === 'ol') {
      const start = el.getAttribute('start');
      if (start && /^-?\d+$/.test(start)) clean.setAttribute('start', start);
    }
    if (tag === 'td' || tag === 'th') {
      for (const attr of ['colspan', 'rowspan']) {
        const value = el.getAttribute(attr);
        if (value && /^\d{1,3}$/.test(value)) clean.setAttribute(attr, value);
      }
    }
    const classes = (el.getAttribute('class') || '')
      .split(/\s+/)
      .filter((c) => ALLOWED_CLASSES.has(c));
    if (classes.length > 0) clean.setAttribute('class', classes.join(' '));
    copyChildren(el, clean);
    return clean;
  };

  copyChildren(source, output);
  return output.innerHTML;
}
