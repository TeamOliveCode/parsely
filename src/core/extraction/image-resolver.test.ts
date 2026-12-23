import { describe, it, expect } from 'vitest';
import { ImageResolver } from './image-resolver';

const img = (attrs: string) => {
  const div = document.createElement('div');
  div.innerHTML = `<img ${attrs}>`;
  return div.querySelector('img')!;
};

describe('ImageResolver', () => {
  it('prefers lazy-load attributes over a placeholder src', () => {
    const el = img('src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/real.jpg"');
    expect(ImageResolver.pickFromAttributes(el, 'https://site.com/post/1')).toBe(
      'https://site.com/real.jpg'
    );
  });

  it('picks the largest srcset candidate', () => {
    const el = img('srcset="/s.jpg 320w, /m.jpg 640w, /l.jpg 1280w"');
    expect(ImageResolver.pickFromAttributes(el, 'https://site.com/')).toBe(
      'https://site.com/l.jpg'
    );
  });

  it('uses a normal src', () => {
    expect(ImageResolver.pickFromAttributes(img('src="https://cdn.com/a.png"'))).toBe(
      'https://cdn.com/a.png'
    );
  });

  it('returns null when only a placeholder exists', () => {
    expect(ImageResolver.pickFromAttributes(img('src="/images/blank.gif"'))).toBeNull();
    expect(
      ImageResolver.pickFromAttributes(img('src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"'))
    ).toBeNull();
  });

  it('treats real image names containing placeholder words as real', () => {
    expect(ImageResolver.isPlaceholder('https://x.com/pixel-art-gallery.png')).toBe(false);
    expect(ImageResolver.isPlaceholder('https://x.com/img/spacer.gif')).toBe(true);
    expect(ImageResolver.isPlaceholder('https://x.com/img/pixel_1x1.png')).toBe(true);
  });

  it('flags icons, pixels and emoji as decorative', () => {
    expect(ImageResolver.isDecorative(img('src="a.png" width="16" height="16"'))).toBe(true);
    expect(ImageResolver.isDecorative(img('src="a.png" width="1" height="1"'))).toBe(true);
    expect(ImageResolver.isDecorative(img('src="a.png" class="wp-smiley emoji"'))).toBe(true);
    expect(ImageResolver.isDecorative(img('src="a.png" width="800" height="16"'))).toBe(false);
    expect(ImageResolver.isDecorative(img('src="a.png"'))).toBe(false);
  });

  it('resolves images in a cloned document and removes decorative ones', () => {
    const live = document.implementation.createHTMLDocument('');
    live.body.innerHTML =
      '<p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="https://x.com/real.jpg">' +
      '<img src="https://x.com/icon.png" width="12" height="12">' +
      '<img src="https://x.com/e.png" class="emoji" alt="😀"></p>';
    const clone = live.cloneNode(true) as Document;
    ImageResolver.resolveInClone(live, clone);

    const images = clone.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('src')).toBe('https://x.com/real.jpg');
    expect(clone.body.textContent).toContain('😀');
  });

  it('renders a figure only for safe sources', () => {
    expect(ImageResolver.renderFigure('https://x.com/a.png', 'alt', 'cap')).toBe(
      '<figure class="parsely-figure"><img src="https://x.com/a.png" alt="alt"><figcaption>cap</figcaption></figure>'
    );
    expect(ImageResolver.renderFigure('javascript:x', '', '')).toBe('');
  });
});

describe('ImageResolver.resolveInClone srcset', () => {
  it('prefers the largest srcset candidate over the loaded thumbnail', () => {
    const live = document.implementation.createHTMLDocument('');
    live.body.innerHTML =
      '<img src="https://x.com/thumb-250.jpg" srcset="https://x.com/thumb-500.jpg 2x, https://x.com/thumb-375.jpg 1.5x">';
    const clone = live.cloneNode(true) as Document;
    ImageResolver.resolveInClone(live, clone);
    expect(clone.querySelector('img')!.getAttribute('src')).toBe('https://x.com/thumb-500.jpg');
  });
});

describe('ImageResolver.isDecorative with live images', () => {
  const live = (currentSrc: string, w: number, h: number) =>
    ({ complete: true, naturalWidth: w, naturalHeight: h, currentSrc }) as HTMLImageElement;

  it('does not judge a lazy image by the 1x1 placeholder it is still showing', () => {
    const el = img(
      'src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="https://x.com/a.jpg"'
    );
    expect(
      ImageResolver.isDecorative(el, live('data:image/gif;base64,R0lGODlhAQABAAAAACw=', 1, 1))
    ).toBe(false);
  });

  it('still drops a real image that loaded at icon size', () => {
    expect(
      ImageResolver.isDecorative(
        img('src="https://x.com/i.png"'),
        live('https://x.com/i.png', 16, 16)
      )
    ).toBe(true);
  });
});

describe('ImageResolver.resolveInClone lazy previews', () => {
  const BLURRED = 'https://postfiles.example.com/a.jpg?type=w80_blur';
  const REAL = 'https://postfiles.example.com/a.jpg?type=w773';

  const resolve = (naturalWidth: number, lazySrc: string) => {
    const live = document.implementation.createHTMLDocument('');
    live.body.innerHTML = `<img src="${BLURRED}" data-lazy-src="${lazySrc}">`;
    const clone = live.cloneNode(true) as Document;
    const loaded = { complete: true, currentSrc: BLURRED, naturalWidth, naturalHeight: 45 };
    for (const [name, value] of Object.entries(loaded)) {
      Object.defineProperty(live.querySelector('img')!, name, { value });
    }
    ImageResolver.resolveInClone(live, clone);
    return clone.querySelector('img')?.getAttribute('src');
  };

  it('takes the real image while the page shows a blurred preview', () => {
    expect(resolve(80, REAL)).toBe(REAL);
    // Small enough to look like an icon
    expect(resolve(40, REAL)).toBe(REAL);
  });

  it('keeps the loaded image if it is full size or there is no other', () => {
    expect(resolve(800, REAL)).toBe(BLURRED);
    expect(resolve(80, BLURRED)).toBe(BLURRED);
  });
});
