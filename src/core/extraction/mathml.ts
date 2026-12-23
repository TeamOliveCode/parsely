/**
 * Formulas in reader content, kept as presentation MathML: browsers draw it without
 * a script or web font.
 *
 * Page markup is never copied. `cleanMath` builds a new tree from a short list of
 * presentation tags and checked attribute values, with plain text in the leaves, so
 * nothing in a formula can carry HTML, a link, a style or a script.
 */

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

/** Tags whose children are other MathML elements. */
const LAYOUT_TAGS = new Set([
  'mrow',
  'mfrac',
  'msqrt',
  'mroot',
  'mstyle',
  'merror',
  'mpadded',
  'mphantom',
  'menclose',
  'msub',
  'msup',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'mmultiscripts',
  'mprescripts',
  'none',
  'mtable',
  'mtr',
  'mlabeledtr',
  'mtd',
]);

/** Tags that hold the formula's text. */
const TOKEN_TAGS = new Set(['mi', 'mn', 'mo', 'mtext', 'ms']);

/** Dropped with their content: the TeX source, other encodings, non-MathML content. */
const DROPPED_TAGS = new Set([
  'annotation',
  'annotation-xml',
  'mglyph',
  'malignmark',
  'maligngroup',
  'script',
  'style',
  'template',
  'svg',
  'img',
  'iframe',
  'object',
  'embed',
]);

const BOOLEAN = /^(true|false)$/;
// Up to 99 units: enough for any formula, too little to push the page apart
const LENGTH = /^[+-]?(\d{1,2}(\.\d{1,6})?|\.\d{1,6})(em|ex|px|pt|mu|%)?$/;
const COUNT = /^\d{1,2}$/;

const ATTRIBUTES: Record<string, RegExp> = {
  displaystyle: BOOLEAN,
  scriptlevel: /^[+-]?\d$/,
  stretchy: BOOLEAN,
  symmetric: BOOLEAN,
  largeop: BOOLEAN,
  movablelimits: BOOLEAN,
  fence: BOOLEAN,
  separator: BOOLEAN,
  accent: BOOLEAN,
  accentunder: BOOLEAN,
  form: /^(prefix|infix|postfix)$/,
  dir: /^(ltr|rtl)$/,
  notation: /^[a-z ]{1,60}$/,
  linethickness: LENGTH,
  lspace: LENGTH,
  rspace: LENGTH,
  minsize: LENGTH,
  maxsize: LENGTH,
  voffset: LENGTH,
  width: LENGTH,
  height: LENGTH,
  depth: LENGTH,
  columnspan: COUNT,
  rowspan: COUNT,
};
// Relative widths depend on the page's layout ("100%" for an equation with a number)
const SPACING_TAGS = new Set(['mspace', 'mpadded']);

// MathML 3 names for spaces, which browsers no longer know
const NAMED_SPACES: Record<string, string> = {
  veryverythinmathspace: '0.056em',
  verythinmathspace: '0.111em',
  thinmathspace: '0.167em',
  mediummathspace: '0.222em',
  thickmathspace: '0.278em',
  verythickmathspace: '0.333em',
  veryverythickmathspace: '0.389em',
};

