/**
 * Shared look of the reader, page memos and dashboard.
 *
 * The two greens are the app icon's: `leaf` marks where the reader is or what is
 * switched on, `stem` is its quiet companion. `marker` is highlighter ink and is only
 * ever put behind text the reader highlighted.
 *
 * Sizes are in px on purpose: the reader lives inside other sites, and `rem` would
 * follow each site's own root font size.
 */
export const LEAF = '#9ae2a8';
export const STEM = '#43654c';

export const UI_FONT =
  "system-ui, -apple-system, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

/** Highlighted text looks marked with a pen: the ink hugs each line of the words. */
export const MARK_STYLES = `
  mark {
    background: #f0da78; color: #23261f; padding: 0.12em 0.25em;
    -webkit-box-decoration-break: clone; box-decoration-break: clone;
  }
`;

/** Tokens for surfaces that sit on a dark ground. */
export const DARK_TOKENS = `
  --leaf: ${LEAF};
  --stem: ${STEM};
  --text: #ededea;
  --text-soft: rgba(237, 237, 234, 0.68);
  --text-faint: rgba(237, 237, 234, 0.46);
  --surface: #262a27;
  --field: rgba(255, 255, 255, 0.07);
  --line: rgba(237, 237, 234, 0.14);
  --danger: #f2a097;
  --ui-font: ${UI_FONT};
`;

const HANGUL_SERIF =
  "'Noto Serif KR', 'Noto Serif CJK KR', 'Nanum Myeongjo', 'AppleMyungjo', 'Batang'";
const HANGUL_SANS =
  "'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Noto Sans CJK KR', 'Malgun Gothic'";

export const hasHangul = (text: string): boolean => /[\uAC00-\uD7A3]/.test(text);

/**
 * Font stack for reading. Korean faces are named only for Korean text: left to itself a
 * browser may pick a brush script for bold Hangul, while Japanese and Chinese text has to
 * keep the browser's own choice.
 */
export function readingFont(
  isKorean: boolean,
  latin = "'Charter', 'Georgia'",
  generic: 'serif' | 'sans-serif' = 'serif'
): string {
  const hangul = generic === 'serif' ? HANGUL_SERIF : HANGUL_SANS;
  return [latin, ...(isKorean ? [hangul] : []), generic].join(', ');
}
