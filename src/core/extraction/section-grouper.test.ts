import { describe, it, expect } from 'vitest';
import { SectionGrouper } from './section-grouper';

// Shape of a news.hada.io (GeekNews) article body
const GEEKNEWS = `
<section id="topic_contents">
<ul>
<li>스마트폰 덕분에 언제든 연락을 주고받을 수 있게 됐지만, <strong>한 가지 문제를 방해받지 않고 오래 생각할 시간</strong>은 줄어듦</li>
<li>스마트폰은 <strong>텔레스크린</strong>과 <strong>소마</strong>를 결합한 장치와 같음</li>
</ul>
<hr />
<h2>상시 연결이 일상이 된 세대</h2>
<ul>
<li><strong>밀레니얼 세대</strong>는 유선전화와 전화선을 점유하는 다이얼업 모뎀을 쓰며 자랐고, 성인이 된 뒤 스마트폰을 받았음
<ul><li>집중이 약해지기 전의 생활을 기억하면서 그 변화도 겪었다는 점에서, 같은 세대가 대조군이자 실험군인 셈임</li></ul>
</li>
<li>2000년에는 휴대전화가 드물었고 알림이 울리면 긴급한 일이었지만, 이제 휴대전화는 필수품이 됨
<ul>
<li>평균적인 미국인의 휴대전화는 <strong>하루 80회</strong>, 깨어 있는 시간 기준으로 매시간 다섯 번 울림</li>
<li>알림 횟수만큼 중요한 문제는 이를 아무도 이상하게 여기지 않는다는 데 있음</li>
</ul>
</li>
</ul>
<h2>생산성과 집중은 같은 것이 아님</h2>
<ul><li>창조, 치료, 작곡, 발견의 바탕에는 집중이 있음</li></ul>
</section>`;

const text = (html: string) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
};

describe('SectionGrouper', () => {
  it('puts a heading and its whole list (with sub-items) on one page', () => {
    const pages = SectionGrouper.group(GEEKNEWS);
    const page = pages.find((p) => p.includes('상시 연결이 일상이 된 세대'))!;
    const el = text(page);

    expect(el.querySelector('h2')?.textContent).toBe('상시 연결이 일상이 된 세대');
    expect(el.querySelectorAll(':scope > ul > li')).toHaveLength(2);
    expect(el.querySelectorAll('li li')).toHaveLength(3);
    expect(el.querySelector('strong')?.textContent).toBe('밀레니얼 세대');
    expect(page).toContain('알림 횟수만큼 중요한 문제는');
  });

  it('starts a new page at each heading and at <hr>', () => {
    const pages = SectionGrouper.group(GEEKNEWS);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('스마트폰 덕분에');
    expect(pages[0]).not.toContain('<h2>');
    expect(pages[2]).toContain('생산성과 집중은 같은 것이 아님');
  });

  it('splits a section that is too long between top-level items, repeating the heading as a label', () => {
    const items = Array.from(
      { length: 8 },
      (_, i) =>
        `<li>항목 ${i + 1}: ${'집중을 방해하는 알림에 대한 설명 문장입니다. '.repeat(3)}<ul><li>하위 ${i + 1}</li></ul></li>`
    ).join('');
    const pages = SectionGrouper.group(`<h2>긴 섹션</h2><ul>${items}</ul>`);

    expect(pages.length).toBeGreaterThan(1);
    expect(text(pages[0]).querySelector('h2')?.textContent).toBe('긴 섹션');
    for (const page of pages.slice(1)) {
      const el = text(page);
      expect(el.querySelector('h2')).toBeNull();
      expect(el.querySelector('.parsely-section-label')?.textContent).toBe('긴 섹션');
    }
    // Every item appears exactly once, sub-items stay with their parent
    const all = pages.join('');
    for (let i = 1; i <= 8; i++) {
      expect(all.split(`항목 ${i}:`).length - 1).toBe(1);
      const page = pages.find((p) => p.includes(`항목 ${i}:`))!;
      expect(page).toContain(`하위 ${i}<`);
    }
    // Each page stays within budget (one item may exceed it on its own)
    for (const page of pages) {
      expect(SectionGrouper.weightOf(text(page).textContent || '')).toBeLessThan(
        SectionGrouper.MAX_WEIGHT + 200
      );
    }
  });

  it('keeps numbering when an ordered list is split', () => {
    const items = Array.from(
      { length: 6 },
      (_, i) =>
        `<li>Step ${i + 1}. ${'This step explains a part of the process in detail. '.repeat(4)}</li>`
    ).join('');
    const pages = SectionGrouper.group(`<h2>Steps</h2><ol>${items}</ol>`);
    expect(pages.length).toBeGreaterThan(1);
    const later = pages.find((p, i) => i > 0 && p.includes('<ol'))!;
    const ol = text(later).querySelector('ol')!;
    const firstStep = parseInt(ol.textContent!.match(/Step (\d+)/)![1], 10);
    expect(ol.getAttribute('start')).toBe(String(firstStep));
  });

  it('gives images a page of their own, with caption', () => {
    const pages = SectionGrouper.group(`
      <h2>Chart</h2>
      <p>Before the chart, a paragraph of text that is long enough to stand on its own page, explaining what the reader is about to see.</p>
      <figure><img src="https://example.com/chart.png" alt="Sales chart"><figcaption>Figure 1</figcaption></figure>
      <p>After the chart, another paragraph.</p>`);

    expect(pages).toHaveLength(3);
    const figure = text(pages[1]).querySelector('figure')!;
    expect(figure.querySelector('img')?.getAttribute('src')).toBe('https://example.com/chart.png');
    expect(figure.querySelector('figcaption')?.textContent).toBe('Figure 1');
    expect(pages[0]).not.toContain('<img');
    expect(pages[2]).toContain('After the chart');
  });

  it('moves a short lead-in onto the image page', () => {
    const pages = SectionGrouper.group(
      `<p>A long paragraph that introduces the metrics dashboard and explains each of the panels shown below in detail.</p><p><strong>JVM</strong></p><img src="https://example.com/jvm.png">`
    );
    expect(pages).toHaveLength(2);
    expect(pages[1]).toContain('<strong>JVM</strong>');
    expect(pages[1]).toContain('<img');
  });

  it('shows a heading directly followed by an image together with it', () => {
    const pages = SectionGrouper.group(
      `<h2>Photo</h2><p><img src="https://example.com/a.jpg" alt=""></p><p>Text below the photo here.</p>`
    );
    expect(pages[0]).toContain('<h2>Photo</h2>');
    expect(pages[0]).toContain('<img');
    expect(pages[1]).toContain('Text below');
  });

  it('keeps a title and subtitle together with the following content', () => {
    const pages = SectionGrouper.group(
      `<h1>Title</h1><h2>Subtitle</h2><p>The first paragraph of the article.</p>`
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('<h1>Title</h1><h2>Subtitle</h2>');
  });

  it('splits an over-long paragraph between sentences, keeping inline markup', () => {
    const sentence = 'This is a <strong>fairly</strong> long sentence about reading on screens. ';
    const pages = SectionGrouper.group(`<p>${sentence.repeat(30)}</p>`);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      expect(page.startsWith('<p>')).toBe(true);
      expect(page).toContain('<strong>fairly</strong>');
    }
    const words = pages.map((p) => text(p).textContent).join(' ');
    expect(words.match(/long sentence/g)).toHaveLength(30);
  });

  it('reads text inside wrapper divs and strips unsafe markup', () => {
    const pages = SectionGrouper.group(
      `<div id="readability-page-1"><div class="x"><p onclick="alert(1)" style="color:red">Hello <a href="javascript:alert(1)">there</a> <a href="https://example.com">link</a></p><script>bad()</script></div></div>`
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]).not.toMatch(/onclick|style=|javascript:|script/);
    expect(pages[0]).toContain('<a href="https://example.com"');
  });

  it('returns nothing for empty input', () => {
    expect(SectionGrouper.group('')).toEqual([]);
    expect(SectionGrouper.group('<div>   </div>')).toEqual([]);
  });

  it('weighs CJK characters double', () => {
    expect(SectionGrouper.weightOf('abcd')).toBe(4);
    expect(SectionGrouper.weightOf('가나다라')).toBe(8);
  });
});

