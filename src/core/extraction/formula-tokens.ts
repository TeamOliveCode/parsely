import { textWeight } from './html-utils';
import { mathExtraWeight } from './mathml';

/**
 * Stands in for formulas while text around them is cleaned up, measured and split.
 *
 * Each `<math>` becomes one short token, so no step can change what a formula says or
 * cut it in half at a "." or "!" of its own. Measuring still counts the real formula.
 */
export class FormulaTokens {
  /** First character of a token, for patterns that ask what a sentence may start with. */
  public static readonly MARK = '\uE00B';
  private static readonly TOKEN = /\uE00B(\d+)\uE00B/g;
  private static readonly ONLY_FORMULAS = /^(\uE00B\d+\uE00B[\s.,;:]*)+$/;

  private readonly formulas: Array<{ html: string; text: string; extraWeight: number }> = [];

  /** Replace every formula under `root` with a token. `restore` returns it as `render` wrote it. */
  public replaceIn(root: Element, render: (math: Element) => string): void {
    root.querySelectorAll('math').forEach((math) => {
      const token = `${FormulaTokens.MARK}${this.formulas.length}${FormulaTokens.MARK}`;
      this.formulas.push({
        html: render(math),
        text: (math.textContent || '').replace(/\s+/g, ' ').trim(),
        extraWeight: mathExtraWeight(math),
      });
      math.replaceWith(math.ownerDocument.createTextNode(token));
    });
  }

  public restore(html: string): string {
    return html.replace(
      FormulaTokens.TOKEN,
      (_, index: string) => this.formulas[Number(index)]?.html ?? ''
    );
  }

  /** The text as the reader will see it, for length checks. */
  public visibleText(text: string): string {
    return text.replace(
      FormulaTokens.TOKEN,
      (_, index: string) => this.formulas[Number(index)]?.text ?? ''
    );
  }

  public weigh(text: string): number {
    let extra = 0;
    for (const [, index] of text.matchAll(FormulaTokens.TOKEN)) {
      extra += this.formulas[Number(index)]?.extraWeight ?? 0;
    }
    return textWeight(this.visibleText(text)) + extra;
  }

  /** Whether a paragraph is one or more formulas and nothing else but punctuation. */
  public isOnlyFormulas(text: string): boolean {
    return FormulaTokens.ONLY_FORMULAS.test(text);
  }
}
