import { resolveFormulas } from './formula-resolver';
import { FormulaTokens } from './formula-tokens';
import { getInertDocument, parseHtmlInert, sanitizeReaderHtml, textWeight } from './html-utils';
import { ImageResolver } from './image-resolver';
import { mathExtraWeight } from './mathml';

/**
 * Splits article HTML into "book pages": a heading together with the
 * paragraphs or list under it, packed so each page fits one screen.
 *
 * Unlike Serializer (one paragraph / list item per page, plain text), pages keep
 * their structure: nested lists stay nested, emphasis stays, and images get a
 * page of their own.
 *
 * Page size is measured in "weight": roughly the width the text takes, where a
 * CJK character counts double a Latin one. MAX_WEIGHT is about 13 lines at the
 * default font size.
 */
export class SectionGrouper {
  static readonly MAX_WEIGHT = 800;
  // Extra weight for each block: margins and the partly filled last line
  private static readonly BLOCK_OVERHEAD = 30;
  // Content this short right before an image is shown with the image
  private static readonly LEAD_IN_WEIGHT = 90;

  private static readonly HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  private static readonly TEXT_BLOCK_TAGS = new Set([
    'P',
    'BLOCKQUOTE',
    'PRE',
    'TABLE',
    'DL',
    'ADDRESS',
  ]);
  private static readonly SKIPPED_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'IFRAME',
    'SVG',
    'BUTTON',
    'FORM',
  ]);
  private static readonly BLOCK_SELECTOR =
    'p, div, section, article, main, header, footer, aside, nav, ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, picture, table, hr, dl, img';

  public static group(html: string, maxWeight: number = this.MAX_WEIGHT): string[] {
    if (!html || !html.trim()) return [];

    const root = parseHtmlInert(html);
    resolveFormulas(root);
    const blocks: Block[] = [];
    this.collectBlocks(root, blocks);

    const sections = this.buildSections(blocks, maxWeight);
    const pages: string[] = [];
    for (const section of sections) {
      pages.push(...this.packSection(section, maxWeight));
    }
    return pages.filter((page) => page.trim().length > 0);
  }

  /** Visual width of text: CJK characters count double. */
  public static weightOf(text: string): number {
    return textWeight(text);
  }

  // ---------------------------------------------------------------------------
  // 1. Flatten the article DOM into a sequence of blocks

  private static collectBlocks(node: Element, out: Block[]): void {
    let inline: Node[] = [];
    const flushInline = () => {
      if (inline.length === 0) return;
      const p = getInertDocument().createElement('p');
      inline.forEach((n) => p.appendChild(n.cloneNode(true)));
      inline = [];
      this.pushTextBlock(p, out);
    };

    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        if ((child.textContent || '').trim() || inline.length > 0) inline.push(child);
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;

      const el = child as Element;
      const tag = el.tagName.toUpperCase();
      if (this.SKIPPED_TAGS.has(tag)) return;

      if (this.isInline(el)) {
        inline.push(el);
        return;
      }
      flushInline();

      if (this.HEADING_TAGS.has(tag)) {
        if ((el.textContent || '').trim()) out.push({ kind: 'heading', el });
      } else if (tag === 'HR') {
        out.push({ kind: 'break' });
      } else if (tag === 'IMG') {
        this.pushImage(el, null, out);
      } else if (el.classList.contains('parsely-embed')) {
        this.pushEmbed(el, out);
      } else if (tag === 'FIGURE' || tag === 'PICTURE') {
        if (el.querySelector('img')) {
          const isOwn = (part: Element) => !part.closest('.parsely-embed');
          const images = Array.from(el.querySelectorAll('img')).filter(isOwn);
          const caption = Array.from(el.querySelectorAll('figcaption')).find(isOwn) ?? null;
          images.forEach((img) => this.pushImage(img, caption, out));
          // Videos in the same figure come after its images
          el.querySelectorAll('.parsely-embed').forEach((embed) => this.pushEmbed(embed, out));
          if (images.length === 0 && caption) this.pushTextBlock(caption, out);
        } else {
          this.collectBlocks(el, out);
        }
      } else if (tag === 'UL' || tag === 'OL') {
        if (el.querySelector(':scope > li')) out.push({ kind: 'list', el });
      } else if (this.TEXT_BLOCK_TAGS.has(tag)) {
        this.pushTextBlock(el, out);
      } else if (el.querySelector(this.BLOCK_SELECTOR)) {
        // Wrapper (div, section, ...): look inside
        this.collectBlocks(el, out);
      } else {
        this.pushTextBlock(el, out);
      }
    });
    flushInline();
  }

  private static isInline(el: Element): boolean {
    if (el.matches(this.BLOCK_SELECTOR)) return false;
    return !el.querySelector(this.BLOCK_SELECTOR);
  }

  /** Text block; images inside it are moved out to pages of their own. */
  private static pushTextBlock(el: Element, out: Block[]): void {
    const images = Array.from(el.querySelectorAll('img'));
    let textEl = el;
    if (images.length > 0) {
      textEl = el.cloneNode(true) as Element;
      textEl.querySelectorAll('img').forEach((img) => img.remove());
    }
    if ((textEl.textContent || '').trim()) out.push({ kind: 'text', el: textEl });
    images.forEach((img) => this.pushImage(img, null, out));
  }

  private static pushImage(img: Element, caption: Element | null, out: Block[]): void {
    const src = ImageResolver.pickFromAttributes(img);
    if (!src || ImageResolver.isDecorative(img)) return;
    const html = ImageResolver.renderFigure(
      src,
      img.getAttribute('alt') || '',
      caption?.textContent || '',
      ImageResolver.captionHtml(caption)
    );
    if (html) out.push({ kind: 'image', html });
  }

  /** Stand-in for a video or demo: a page of its own with a picture, else a line of text. */
  private static pushEmbed(el: Element, out: Block[]): void {
    if (el.querySelector('img'))
      out.push({ kind: 'image', html: sanitizeReaderHtml(el.outerHTML) });
    else out.push({ kind: 'text', el });
  }

  // ---------------------------------------------------------------------------
  // 2. Group blocks under their headings, as units that can't be split further

  private static buildSections(blocks: Block[], maxWeight: number): Section[] {
    const sections: Section[] = [];
    let current: Section = { headings: [], label: '', units: [] };
    const startNew = () => {
      if (current.units.length > 0 || current.headings.length > 0) sections.push(current);
      current = { headings: [], label: '', units: [] };
    };

    for (const block of blocks) {
      if (block.kind === 'heading') {
        // Consecutive headings (title + subtitle) stay together
        if (current.units.length > 0) startNew();
        current.headings.push(sanitizeReaderHtml(block.el.outerHTML));
        current.label = (block.el.textContent || '').replace(/\s+/g, ' ').trim();
      } else if (block.kind === 'break') {
        if (current.units.length > 0) startNew();
      } else {
        current.units.push(...this.toUnits(block, maxWeight));
      }
    }
    startNew();
    return sections;
  }

  private static toUnits(block: Block, maxWeight: number): Unit[] {
    if (block.kind === 'image') {
      return [{ kind: 'image', html: block.html, weight: 0 }];
    }
    if (block.kind === 'list') {
      const listWeight = this.weightOfElement(block.el);
      const items = Array.from(block.el.querySelectorAll(':scope > li'));
      if (listWeight + this.BLOCK_OVERHEAD * items.length <= maxWeight || items.length === 1) {
        return [this.contentUnit(block.el)];
      }
      // Too long for one page: split between top-level items, each keeping its sub-items
      const listKey = `list-${listCounter++}`;
      const tag = block.el.tagName.toLowerCase();
      const start = parseInt(block.el.getAttribute('start') || '1', 10) || 1;
      return items.map((li, i) => ({
        ...this.contentUnit(li),
        list: { key: listKey, tag, start: start + i },
      }));
    }
    if (block.kind === 'text') {
      return this.splitLongBlock(block.el, maxWeight).map((el) => this.contentUnit(el));
    }
    return [];
  }

  private static contentUnit(el: Element): Unit {
    // Tables scroll sideways inside their own box instead of widening the page
    const html =
      el.tagName === 'TABLE'
        ? `<div class="parsely-table">${sanitizeReaderHtml(el.outerHTML)}</div>`
        : sanitizeReaderHtml(el.outerHTML);
    return {
      kind: 'content',
      html,
      weight: this.weightOfElement(el) + this.BLOCK_OVERHEAD,
    };
  }

  private static weightOfElement(el: Element): number {
    let weight = this.weightOf(el.textContent || '');
    el.querySelectorAll('math').forEach((math) => (weight += mathExtraWeight(math)));
    return weight;
  }

  /** Split an over-long paragraph between sentences, keeping inline markup. */
  private static splitLongBlock(el: Element, maxWeight: number): Element[] {
    if (this.weightOfElement(el) <= maxWeight) return [el];
    if (!el.querySelector('math')) {
      return this.splitBetweenSentences(el, maxWeight, (text) => this.weightOf(text));
    }

    // Formulas are swapped for tokens, so that no cut goes through one
    const formulas = new FormulaTokens();
    const copy = el.cloneNode(true) as Element;
    formulas.replaceIn(copy, (math) => math.outerHTML);
    const parts = this.splitBetweenSentences(copy, maxWeight, (text) => formulas.weigh(text));
    parts.forEach((part) => (part.innerHTML = formulas.restore(part.innerHTML)));
    return parts;
  }

  private static splitBetweenSentences(
    el: Element,
    maxWeight: number,
    weigh: (text: string) => number
  ): Element[] {
    const text = el.textContent || '';

    const cuts: number[] = [];
    const boundary = /[.!?。！？…]+["'”’)\]]*\s+/g;
    let segmentStart = 0;
    let lastBoundary = -1;
    let match: RegExpExecArray | null;
    while ((match = boundary.exec(text)) !== null) {
      const end = match.index + match[0].length;
      if (lastBoundary > segmentStart && weigh(text.slice(segmentStart, end)) > maxWeight) {
        cuts.push(lastBoundary);
        segmentStart = lastBoundary;
      }
      lastBoundary = end;
    }
    if (
      lastBoundary > segmentStart &&
      lastBoundary < text.length &&
      weigh(text.slice(segmentStart)) > maxWeight
    ) {
      cuts.push(lastBoundary);
    }
    if (cuts.length === 0) return [el];

    const offsets = [0, ...cuts, text.length];
    const parts: Element[] = [];
    for (let i = 0; i < offsets.length - 1; i++) {
      const part = this.sliceElement(el, offsets[i], offsets[i + 1]);
      if (part && (part.textContent || '').trim()) parts.push(part);
    }
    return parts.length > 0 ? parts : [el];
  }

  /** Copy of `el` holding only the text between two character offsets. */
  private static sliceElement(el: Element, start: number, end: number): Element | null {
    const doc = el.ownerDocument;
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    let offset = 0;
    let startSet = false;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const length = (node.textContent || '').length;
      if (!startSet && offset + length > start) {
        range.setStart(node, start - offset);
        startSet = true;
      }
      if (startSet && offset + length >= end) {
        range.setEnd(node, end - offset);
        const part = el.cloneNode(false) as Element;
        part.appendChild(range.cloneContents());
        return part;
      }
      offset += length;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 3. Pack each section's units into pages

  private static packSection(section: Section, maxWeight: number): string[] {
    const headingHtml = section.headings.join('');
    const headingWeight =
      section.headings.length > 0
        ? this.weightOf(section.headings.map((h) => parseHtmlInert(h).textContent).join(' ')) *
            1.3 +
          this.BLOCK_OVERHEAD
        : 0;
    const labelHtml = section.label ? this.renderLabel(section.label) : '';
    const labelWeight = section.label ? this.BLOCK_OVERHEAD : 0;

    // Balance pages: aim for equal sizes instead of a full page plus a short tail
    const contentWeight = section.units
      .filter((u) => u.kind === 'content')
      .reduce((sum, u) => sum + u.weight, headingWeight);
    const pageCount = Math.max(1, Math.ceil(contentWeight / maxWeight));
    const target = contentWeight / pageCount;

    const pages: string[] = [];
    let isFirstPage = true;
    let page: PageDraft = { prefix: headingHtml, weight: headingWeight, units: [] };

    const flush = () => {
      if (page.units.length > 0) pages.push(page.prefix + this.renderUnits(page.units));
      isFirstPage = isFirstPage && page.units.length === 0;
      page = isFirstPage
        ? { prefix: headingHtml, weight: headingWeight, units: [] }
        : { prefix: labelHtml, weight: labelWeight, units: [] };
    };

    for (const unit of section.units) {
      if (unit.kind === 'image') {
        // An image gets its own page (the heading may sit above it). A short lead-in
        // right before it ("Figure: JVM metrics") moves onto the image's page.
        const last = page.units[page.units.length - 1];
        const leadIn = last && last.kind === 'content' && last.weight <= this.LEAD_IN_WEIGHT;
        if (leadIn) page.units.pop();
        if (page.units.length > 0) flush();
        if (leadIn) page.units.push(last);
        page.units.push(unit);
        flush();
        continue;
      }
      if (page.units.length > 0) {
        const next = page.weight + unit.weight;
        if (next > maxWeight || page.weight + unit.weight / 2 > target) flush();
      }
      page.units.push(unit);
      page.weight += unit.weight;
    }
    flush();

    // A heading with nothing under it still gets shown
    if (pages.length === 0 && headingHtml) pages.push(headingHtml);
    return pages;
  }

  /** Units to HTML; items split from the same list are joined back into one list. */
  private static renderUnits(units: Unit[]): string {
    let html = '';
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit.list) {
        html += unit.html;
        continue;
      }
      const { key, tag, start } = unit.list;
      let items = unit.html;
      while (i + 1 < units.length && units[i + 1].list?.key === key) {
        i++;
        items += units[i].html;
      }
      const startAttr = tag === 'ol' && start !== 1 ? ` start="${start}"` : '';
      html += `<${tag}${startAttr}>${items}</${tag}>`;
    }
    return html;
  }

  private static renderLabel(text: string): string {
    const p = getInertDocument().createElement('p');
    p.className = 'parsely-section-label';
    p.textContent = text;
    return p.outerHTML;
  }
}

let listCounter = 0;

type Block =
  | { kind: 'heading'; el: Element }
  | { kind: 'break' }
  | { kind: 'text'; el: Element }
  | { kind: 'list'; el: Element }
  | { kind: 'image'; html: string };

interface Unit {
  kind: 'content' | 'image';
  html: string;
  weight: number;
  // Set when the unit is one item of a list that was split across pages
  list?: { key: string; tag: string; start: number };
}

interface Section {
  headings: string[];
  // Plain text of the last heading, repeated small on continuation pages
  label: string;
  units: Unit[];
}

interface PageDraft {
  prefix: string;
  weight: number;
  units: Unit[];
}