describe('SectionGrouper tables', () => {
  it('keeps table structure in a scrollable box', () => {
    const pages = SectionGrouper.group(
      '<h2>Results</h2><table><tr><th>Model</th><th>Score</th></tr><tr><td colspan="2" onclick="x()">A</td></tr></table>'
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain(
      '<div class="parsely-table"><table><tbody><tr><th>Model</th><th>Score</th></tr><tr><td colspan="2">A</td></tr></tbody></table></div>'
    );
  });
});

describe('SectionGrouper formulas and embeds', () => {
  const formula = '<math><mi>said. A! B? C</mi></math>';

  it('keeps formulas inside their sentence', () => {
    const html = `<h2>Title ${formula}</h2><p>Let ${formula} be known.</p>`;
    expect(SectionGrouper.group(html)).toEqual([html]);
  });

  it('never cuts through a formula when it splits a long paragraph', () => {
    const sentence = `Some words that come before ${formula} and some words that come after it. `;
    const pages = SectionGrouper.group(`<p>${sentence.repeat(30)}</p>`, 400);
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.join('').split(formula)).toHaveLength(31);
    expect(pages.join('')).not.toMatch(/[\uE000-\uE0FF]/);
  });

  it('counts displayed formulas as several lines', () => {
    const block = '<math display="block"><mi>x</mi></math>';
    const paragraph = `<p>Text before the formula ${block} and after it.</p>`;
    const plain = SectionGrouper.group('<p>Text before the formula x and after it.</p>'.repeat(20));
    expect(SectionGrouper.group(paragraph.repeat(20)).length).toBeGreaterThan(plain.length);
  });

  it('keeps a formula in the caption of an image', () => {
    const pages = SectionGrouper.group(
      `<figure><img src="https://e.com/i.png"><figcaption>Plot of ${formula}</figcaption></figure>`
    );
    expect(pages[0]).toContain(`<figcaption>Plot of ${formula}</figcaption>`);
  });

  it('gives a video with a picture its own page and keeps other embeds in the text', () => {
    const embed = (image: string) =>
      `<figure class="parsely-embed">${image}<figcaption><a href="https://e.com/v">Open</a></figcaption></figure>`;
    const text = '<p>Words around the embed.</p>';
    const image = '<a href="https://e.com/v"><img src="https://e.com/p.jpg"></a>';
    expect(SectionGrouper.group(text.repeat(5) + embed(image) + text)).toHaveLength(3);
    const pages = SectionGrouper.group(text + embed('') + text);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('class="parsely-embed"');
  });
});
