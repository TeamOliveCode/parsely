import { DIAGRAM_SRC_PREFIX, SAFE_DATA_IMAGE } from './html-utils';

/**
 * Turns a drawing made of inline SVG into a picture.
 *
 * The reader can't take the elements over: they are styled by the page's CSS and may
 * hold scripts and links. So the drawing is rebuilt from a list of shape elements, each
 * with the style the browser computed for it, and shown through `<img>`, where an SVG
 * runs no script and loads nothing.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const MIN_WIDTH = 200;
const MIN_HEIGHT = 100;
/** Larger drawings (maps, dense plots) would slow the page down. */
const MAX_ELEMENTS = 3000;
const MAX_SRC_LENGTH = 600_000;
/** Without text, a caption or a name, fewer shapes than this are a background or a logo. */
const MIN_SHAPES = 8;

/** Share of its box that a drawing's shapes must span. */
const MIN_COVERAGE = 0.25;
/** Room around the shapes, whose boxes don't count the width of their lines. */
const MARGIN = 8;
/** Share of its box that other graphics may take, such as a slider in a corner. */
const MAX_FOREIGN_SHARE = 0.12;

const SHAPES = 'path, rect, circle, ellipse, line, polyline, polygon';
const DRAWN = `${SHAPES}, text, use, image, foreignObject`;
const NOT_CONTENT =
  'button, [role="button"], nav, [role="navigation"], header, footer, aside, .katex, mjx-container, .MathJax, .MathJax_SVG';

/** Elements that are copied. `a` and `switch` become plain groups; the rest is dropped. */
const ELEMENTS = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textPath',
  'defs',
  'marker',
  'clipPath',
  'mask',
  'linearGradient',
  'radialGradient',
  'stop',
  'pattern',
  'symbol',
  'use',
  'image',
]);
const GROUPS = new Set(['a', 'switch']);
/** Not drawn themselves, so whether they are displayed says nothing. */
const DEFINITIONS =
  'defs, marker, clipPath, mask, linearGradient, radialGradient, pattern, symbol, stop';

/** Geometry. The values are numbers, keywords and lists of them. */
const ATTRIBUTES = [
  'viewBox',
  'preserveAspectRatio',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'fx',
  'fy',
  'fr',
  'd',
  'points',
  'width',
  'height',
  'dx',
  'dy',
  'rotate',
  'textLength',
  'lengthAdjust',
  'pathLength',
  'offset',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'patternUnits',
  'patternContentUnits',
  'patternTransform',
  'clipPathUnits',
  'maskUnits',
  'maskContentUnits',
  'markerWidth',
  'markerHeight',
  'markerUnits',
  'refX',
  'refY',
  'orient',
  'startOffset',
];
const GEOMETRY_VALUE = /^[\w\s.,+\-%()]*$/;

/** Styles that pass from parent to child: written only where they change. */
const INHERITED_STYLES = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'paint-order',
  'marker-start',
  'marker-mid',
  'marker-end',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'visibility',
];
/** Styles of one element only, with the value that needs no attribute. */
const OWN_STYLES: Record<string, string> = {
  opacity: '1',
  'clip-path': 'none',
  mask: 'none',
  'stop-color': 'rgb(0, 0, 0)',
  'stop-opacity': '1',
};
const STYLE_VALUE = /^[\p{L}\p{N}\s.,+\-%()#"'_]*$/u;

export interface Diagram {
  src: string;
  alt: string;
}

/** Whether an SVG on the page is a drawing to read, and not an icon or a decoration. */
export function isDiagram(svg: Element): boolean {
  if (svg.parentElement?.closest('svg') || svg.closest(NOT_CONTENT)) return false;
  const rect = svg.getBoundingClientRect();
  if (rect.width < MIN_WIDTH || rect.height < MIN_HEIGHT) return false;
  if (svg.querySelectorAll('*').length > MAX_ELEMENTS) return false;
  if (svg.closest('figure')) return svg.querySelector(`${SHAPES}, text, use, image`) !== null;
  if (svg.getAttribute('aria-hidden') === 'true' || svg.closest('a')) return false;
  if (svg.querySelector('text, foreignObject') && (svg.textContent || '').trim()) return true;
  return drawingName(svg) !== '' || svg.querySelectorAll(SHAPES).length >= MIN_SHAPES;
}

/**
 * Whether other graphics of the page fill part of a drawing's box. It then holds only the
 * axes or connecting lines of a picture that can't be put together from here.
 */
export function isPartOfComposite(layers: Element[]): boolean {
  const svg = layers[0];
  const scope = svg.closest('figure') ?? svg.parentElement?.parentElement;
  const box = svg.getBoundingClientRect();
  let covered = 0;
  scope?.querySelectorAll('svg, canvas, img, video, iframe').forEach((other) => {
    if (layers.some((layer) => layer.contains(other)) || other.contains(svg)) return;
    const rect = other.getBoundingClientRect();
    const width = Math.min(rect.right, box.right) - Math.max(rect.left, box.left);
    const height = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top);
    if (width > 0 && height > 0) covered += width * height;
  });
  return covered > MAX_FOREIGN_SHARE * box.width * box.height;
}

