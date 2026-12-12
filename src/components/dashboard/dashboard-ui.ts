import { SearchEngine } from '../../features/search/search-engine';
import { MarkdownExporter } from '../../features/export/markdown-exporter';
import type { ArticleEntry, SearchResult, DashboardFilters } from '../../types';

export class DashboardUI {
  private root: HTMLElement;
  private articleIndex: ArticleEntry[] = [];
  private searchEngine = new SearchEngine();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private expandedUrls = new Set<string>();
  private articleDataCache = new Map<string, SearchResult[]>();

  private filters: DashboardFilters = {
    types: [],
    dateRange: { start: null, end: null },
    articleUrl: null,
  };

  constructor(root: HTMLElement) {
    this.root = root;
  }

  render(articleIndex: ArticleEntry[]) {
    this.articleIndex = articleIndex.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    this.root.innerHTML = '';

    // Inject global styles
    const style = document.createElement('style');
    style.textContent = this.getStyles();
    document.head.appendChild(style);

    // Build layout
    const wrapper = document.createElement('div');
    wrapper.className = 'dashboard';
    wrapper.innerHTML = `
      <header class="dashboard-header">
        <div class="header-left">
          <h1 class="logo">Parsely</h1>
          <span class="subtitle">Thought Collection</span>
        </div>
        <div class="header-right">
          <div class="search-container">
            <input type="text" class="search-input" placeholder="Search thoughts..." />
          </div>
        </div>
      </header>

      <div class="filters-bar">
        <div class="filter-types">
          <button class="filter-btn active" data-type="">All</button>
          <button class="filter-btn" data-type="memo">Memos</button>
          <button class="filter-btn" data-type="note">Notes</button>
          <button class="filter-btn" data-type="bookmark">Bookmarks</button>
          <button class="filter-btn" data-type="page_memo">Page Memos</button>
        </div>
        <div class="filter-actions">
          <select class="date-filter">
            <option value="all">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <button class="export-btn" title="Export to Markdown">Export</button>
        </div>
      </div>

      <div class="articles-container"></div>

      <div class="empty-state" style="display: none;">
        <div class="empty-icon">📝</div>
        <h3>No thoughts yet</h3>
        <p>Open any article with Parsely and start adding memos, notes, and bookmarks.</p>
      </div>
    `;

    this.root.appendChild(wrapper);
    this.setupEvents(wrapper);
    this.renderArticles(wrapper);
  }

