import { describe, it, expect } from 'vitest';
import { compactText, locateHighlight } from './highlight-locator';

const pages = (...texts: string[]) => texts.map(compactText);
/** The located characters, per page */
const found = (
  compactPages: string[],
  ...args: Parameters<typeof locateHighlight> extends [unknown, ...infer R] ? R : never
) =>
  locateHighlight(compactPages, ...args).map((s) => [
    s.page,
    compactPages[s.page].slice(s.start, s.end),
  ]);

describe('locateHighlight', () => {
  it('finds words regardless of spaces and line breaks', () => {
    const split = pages('Title First line', 'second one');
    expect(found(split, { paragraphIndex: 0, selectedText: 'Title\n\nFirst' })).toEqual([
      [0, 'TitleFirst'],
    ]);
  });

  it('uses the surrounding text to pick between repeated words', () => {
    const split = pages('the state of things', 'a state is a value, the state changes');
    const at = (before: string, after: string) =>
      locateHighlight(split, { paragraphIndex: 0, selectedText: 'state', before, after })[0];
    expect(at('the', 'ofthings')).toEqual({ page: 0, start: 3, end: 8 });
    expect(at('a', 'isavalue')).toEqual({ page: 1, start: 1, end: 6 });
    expect(split[1].slice(at('value,the', 'changes').start)).toBe('statechanges');
  });

  it('prefers the stored page when nothing else tells them apart', () => {
    const split = pages('same words', 'same words', 'same words');
    expect(locateHighlight(split, { paragraphIndex: 1, selectedText: 'same' })[0].page).toBe(1);
  });

  it('follows a highlight that now runs over several pages', () => {
    const selectedText = '첫 문단의 끝부분.\n\n둘째 문단 전체.\n\n셋째 문단의';
    const split = pages('소개', '이것은 첫 문단의 끝부분.', '둘째 문단 전체.', '셋째 문단의 시작');
    expect(found(split, { paragraphIndex: 0, selectedText })).toEqual([
      [1, '첫문단의끝부분.'],
      [2, '둘째문단전체.'],
      [3, '셋째문단의'],
    ]);
  });

  it('copes with list markers that only one of the splits has', () => {
    const items = pages('• First item', '• Second item', '3. Third item');
    expect(
      found(items, { paragraphIndex: 0, selectedText: 'First item\nSecond item\nThird' })
    ).toEqual([
      [0, 'Firstitem'],
      [1, 'Seconditem'],
      [2, 'Third'],
    ]);
    const section = pages('List First item Second item');
    expect(found(section, { paragraphIndex: 1, selectedText: '• Second item' })).toEqual([
      [0, 'Seconditem'],
    ]);
  });

  it('gives up on words the article no longer has', () => {
    const split = pages('Something else', 'entirely');
    expect(locateHighlight(split, { paragraphIndex: 0, selectedText: 'gone' })).toEqual([]);
    expect(
      locateHighlight(split, { paragraphIndex: 0, selectedText: 'else but not this' })
    ).toEqual([]);
    expect(locateHighlight([], { paragraphIndex: 0, selectedText: 'x' })).toEqual([]);
    expect(locateHighlight(split, { paragraphIndex: 0, selectedText: '  ' })).toEqual([]);
  });
});