/** Whether two drawings lie on top of each other, as layers of one picture. */
export function areLayers(a: Element, b: Element): boolean {
  const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
  const width = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
  const height = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
  if (width <= 0 || height <= 0) return false;
  return width * height > 0.5 * Math.min(ra.width * ra.height, rb.width * rb.height);
}

/**
 * One picture of a drawing and of any others layered over it, in page order. Null if there
 * is too little in it, or too much.
 */
export function drawDiagram(layers: Element[]): Diagram | null {
  const boxes = layers.map((layer) => layer.getBoundingClientRect());
  const drawn = drawnArea(layers);
  // Interactive figures often lay a nearly empty SVG over other elements, for an arrow or
  // a hint. On its own that is a blank picture with a stray label.
  const largest = Math.max(...boxes.map((box) => box.width * box.height));
  if (drawn.width * drawn.height < MIN_COVERAGE * largest) return null;
  const width = round(drawn.width);
  const height = round(drawn.height);

  const serializer = new XMLSerializer();
  let body = '';
  layers.forEach((layer, i) => {
    const copy = new SvgCopier(layer, `l${i}-`).copy();
    copy.setAttribute('x', String(round(boxes[i].left - drawn.left)));
    copy.setAttribute('y', String(round(boxes[i].top - drawn.top)));
    copy.setAttribute('width', String(round(boxes[i].width)));
    copy.setAttribute('height', String(round(boxes[i].height)));
    if (!copy.hasAttribute('viewBox')) {
      copy.setAttribute('viewBox', `0 0 ${round(boxes[i].width)} ${round(boxes[i].height)}`);
    }
    body += serializer.serializeToString(copy);
  });

  // Light lines drawn for a dark page would vanish on the reader's white backing
  const background = pageBackground(layers[0]);
  const backing = background
    ? `<rect width="${width}" height="${height}" fill="${background}"/>`
    : '';
  const src =
    DIAGRAM_SRC_PREFIX +
    encodeSvg(
      ` viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${backing}${body}</svg>`
    );
  if (src.length > MAX_SRC_LENGTH) return null;
  return { src, alt: layers.map(drawingName).find((name) => name) ?? '' };
}

