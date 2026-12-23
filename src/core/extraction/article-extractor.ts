import { Readability } from '@mozilla/readability';
import type { ExtractedArticle } from '../../types';
import { resolveFormulas } from './formula-resolver';
import { HeldContent } from './held-content';
import { carryOverLiveContent } from './live-content';

export class ArticleExtractor {
  // Marker to preserve h1 tags through Readability processing
  private static readonly H1_MARKER_START = '\uE010H1START\uE010';
  private static readonly H1_MARKER_END = '\uE010H1END\uE010';

  public static extract(doc: Document): ExtractedArticle | null {
    // Clone the document to avoid side-effects on the original page
    const docClone = doc.cloneNode(true) as Document;

    // What the copy alone doesn't have: loaded image URLs, shadow roots, drawings and
    // embeds. Runs first, while both documents list their elements in the same order.
    const held = new HeldContent();
    carryOverLiveContent(doc, docClone, held);
    this.holdFormulas(docClone, held);

    this.keepIntroductions(docClone);

    // Preserve h1 tags by converting them to marked divs before Readability
    this.preserveH1Tags(docClone);

    const reader = new Readability(docClone);
    const article = reader.parse();

    if (!article || !article.textContent || article.textContent.trim().length === 0) {
      return null;
    }

    // Restore h1 tags from markers
    const content = held.restoreHtml(this.restoreH1Tags(article.content || ''));

    const plain = (text: string | null | undefined) =>
      held.restoreText((text || '').replace(/\uE010H1(START|END)\uE010/g, ''));

    return {
      title: plain(article.title),
      content,
      textContent: plain(article.textContent),
      byline: plain(article.byline) || null,
      excerpt: plain(article.excerpt) || null,
      siteName: article.siteName || null,
    };
  }

  /** Take the formulas out, so that Readability neither drops nor counts their markup. */
  private static holdFormulas(doc: Document, held: HeldContent): void {
    resolveFormulas(doc);
    doc.querySelectorAll('math').forEach((math) => {
      const span = doc.createElement('span');
      span.textContent = held.hold(math.outerHTML, (math.textContent || '').trim());
      math.replaceWith(span);
    });
  }

  /**
   * Readability drops whatever is named "header". Some sites (MDN) keep the introduction
   * in such a block, so one that holds a real paragraph of the article loses the name.
   */
  private static keepIntroductions(doc: Document): void {
    const headers = doc.querySelectorAll(
      ':is(main, article) :is([class*="header" i], [id*="header" i])'
    );
    headers.forEach((el) => {
      const hasParagraph = Array.from(el.querySelectorAll('p')).some(
        (p) => (p.textContent || '').trim().length >= 100 && !p.closest('nav, aside, footer')
      );
      if (!hasParagraph) return;
      for (const name of ['class', 'id']) {
        const value = el.getAttribute(name);
        if (value) el.setAttribute(name, value.replace(/header/gi, ''));
      }
      // Judged on its own it is too short to be kept: make it the start of the text it opens
      const paragraphText = (block: Element) =>
        Array.from(block.querySelectorAll('p')).reduce((n, p) => n + p.textContent!.length, 0);
      const siblings = Array.from(el.parentElement?.children || []);
      const body = siblings
        .slice(siblings.indexOf(el) + 1)
        .filter((block) => /^(DIV|SECTION|ARTICLE)$/.test(block.tagName))
        .sort((a, b) => paragraphText(b) - paragraphText(a))[0];
      if (body && paragraphText(body) > paragraphText(el)) {
        body.prepend(el);
      }
    });
  }

  /**
   * Convert h1 tags to divs with markers before Readability processes them.
   * This prevents Readability from removing or demoting h1 tags.
   */
  private static preserveH1Tags(doc: Document): void {
    const h1Elements = doc.querySelectorAll('h1');
    h1Elements.forEach((h1) => {
      // Create a div with special markers
      const div = doc.createElement('div');
      div.innerHTML = `${this.H1_MARKER_START}${h1.innerHTML}${this.H1_MARKER_END}`;
      h1.parentNode?.replaceChild(div, h1);
    });
  }

  /**
   * Restore h1 tags from markers after Readability processing.
   */
  private static restoreH1Tags(html: string): string {
    // Convert markers back to h1 tags
    let restored = html;

    // Pattern: MARKER_START...content...MARKER_END -> <h1>content</h1>
    const pattern = new RegExp(
      `${this.escapeRegex(this.H1_MARKER_START)}([\\s\\S]*?)${this.escapeRegex(this.H1_MARKER_END)}`,
      'g'
    );

    restored = restored.replace(pattern, '<h1>$1</h1>');

    return restored;
  }

  /**
   * Escape special regex characters in a string.
   */
  private static escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
