import { ProgressStorage } from '../storage/progress-storage';
import type {
  ArticleEntry,
  SearchResult,
  DashboardFilters,
  Memo,
  HighlightNote,
  Bookmark,
  PageMemo,
} from '../../types';

interface ArticleData {
  memos: Memo[];
  notes: HighlightNote[];
  bookmarks: Bookmark[];
  pageMemos: PageMemo[];
  progress: number | null;
}

export class SearchEngine {
  private cache: Map<string, ArticleData> = new Map();

  async search(
    query: string,
    filters: DashboardFilters,
    articleIndex: ArticleEntry[]
  ): Promise<SearchResult[]> {
    const lowerQuery = query.toLowerCase();

    // 1. Filter article index by date and URL
    let filteredArticles = articleIndex;

    if (filters.articleUrl) {
      filteredArticles = filteredArticles.filter((a) => a.url === filters.articleUrl);
    }

    if (filters.dateRange.start || filters.dateRange.end) {
      filteredArticles = filteredArticles.filter((a) => {
        if (filters.dateRange.start && a.lastActivityAt < filters.dateRange.start) return false;
        if (filters.dateRange.end && a.lastActivityAt > filters.dateRange.end) return false;
        return true;
      });
    }

    // 2. Load data for filtered articles (with cache)
    const results: SearchResult[] = [];

    for (const article of filteredArticles) {
      const data = await this.loadArticleData(article.url);

      // 3. Filter by type and search query
      if (filters.types.length === 0 || filters.types.includes('memo')) {
        for (const memo of data.memos) {
          if (!lowerQuery || memo.text.toLowerCase().includes(lowerQuery)) {
            results.push({
              type: 'memo',
              url: article.url,
              articleTitle: article.title,
              text: memo.text,
              context: `Paragraph ${memo.paragraphIndex + 1}`,
              createdAt: memo.createdAt,
              paragraphIndex: memo.paragraphIndex,
            });
          }
        }
      }

      if (filters.types.length === 0 || filters.types.includes('note')) {
        for (const note of data.notes) {
          const searchText = `${note.selectedText} ${note.note}`;
          if (!lowerQuery || searchText.toLowerCase().includes(lowerQuery)) {
            results.push({
              type: 'note',
              url: article.url,
              articleTitle: article.title,
              text: note.note,
              context: note.selectedText,
              createdAt: note.createdAt,
              paragraphIndex: note.paragraphIndex,
            });
          }
        }
      }

      if (filters.types.length === 0 || filters.types.includes('bookmark')) {
        for (const bookmark of data.bookmarks) {
          if (!lowerQuery || bookmark.paragraphPreview.toLowerCase().includes(lowerQuery)) {
            results.push({
              type: 'bookmark',
              url: article.url,
              articleTitle: article.title,
              text: bookmark.paragraphPreview,
              context: `Paragraph ${bookmark.paragraphIndex + 1}`,
              createdAt: bookmark.createdAt,
              paragraphIndex: bookmark.paragraphIndex,
            });
          }
        }
      }

      if (filters.types.length === 0 || filters.types.includes('page_memo')) {
        for (const pageMemo of data.pageMemos) {
          const searchText = `${pageMemo.selectedText} ${pageMemo.note}`;
          if (!lowerQuery || searchText.toLowerCase().includes(lowerQuery)) {
            results.push({
              type: 'page_memo',
              url: article.url,
              articleTitle: article.title,
              text: pageMemo.note || pageMemo.selectedText,
              context: pageMemo.selectedText,
              createdAt: pageMemo.createdAt,
            });
          }
        }
      }
    }

    // 5. Sort by createdAt descending
    results.sort((a, b) => b.createdAt - a.createdAt);

    return results;
  }

  private async loadArticleData(url: string): Promise<ArticleData> {
    if (this.cache.has(url)) {
      return this.cache.get(url)!;
    }
    const data = await ProgressStorage.getArticleData(url);
    this.cache.set(url, data);
    return data;
  }

  clearCache() {
    this.cache.clear();
  }
}
