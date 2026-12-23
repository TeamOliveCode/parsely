import { getInertDocument, isDiagramSrc, isSafeImageSrc, sanitizeReaderHtml } from './html-utils';

/**
 * Finds the real URL of article images.
 *
 * Many sites lazy-load images: `src` holds a placeholder (a 1x1 gif, a blank
 * SVG) and the real URL sits in `data-src`, `srcset`, etc. until the image
 * scrolls into view. Readability works on a copy of the page, so it only sees
 * those attributes. Here we read the live page, where the browser has already
 * picked the loaded URL (`currentSrc`), and fall back to the lazy attributes.
 */
export class ImageResolver {
  // Images at or below this size (both sides) are icons, avatars or tracking pixels
  private static readonly MIN_CONTENT_SIZE = 48;

  private static readonly LAZY_SRC_ATTRS = [
    'data-src',
    'data-lazy-src',
    'data-original',
    'data-lazy',
    'data-url',
    'data-hi-res-src',
    'data-full-src',
    'data-actualsrc',
    'data-echo',
    'data-orig-file',
  ];

  /** A loaded image narrower than this may be the blurred preview of a lazy-loaded one. */
  private static readonly MAX_PREVIEW_WIDTH = 160;

  private static readonly LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset', 'srcset'];

  /**
   * Copy resolved image URLs from the live document onto its clone, and remove
   * decorative images (icons, pixels) from the clone. Must run before the clone's
   * DOM is restructured, so both documents still list images in the same order.
   */
  public static resolveInClone(live: ParentNode & Node, clone: ParentNode & Node): void {
    const liveImages = Array.from(live.querySelectorAll('img'));
    const cloneImages = Array.from(clone.querySelectorAll('img'));
    const sameShape = liveImages.length === cloneImages.length;
    const baseUrl = live.baseURI;
    const doc = clone.ownerDocument ?? (clone as Document);

    cloneImages.forEach((cloneImg, i) => {
      const liveImg = sameShape ? liveImages[i] : null;

      if (this.isDecorative(cloneImg, liveImg)) {
        // Inline emoji images: keep their meaning as text
        const alt = (cloneImg.getAttribute('alt') || '').trim();
        if (alt && alt.length <= 4) {
          cloneImg.replaceWith(doc.createTextNode(alt));
        } else {
          cloneImg.remove();
        }
        return;
      }

      // The largest srcset candidate looks best on a page of its own; otherwise the
      // URL the browser actually loaded; otherwise whatever the attributes offer
      const src =
        this.pickLargestSrcset(cloneImg, baseUrl) ||
        (liveImg && !this.isPreview(liveImg, cloneImg) && this.usableLiveSrc(liveImg)) ||
        this.pickFromAttributes(cloneImg, baseUrl);
      if (src) {
        cloneImg.setAttribute('src', src);
        cloneImg.removeAttribute('srcset');
        cloneImg.removeAttribute('sizes');
      }
    });
  }

  /** Best image URL from an element's own attributes (no live layout needed). */
  public static pickFromAttributes(img: Element, baseUrl?: string): string | null {
    for (const attr of this.LAZY_SRC_ATTRS) {
      const value = img.getAttribute(attr);
      if (value && !this.isPlaceholder(value)) return this.absolutize(value, baseUrl);
    }
    const fromSrcset = this.pickLargestSrcset(img, baseUrl);
    if (fromSrcset) return fromSrcset;
    const src = img.getAttribute('src');
    if (src && !this.isPlaceholder(src)) return this.absolutize(src, baseUrl);
    return null;
  }

  private static pickLargestSrcset(img: Element, baseUrl?: string): string | null {
    for (const attr of this.LAZY_SRCSET_ATTRS) {
      const value = img.getAttribute(attr);
      const best = value ? this.largestFromSrcset(value) : null;
      if (best && !this.isPlaceholder(best)) return this.absolutize(best, baseUrl);
    }
    return null;
  }

