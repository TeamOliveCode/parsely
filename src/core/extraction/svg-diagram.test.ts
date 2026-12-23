import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDiagramSrc, isSafeImageSrc } from './html-utils';
import { areLayers, drawDiagram, isDiagram } from './svg-diagram';

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height } as DOMRect;
}

/** jsdom has no layout: every element gets the box in its `data-box`, or its parent's. */
function layOut(html: string): Element[] {
  document.body.innerHTML = html;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = this.closest('[data-box]')?.getAttribute('data-box');
    const [x, y, w, h] = (box ?? '0 0 0 0').split(' ').map(Number);
    return rect(x, y, w, h);
  });
  return Array.from(document.body.querySelectorAll('svg'));
}

/** The picture as a document, the way an <img> would read it. */
function open(src: string): Document {
  const svg = new DOMParser().parseFromString(
    decodeURIComponent(src.slice(src.indexOf(',') + 1)),
    'image/svg+xml'
  );
  expect(svg.querySelector('parsererror')).toBeNull();
  return svg;
}

const draw = (html: string) => open(drawDiagram(layOut(html))!.src);

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('isDiagram', () => {
  const chart = '<text>Sales</text><rect width="1" height="1"/>';

  it('takes large drawings with text, a name, a caption or enough shapes', () => {
    const [text, name, figure, shapes] = layOut(
      `<svg data-box="0 0 400 200">${chart}</svg>` +
        '<svg data-box="0 0 400 200" aria-label="Flow"><path d="M0 0"/></svg>' +
        '<figure><svg data-box="0 0 400 200"><path d="M0 0"/></svg></figure>' +
        `<svg data-box="0 0 400 200">${'<path d="M0 0"/>'.repeat(9)}</svg>`
    );
    for (const svg of [text, name, figure, shapes]) expect(isDiagram(svg)).toBe(true);
  });

  it('leaves out icons, decoration, controls and rendered formulas', () => {
    const svgs = layOut(
      `<svg data-box="0 0 24 24">${chart}</svg>` +
        '<svg data-box="0 0 900 200"><path d="M0 0"/></svg>' +
        `<svg data-box="0 0 900 200" aria-hidden="true">${chart}</svg>` +
        `<button><svg data-box="0 0 400 200">${chart}</svg></button>` +
        `<a href="/"><svg data-box="0 0 400 200">${chart}</svg></a>` +
        `<mjx-container><svg data-box="0 0 400 200">${chart}</svg></mjx-container>`
    );
    expect(svgs.map(isDiagram)).toEqual(svgs.map(() => false));
  });
});

describe('drawDiagram', () => {
  it('makes an image address that the reader accepts', () => {
    const diagram = drawDiagram(
      layOut(
        '<svg data-box="0 0 400 200" aria-label="Sales"><text x="5" y="9">50% <tspan>한글</tspan></text></svg>'
      )
    );
    expect(diagram?.alt).toBe('Sales');
    expect(isDiagramSrc(diagram!.src)).toBe(true);
    expect(isSafeImageSrc(diagram!.src)).toBe(true);
    expect(open(diagram!.src).documentElement.textContent).toBe('50% 한글');
  });

  it('keeps shapes with the styles that the page gives them', () => {
    const svg = draw(
      '<style>.bar { fill: rgb(1, 2, 3); }</style><svg data-box="0 0 400 200" viewBox="0 0 40 20"><g transform="translate(1,2)"><rect class="bar" width="4" height="5"/></g><path d="M0 0L5 5" stroke="red"/></svg>'
    );
    expect(svg.querySelector('rect:not(svg > rect)')?.getAttribute('class')).toBeNull();
    expect(svg.querySelector('g rect')?.getAttribute('width')).toBe('4');
    expect(svg.querySelector('g')?.getAttribute('transform')).toBe('translate(1,2)');
    expect(svg.querySelector('path')?.getAttribute('stroke')).toBe('red');
    expect(svg.querySelector('svg svg')?.getAttribute('viewBox')).toBe('0 0 40 20');
  });

  it('keeps the ids of layered drawings apart', () => {
    const svgs = layOut(
      '<svg data-box="0 0 400 200"><defs><marker id="m"><path d="M0 0"/></marker></defs><path d="M1 1" marker-end="url(#m)"/></svg><svg data-box="10 0 400 200"><defs><path id="m" d="M2 2"/></defs><use href="#m"/></svg>'
    );
    expect(areLayers(svgs[0], svgs[1])).toBe(true);
    const svg = open(drawDiagram(svgs)!.src);
    expect(svg.querySelector('marker')?.id).toBe('l0-m');
    expect(svg.querySelector('[marker-end]')?.getAttribute('marker-end')).toBe('url(#l0-m)');
    expect(svg.querySelector('use')?.getAttribute('href')).toBe('#l1-m');
  });

  it('writes HTML labels as text', () => {
    const svg = draw(
      '<svg data-box="0 0 400 200"><foreignObject x="10" y="10" width="100" height="20"><div>Start<img src="x" onerror="alert(1)"></div></foreignObject></svg>'
    );
    expect(svg.querySelector('text')?.textContent).toBe('Start');
    expect(svg.querySelector('foreignObject, img, div')).toBeNull();
  });

  it('gives up on a nearly empty layer', () => {
    const svgs = layOut(
      '<svg data-box="0 0 400 200"><text data-box="5 5 60 12">drag me</text></svg>'
    );
    expect(drawDiagram(svgs)).toBeNull();
  });

  it('leaves out scripts, handlers, links and anything loaded from elsewhere', () => {
    const src = drawDiagram(
      layOut(`<svg data-box="0 0 400 200" onload="alert(1)">
        <script>alert(1)</script>
        <style>@import url(//evil.test/a.css);</style>
        <text onclick="alert(1)">label</text>
        <a href="javascript:alert(1)" xlink:href="javascript:alert(1)"><rect width="5" height="5"/></a>
        <image href="https://evil.test/a.png" xlink:href="https://evil.test/b.png"/>
        <image href="data:image/svg+xml,%3Csvg onload=alert(1)%3E"/>
        <use href="https://evil.test/a.svg#x"/>
        <path d="M0 0" fill="url(https://evil.test/#p)" style="cursor:url(//evil.test/c.png)"/>
        <rect width="1" height="1" x="0&quot; onload=&quot;alert(1)"/>
        <animate attributeName="href" to="javascript:alert(1)"/>
        <set attributeName="onclick" to="alert(1)"/>
        <foreignObject width="10" height="10"><iframe src="//evil.test"></iframe><script>alert(1)</script></foreignObject>
        <filter id="f"><feImage href="//evil.test/a.png"/></filter>
      </svg>`)
    )!.src;
    const text = decodeURIComponent(src);
    expect(text).not.toMatch(/evil|alert|javascript|onload|onclick/i);
    const svg = open(src);
    expect(svg.querySelector('text')?.textContent).toBe('label');
    expect(
      svg.querySelector('script, style, a, image, animate, set, foreignObject, filter')
    ).toBeNull();
    expect(svg.querySelector('use')?.getAttributeNames() ?? []).not.toContain('href');
  });
});

it('turns away the SVG addresses that lazy loaders use', () => {
  expect(
    isSafeImageSrc('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E')
  ).toBe(false);
});
