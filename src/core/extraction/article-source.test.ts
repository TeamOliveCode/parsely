import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findArticleSource,
  findSelection,
  frameArticleUrl,
  loadArticleSource,
  selectionHtml,
} from './article-source';

const sentence = 'This sentence belongs to the text that the reader came here to read today. ';
const article = (paragraphs: number, word = 'Post') =>
  `<article><h2>${word} title</h2>${Array.from(
    { length: paragraphs },
    (_, i) => `<p>${word} paragraph ${i}. ${sentence.repeat(4)}</p>`
  ).join('')}</article>`;

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** jsdom has no layout: give the frame a size, and the page a height. */
function addFrame(html: string, width = 1000, height = 700): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  frame.contentDocument!.body.innerHTML = html;
  frame.getBoundingClientRect = () => rect(0, 0, width, height);
  return frame;
}

function select(doc: Document, selector: string): void {
  const range = doc.createRange();
  range.selectNodeContents(doc.querySelector(selector)!);
  const selection = doc.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.getSelection()?.removeAllRanges();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('findArticleSource', () => {
  it('reads an ordinary page from the page itself', () => {
    document.body.innerHTML = article(5);
    const source = findArticleSource();
    expect(source?.doc).toBe(document);
    expect(source?.url).toBe(window.location.href);
    expect(source?.article.textContent).toContain('Post paragraph 4');
  });

  it('returns null when neither the page nor a frame has text', () => {
    addFrame('');
    expect(findArticleSource()).toBeNull();
  });

  it('reads the frame when the page itself is empty', () => {
    const frame = addFrame(article(5));
    const source = findArticleSource();
    expect(source?.doc).toBe(frame.contentDocument);
    expect(source?.article.textContent).toContain('Post paragraph 4');
  });

  it('reads the frame when the page around it holds little text', () => {
    document.body.innerHTML = `<div><p>Menu. ${sentence}</p></div>`;
    const frame = addFrame(article(8));
    expect(findArticleSource()?.doc).toBe(frame.contentDocument);
  });

  it('picks the frame with the most text', () => {
    addFrame(article(2, 'Side'));
    const main = addFrame(article(9, 'Main'));
    addFrame(article(3, 'Other'));
    expect(findArticleSource()?.doc).toBe(main.contentDocument);
  });

  it('keeps the article of the page when the frame has about as much text', () => {
    document.body.innerHTML = article(5);
    addFrame(article(7, 'Frame'));
    expect(findArticleSource()?.doc).toBe(document);
  });

  it('keeps the article of the page when a long embedded demo is a small part of it', () => {
    document.body.innerHTML = article(3);
    addFrame(article(20, 'Demo'), 700, 400);
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(4000);
    expect(findArticleSource()?.doc).toBe(document);
  });

  it.each([
    ['small', (f: HTMLIFrameElement) => (f.getBoundingClientRect = () => rect(0, 0, 300, 250))],
    ['hidden', (f: HTMLIFrameElement) => (f.style.visibility = 'hidden')],
    [
      'off-screen',
      (f: HTMLIFrameElement) => (f.getBoundingClientRect = () => rect(-9999, 0, 1000, 700)),
    ],
    [
      'cross-origin',
      (f: HTMLIFrameElement) => Object.defineProperty(f, 'contentDocument', { value: null }),
    ],
    [
      'unreadable',
      (f: HTMLIFrameElement) =>
        Object.defineProperty(f, 'contentDocument', {
          get() {
            throw new DOMException('Blocked', 'SecurityError');
          },
        }),
    ],
  ])('ignores a %s frame', (_, change) => {
    change(addFrame(article(5)));
    expect(findArticleSource()).toBeNull();
  });

  it('takes only the post from a Naver frame, with its full-size images', () => {
    const image =
      '<img src="https://img.example.com/a.jpg?type=w80_blur" data-lazy-src="https://img.example.com/a.jpg?type=w773">';
    addFrame(
      `<div>${article(6, 'Notice')}</div><div class="se-main-container"><p>${image}</p>${article(4)}</div>`
    );
    const content = findArticleSource()?.article.content;
    expect(content).toContain('Post paragraph 3');
    expect(content).not.toContain('Notice');
    expect(content).toContain('a.jpg?type=w773');
    expect(content).not.toContain('blur');
  });

  it('reads the whole frame when it shows several Naver posts', () => {
    const post = (word: string) => `<div class="se-main-container">${article(4, word)}</div>`;
    addFrame(post('First') + post('Second'));
    const text = findArticleSource()?.article.textContent;
    expect(text).toContain('First paragraph 3');
    expect(text).toContain('Second paragraph 3');
  });

  it('uses the address of the page for a frame that has none', () => {
    addFrame(article(5));
    expect(findArticleSource()?.url).toBe(window.location.href);
  });
});

describe('findArticleSource on Naver cafe', () => {
  it('reads the post frame even next to longer menus', () => {
    document.body.innerHTML = article(12, 'Menu');
    const frame = addFrame(article(2), 860, 500);
    frame.id = 'cafe_main';
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(8000);
    expect(findArticleSource()?.doc).toBe(frame.contentDocument);
  });
});

describe('loadArticleSource', () => {
  const setReadyState = (frame: HTMLIFrameElement, state: DocumentReadyState) =>
    Object.defineProperty(frame.contentDocument, 'readyState', {
      value: state,
      configurable: true,
    });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not wait when nothing is loading', async () => {
    document.body.innerHTML = article(5);
    addFrame('');
    expect((await loadArticleSource())?.doc).toBe(document);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait for a frame that is loading next to an article', async () => {
    document.body.innerHTML = article(5);
    setReadyState(addFrame('', 700, 400), 'loading');
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(4000);
    expect((await loadArticleSource())?.doc).toBe(document);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits until the frame has loaded', async () => {
    const frame = addFrame('<p>Search this blog</p>');
    setReadyState(frame, 'loading');
    const loaded = loadArticleSource();
    await vi.advanceTimersByTimeAsync(1000);
    frame.contentDocument!.body.innerHTML = article(5);
    setReadyState(frame, 'interactive');
    await vi.advanceTimersByTimeAsync(200);
    expect((await loaded)?.article.textContent).toContain('Post paragraph 4');
  });

  it('does not wait for what comes after a Naver post', async () => {
    const post = `<div class="se-main-container">${article(4)}</div>`;
    const frame = addFrame(`<div>${post}</div>`);
    setReadyState(frame, 'loading');
    const loaded = loadArticleSource();
    let done = false;
    loaded.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1000);
    // Nothing follows it yet: it may still be cut short
    expect(done).toBe(false);
    frame.contentDocument!.body.innerHTML = `<div>${post}</div><div>Comments</div>`;
    await vi.advanceTimersByTimeAsync(200);
    expect((await loaded)?.article.textContent).toContain('Post paragraph 3');
  });

  it('gives up on a frame that never loads', async () => {
    setReadyState(addFrame(''), 'loading');
    const loaded = loadArticleSource();
    await vi.advanceTimersByTimeAsync(10_500);
    expect(await loaded).toBeNull();
  });
});

