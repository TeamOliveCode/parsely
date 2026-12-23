import { describe, expect, it } from 'vitest';
import { recognizeEmbed, renderEmbed } from './embed-resolver';
import { parseHtmlInert, sanitizeReaderHtml } from './html-utils';

const PAGE = 'https://example.com/post';
const render = (html: string) => renderEmbed(parseHtmlInert(html).firstElementChild!, null, PAGE);

describe('recognizeEmbed', () => {
  const known: Array<[string, string]> = [
    [
      'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    ],
    [
      '//www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42',
    ],
    [
      'https://www.youtube.com/embed/videoseries?list=PL1234567890',
      'https://www.youtube.com/playlist?list=PL1234567890',
    ],
    [
      'https://player.vimeo.com/video/76979871?h=8272103f6e',
      'https://vimeo.com/76979871/8272103f6e',
    ],
    ['https://tv.naver.com/embed/12345678?autoPlay=true', 'https://tv.naver.com/v/12345678'],
    [
      'https://play-tv.kakao.com/embed/player/cliplink/443?service=player_share',
      'https://tv.kakao.com/v/443',
    ],
    [
      'https://codepen.io/user/embed/preview/abcDEF?height=300',
      'https://codepen.io/user/pen/abcDEF',
    ],
    ['https://codesandbox.io/embed/new-abc12?view=preview', 'https://codesandbox.io/s/new-abc12'],
    [
      'https://stackblitz.com/edit/react-1?embed=1&file=a.ts',
      'https://stackblitz.com/edit/react-1?file=a.ts',
    ],
    [
      'https://open.spotify.com/embed/track/11dFgh?utm_source=x',
      'https://open.spotify.com/track/11dFgh',
    ],
    [
      'https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/a/b',
      'https://soundcloud.com/a/b',
    ],
    [
      'https://www.figma.com/embed?embed_host=x&url=https%3A%2F%2Fwww.figma.com%2Ffile%2Fabc',
      'https://www.figma.com/file/abc',
    ],
    ['https://www.loom.com/embed/0123abcd', 'https://www.loom.com/share/0123abcd'],
  ];
  it.each(known)('%s', (src, href) => {
    expect(recognizeEmbed(src, PAGE)?.href).toBe(href);
  });

  it('leaves out ads, unknown sites and lookalikes', () => {
    for (const src of [
      'https://googleads.g.doubleclick.net/pagead/ads?client=1',
      'https://tpc.googlesyndication.com/safeframe/1/html/container.html',
      'https://example.com/widget',
      'https://www.youtube.com.evil.test/embed/dQw4w9WgXcQ',
      'https://evil.test/www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/%22onload%3Dx',
      'https://www.figma.com/embed?url=javascript%3Aalert(1)',
      'https://www.figma.com/embed?url=https%3A%2F%2Fevil.test%2F',
      'javascript:alert(1)//www.youtube.com/embed/dQw4w9WgXcQ',
      'about:blank',
      '',
    ]) {
      expect(recognizeEmbed(src, PAGE), src).toBeNull();
    }
  });
});

describe('renderEmbed', () => {
  it('shows a YouTube video as its picture and a link', () => {
    const html = render(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="How it works"></iframe>'
    );
    const root = parseHtmlInert(sanitizeReaderHtml(html!));
    expect(root.firstElementChild?.className).toBe('parsely-embed');
    expect(root.querySelector('img')?.getAttribute('src')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
    expect(root.querySelector('a')?.getAttribute('href')).toContain('watch?v=dQw4w9WgXcQ');
    expect(root.textContent).toBe('How it worksWatch on YouTube');
  });

  it('leaves out titles that say nothing, and finds lazy-loaded frames', () => {
    const html = render(
      '<iframe src="about:blank" data-src="https://player.vimeo.com/video/1" title="Vimeo video player"></iframe>'
    );
    expect(parseHtmlInert(html!).textContent).toBe('Watch on Vimeo');
    expect(render('<lite-youtube videoid="dQw4w9WgXcQ"></lite-youtube>')).toContain('i.ytimg.com');
  });

  it('shows a video file with its poster', () => {
    const html = render('<video poster="/p.jpg"><source src="/v.mp4"></video>');
    expect(html).toContain('src="https://example.com/p.jpg"');
    expect(html).toContain('href="https://example.com/v.mp4"');
  });

  it('shows only the poster of a streamed video, and nothing without one', () => {
    const html = render('<video src="blob:https://example.com/1" poster="/p.jpg"></video>');
    expect(html).toContain('src="https://example.com/p.jpg"');
    expect(html).not.toContain('<a');
    expect(render('<video src="blob:https://example.com/1"></video>')).toBeNull();
  });

  it('treats titles and addresses as text', () => {
    const html = render(
      '<iframe src="https://player.vimeo.com/video/1" title="<img src=x onerror=alert(1)>"></iframe>'
    );
    expect(parseHtmlInert(html!).querySelector('img')).toBeNull();
    expect(
      render('<video src="javascript:alert(1)" poster="javascript:alert(1)"></video>')
    ).toBeNull();
  });
});