/** The part of the layers' boxes that has something in it, with a small margin. */
function drawnArea(layers: Element[]) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const layer of layers) {
    const box = layer.getBoundingClientRect();
    layer.querySelectorAll(DRAWN).forEach((part) => {
      const rect = part.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      left = Math.min(left, Math.max(rect.left - MARGIN, box.left));
      top = Math.min(top, Math.max(rect.top - MARGIN, box.top));
      right = Math.max(right, Math.min(rect.right + MARGIN, box.right));
      bottom = Math.max(bottom, Math.min(rect.bottom + MARGIN, box.bottom));
    });
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

class SvgCopier {
  private readonly doc: Document;
  private readonly view: Window | null;

  /** `idPrefix` keeps the ids of several drawings in one picture apart. */
  constructor(
    private readonly root: Element,
    private readonly idPrefix: string
  ) {
    this.doc = document.implementation.createDocument(SVG_NS, 'svg', null);
    this.view = root.ownerDocument.defaultView;
  }

  public copy(): Element {
    return this.copyElement(this.root, null) ?? this.doc.createElementNS(SVG_NS, 'svg');
  }

  private copyElement(el: Element, parentStyle: Map<string, string> | null): Element | null {
    if (el.namespaceURI !== SVG_NS) return null;
    const computed = this.view?.getComputedStyle(el);
    const isDefinition = el.matches(DEFINITIONS);
    if (!isDefinition && computed?.display === 'none') return null;
    if (el.localName === 'foreignObject') return this.copyHtmlLabel(el);

    const tag = GROUPS.has(el.localName) ? 'g' : el.localName;
    if (!ELEMENTS.has(tag)) return null;
    const copy = this.doc.createElementNS(SVG_NS, tag);

    if (tag === 'image') {
      const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
      if (!SAFE_DATA_IMAGE.test(href)) return null;
      copy.setAttribute('href', href);
    } else {
      const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
      if (tag !== 'g' && /^#[^\s"'()<>]+$/.test(href)) {
        copy.setAttribute('href', `#${this.idPrefix}${href.slice(1)}`);
      }
    }
    if (/^[^\s"'()<>]+$/.test(el.id)) copy.setAttribute('id', this.idPrefix + el.id);
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (value !== null && GEOMETRY_VALUE.test(value)) copy.setAttribute(name, value);
    }

    const style = this.copyStyles(el, copy, computed, parentStyle);
    if (el !== this.root && !/gradient|pattern/i.test(tag)) this.copyTransform(el, copy, computed);

    el.childNodes.forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const childCopy = this.copyElement(child as Element, style);
        if (childCopy) copy.appendChild(childCopy);
      } else if (child.nodeType === Node.TEXT_NODE && /^(text|tspan|textPath)$/.test(tag)) {
        copy.appendChild(this.doc.createTextNode(printable(child.textContent || '')));
      }
    });
    return copy;
  }

  /** Write the computed styles as attributes; returns them for the children to compare with. */
  private copyStyles(
    el: Element,
    copy: Element,
    computed: CSSStyleDeclaration | undefined,
    parentStyle: Map<string, string> | null
  ): Map<string, string> {
    const style = new Map<string, string>();
    const read = (name: string) =>
      (computed?.getPropertyValue(name) || el.getAttribute(name) || '').trim();

    for (const name of INHERITED_STYLES) {
      const value = read(name) || parentStyle?.get(name) || '';
      style.set(name, value);
      if (value && value !== parentStyle?.get(name)) this.setStyle(copy, name, value);
    }
    for (const [name, initial] of Object.entries(OWN_STYLES)) {
      if (name.startsWith('stop-') && copy.localName !== 'stop') continue;
      const value = read(name);
      if (value && value !== initial) this.setStyle(copy, name, value);
    }
    return style;
  }

  private setStyle(copy: Element, name: string, value: string): void {
    if (/url\(/i.test(value)) {
      // Only something defined in this same drawing, never another address
      const id = /^url\(["']?([^"'()]*)#([^\s"'()<>]+)["']?\)/.exec(value);
      const page = this.root.ownerDocument.baseURI.replace(/#.*$/, '');
      if (!id || (id[1] !== '' && id[1] !== page)) return;
      copy.setAttribute(name, `url(#${this.idPrefix}${id[2]})`);
    } else if (STYLE_VALUE.test(value)) {
      copy.setAttribute(name, value);
    }
  }

  private copyTransform(el: Element, copy: Element, computed?: CSSStyleDeclaration): void {
    const matrix = computed?.transform ?? '';
    if (/^matrix\([-\d.e, ]+\)$/.test(matrix)) {
      // Computed values count from the origin, which only CSS can move
      let [x, y] = (computed?.transformOrigin ?? '').split(' ').map((v) => parseFloat(v) || 0);
      if (computed?.getPropertyValue('transform-box') === 'fill-box') {
        const box = (el as SVGGraphicsElement).getBBox();
        x += box.x;
        y += box.y;
      }
      copy.setAttribute(
        'transform',
        x || y ? `translate(${x} ${y}) ${matrix} translate(${-x} ${-y})` : matrix
      );
      return;
    }
    const attribute = el.getAttribute('transform');
    if (attribute && GEOMETRY_VALUE.test(attribute)) copy.setAttribute('transform', attribute);
  }

  /** Labels written in HTML (Mermaid does this): their text, centred in the same box. */
  private copyHtmlLabel(el: Element): Element | null {
    const holder = el.firstElementChild;
    const text = (holder as HTMLElement | null)?.innerText ?? holder?.textContent ?? '';
    const lines = text
      .split('\n')
      .map((line) => printable(line).trim())
      .filter((line) => line);
    if (!holder || lines.length === 0) return null;

    const number = (name: string) => parseFloat(el.getAttribute(name) || '') || 0;
    let innermost: Element = holder;
    while (innermost.firstElementChild) innermost = innermost.firstElementChild;
    const style = this.view?.getComputedStyle(innermost);
    const size = parseFloat(style?.fontSize ?? '') || 14;
    const x = number('x') + number('width') / 2;
    const middle = number('y') + number('height') / 2;

    const label = this.doc.createElementNS(SVG_NS, 'text');
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('dominant-baseline', 'central');
    label.setAttribute('stroke', 'none');
    label.setAttribute('font-size', `${size}px`);
    for (const [name, value] of [
      ['fill', style?.color],
      ['font-family', style?.fontFamily],
      ['font-weight', style?.fontWeight],
    ]) {
      if (name && value) this.setStyle(label, name, value);
    }
    lines.forEach((line, i) => {
      const span = this.doc.createElementNS(SVG_NS, 'tspan');
      span.setAttribute('x', String(round(x)));
      span.setAttribute('y', String(round(middle + (i - (lines.length - 1) / 2) * size * 1.3)));
      span.textContent = line;
      label.appendChild(span);
    });

    // The label of an arrow hides the line behind it
    let backing = '';
    for (let node: Element | null = innermost; node && node !== el && !backing;) {
      backing = opaqueColor(node) ?? '';
      node = node.parentElement;
    }
    if (!backing) return label;
    const group = this.doc.createElementNS(SVG_NS, 'g');
    const rect = this.doc.createElementNS(SVG_NS, 'rect');
    for (const name of ['x', 'y', 'width', 'height']) rect.setAttribute(name, String(number(name)));
    rect.setAttribute('fill', backing);
    rect.setAttribute('stroke', 'none');
    group.append(rect, label);
    return group;
  }
}

function drawingName(svg: Element): string {
  const title = Array.from(svg.children).find((child) => child.localName === 'title');
  return (svg.getAttribute('aria-label') || title?.textContent || '').replace(/\s+/g, ' ').trim();
}

/** Colour behind a drawing if it isn't white, as `rgb(…)`. */
function pageBackground(svg: Element): string | null {
  for (let el: Element | null = svg; el; el = el.parentElement) {
    const color = opaqueColor(el);
    if (color) return color === 'rgb(255, 255, 255)' ? null : color;
  }
  return null;
}

/** An element's own background as `rgb(…)`, or null if it lets most of what is behind through. */
function opaqueColor(el: Element): string | null {
  const color = el.ownerDocument.defaultView?.getComputedStyle(el).backgroundColor ?? '';
  const parts = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(color);
  if (!parts || (parts[4] !== undefined && parseFloat(parts[4]) < 0.5)) return null;
  return `rgb(${parts[1]}, ${parts[2]}, ${parts[3]})`;
}

/** Characters that XML has no way to write would make the whole picture unreadable. */
function printable(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function encodeSvg(svg: string): string {
  // Most of a drawing is numbers, which can stay as they are
  // A line break would be dropped from the address, and join two numbers
  return svg.replace(/\s+/g, ' ').replace(/[^\w .,:;=/()+*!~-]/gu, (char) => {
    try {
      return encodeURIComponent(char);
    } catch {
      return ''; // half of a surrogate pair
    }
  });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