/** A new, safe `<math>` element with the same formula, or null if it has no text. */
export function cleanMath(source: Element, doc: Document): Element | null {
  const math = doc.createElementNS(MATHML_NS, 'math');
  if (isDisplayMath(source)) math.setAttribute('display', 'block');
  const displayStyle = source.getAttribute('displaystyle');
  if (displayStyle && BOOLEAN.test(displayStyle)) math.setAttribute('displaystyle', displayStyle);

  copyChildren(source, math, source.getAttribute('mathvariant') || '');
  return (math.textContent || '').trim() ? math : null;

  function copyChildren(from: Element, to: Element, variant: string): void {
    for (const child of Array.from(from.children)) {
      const copy = copyElement(child, variant);
      if (copy) to.appendChild(copy);
    }
  }

  function copyElement(el: Element, inherited: string): Node | null {
    // Some pages build formulas without the MathML namespace, or with a prefix
    const tag = el.localName.toLowerCase().replace(/^\w+:/, '');
    if (DROPPED_TAGS.has(tag)) return null;
    const variant = el.getAttribute('mathvariant') || inherited;

    if (TOKEN_TAGS.has(tag)) {
      const token = doc.createElementNS(MATHML_NS, tag);
      copyAttributes(el, token);
      const text = tokenText(el);
      if (variant === 'normal') {
        if (tag === 'mi') token.setAttribute('mathvariant', 'normal');
        token.textContent = text;
      } else {
        token.textContent = variant ? styledLetters(text, variant) : text;
      }
      return token;
    }

    if (tag === 'mspace') {
      const space = doc.createElementNS(MATHML_NS, tag);
      copyAttributes(el, space);
      return space;
    }

    if (tag === 'mfenced') return expandFences(el, variant);

    if (LAYOUT_TAGS.has(tag)) {
      const layout = doc.createElementNS(MATHML_NS, tag);
      copyAttributes(el, layout);
      if (tag === 'mtd') copyAlignment(el, layout);
      copyChildren(el, layout, variant);
      return layout;
    }

    // `semantics`, `maction` and unknown wrappers: only the formula inside
    const row = doc.createElementNS(MATHML_NS, 'mrow');
    if (tag === 'maction') {
      const shown = parseInt(el.getAttribute('selection') || '1', 10) || 1;
      const part = el.children[shown - 1] ?? el.children[0];
      return part ? copyElement(part, variant) : null;
    }
    copyChildren(el, row, variant);
    if (row.childNodes.length === 1) return row.firstChild;
    return row.childNodes.length > 0 || isSlotted(el) ? row : null;
  }

  /** `<mfenced>` is gone from browsers: write out its brackets and separators. */
  function expandFences(el: Element, variant: string): Element {
    const row = doc.createElementNS(MATHML_NS, 'mrow');
    const operator = (text: string, form?: string) => {
      const mo = doc.createElementNS(MATHML_NS, 'mo');
      if (form) mo.setAttribute('form', form);
      mo.textContent = text;
      row.appendChild(mo);
    };
    const separators = Array.from((el.getAttribute('separators') ?? ',').replace(/\s+/g, ''));
    operator((el.getAttribute('open') ?? '(').trim(), 'prefix');
    Array.from(el.children).forEach((child, i) => {
      if (i > 0 && separators.length > 0) operator(separators[Math.min(i, separators.length) - 1]);
      const copy = copyElement(child, variant);
      if (copy) row.appendChild(copy);
    });
    operator((el.getAttribute('close') ?? ')').trim(), 'postfix');
    return row;
  }
}

/** Whether a formula is set on its own line. */
export function isDisplayMath(math: Element): boolean {
  return (
    math.getAttribute('display') === 'block' ||
    math.getAttribute('mode') === 'display' ||
    math.classList.contains('mwe-math-element-block')
  );
}

/**
 * Weight of a formula on top of its characters. A display formula takes a few lines
 * however short it is, and a matrix or a set of equations takes one per row.
 */
export function mathExtraWeight(math: Element): number {
  if (!isDisplayMath(math)) return 0;
  return 60 + 60 * Math.max(0, math.querySelectorAll('mtr').length - 1);
}

function copyAttributes(from: Element, to: Element): void {
  const tag = to.localName;
  for (const [name, allowed] of Object.entries(ATTRIBUTES)) {
    let value = from.getAttribute(name)?.trim();
    if (!value) continue;
    value = NAMED_SPACES[value] ?? value;
    if (!allowed.test(value)) continue;
    if ((name === 'width' || name === 'height' || name === 'depth') && !SPACING_TAGS.has(tag)) {
      continue;
    }
    if (name === 'notation' && tag !== 'menclose') continue;
    // MathML has no "mu" unit; there are 18 to an em
    to.setAttribute(
      name,
      value.endsWith('mu') ? `${(parseFloat(value) / 18).toFixed(3)}em` : value
    );
  }
}

/**
 * Browsers ignore `columnalign`, which lines up equations at their "=". Written on each
 * cell, the reader's own stylesheet can apply it.
 */