describe('frameArticleUrl', () => {
  const page = 'https://blog.naver.com/someone/223000000001';

  it('gives a Naver post one address however it was reached', () => {
    const post = 'https://blog.naver.com/someone/223000000001';
    for (const frame of [
      'https://blog.naver.com/PostView.naver?blogId=someone&logNo=223000000001&redirect=Dlog&widgetTypeCall=true&noTrackingCode=true&directAccess=false',
      'https://blog.naver.com/PostView.naver?blogId=someone&logNo=223000000001&categoryNo=3&currentPage=2',
      'https://blog.naver.com/PostView.nhn?logNo=223000000001&blogId=someone',
    ]) {
      expect(frameArticleUrl(frame, 'https://blog.naver.com/someone')).toBe(post);
    }
  });

  it('gives a Naver cafe post one address however it was reached', () => {
    for (const query of ['?fromNext=true', '?oldPath=%2FArticleRead.nhn%3Farticleid%3D2', '']) {
      expect(frameArticleUrl(`https://cafe.naver.com/ca-fe/cafes/1/articles/2${query}`, page)).toBe(
        'https://cafe.naver.com/f-e/cafes/1/articles/2'
      );
    }
  });

  it('keeps other frame addresses whole', () => {
    for (const frame of [
      'https://blog.naver.com/PostList.naver?blogId=someone&from=postList',
      'https://blog.naver.com/PostView.naver?blogId=someone',
      'https://cafe.naver.com/ca-fe/cafes/1/menus/3?page=2',
      'https://example.com/PostView.naver?blogId=someone&logNo=1',
    ]) {
      expect(frameArticleUrl(frame, page)).toBe(frame);
    }
  });

  it('falls back to the page for frames filled by script', () => {
    for (const frame of ['about:blank', 'about:srcdoc', 'blob:https://example.com/1']) {
      expect(frameArticleUrl(frame, page)).toBe(page);
    }
  });
});

describe('findSelection', () => {
  it('returns null when nothing is selected', () => {
    addFrame(article(1));
    expect(findSelection()).toBeNull();
  });

  it('finds the selection on the page and in a frame', () => {
    document.body.innerHTML = '<p id="own">On the page</p>';
    const frame = addFrame('<p id="framed">In the frame</p>');
    select(frame.contentDocument!, '#framed');
    expect(findSelection()?.toString()).toBe('In the frame');
    select(document, '#own');
    expect(findSelection()?.toString()).toBe('On the page');
  });

  it('prefers the focused frame over an older selection on the page', () => {
    document.body.innerHTML = '<p id="own">On the page</p>';
    const frame = addFrame('<p id="framed">In the frame</p>');
    select(document, '#own');
    select(frame.contentDocument!, '#framed');
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame);
    expect(findSelection()?.toString()).toBe('In the frame');
  });
});

describe('selectionHtml', () => {
  it('resolves addresses against the document they were selected in', () => {
    const frame = addFrame('<p id="t">See <a href="next?a=1">next</a> <img src="a.png"></p>');
    const base = frame.contentDocument!.createElement('base');
    base.href = 'https://example.com/posts/1';
    frame.contentDocument!.head.appendChild(base);
    select(frame.contentDocument!, '#t');
    const html = selectionHtml(findSelection()!);
    expect(html).toContain('href="https://example.com/posts/next?a=1"');
    expect(html).toContain('src="https://example.com/posts/a.png"');
  });

  it('leaves a selection on the page as it is', () => {
    document.body.innerHTML = '<p id="t">See <a href="#part">part</a></p>';
    select(document, '#t');
    expect(selectionHtml(findSelection()!)).toBe('See <a href="#part">part</a>');
  });
});
