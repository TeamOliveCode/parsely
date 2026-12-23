import type { HeldContent } from './held-content';
import { ImageResolver } from './image-resolver';
import { EMBED_SELECTOR, renderEmbed } from './embed-resolver';
import { areLayers, drawDiagram, isDiagram, isPartOfComposite } from './svg-diagram';

/**
 * Carries over what only the live page knows, onto the copy the article is taken from:
 * which image was loaded, what is inside custom elements, how a drawing is styled and
 * how large a frame is.
 *
 * Works by position: until the copy is changed, both trees list the same elements in
 * the same order.
 */
export function carryOverLiveContent(
  live: Document | ShadowRoot,
  copy: Document | Element,
  held: HeldContent
): void {
  const liveElements = Array.from(live.querySelectorAll('*'));
  const copies = Array.from(copy.querySelectorAll('*'));
  const sameShape = liveElements.length === copies.length;
  const baseUrl = live.baseURI;

  const embeds: Array<[Element, Element | null]> = [];
  const drawings: Array<[Element, Element]> = [];
  const hosts: Array<[Element, Element]> = [];
  copies.forEach((el, i) => {
    const liveEl = sameShape ? liveElements[i] : null;
    if (el.matches(EMBED_SELECTOR)) embeds.push([el, liveEl]);
    if (!liveEl) return;
    if (el.localName === 'svg') drawings.push([el, liveEl]);
    if (liveEl.shadowRoot) hosts.push([el, liveEl]);
  });

  ImageResolver.resolveInClone(live, copy);
  for (const [el, liveEl] of hosts) expandShadowRoot(el, liveEl, held);
  replaceDrawings(copy, drawings, held);
  for (const [el, liveEl] of embeds) {
    if (!copy.contains(el) || isAd(el) || isTiny(liveEl)) continue;
    const html = renderEmbed(el, liveEl, baseUrl);
    if (html) replaceWithBlock(el, held.holdBlock(html));
  }
}

// ---------------------------------------------------------------------------
// Drawings

function replaceDrawings(
  copy: Document | Element,
  drawings: Array<[Element, Element]>,
  held: HeldContent
): void {
  const diagrams = drawings.filter(([, live]) => isDiagram(live));
  for (let i = 0; i < diagrams.length; i++) {
    const [el, live] = diagrams[i];
    const layers = [live];
    while (diagrams[i + 1] && areLayers(live, diagrams[i + 1][1])) {
      i++;
      layers.push(diagrams[i][1]);
      diagrams[i][0].remove();
    }
    if (!copy.contains(el) || isPartOfComposite(layers)) continue;
    const diagram = drawDiagram(layers);
    if (!diagram) continue;
    const html = ImageResolver.renderFigure(diagram.src, diagram.alt, '');
    if (html) replaceWithBlock(el, held.holdBlock(html, diagram.alt));
  }
}

// ---------------------------------------------------------------------------
// Shadow roots

const CONTROL_NAME = /(^|-)(button|btn|copy|toolbar|tooltip|menu|dropdown|icon|search|toggle)(-|$)/;
const CONTROLS =
  'button, [role="button"], [role="toolbar"], [role="tooltip"], [role="menu"], input, select, textarea, dialog, style, script, link, template';
/** What makes the inside of a custom element worth reading. */
const CONTENT = 'pre, p, table, blockquote, ul, ol, h1, h2, h3, h4, h5, h6, figure, img, math';
const MIN_SHADOW_TEXT = 40;
/** Longest text that a bar around a removed button may have, such as a language name. */
const MAX_BAR_TEXT = 24;

/**
 * Put the content of a custom element's shadow root where the element is. A plain copy
 * of the page has only the element's light DOM, which for many code examples is empty.
 */
function expandShadowRoot(copy: Element, live: Element, held: HeldContent): void {
  const root = live.shadowRoot;
  if (!root || !copy.isConnected || CONTROL_NAME.test(live.localName)) return;
  if (live.closest('nav, header, footer, aside, button')) return;

  const doc = copy.ownerDocument;
  const content = doc.createElement('div');
  root.childNodes.forEach((node) => content.appendChild(doc.importNode(node, true)));

  // While both trees still match: what the component's own CSS hides
  const inside = Array.from(content.querySelectorAll('*'));
  const hidden = Array.from(root.querySelectorAll('*'))
    .map((el, i) => (isHidden(el) ? inside[i] : null))
    .filter((el): el is Element => el !== null && el !== undefined);

  // Attached first, so that nested custom elements see where they are
  const light = Array.from(copy.childNodes);
  copy.appendChild(content);
  carryOverLiveContent(root, content, held);

  hidden.forEach((el) => {
    if (el.localName !== 'slot') el.remove();
  });
  removeControls(content);

  const ownText = (content.textContent || '').trim();
  if (!content.querySelector(CONTENT) && ownText.length < MIN_SHADOW_TEXT) {
    content.remove();
    return;
  }
  fillSlots(content, light);
  // What no slot takes isn't shown on the page either
  light.forEach((node) => {
    if (node.parentNode === copy) node.remove();
  });
}