function copyAlignment(cell: Element, to: Element): void {
  const row = cell.parentElement;
  const table = row?.parentElement;
  if (!row || !table) return;
  const column = Array.from(row.children).indexOf(cell);
  // Wikipedia has turned the attribute into class names
  const byClass = /columnalign-([lr])(?![\w-])/.exec(cell.getAttribute('class') || '')?.[1];
  const own = cell.getAttribute('columnalign') ?? (byClass && { l: 'left', r: 'right' }[byClass]);
  const list = (row.getAttribute('columnalign') || table.getAttribute('columnalign') || '')
    .trim()
    .split(/\s+/);
  // The last value applies to the remaining columns
  const align = own ?? list[Math.min(column, list.length - 1)];
  if (align === 'left' || align === 'right') to.setAttribute('columnalign', align);
}

/** Text of a leaf element. Markup in it is reduced to its text. */
function tokenText(el: Element): string {
  let text = '';
  el.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent || '';
    else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as Element;
      if (!DROPPED_TAGS.has(child.localName.toLowerCase())) text += tokenText(child);
    }
  });
  return text;
}

/** Whether an element's position has a meaning (numerator, exponent), even if it's empty. */
function isSlotted(el: Element): boolean {
  return /^(mfrac|mroot|msub|msup|msubsup|munder|mover|munderover|mmultiscripts)$/i.test(
    el.parentElement?.localName ?? ''
  );
}

// ---------------------------------------------------------------------------
// Letter styles

// First code point of A–Z, a–z and 0–9 in each style (0: the style has no digits)
const LETTER_STYLES: Record<string, [number, number, number]> = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce],
  italic: [0x1d434, 0x1d44e, 0],
  'bold-italic': [0x1d468, 0x1d482, 0],
  'double-struck': [0x1d538, 0x1d552, 0x1d7d8],
  script: [0x1d49c, 0x1d4b6, 0],
  'bold-script': [0x1d4d0, 0x1d4ea, 0],
  fraktur: [0x1d504, 0x1d51e, 0],
  'bold-fraktur': [0x1d56c, 0x1d586, 0],
  'sans-serif': [0x1d5a0, 0x1d5ba, 0x1d7e2],
  'bold-sans-serif': [0x1d5d4, 0x1d5ee, 0x1d7ec],
  'sans-serif-italic': [0x1d608, 0x1d622, 0],
  'sans-serif-bold-italic': [0x1d63c, 0x1d656, 0],
  monospace: [0x1d670, 0x1d68a, 0x1d7f6],
};
const GREEK_STYLES: Record<string, [number, number]> = {
  bold: [0x1d6a8, 0x1d6c2],
  italic: [0x1d6e2, 0x1d6fc],
  'bold-italic': [0x1d71c, 0x1d736],
};
// Letters that had a code point before the styled alphabets were added
const EARLIER_LETTERS: Record<string, Record<string, string>> = {
  italic: { h: 'ℎ' },
  'double-struck': { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
  script: {
    B: 'ℬ',
    E: 'ℰ',
    F: 'ℱ',
    H: 'ℋ',
    I: 'ℐ',
    L: 'ℒ',
    M: 'ℳ',
    R: 'ℛ',
    e: 'ℯ',
    g: 'ℊ',
    o: 'ℴ',
  },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
};

/**
 * Browsers only know `mathvariant="normal"`. For the other styles (ℝ, 𝐱, ℱ) the letter
 * itself has to be the styled one, or a formula would show a plain R.
 */
function styledLetters(text: string, variant: string): string {
  const latin = LETTER_STYLES[variant];
  if (!latin) return text;
  const greek = GREEK_STYLES[variant];
  let result = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    let styled = 0;
    if (EARLIER_LETTERS[variant]?.[char]) {
      result += EARLIER_LETTERS[variant][char];
      continue;
    }
    if (code >= 0x41 && code <= 0x5a) styled = latin[0] + code - 0x41;
    else if (code >= 0x61 && code <= 0x7a) styled = latin[1] + code - 0x61;
    else if (code >= 0x30 && code <= 0x39 && latin[2]) styled = latin[2] + code - 0x30;
    else if (greek && code >= 0x391 && code <= 0x3a9) styled = greek[0] + code - 0x391;
    else if (greek && code >= 0x3b1 && code <= 0x3c9) styled = greek[1] + code - 0x3b1;
    result += styled ? String.fromCodePoint(styled) : char;
  }
  return result;
}
