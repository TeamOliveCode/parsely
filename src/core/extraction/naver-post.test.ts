import { describe, expect, it } from 'vitest';
import { ArticleExtractor } from './article-extractor';
import { isolateNaverPost } from './naver-post';
import { Serializer } from './serializer';

const parse = (body: string) =>
  new DOMParser().parseFromString(
    `<html><head><meta property="og:title" content="뱅쇼 만들기"></head><body>${body}</body></html>`,
    'text/html'
  );
const component = (kind: string, html: string) =>
  `<div class="se-component se-${kind}"><div class="se-component-content"><div class="se-section">${html}</div></div></div>`;
const lines = (...texts: string[]) =>
  component(
    'text',
    `<div class="se-module se-module-text">${texts
      .map((t) => `<p class="se-text-paragraph"><span>${t}</span></p>`)
      .join('')}</div>`
  );

describe('isolateNaverPost', () => {
  it('keeps every line of a post written in short lines, and nothing around it', () => {
    const steps = Array.from({ length: 30 }, (_, i) => `${i + 1}단계 재료를 썰어요`);
    const card =
      '<div class="se-module se-module-oglink"><a href="https://blog.naver.com/a/1"><img src="https://x.example/t.jpg"></a><a href="https://blog.naver.com/a/1"><strong class="se-oglink-title">홍차카페 냉침 밀크티 만들기, 크림 얼그레이로 홈카페 만드는 방법</strong><p class="se-oglink-summary">밀크티를 집에서 만드는 방법을 자세하게 소개해 드리는 긴 요약 문장입니다.</p><p class="se-oglink-url">blog.naver.com</p></a></div>';
    const doc = parse(
      `<div>공지 목록 이 블로그의 다른 글과 아주 긴 공지 문장이 여기에 있습니다.</div>
       <div class="se-main-container">${steps.map((s) => lines(s, '\u200B')).join('')}
       ${component('sticker', '<img src="https://x.example/sticker.png">')}
       ${component('quotation', '<blockquote><p>재료를 준비해요</p></blockquote>')}
       ${component('image', '<a href="#"><img src="https://x.example/a.jpg?type=w80_blur" data-lazy-src="https://x.example/a.jpg?type=w773"></a>')}
       ${component('oglink', card)}</div>
       <div>댓글 37</div>`
    );

    const article = ArticleExtractor.extract(isolateNaverPost(doc)!)!;
    expect(article.title).toBe('뱅쇼 만들기');
    for (const step of steps) expect(article.textContent).toContain(step);
    expect(article.textContent).not.toMatch(/공지|댓글|\u200B|blog\.naver\.com/);

    const pages = Serializer.serialize(article.content).join('\n');
    expect(pages).toContain('<blockquote>');
    expect(pages).toContain('a.jpg?type=w773');
    expect(pages).not.toMatch(/blur|sticker|t\.jpg/);
    expect(pages).toMatch(/<a [^>]*href="https:\/\/blog\.naver\.com\/a\/1"[^>]*>홍차카페 냉침/);
    // The page itself is left alone
    expect(doc.body.textContent).toContain('댓글 37');
    expect(doc.querySelector('.se-sticker')).not.toBeNull();
  });

  it('turns the loose text of the old editor into paragraphs', () => {
    const doc = parse(
      '<div id="postViewArea"><div>첫 번째 줄입니다<br><b>굵은</b> 글씨<div>두 번째 문단</div>끝</div></div>'
    );
    const blocks = Array.from(isolateNaverPost(doc)!.body.children, (el) => el.outerHTML);
    expect(blocks).toEqual([
      '<p>첫 번째 줄입니다<br><b>굵은</b> 글씨</p>',
      '<p>두 번째 문단</p>',
      '<p>끝</p>',
    ]);
  });

  it('returns null without a single post', () => {
    expect(isolateNaverPost(parse('<p>글</p>'))).toBeNull();
    const two = '<div class="se-main-container"><p>글</p></div>'.repeat(2);
    expect(isolateNaverPost(parse(two))).toBeNull();
  });
});
