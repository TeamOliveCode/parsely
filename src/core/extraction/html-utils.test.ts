import { describe, it, expect } from 'vitest';
import { htmlToPlainText, sanitizeReaderHtml } from './html-utils';

describe('sanitizeReaderHtml', () => {
  it('keeps structure, emphasis, links and images', () => {
    const html =
      '<h2>T</h2><ul><li><strong>a</strong><ul><li>b</li></ul></li></ul><ol start="3"><li>c</li></ol>' +
      '<p><em>e</em> <a href="https://x.com">x</a></p><figure class="parsely-figure"><img src="https://x.com/i.png" alt="i"><figcaption>cap</figcaption></figure>';
    const out = sanitizeReaderHtml(html);
    expect(out).toContain('<h2>T</h2>');
    expect(out).toContain('<ul><li><strong>a</strong><ul><li>b</li></ul></li></ul>');
    expect(out).toContain('<ol start="3">');
    expect(out).toContain(
      '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>'
    );
    expect(out).toContain('<figure class="parsely-figure"><img src="https://x.com/i.png" alt="i"');
    expect(out).toContain('<figcaption>cap</figcaption>');
  });

  it('removes scripts, handlers, styles, ids and page classes', () => {
    const out = sanitizeReaderHtml(
      '<p id="a" class="lead" style="color:red" onclick="x()">hi<script>bad()</script><style>p{}</style></p><img src="https://x.com/a.png" onerror="x()">'
    );
    expect(out).toBe(
      '<p>hi</p><img src="https://x.com/a.png" alt="" loading="lazy" decoding="async">'
    );
  });

  it('drops unsafe links and image sources but keeps link text', () => {
    const out = sanitizeReaderHtml(
      '<a href="javascript:alert(1)">click</a><img src="javascript:x"><img src="data:image/svg+xml;base64,AAA"><img src="data:image/png;base64,AAAA">'
    );
    expect(out).toBe(
      'click<img src="data:image/png;base64,AAAA" alt="" loading="lazy" decoding="async">'
    );
  });

  it('blocks script links hidden with control characters or odd schemes', () => {
    for (const href of [
      '\u0001javascript:alert(1)',
      'java\tscript:alert(1)',
      ' JAVASCRIPT:alert(1)',
      'vbscript:x',
      'data:text/html,x',
      'chrome://settings',
    ]) {
      expect(sanitizeReaderHtml(`<a href="${href}">x</a>`)).toBe('x');
    }
    for (const href of ['https://a.com', '/relative', '#frag', 'mailto:a@b.co']) {
      expect(sanitizeReaderHtml(`<a href="${href}">x</a>`)).toContain('<a href=');
    }
  });

  it('unwraps unknown tags and drops embedded content', () => {
    expect(
      sanitizeReaderHtml('<section><article>text</article></section><iframe src="x"></iframe>')
    ).toBe('text');
  });

  it('keeps text that looks like markup escaped', () => {
    expect(sanitizeReaderHtml('a &lt;script&gt; b')).toBe('a &lt;script&gt; b');
  });
});

describe('htmlToPlainText', () => {
  it('separates blocks with spaces', () => {
    expect(htmlToPlainText('<h2>Title</h2><ul><li>One</li><li>Two</li></ul>')).toBe(
      'Title One Two'
    );
  });

  it('passes plain text through', () => {
    expect(htmlToPlainText('  plain   text ')).toBe('plain text');
  });
});

describe('sanitizeReaderHtml structures', () => {
  it('keeps definition lists and stand-ins for embeds', () => {
    for (const html of [
      '<dl><dt>Term</dt><dd>Meaning</dd></dl>',
      '<figure class="parsely-embed"><figcaption>Video</figcaption></figure>',
    ]) {
      expect(sanitizeReaderHtml(html)).toBe(html);
    }
  });
});