  private setupEvents(wrapper: HTMLElement) {
    // Search
    const searchInput = wrapper.querySelector('.search-input') as HTMLInputElement;
    searchInput?.addEventListener('input', () => {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.performSearch(wrapper, searchInput.value);
      }, 300);
    });

    // Type filters
    wrapper.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = (btn as HTMLElement).dataset.type || '';
        this.handleTypeFilter(wrapper, type);
      });
    });

    // Date filter
    const dateFilter = wrapper.querySelector('.date-filter') as HTMLSelectElement;
    dateFilter?.addEventListener('change', () => {
      this.handleDateFilter(wrapper, dateFilter.value);
    });

    // Export
    const exportBtn = wrapper.querySelector('.export-btn');
    exportBtn?.addEventListener('click', () => this.handleExport(wrapper));
  }

  private handleTypeFilter(wrapper: HTMLElement, type: string) {
    const buttons = wrapper.querySelectorAll('.filter-btn');
    if (type === '') {
      // "All" selected
      this.filters.types = [];
      buttons.forEach((btn) => {
        btn.classList.toggle('active', (btn as HTMLElement).dataset.type === '');
      });
    } else {
      // Toggle specific type
      const allBtn = wrapper.querySelector('.filter-btn[data-type=""]');
      allBtn?.classList.remove('active');

      const typedType = type as 'memo' | 'note' | 'bookmark' | 'page_memo';
      const idx = this.filters.types.indexOf(typedType);
      if (idx >= 0) {
        this.filters.types.splice(idx, 1);
      } else {
        this.filters.types.push(typedType);
      }

      // Update button states
      buttons.forEach((btn) => {
        const btnType = (btn as HTMLElement).dataset.type || '';
        if (btnType === '') {
          btn.classList.toggle('active', this.filters.types.length === 0);
        } else {
          btn.classList.toggle(
            'active',
            this.filters.types.includes(btnType as 'memo' | 'note' | 'bookmark' | 'page_memo')
          );
        }
      });

      // If no types selected, revert to All
      if (this.filters.types.length === 0) {
        allBtn?.classList.add('active');
      }
    }

    this.searchEngine.clearCache();
    const searchInput = wrapper.querySelector('.search-input') as HTMLInputElement;
    this.performSearch(wrapper, searchInput?.value || '');
  }

  private handleDateFilter(wrapper: HTMLElement, value: string) {
    if (value === 'all') {
      this.filters.dateRange = { start: null, end: null };
    } else {
      const days = parseInt(value);
      this.filters.dateRange = {
        start: Date.now() - days * 24 * 60 * 60 * 1000,
        end: null,
      };
    }

    this.searchEngine.clearCache();
    const searchInput = wrapper.querySelector('.search-input') as HTMLInputElement;
    this.performSearch(wrapper, searchInput?.value || '');
  }

  private async performSearch(wrapper: HTMLElement, query: string) {
    const results = await this.searchEngine.search(query, this.filters, this.articleIndex);
    this.articleDataCache.clear();

    // Group results by URL
    for (const r of results) {
      const arr = this.articleDataCache.get(r.url) || [];
      arr.push(r);
      this.articleDataCache.set(r.url, arr);
    }

    this.renderArticles(wrapper);
  }

  private async renderArticles(wrapper: HTMLElement) {
    const container = wrapper.querySelector('.articles-container') as HTMLElement;
    const emptyState = wrapper.querySelector('.empty-state') as HTMLElement;
    if (!container) return;

    // If we have search/filter results cached, use those; otherwise show all articles
    const hasActiveSearch =
      this.articleDataCache.size > 0 ||
      this.filters.types.length > 0 ||
      this.filters.dateRange.start !== null;

    if (hasActiveSearch && this.articleDataCache.size === 0) {
      container.innerHTML = '';
      emptyState.style.display = 'flex';
      emptyState.querySelector('h3')!.textContent = 'No results found';
      emptyState.querySelector('p')!.textContent = 'Try different search terms or filters.';
      return;
    }

    // Determine which articles to show
    let articlesToShow: ArticleEntry[];
    if (hasActiveSearch) {
      articlesToShow = this.articleIndex.filter((a) => this.articleDataCache.has(a.url));
    } else {
      // Filter by date if set
      articlesToShow = this.articleIndex.filter((a) => {
        if (this.filters.dateRange.start && a.lastActivityAt < this.filters.dateRange.start)
          return false;
        if (this.filters.dateRange.end && a.lastActivityAt > this.filters.dateRange.end)
          return false;
        return true;
      });
    }

    if (articlesToShow.length === 0) {
      container.innerHTML = '';
      emptyState.style.display = 'flex';
      if (this.articleIndex.length === 0) {
        emptyState.querySelector('h3')!.textContent = 'No thoughts yet';
        emptyState.querySelector('p')!.textContent =
          'Open any article with Parsely and start adding memos, notes, and bookmarks.';
      } else {
        emptyState.querySelector('h3')!.textContent = 'No results found';
        emptyState.querySelector('p')!.textContent = 'Try different search terms or filters.';
      }
      return;
    }

    emptyState.style.display = 'none';
    container.innerHTML = '';

    for (const article of articlesToShow) {
      const card = this.createArticleCard(article);
      container.appendChild(card);
    }
  }

  private createArticleCard(article: ArticleEntry): HTMLElement {
    const card = document.createElement('div');
    card.className = 'article-card';
    const isExpanded = this.expandedUrls.has(article.url);

    let siteName = article.siteName || '';
    try {
      if (!siteName) siteName = new URL(article.url).hostname;
    } catch {
      /* ignore */
    }

    const date = new Date(article.lastActivityAt).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    const counts: string[] = [];
    if (article.memoCount > 0)
      counts.push(`${article.memoCount} memo${article.memoCount > 1 ? 's' : ''}`);
    if (article.bookmarkCount > 0)
      counts.push(`${article.bookmarkCount} bookmark${article.bookmarkCount > 1 ? 's' : ''}`);
    if (article.noteCount > 0)
      counts.push(`${article.noteCount} note${article.noteCount > 1 ? 's' : ''}`);

    card.innerHTML = `
      <div class="card-header">
        <div class="card-meta">
          <span class="card-site">${this.escapeHtml(siteName)}</span>
          <span class="card-date">${date}</span>
        </div>
        <div class="card-title">${this.escapeHtml(article.title || 'Untitled')}</div>
        <div class="card-footer">
          <span class="card-counts">${counts.join(' · ') || 'No annotations'}</span>
          <div class="card-actions">
            <button class="card-btn open-btn" title="Open in Parsely">Open in Parsely</button>
            <a class="card-btn link-btn" href="${this.escapeHtml(article.url)}" target="_blank" rel="noopener" title="Open original">Link ↗</a>
          </div>
        </div>
      </div>
      <div class="card-details" style="display: ${isExpanded ? 'block' : 'none'};">
        <div class="card-details-loading">Loading...</div>
      </div>
    `;

    // Click to expand/collapse
    const header = card.querySelector('.card-header') as HTMLElement;
    header.addEventListener('click', (e) => {
      // Don't toggle if clicking action buttons
      if ((e.target as HTMLElement).closest('.card-actions')) return;
      this.toggleCardDetails(card, article);
    });

    // Open in Parsely button
    card.querySelector('.open-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      // Navigate to URL and send toggle reader message
      browser.tabs.create({ url: article.url }).then((tab) => {
        // Wait for page to load, then toggle reader
        if (tab.id) {
          setTimeout(() => {
            browser.tabs.sendMessage(tab.id!, { type: 'TOGGLE_READER' }).catch(() => {
              // Content script not loaded yet - that's ok, user can activate manually
            });
          }, 2000);
        }
      });
    });

    // Auto-expand if we have cached search results
    if (isExpanded) {
      this.loadCardDetails(card, article);
    }

    return card;
  }

  private async toggleCardDetails(card: HTMLElement, article: ArticleEntry) {
    const details = card.querySelector('.card-details') as HTMLElement;
    if (!details) return;

    const isVisible = details.style.display !== 'none';
    if (isVisible) {
      details.style.display = 'none';
      this.expandedUrls.delete(article.url);
    } else {
      details.style.display = 'block';
      this.expandedUrls.add(article.url);
      await this.loadCardDetails(card, article);
    }
  }

  private async loadCardDetails(card: HTMLElement, article: ArticleEntry) {
    const details = card.querySelector('.card-details') as HTMLElement;
    if (!details) return;

    // Check if we have cached search results for this article
    let results: SearchResult[];
    if (this.articleDataCache.has(article.url)) {
      results = this.articleDataCache.get(article.url)!;
    } else {
      // Load all data for this article
      results = await this.searchEngine.search(
        '',
        { ...this.filters, articleUrl: article.url },
        this.articleIndex
      );
    }

    if (results.length === 0) {
      details.innerHTML = '<div class="card-details-empty">No annotations found</div>';
      return;
    }

    details.innerHTML = '';
    for (const result of results) {
      const item = document.createElement('div');
      item.className = `detail-item detail-${result.type}`;

      const typeLabel = this.getTypeLabel(result.type);
      const typeClass = `type-${result.type}`;

      item.innerHTML = `
        <span class="detail-type ${typeClass}">${typeLabel}</span>
        <span class="detail-context">${this.escapeHtml(result.context)}</span>
        ${result.text !== result.context ? `<div class="detail-text">${this.escapeHtml(result.text)}</div>` : ''}
      `;
      details.appendChild(item);
    }
  }

  private getTypeLabel(type: string): string {
    switch (type) {
      case 'memo':
        return 'Memo';
      case 'note':
        return 'Note';
      case 'bookmark':
        return 'Bookmark';
      case 'page_memo':
        return 'Page Memo';
      default:
        return type;
    }
  }

  private async handleExport(wrapper: HTMLElement) {
    const searchInput = wrapper.querySelector('.search-input') as HTMLInputElement;
    const query = searchInput?.value || '';

    const results = await this.searchEngine.search(query, this.filters, this.articleIndex);
    if (results.length === 0) return;

    const markdown = MarkdownExporter.export(results, this.articleIndex);
    const dateStr = new Date().toISOString().split('T')[0];
    MarkdownExporter.download(markdown, `parsely-thoughts-${dateStr}.md`);
  }

  private escapeHtml(text: string): string {
    const el = document.createElement('span');
    el.textContent = text;
    return el.innerHTML;
  }

  private getStyles(): string {
    return `
      body {
        background: #000;
        color: #e0e0e0;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }

      .dashboard {
        max-width: 800px;
        margin: 0 auto;
        padding: 40px 24px;
        min-height: 100vh;
      }

      .dashboard-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 32px;
        flex-wrap: wrap;
        gap: 16px;
      }

      .header-left {
        display: flex;
        align-items: baseline;
        gap: 12px;
      }

      .logo {
        font-size: 1.5rem;
        font-weight: 700;
        color: #00ff9f;
      }

      .subtitle {
        font-size: 0.85rem;
        opacity: 0.5;
      }

      .search-container {
        flex-shrink: 0;
      }

      .search-input {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 8px;
        padding: 10px 16px;
        color: #e0e0e0;
        font-size: 0.9rem;
        width: 280px;
        outline: none;
        transition: border-color 0.2s ease;
      }
      .search-input:focus {
        border-color: #00ff9f;
      }
      .search-input::placeholder {
        color: rgba(255, 255, 255, 0.3);
      }

      .filters-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 24px;
        flex-wrap: wrap;
        gap: 12px;
      }

      .filter-types {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }

      .filter-btn {
        padding: 6px 14px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 20px;
        color: rgba(255, 255, 255, 0.6);
        font-size: 0.8rem;
        cursor: pointer;
        transition: all 0.2s ease;
      }
      .filter-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #e0e0e0;
      }
      .filter-btn.active {
        background: rgba(0, 255, 159, 0.15);
        border-color: rgba(0, 255, 159, 0.3);
        color: #00ff9f;
      }

      .filter-actions {
        display: flex;
        gap: 8px;
        align-items: center;
      }

      .date-filter {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 8px;
        padding: 6px 12px;
        color: #e0e0e0;
        font-size: 0.8rem;
        cursor: pointer;
        outline: none;
      }
      .date-filter option {
        background: #1a1a1a;
        color: #e0e0e0;
      }

      .export-btn {
        padding: 6px 16px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 8px;
        color: rgba(255, 255, 255, 0.6);
        font-size: 0.8rem;
        cursor: pointer;
        transition: all 0.2s ease;
      }
      .export-btn:hover {
        background: rgba(0, 255, 159, 0.15);
        border-color: rgba(0, 255, 159, 0.3);
        color: #00ff9f;
      }

      .articles-container {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .article-card {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 12px;
        overflow: hidden;
        transition: border-color 0.2s ease;
      }
      .article-card:hover {
        border-color: rgba(255, 255, 255, 0.15);
      }

      .card-header {
        padding: 18px 20px;
        cursor: pointer;
        transition: background 0.2s ease;
      }
      .card-header:hover {
        background: rgba(255, 255, 255, 0.02);
      }

      .card-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 6px;
      }

      .card-site {
        font-size: 0.75rem;
        opacity: 0.5;
        text-transform: lowercase;
      }

      .card-date {
        font-size: 0.75rem;
        opacity: 0.4;
      }

      .card-title {
        font-size: 1rem;
        font-weight: 600;
        line-height: 1.4;
        margin-bottom: 10px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .card-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }

      .card-counts {
        font-size: 0.8rem;
        opacity: 0.5;
      }

      .card-actions {
        display: flex;
        gap: 6px;
      }

      .card-btn {
        padding: 4px 12px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 6px;
        color: rgba(255, 255, 255, 0.6);
        font-size: 0.75rem;
        cursor: pointer;
        text-decoration: none;
        transition: all 0.2s ease;
        display: inline-block;
      }
      .card-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #e0e0e0;
      }
      .open-btn:hover {
        background: rgba(0, 255, 159, 0.15);
        color: #00ff9f;
        border-color: rgba(0, 255, 159, 0.3);
      }

      .card-details {
        border-top: 1px solid rgba(255, 255, 255, 0.06);
        padding: 12px 20px 16px;
      }

      .card-details-loading,
      .card-details-empty {
        font-size: 0.85rem;
        opacity: 0.4;
        padding: 8px 0;
      }

      .detail-item {
        padding: 10px 12px;
        background: rgba(255, 255, 255, 0.02);
        border-radius: 8px;
        margin-bottom: 6px;
        font-size: 0.85rem;
        line-height: 1.5;
      }
      .detail-item:last-child {
        margin-bottom: 0;
      }

      .detail-type {
        display: inline-block;
        font-size: 0.7rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        padding: 2px 8px;
        border-radius: 4px;
        margin-right: 8px;
        vertical-align: middle;
      }
      .type-memo {
        background: rgba(0, 255, 159, 0.15);
        color: #00ff9f;
      }
      .type-note {
        background: rgba(255, 213, 0, 0.15);
        color: #ffd500;
      }
      .type-bookmark {
        background: rgba(125, 211, 252, 0.15);
        color: #7dd3fc;
      }
      .type-page_memo {
        background: rgba(196, 181, 253, 0.15);
        color: #c4b5fd;
      }

      .detail-context {
        font-size: 0.85rem;
        opacity: 0.6;
        font-style: italic;
      }

      .detail-text {
        margin-top: 6px;
        opacity: 0.85;
        padding-left: 4px;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 80px 20px;
        gap: 12px;
      }

      .empty-icon {
        font-size: 2.5rem;
        margin-bottom: 8px;
      }

      .empty-state h3 {
        font-size: 1.2rem;
        font-weight: 600;
        opacity: 0.7;
      }

      .empty-state p {
        font-size: 0.9rem;
        opacity: 0.4;
        max-width: 400px;
      }

      @media (max-width: 600px) {
        .dashboard {
          padding: 24px 16px;
        }
        .dashboard-header {
          flex-direction: column;
          align-items: flex-start;
        }
        .search-input {
          width: 100%;
        }
        .filters-bar {
          flex-direction: column;
          align-items: flex-start;
        }
      }
    `;
  }
}
