import { describe, expect, it } from 'vitest';
import { resolveFormulas } from './formula-resolver';
import { parseHtmlInert } from './html-utils';

function resolve(html: string): string {
  const root = parseHtmlInert(html);
  resolveFormulas(root);
  return root.innerHTML;
}

const MATH =
  '<math><semantics><mrow><mi>x</mi></mrow><annotation>\\x</annotation></semantics></math>';
const CLEAN = '<math><mrow><mi>x</mi></mrow></math>';
const CLEAN_BLOCK = '<math display="block"><mrow><mi>x</mi></mrow></math>';

describe('resolveFormulas', () => {
  it('Wikipedia: shows the hidden MathML instead of the picture', () => {
    expect(
      resolve(
        `<p>Let <span class="mwe-math-element"><span class="mwe-math-mathml-inline" style="display: none;">${MATH}</span><img src="https://wikimedia.org/x.svg" class="mwe-math-fallback-image-inline" alt="{\\displaystyle x}"></span> be.</p>`
      )
    ).toBe(`<p>Let ${CLEAN} be.</p>`);
  });

  it('Wikipedia: keeps MathML that is shown directly', () => {
    expect(
      resolve(
        `<p>so <math class="mwe-math-element mwe-math-element-block"><mi>x</mi></math> holds</p>`
      )
    ).toBe('<p>so <math display="block"><mi>x</mi></math> holds</p>');
  });

  it('KaTeX: drops the positioned copy', () => {
    const katex = `<span class="katex"><span class="katex-mathml">${MATH}</span><span class="katex-html" aria-hidden="true"><span class="mord">x</span></span></span>`;
    expect(resolve(`<p>Let ${katex} be.</p>`)).toBe(`<p>Let ${CLEAN} be.</p>`);
    expect(resolve(`<p>so <span class="katex-display">${katex}</span> holds</p>`)).toBe(
      `<p>so ${CLEAN_BLOCK} holds</p>`
    );
  });

  it('MathJax 3: uses the assistive MathML', () => {
    const container = (attrs: string) =>
      `<mjx-container class="MathJax" jax="CHTML"${attrs}><mjx-math><mjx-mi><mjx-c></mjx-c></mjx-mi></mjx-math><mjx-assistive-mml>${MATH}</mjx-assistive-mml></mjx-container>`;
    expect(resolve(`<p>Let ${container('')} be.</p>`)).toBe(`<p>Let ${CLEAN} be.</p>`);
    expect(resolve(`<p>so ${container(' display="true"')} holds</p>`)).toBe(
      `<p>so ${CLEAN_BLOCK} holds</p>`
    );
  });

  it('MathJax 2: uses the assistive MathML or the source in the attribute', () => {
    const source = '&lt;math&gt;&lt;mrow&gt;&lt;mi&gt;x&lt;/mi&gt;&lt;/mrow&gt;&lt;/math&gt;';
    const script = '<script type="math/tex" id="MathJax-Element-1">x</script>';
    const frame = `<span class="MathJax_Preview">x</span><span class="MathJax" id="MathJax-Element-1-Frame" data-mathml="${source}"><nobr><span class="math"><span class="mi">x</span></span></nobr></span>${script}`;
    expect(resolve(`<p>Let ${frame} be.</p>`)).toBe(`<p>Let ${CLEAN}${script} be.</p>`);
    expect(
      resolve(
        `<p>so</p><div class="MathJax_Display"><span class="MathJax"><nobr>x</nobr><span class="MJX_Assistive_MathML">${MATH}</span></span></div>`
      )
    ).toBe(`<p>so</p>${CLEAN_BLOCK}`);
  });

  it('shows the TeX source when there is no MathML', () => {
    expect(
      resolve(
        '<p>Let <span class="MathJax"><nobr>garbled</nobr></span><script type="math/tex">\\frac{a}{b}</script> be.</p>'
      )
    ).toContain('<code>\\frac{a}{b}</code>');
  });

  it('displays a formula that is alone in its paragraph, but not in a table cell', () => {
    expect(resolve(`<dl><dd><span>${MATH}</span></dd></dl>`)).toContain('display="block"');
    expect(resolve(`<table><tr><td>${MATH}</td></tr></table>`)).not.toContain('display');
    expect(resolve(`<p>${MATH}, so</p>`)).not.toContain('display');
  });

  it('does not run anything from the source in an attribute', () => {
    const html = resolve(
      '<p>a <span class="MathJax" data-mathml="&lt;math&gt;&lt;mi&gt;x&lt;/mi&gt;&lt;mtext&gt;&lt;img src=x onerror=alert(1)&gt;&lt;/mtext&gt;&lt;/math&gt;"></span></p>'
    );
    expect(html).toBe('<p>a <math><mi>x</mi><mtext></mtext></math></p>');
  });
});
