/**
 * Naver blog and cafe show a post in a frame, together with notices, other posts and
 * comments. Readability can't tell those from the post, and drops parts of posts written
 * in short lines, so the post is cut out for it here.
 */

// The post in each of Naver's editors, newest first
const POST = '.se-main-container, .se_component_wrap.sect_dsc, #postViewArea';
// Data of the editor, and stickers: each would take a page of its own
const EXTRAS = 'script, style, .se-sticker';
// Elements that only hold other blocks
const WRAPPERS = new Set(['DIV', 'SECTION', 'ARTICLE']);
const BLOCKS =
  'p, div, section, article, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, figure, hr';

/**
 * A copy of the document that holds only its post, or null if there isn't exactly one
 * (the front page of a blog can show several).
 */
export function isolateNaverPost(doc: Document): Document | null {
  if (doc.querySelectorAll(POST).length !== 1) return null;

  // Images in a copy have no loaded address, so their lazy one gets used. In the live post
  // it would be the blurred preview shown until the image scrolls into view.
  const copy = doc.cloneNode(true) as Document;
  const post = copy.querySelector(POST)!;
  post.querySelectorAll(EXTRAS).forEach((el) => el.remove());
  post.querySelectorAll('.se-module-oglink').forEach(simplifyLinkCard);

  // The editor fills empty lines with zero-width spaces
  const texts = copy.createTreeWalker(post, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (text.data.includes('\u200B')) text.data = text.data.replace(/\u200B/g, '');
  }

  // Readability keeps the element whose direct children hold the most text. With every
  // block directly in the body, that is the whole post.
  copy.body.replaceChildren(...flatten(post));
  return copy;
}

/** Whether the document has loaded past its post. Comments and widgets take much longer. */
export function isNaverPostParsed(doc: Document): boolean {
  let el = doc.querySelector(POST);
  while (el && el !== doc.body) {
    if (el.nextElementSibling) return true;
    el = el.parentElement;
  }
  return false;
}

/**
 * The one address of a Naver post shown in a frame, or null for other addresses.
 * The rest of the frame's query depends on how the reader got to the post.
 */
export function naverPostUrl(frameUrl: string): string | null {
  const url = new URL(frameUrl);
  if (url.hostname === 'blog.naver.com' && /^\/PostView\.(naver|nhn)$/i.test(url.pathname)) {
    const blogId = url.searchParams.get('blogId');
    const logNo = url.searchParams.get('logNo');
    if (blogId && logNo) return `https://blog.naver.com/${blogId}/${logNo}`;
  }
  const cafePost = /^\/ca-fe(\/cafes\/\d+\/articles\/\d+)$/.exec(url.pathname);
  // The page the cafe itself links to: it shows this frame with the menus around it
  if (url.hostname === 'cafe.naver.com' && cafePost) return `${url.origin}/f-e${cafePost[1]}`;
  return null;
}

/** Link preview (thumbnail, title, summary, host) to a plain link with its title. */
function simplifyLinkCard(card: Element): void {
  const href = card.querySelector('a[href]')?.getAttribute('href');
  const title = card.querySelector('.se-oglink-title')?.textContent?.trim();
  if (!href || !title) return;
  const link = card.ownerDocument.createElement('a');
  link.setAttribute('href', href);
  link.textContent = title;
  const line = card.ownerDocument.createElement('p');
  line.appendChild(link);
  card.replaceWith(line);
}

/** The blocks of an element without the wrappers around them, loose text as paragraphs. */
function flatten(root: Element): Element[] {
  const blocks: Element[] = [];
  let line: Element | null = null;

  for (const node of Array.from(root.childNodes)) {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : null;
    if (el && (el.matches(BLOCKS) || el.querySelector(BLOCKS))) {
      line = null;
      if (WRAPPERS.has(el.tagName)) blocks.push(...flatten(el));
      else blocks.push(el);
    } else if (el || (node.nodeType === Node.TEXT_NODE && (line || node.textContent?.trim()))) {
      if (!line) {
        line = root.ownerDocument.createElement('p');
        blocks.push(line);
      }
      line.appendChild(node);
    }
  }
  return blocks;
}
