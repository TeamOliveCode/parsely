import type { SearchResult, ArticleEntry } from '../../types';

export class MarkdownExporter {
  static export(results: SearchResult[], articleIndex: ArticleEntry[]): string {
    // Group results by article URL
    const grouped = new Map<string, SearchResult[]>();
    for (const result of results) {
      const existing = grouped.get(result.url) || [];
      existing.push(result);
      grouped.set(result.url, existing);
    }

    const lines: string[] = [];
    lines.push('# Parsely - Thought Collection');
    lines.push('');
    lines.push(
      `Exported on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`
    );
    lines.push('');

    for (const [url, items] of grouped) {
      const article = articleIndex.find((a) => a.url === url);
      const title = article?.title || url;

      lines.push('---');
      lines.push('');
      lines.push(`## ${title}`);
      lines.push('');
      lines.push(`**URL:** ${url}`);
      if (article?.siteName) {
        lines.push(`**Source:** ${article.siteName}`);
      }
      lines.push('');

      // Group by type within article
      const memos = items.filter((i) => i.type === 'memo');
      const notes = items.filter((i) => i.type === 'note');
      const bookmarks = items.filter((i) => i.type === 'bookmark');
      const pageMemos = items.filter((i) => i.type === 'page_memo');

      if (memos.length > 0) {
        lines.push('### Memos');
        lines.push('');
        for (const memo of memos) {
          lines.push(`- **${memo.context}:** ${memo.text}`);
        }
        lines.push('');
      }

      if (notes.length > 0) {
        lines.push('### Highlights');
        lines.push('');
        for (const note of notes) {
          lines.push(`- > "${note.context}"`);
          if (note.text) lines.push(`  ${note.text}`);
          lines.push('');
        }
      }

      if (bookmarks.length > 0) {
        lines.push('### Bookmarks');
        lines.push('');
        for (const bookmark of bookmarks) {
          lines.push(`- ${bookmark.context}: "${bookmark.text}"`);
        }
        lines.push('');
      }

      if (pageMemos.length > 0) {
        lines.push('### Page Memos');
        lines.push('');
        for (const pageMemo of pageMemos) {
          lines.push(`- > "${pageMemo.context}"`);
          if (pageMemo.text !== pageMemo.context) {
            lines.push(`  ${pageMemo.text}`);
          }
          lines.push('');
        }
      }
    }

    return lines.join('\n');
  }

  static download(content: string, filename: string = 'parsely-thoughts.md') {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
