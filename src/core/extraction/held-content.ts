/**
 * Keeps content safe while the article is being extracted.
 *
 * Readability throws away frames, classes and anything it takes for clutter, and it
 * scores a page by its text. So formulas, videos and drawings leave the copy of the
 * page before it runs, each replaced by a short token of private-use characters, and
 * come back into the finished article.
 */
export class HeldContent {
  private static readonly EDGE = '\uE011';
  // Makes a block's token long enough to count as a paragraph, not as a stray label
  private static readonly FILLER = '\uE012';
  private static readonly BLOCK_LENGTH = 90;

  private readonly items: Array<{ html: string; text: string }> = [];
  // The page can't know the token, so it can't place one itself
  private readonly key = Math.random().toString(36).slice(2, 10);

  /** Token for something that belongs in a line of text. */
  public hold(html: string, text = ''): string {
    this.items.push({ html, text });
    return `${HeldContent.EDGE}${this.key}-${this.items.length - 1}${HeldContent.EDGE}`;
  }

  /** Token for something that takes a paragraph of its own. */
  public holdBlock(html: string, text = ''): string {
    const token = this.hold(html, text);
    const filler = HeldContent.FILLER.repeat(HeldContent.BLOCK_LENGTH);
    return token.slice(0, -1) + filler + HeldContent.EDGE;
  }

  public restoreHtml(html: string): string {
    // A token's own wrapper isn't needed any more
    const wrapped = new RegExp(`<span>(${this.pattern()})</span>`, 'g');
    return this.replace(html.replace(wrapped, '$1'), (item) => item.html);
  }

  /** The same for plain text such as the title: only the words come back. */
  public restoreText(text: string): string {
    return this.replace(text, (item) => item.text);
  }

  private replace(value: string, restore: (item: { html: string; text: string }) => string) {
    if (this.items.length === 0 || !value.includes(HeldContent.EDGE)) return value;
    return value.replace(new RegExp(this.pattern(), 'g'), (token) => {
      const index = parseInt(token.slice(token.indexOf('-') + 1), 10);
      const item = this.items[index];
      return item ? restore(item) : '';
    });
  }

  private pattern(): string {
    return `${HeldContent.EDGE}${this.key}-\\d+${HeldContent.FILLER}*${HeldContent.EDGE}`;
  }
}
