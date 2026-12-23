import { describe, it, expect, beforeEach } from 'vitest';
import { clearMarks, markIdAt, markSpan, readSelection } from './highlight-marks';

describe('highlight marks', () => {
  let root: HTMLElement;
  const html = '<p>The <strong>first</strong> line</p><ul><li>and an item</li></ul>';

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = html;
    document.body.replaceChildren(root);
  });

  const marks = () => Array.from(root.querySelectorAll('mark'), (m) => m.textContent);

  it('marks words across elements and restores the page', () => {
    // Compact text: Thefirstlineandanitem
    markSpan(root, 5, 15, 'rstlineand', '3', 'my note');
    expect(marks()).toEqual(['rst', ' line', 'and']);
    expect(root.textContent).toBe('The first lineand an item');
    const mark = root.querySelector('mark')!;
    expect(mark.title).toBe('my note');
    expect(markIdAt(mark)).toBe('3');
    expect(markIdAt(root)).toBeNull();

    clearMarks(root);
    expect(root.innerHTML).toBe(html);
  });

  it('leaves no gap between two words with their own markup', () => {
    root.innerHTML = '<p>a <b>bold</b> <i>slanted</i> z</p><p>next</p>';
    markSpan(root, 1, 16, 'boldslantedznext', '0', '');
    expect(marks()).toEqual(['bold', ' ', 'slanted', ' z', 'next']);
  });

  it('looks the words up when the rendered page differs', () => {
    markSpan(root, 0, 4, 'item', '0', '');
    expect(marks()).toEqual(['item']);
    clearMarks(root);
    markSpan(root, 0, 4, 'nope', '0', '');
    expect(marks()).toEqual([]);
  });

  it("leaves the article's own marks alone", () => {
    root.innerHTML = '<p>An <mark>author</mark> mark</p>';
    markSpan(root, 2, 8, 'author', '0', '');
    clearMarks(root);
    expect(root.innerHTML).toBe('<p>An <mark>author</mark> mark</p>');
  });

  it('marks two overlapping highlights', () => {
    markSpan(root, 0, 8, 'Thefirst', '0', '');
    markSpan(root, 3, 12, 'firstline', '1', '');
    expect(root.textContent).toBe('The first lineand an item');
    clearMarks(root);
    expect(root.innerHTML).toBe(html);
  });

  it('reads a selection with the text around it', () => {
    const range = document.createRange();
    range.setStart(root.querySelector('strong')!.firstChild!, 1);
    range.setEnd(root.querySelector('li')!.firstChild!, 3);
    expect(readSelection(root, range)).toEqual({
      start: 4,
      end: 15,
      text: 'irstlineand',
      before: 'Thef',
      after: 'anitem',
    });
  });

  it('reads a selection whose ends are elements', () => {
    const range = document.createRange();
    range.selectNodeContents(root);
    expect(readSelection(root, range).text).toBe('Thefirstlineandanitem');
    range.selectNode(root.querySelector('strong')!);
    expect(readSelection(root, range)).toMatchObject({ start: 3, end: 8, text: 'first' });
  });
});
