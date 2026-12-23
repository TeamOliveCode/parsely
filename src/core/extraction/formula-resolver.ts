import { cleanMath } from './mathml';

/** What each formula renderer puts around one formula, outermost element first. */
const FORMULA_WRAPPERS = [
  // Wikipedia: hidden MathML next to a picture of the formula
  '.mwe-math-element',
  // KaTeX: hidden MathML next to positioned spans
  '.katex-display',
  '.katex',
  // MathJax 3 and 4
  'mjx-container',
  // MathJax 2, one wrapper per output format
  '.MathJax_Display',
  '.MathJax_SVG_Display',
  '.MJXc-display',
  '.MathJax_MathML',
  '.MathJax',
  '.MathJax_SVG',
  '.MathJax_CHTML',
].join(', ');

const DISPLAY_WRAPPERS =
  '.mwe-math-element-block, .katex-display, .MathJax_Display, .MathJax_SVG_Display, .MJXc-display, mjx-container[display="true"]';

/** Block elements in which a lone formula is a displayed one. Table cells and list items aren't. */
const PARAGRAPH_LIKE = new Set(['p', 'dd', 'div', 'center']);

/**
 * Replaces every rendered formula under `root` with one clean `<math>` element.
 *
 * Renderers show a formula twice: as positioned spans or a picture for the eye, and as
 * MathML for screen readers, hidden with CSS. Only the second one means anything
 * outside of the page.
 */
export function resolveFormulas(root: ParentNode): void {
  root.querySelectorAll(FORMULA_WRAPPERS).forEach((wrapper) => {
    // Wikipedia also puts the class on the <math> element itself
    if (wrapper.localName === 'math' || !root.contains(wrapper)) return;
    // MathJax 2 keeps a fold-out of the formula in elements with the same names
    const math = findMath(wrapper);
    if (!math) {
      const tex = findTex(wrapper);
      if (tex) wrapper.replaceWith(codeElement(wrapper.ownerDocument, tex));
      return;
    }
    if (isDisplayWrapper(wrapper)) math.setAttribute('display', 'block');
    wrapper.replaceWith(math);
  });

  // MathJax 2 leaves the source and an empty preview next to each formula
  root.querySelectorAll('.MathJax_Preview').forEach((preview) => preview.remove());

  root.querySelectorAll('math').forEach((math) => {
    if (math.parentElement?.closest('math')) return;
    const clean = cleanMath(math, math.ownerDocument);
    if (!clean) {
      math.remove();
      return;
    }
    if (isAlone(math)) clean.setAttribute('display', 'block');
    math.replaceWith(clean);
  });
}

function findMath(wrapper: Element): Element | null {
  const inside = wrapper.querySelector('math');
  if (inside) return inside;
  // MathJax 2 without its accessibility extension: MathML source in an attribute
  const holder = wrapper.matches('[data-mathml]')
    ? wrapper
    : wrapper.querySelector('[data-mathml]');
  const source = holder?.getAttribute('data-mathml');
  if (!source) return null;
  // Copied element by element afterwards, and this document never runs anything
  return new DOMParser().parseFromString(source, 'text/html').querySelector('math');
}

/** TeX source, for the rare page whose formulas come without MathML. */
function findTex(wrapper: Element): string | null {
  const latex =
    wrapper.getAttribute('data-latex') ||
    wrapper.querySelector('[data-latex]')?.getAttribute('data-latex') ||
    wrapper.querySelector('annotation[encoding*="tex" i]')?.textContent ||
    wrapper
      .querySelector('.mwe-math-fallback-image-inline, .mwe-math-fallback-image-display')
      ?.getAttribute('alt');
  if (latex) return latex.trim();
  // MathJax 2: <span id="MathJax-Element-1-Frame"> … <script type="math/tex" id="MathJax-Element-1">
  const next = wrapper.nextElementSibling;
  if (next?.localName === 'script' && /^math\/tex/.test(next.getAttribute('type') || '')) {
    return (next.textContent || '').trim() || null;
  }
  return null;
}

function codeElement(doc: Document, text: string): Element {
  const code = doc.createElement('code');
  code.textContent = text;
  return code;
}

function isDisplayWrapper(wrapper: Element): boolean {
  return wrapper.matches(DISPLAY_WRAPPERS) || wrapper.querySelector(DISPLAY_WRAPPERS) !== null;
}

/** A formula that is all its paragraph holds is a displayed one, however it is marked up. */
function isAlone(math: Element): boolean {
  let node: Element = math;
  while (node.parentElement) {
    const parent = node.parentElement;
    for (const sibling of Array.from(parent.childNodes)) {
      if (sibling === node) continue;
      if (sibling.nodeType === Node.ELEMENT_NODE) return false;
      if (sibling.nodeType === Node.TEXT_NODE && (sibling.textContent || '').trim()) return false;
    }
    if (PARAGRAPH_LIKE.has(parent.localName)) return true;
    if (parent.localName !== 'span') return false;
    node = parent;
  }
  return false;
}
