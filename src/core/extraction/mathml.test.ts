import { describe, expect, it } from 'vitest';
import { parseHtmlInert, sanitizeReaderHtml } from './html-utils';
import { cleanMath, mathExtraWeight } from './mathml';

const clean = (html: string) => sanitizeReaderHtml(html);

describe('cleanMath', () => {
  it('keeps presentation markup, in the MathML namespace', () => {
    const html =
      '<math><mfrac><mi>a</mi><msup><mi>b</mi><mn>2</mn></msup></mfrac><mo stretchy="false">)</mo></math>';
    expect(clean(html)).toBe(html);
    const math = parseHtmlInert(clean(html)).querySelector('mfrac');
    expect(math?.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
  });

  it('gives the same result when it is applied again', () => {
    const once = clean(
      '<math display="block"><mtable columnalign="right left"><mtr><mtd><mi mathvariant="double-struck">R</mi></mtd><mtd><mfenced><mi>x</mi><mi>y</mi></mfenced></mtd></mtr></mtable></math>'
    );
    expect(clean(once)).toBe(once);
  });

  it('drops the TeX source and unwraps semantics', () => {
    expect(
      clean(
        '<math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x</annotation></semantics></math>'
      )
    ).toBe('<math><mrow><mi>x</mi></mrow></math>');
  });

  it('writes letter styles that browsers no longer know as characters', () => {
    expect(clean('<math><mi mathvariant="double-struck">R</mi></math>')).toContain('<mi>ℝ</mi>');
    expect(clean('<math><mi mathvariant="bold">x</mi></math>')).toContain('<mi>𝐱</mi>');
    expect(clean('<math><mstyle mathvariant="script"><mi>F</mi></mstyle></math>')).toContain('ℱ');
    expect(clean('<math><mi mathvariant="bold">θ</mi></math>')).toContain('𝛉');
    expect(clean('<math><mi mathvariant="normal">d</mi></math>')).toContain(
      '<mi mathvariant="normal">d</mi>'
    );
  });

  it('writes out fences and names of spaces', () => {
    expect(
      parseHtmlInert(
        clean(
          '<math><mfenced open="[" close="]" separators=";"><mi>a</mi><mi>b</mi></mfenced></math>'
        )
      ).textContent
    ).toBe('[a;b]');
    expect(clean('<math><mi>a</mi><mspace width="thinmathspace"></mspace></math>')).toContain(
      'width="0.167em"'
    );
  });

  it('puts the alignment of equation columns on their cells', () => {
    const html = clean(
      '<math><mtable columnalign="right left"><mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr></mtable></math>'
    );
    expect(html).toContain('<mtd columnalign="right"><mi>a</mi></mtd>');
    expect(html).toContain('<mtd columnalign="left"><mi>b</mi></mtd>');
    expect(
      clean(
        '<math><mtable><mtr><mtd class="mwe-math-columnalign-r"><mi>a</mi></mtd></mtr></mtable></math>'
      )
    ).toContain('<mtd columnalign="right">');
  });

  it('counts the lines of a displayed formula', () => {
    const weight = (html: string) => mathExtraWeight(parseHtmlInert(html).firstElementChild!);
    const rows = '<mtable><mtr></mtr><mtr></mtr><mtr></mtr></mtable>';
    expect(weight('<math><mi>x</mi></math>')).toBe(0);
    expect(weight('<math display="block"><mi>x</mi></math>')).toBeGreaterThan(0);
    expect(weight(`<math display="block">${rows}</math>`)).toBeGreaterThan(
      weight('<math display="block"><mi>x</mi></math>')
    );
  });

  describe('unsafe content', () => {
    const attacks: Record<string, string> = {
      'event handlers': '<math onclick="alert(1)"><mi onmouseover="alert(1)">x</mi></math>',
      links:
        '<math href="javascript:alert(1)"><mrow href="javascript:alert(1)" xlink:href="javascript:alert(1)"><mi>x</mi></mrow></math>',
      styles:
        '<math style="position:fixed"><mi style="background:url(//evil.test)" class="a" id="b">x</mi></math>',
      'HTML in annotation-xml':
        '<math><semantics><mi>x</mi><annotation-xml encoding="text/html"><img src=x onerror=alert(1)></annotation-xml></semantics></math>',
      'HTML in a text element': '<math><mtext><img src=x onerror=alert(1)>x</mtext></math>',
      'scripts in a text element':
        '<math><mi>x</mi><mtext><script>alert(1)</script></mtext></math>',
      'a style element that hides markup':
        '<math><mi>x</mi><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=alert(1)&gt;">',
      'nested HTML and SVG':
        '<math><mi>x</mi><mrow><svg><script>alert(1)</script></svg><iframe src="//evil.test"></iframe></mrow></math>',
      actions:
        '<math><maction actiontype="statusline#http://evil.test"><mi>x</mi><mtext>y</mtext></maction></math>',
    };
    it.each(Object.entries(attacks))('removes %s', (_, html) => {
      const result = clean(html);
      const root = parseHtmlInert(result);
      expect(root.textContent).toContain('x');
      root.querySelectorAll('*').forEach((el) => {
        expect(el.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
        for (const name of el.getAttributeNames()) {
          expect(['display', 'mathvariant']).toContain(name);
        }
      });
      expect(clean(result)).toBe(result);
    });

    it('keeps markup that a text element spells out as text', () => {
      const result = clean('<math><mtext>&lt;img src=x onerror=alert(1)&gt;</mtext></math>');
      expect(result).toBe('<math><mtext>&lt;img src=x onerror=alert(1)&gt;</mtext></math>');
    });

    it('rejects sizes that would cover the page', () => {
      const result = clean(
        '<math><mspace width="9999em"></mspace><mpadded voffset="-5000px" width="calc(1px)"><mi>x</mi></mpadded></math>'
      );
      expect(result).toBe('<math><mspace></mspace><mpadded><mi>x</mi></mpadded></math>');
    });
  });

  it('returns null for a formula without text', () => {
    const math = parseHtmlInert('<math><mspace width="1em"></mspace></math>').firstElementChild!;
    expect(cleanMath(math, document)).toBeNull();
  });
});