/** Move the element's own children to where its shadow root shows them. */
function fillSlots(content: Element, light: Node[]): void {
  content.querySelectorAll('slot').forEach((slot) => {
    const name = slot.getAttribute('name') || '';
    const assigned = light.filter((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        return ((node as Element).getAttribute('slot') || '') === name;
      }
      return name === '' && node.nodeType === Node.TEXT_NODE;
    });
    const isFilled = assigned.some(
      (node) => node.nodeType === Node.ELEMENT_NODE || (node.textContent || '').trim()
    );
    slot.replaceWith(...(isFilled ? assigned : Array.from(slot.childNodes)));
  });
}

function removeControls(content: Element): void {
  const controls = Array.from(content.querySelectorAll('*')).filter(
    (el) => el.matches(CONTROLS) || (el.localName.includes('-') && CONTROL_NAME.test(el.localName))
  );
  for (const control of controls) {
    let bar: Element | null = control.parentElement;
    control.remove();
    if (/^(style|script|link|template)$/.test(control.localName)) continue;
    // A bar with only a language name left next to its buttons goes with them
    while (
      bar &&
      bar !== content &&
      /^(div|header|span|menu)$/.test(bar.localName) &&
      !bar.querySelector(`${CONTENT}, code, slot`) &&
      (bar.textContent || '').trim().length <= MAX_BAR_TEXT
    ) {
      const parent: Element | null = bar.parentElement;
      bar.remove();
      bar = parent;
    }
  }
}

function isHidden(el: Element): boolean {
  // Code is one <span> per word, and those are never hidden on their own
  if (el.localName === 'span' || typeof el.checkVisibility !== 'function') return false;
  return !/^(style|script|link|template|slot)$/.test(el.localName) && !el.checkVisibility();
}

// ---------------------------------------------------------------------------
// Placing the stand-ins

const AD_NAME = /(^|[\s_-])(ads?|advert\w*|sponsor\w*|promo\w*)([\s_-]|$)/i;
const CLUTTER_NAME = /sidebar|footer|related|recommend|widget|comment|popup|modal/i;
const WRAPPERS = /^(div|span|p|figure|center|pre|a)$/;
const MEDIA = 'img, svg, video, audio, iframe, canvas, pre, table, math';

function nameOf(el: Element): string {
  return `${el.getAttribute('class') || ''} ${el.id}`;
}

function isAd(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (/^(body|main|article)$/.test(node.localName)) return false;
    if (AD_NAME.test(nameOf(node))) return true;
  }
  return false;
}

/** Players without a visible size are there for sound effects or tracking. */
function isTiny(live: Element | null): boolean {
  if (!live || live.localName === 'audio') return false;
  const { width, height } = live.getBoundingClientRect();
  if (width === 0 && height === 0) {
    return ['width', 'height'].some((side) => /^[01](px)?$/.test(live.getAttribute(side) || ''));
  }
  return width < 120 || height < 60;
}

/**
 * Put a token in place of an element, and of the wrappers that hold nothing else. Those
 * often have names ("media", "embed-widget") for which Readability drops them.
 */
function replaceWithBlock(el: Element, token: string): void {
  let target = el;
  for (let parent = target.parentElement; parent; parent = target.parentElement) {
    if (!WRAPPERS.test(parent.localName) && !parent.localName.includes('-')) break;
    if (CLUTTER_NAME.test(nameOf(parent)) || !isOnlyContent(target)) break;
    target = parent;
  }
  const doc = el.ownerDocument;
  const span = doc.createElement('span');
  span.textContent = token;
  const paragraph = doc.createElement('p');
  paragraph.appendChild(span);
  target.replaceWith(paragraph);
}

function isOnlyContent(el: Element): boolean {
  return Array.from(el.parentElement?.childNodes ?? []).every((node) => {
    if (node === el) return true;
    if (node.nodeType === Node.TEXT_NODE) return !(node.textContent || '').trim();
    if (node.nodeType !== Node.ELEMENT_NODE) return true;
    const sibling = node as Element;
    if (/^(style|script|noscript|template|link)$/.test(sibling.localName)) return true;
    return (
      !(sibling.textContent || '').trim() &&
      !sibling.matches(MEDIA) &&
      !sibling.querySelector(MEDIA)
    );
  });
}
