import { describe, it, expect } from 'vitest';
import { findPageByPosition, findPageIndex, locatePage, pageAnchor } from './page-locator';

const paragraphPages = [
  '상시 연결이 일상이 된 세대',
  '• 밀레니얼 세대는 유선전화와 전화선을 점유하는 다이얼업 모뎀을 쓰며 자랐음',
  '• 2000년에는 휴대전화가 드물었고 알림이 울리면 긴급한 일이었음',
  '스마트폰에 합쳐진 텔레스크린과 소마',
  '• Orwell의 1984 속 텔레스크린은 사람에게 말을 걸면서 감시함',
];
const sectionPages = [
  '<h2>상시 연결이 일상이 된 세대</h2><ul><li>밀레니얼 세대는 유선전화와 전화선을 점유하는 다이얼업 모뎀을 쓰며 자랐음</li><li>2000년에는 휴대전화가 드물었고 알림이 울리면 긴급한 일이었음</li></ul>',
  '<h2>스마트폰에 합쳐진 텔레스크린과 소마</h2><ul><li>Orwell의 1984 속 텔레스크린은 사람에게 말을 걸면서 감시함</li></ul>',
];

describe('findPageIndex', () => {
  it('maps a paragraph page to the section page containing it', () => {
    expect(findPageIndex(sectionPages, paragraphPages[2])).toBe(0);
    expect(findPageIndex(sectionPages, paragraphPages[4])).toBe(1);
  });

  it('maps a section page to its first paragraph page (the heading)', () => {
    expect(findPageIndex(paragraphPages, sectionPages[1])).toBe(3);
  });

  it('skips the repeated section label on continuation pages', () => {
    const continuation =
      '<p class="parsely-section-label">상시 연결이 일상이 된 세대</p><ul><li>2000년에는 휴대전화가 드물었고 알림이 울리면 긴급한 일이었음</li></ul>';
    expect(findPageIndex(paragraphPages, continuation)).toBe(2);
  });

  it('prefers the given index when it matches', () => {
    const pages = ['repeated passage of text here', 'other', 'repeated passage of text here'];
    expect(findPageIndex(pages, 'repeated passage of text here', 2)).toBe(2);
    expect(findPageIndex(pages, 'repeated passage of text here', 1)).toBe(0);
  });

  it('returns null for unknown or too-short text', () => {
    expect(findPageIndex(paragraphPages, 'completely different words here')).toBeNull();
    expect(findPageIndex(paragraphPages, 'ab')).toBeNull();
  });

  it('works with stored anchors', () => {
    expect(findPageIndex(sectionPages, pageAnchor(paragraphPages[1]))).toBe(0);
  });
});

describe('locatePage', () => {
  it('finds a saved page by its anchor after a re-split', () => {
    expect(locatePage(sectionPages, pageAnchor(paragraphPages[4]), 4)).toBe(1);
  });

  it('trusts the stored index when there is no usable anchor', () => {
    expect(locatePage(sectionPages, '', 1)).toBe(1);
    expect(locatePage(sectionPages, '', 9)).toBe(-1);
  });

  it('returns -1 when the anchored text is gone', () => {
    expect(locatePage(sectionPages, 'text that is not in the article at all', 0)).toBe(-1);
  });
});

describe('findPageByPosition', () => {
  it('maps an image page to the same place in the new split', () => {
    const img = '<figure class="parsely-figure"><img src="https://x.com/a.png" alt=""></figure>';
    const oldPages = ['aaaa aaaa', 'bbbb bbbb', img, 'cccc cccc', 'dddd dddd'];
    const newPages = ['aaaa aaaa bbbb bbbb', img, 'cccc cccc dddd dddd'];
    expect(findPageByPosition(oldPages, 2, newPages)).toBe(1);
    expect(findPageByPosition(newPages, 1, oldPages)).toBe(2);
  });

  it('maps a short heading by position', () => {
    const oldPages = [
      '<h2>결론</h2><p>' + '가'.repeat(50) + '</p>',
      '<p>' + '나'.repeat(50) + '</p>',
    ];
    const newPages = ['결론', '가'.repeat(50), '나'.repeat(50)];
    expect(findPageByPosition(oldPages, 1, newPages)).toBe(2);
    expect(findPageByPosition(newPages, 0, oldPages)).toBe(0);
  });
});