  /** Whether an image is too small to be article content (icon, emoji, pixel). */
  public static isDecorative(img: Element, liveImg?: HTMLImageElement | null): boolean {
    const min = this.MIN_CONTENT_SIZE;
    // A lazy image still showing its 1x1 placeholder says nothing about its real size
    const showingPlaceholder = liveImg
      ? this.isPlaceholder(liveImg.currentSrc || '') || this.isPreview(liveImg, img)
      : false;
    if (liveImg && !showingPlaceholder && liveImg.complete && liveImg.naturalWidth > 0) {
      if (liveImg.naturalWidth <= min && liveImg.naturalHeight <= min) return true;
    }
    const width = parseInt(img.getAttribute('width') || '', 10);
    const height = parseInt(img.getAttribute('height') || '', 10);
    if (width > 0 && height > 0 && width <= min && height <= min) return true;
    if (/\bemoji\b/i.test(img.getAttribute('class') || '')) return true;
    return false;
  }

  /** Placeholder sources used by lazy loaders before the real image loads. */
  public static isPlaceholder(src: string): boolean {
    const value = src.trim();
    if (!value || value === 'about:blank' || value === '#') return true;
    if (isDiagramSrc(value)) return false;
    if (value.startsWith('data:')) {
      // Tiny inline gifs/pngs and inline SVG boxes are placeholders; large data URIs are real
      return value.length < 300 || /^data:image\/svg/i.test(value);
    }
    return /(^|\/)(blank|spacer|placeholder|pixel|transparent)([-_]?\d+(x\d+)?)?\.(gif|png|svg)(\?|$)/i.test(
      value
    );
  }

  /** Caption markup, for captions that say something plain text can't (a formula). */
  public static captionHtml(caption: Element | null): string {
    return caption?.querySelector('math') ? sanitizeReaderHtml(caption.innerHTML) : '';
  }

  /** `<figure class="parsely-figure">` markup for one image. */
  public static renderFigure(src: string, alt: string, caption: string, captionHtml = ''): string {
    if (!isSafeImageSrc(src)) return '';
    const doc = getInertDocument();
    const figure = doc.createElement('figure');
    figure.className = 'parsely-figure';
    const img = doc.createElement('img');
    img.setAttribute('src', src);
    img.setAttribute('alt', alt);
    figure.appendChild(img);
    if (caption.trim()) {
      const figcaption = doc.createElement('figcaption');
      if (captionHtml) figcaption.innerHTML = sanitizeReaderHtml(captionHtml);
      else figcaption.textContent = caption.trim();
      figure.appendChild(figcaption);
    }
    return figure.outerHTML;
  }

  /**
   * Whether the page is still showing a tiny, blurred version of a lazy-loaded image
   * (Naver blog: 80px wide until the image scrolls into view).
   */
  private static isPreview(live: HTMLImageElement, img: Element): boolean {
    if (!(live.naturalWidth > 0 && live.naturalWidth <= this.MAX_PREVIEW_WIDTH)) return false;
    return this.LAZY_SRC_ATTRS.some((attr) => {
      const value = img.getAttribute(attr);
      return (
        !!value &&
        !this.isPlaceholder(value) &&
        this.absolutize(value, live.baseURI) !== live.currentSrc
      );
    });
  }

  private static usableLiveSrc(img: HTMLImageElement): string | null {
    const current = img.currentSrc;
    if (current && !this.isPlaceholder(current)) return current;
    return null;
  }

  private static largestFromSrcset(srcset: string): string | null {
    let best: string | null = null;
    let bestScore = -1;
    for (const candidate of srcset.split(/,\s+/)) {
      const [url, descriptor = '1x'] = candidate.trim().split(/\s+/);
      if (!url) continue;
      const score = parseFloat(descriptor) || 1;
      if (score > bestScore) {
        best = url;
        bestScore = score;
      }
    }
    return best;
  }

  private static absolutize(url: string, baseUrl?: string): string {
    const value = url.trim();
    if (value.startsWith('data:')) return value;
    try {
      return new URL(value, baseUrl || window.location.href).href;
    } catch {
      return value;
    }
  }
}
