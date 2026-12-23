import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArticleExtractor } from './article-extractor';
import { parseHtmlInert } from './html-utils';
import { SectionGrouper } from './section-grouper';
import { Serializer } from './serializer';

const TEXT =
  '<p>This paragraph is long enough, with a few commas, for the extraction to take it as the text of an article and not as a label.</p>';

function setPage(html: string): void {
  document.title = 'Test';
  document.body.innerHTML = `<article>${TEXT.repeat(4)}${html}${TEXT.repeat(2)}</article>`;
}

function extract(): { html: string; root: HTMLElement; text: string } {
  const article = ArticleExtractor.extract(document)!;
  const root = parseHtmlInert(article.content);
  return { html: article.content, root, text: article.textContent };
}

function defineShadow(selector: string, html: string): void {
  document.querySelectorAll(selector).forEach((host) => {
    host.attachShadow({ mode: 'open' }).innerHTML = html;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('content of shadow roots', () => {
  const CODE = `<style>pre { color: red }</style><div class="example-header"><span class="language-name">js</span><button>Copy</button></div><pre><code><span>const</span> a = 1;\n<span>run</span>(a);</code></pre>`;

  it('takes over code, without its toolbar', () => {
    setPage('<my-code></my-code>');
    defineShadow('my-code', CODE);
    const { root } = extract();
    expect(root.querySelector('pre')?.textContent).toBe('const a = 1;\nrun(a);');
    expect(root.textContent).not.toMatch(/Copy|js|color/);
  });

  it('reaches code in nested custom elements', () => {
    setPage('<my-tabs></my-tabs>');
    defineShadow('my-tabs', '<p>Example of the call below:</p><my-code></my-code>');
    const inner = document.querySelector('my-tabs')!.shadowRoot!.querySelector('my-code')!;
    inner.attachShadow({ mode: 'open' }).innerHTML = CODE;
    expect(extract().root.querySelector('pre')?.textContent).toContain('const a = 1;');
  });

  it('shows slotted content once, in its place', () => {
    setPage('<my-note><p>Slotted words of the page.</p><b slot="title">Named title</b></my-note>');
    defineShadow(
      'my-note',
      '<h3><slot name="title"></slot></h3><p>Own words of the note.</p><slot></slot>'
    );
    const text = (extract().root.textContent || '').replace(/\s+/g, ' ');
    expect(text.match(/Slotted words/g)).toHaveLength(1);
    expect(text.indexOf('Named title')).toBeLessThan(text.indexOf('Own words'));
    expect(text.indexOf('Own words')).toBeLessThan(text.indexOf('Slotted words'));
  });

  it('keeps the light DOM of elements that only wrap it', () => {
    setPage('<my-box><p>Words inside of a plain wrapper element.</p></my-box>');
    defineShadow('my-box', '<style>p { margin: 0 }</style><div><slot></slot></div>');
    expect(extract().root.textContent).toContain('Words inside of a plain wrapper');
  });

  it('does not change the page', () => {
    setPage('<my-code></my-code>');
    defineShadow('my-code', CODE);
    const before = document.body.innerHTML;
    extract();
    expect(document.body.innerHTML).toBe(before);
    expect(document.querySelector('my-code')!.shadowRoot!.innerHTML).toBe(CODE);
  });
});

describe('formulas', () => {
  const MATH = '<math><mi>f</mi><mo>(</mo><mi>x</mi><mo>)</mo></math>';

  it('survive the extraction inside their sentence', () => {
    setPage(
      `<p>The value of <span class="katex"><span class="katex-mathml" style="display:none">${MATH}</span><span class="katex-html">f(x)</span></span> is known.</p>`
    );
    const { html, text } = extract();
    expect(html).toContain(`The value of ${MATH} is known.`);
    expect(text).toContain('The value of f(x) is known.');
    expect(html + text).not.toMatch(/[\uE000-\uE0FF]/);
  });

  it('keep a place in headings', () => {
    setPage(`<h2>About ${MATH}</h2>${TEXT}`);
    expect(extract().html).toContain(`About ${MATH}</h2>`);
  });
});

describe('embeds', () => {
  const VIDEO = '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';

  it('stand in for frames, whatever their wrapper is called', () => {
    setPage(`<div class="media-embed widget"><div class="responsive">${VIDEO}</div></div>`);
    const { html, root } = extract();
    expect(root.querySelectorAll('.parsely-embed')).toHaveLength(1);
    for (const pages of [Serializer.serialize(html), SectionGrouper.group(html)]) {
      expect(pages.filter((page) => page.includes('i.ytimg.com'))).toHaveLength(1);
    }
  });

  it('keep the caption of their figure', () => {
    setPage(`<figure>${VIDEO}<figcaption>Talk from 2019</figcaption></figure>`);
    const { html } = extract();
    for (const pages of [Serializer.serialize(html), SectionGrouper.group(html)]) {
      expect(pages.join('')).toContain('Talk from 2019');
      expect(pages.join('').match(/Watch on YouTube/g)).toHaveLength(1);
    }
  });

  it('never show ads', () => {
    setPage(
      '<iframe src="https://googleads.g.doubleclick.net/pagead/ads"></iframe>' +
        '<div class="ad-slot"><video src="https://cdn.example.com/spot.mp4"></video></div>'
    );
    expect(extract().html).not.toMatch(/parsely-embed|spot|doubleclick/);
  });
});

it('shows a drawing as an image on a page of its own', () => {
  setPage(
    '<div class="chart"><svg viewBox="0 0 400 200"><rect width="400" height="200" fill="teal"/><text x="10" y="20">Sales by year</text></svg></div>'
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const inSvg = this.closest('svg') !== null;
    return {
      left: 0,
      top: 0,
      right: 400,
      bottom: 200,
      width: inSvg ? 400 : 0,
      height: 200,
    } as DOMRect;
  });
  const { html } = extract();
  for (const pages of [Serializer.serialize(html), SectionGrouper.group(html)]) {
    expect(pages.filter((page) => page.includes('data-parsely-diagram'))).toHaveLength(1);
    expect(pages.join('')).not.toContain('>Sales by year');
  }
});
