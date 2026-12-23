import { SearchEngine } from '../../features/search/search-engine';
import { MarkdownExporter } from '../../features/export/markdown-exporter';
import type { ArticleEntry, SearchResult, DashboardFilters } from '../../types';
import { MARK_STYLES, UI_FONT, hasHangul, readingFont } from '../theme';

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
        <h1><img src="${browser.runtime.getURL('/icon/48.png')}" alt="" width="24" height="24" />Parsely</h1>
        <input type="search" class="search-input" placeholder="Search memos, highlights and bookmarks" aria-label="Search" />
      </header>

      <div class="filters-bar">
        <div class="filter-types">
          <button class="filter-btn active" data-type="">All</button>
          <button class="filter-btn" data-type="memo">Memos</button>
          <button class="filter-btn" data-type="note">Highlights</button>
          <button class="filter-btn" data-type="bookmark">Bookmarks</button>
          <button class="filter-btn" data-type="page_memo">Page memos</button>
        </div>
        <div class="filter-actions">
          <select class="date-filter" aria-label="Period">
            <option value="all">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <button class="export-btn" title="Save what is listed here as a Markdown file">Export Markdown</button>
        </div>
      </div>

      <div class="articles-container"></div>

      <div class="empty-state" style="display: none;">
        <h3>Nothing saved yet</h3>
        <p>Open an article with Parsely. Memos, highlights and bookmarks you add while reading are kept here.</p>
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
      emptyState.style.display = 'block';
      emptyState.querySelector('h3')!.textContent = 'No matches';
      emptyState.querySelector('p')!.textContent = 'Try another word, or a wider period.';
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
      emptyState.style.display = 'block';
      if (this.articleIndex.length === 0) {
        emptyState.querySelector('h3')!.textContent = 'Nothing saved yet';
        emptyState.querySelector('p')!.textContent =
          'Open an article with Parsely. Memos, highlights and bookmarks you add while reading are kept here.';
      } else {
        emptyState.querySelector('h3')!.textContent = 'No matches';
        emptyState.querySelector('p')!.textContent = 'Try another word, or a wider period.';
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
      counts.push(`${article.noteCount} highlight${article.noteCount > 1 ? 's' : ''}`);

    card.innerHTML = `
      <div class="card-header">
        <button class="card-title" aria-expanded="${isExpanded}">${this.escapeHtml(article.title || 'Untitled')}</button>
        <div class="card-meta">
          <span class="card-site">${this.escapeHtml(siteName)}</span>
          <span>${date}</span>
          <span>${counts.join(', ')}</span>
          <span class="card-actions">
            <button class="card-btn open-btn">Read in Parsely</button>
            <a class="card-btn link-btn" href="${this.escapeHtml(article.url)}" target="_blank" rel="noopener">Original</a>
          </span>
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
    card.querySelector('.card-title')?.setAttribute('aria-expanded', String(!isVisible));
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

      // Highlights and page memos are about highlighted words; memos and bookmarks about a page
      const isHighlight = result.type === 'note' || result.type === 'page_memo';
      const context = this.escapeHtml(result.context);
      item.innerHTML = `
        <div class="detail-type">${this.getTypeLabel(result.type)}</div>
        <div>
          <div class="${isHighlight ? 'detail-highlight' : 'detail-context'}">${isHighlight ? `<mark>${context}</mark>` : context}</div>
          ${result.text && result.text !== result.context ? `<div class="detail-text">${this.escapeHtml(result.text)}</div>` : ''}
        </div>
      `;
      details.appendChild(item);
    }
  }

  private getTypeLabel(type: string): string {
    switch (type) {
      case 'memo':
        return 'Memo';
      case 'note':
        return 'Highlight';
      case 'bookmark':
        return 'Bookmark';
      case 'page_memo':
        return 'Page memo';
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
    const font = readingFont(this.articleIndex.some((article) => hasHangul(article.title)));
    return `
      :root {
        color-scheme: light dark;
        --ground: #fff; --text: #23261f; --text-soft: #62675e; --line: #dfe2dc; --field: #f1f3ef;
        --accent: #43654c;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --ground: #262a27; --text: #ededea; --text-soft: #a9ada6; --line: #3e433f; --field: #323733;
          --accent: #9ae2a8;
        }
      }
      body { background: var(--ground); color: var(--text); font: 400 14px/1.5 ${UI_FONT}; }
      #app { display: block; }
      button, input, select { font: inherit; color: inherit; }
      button { background: none; border: 0; padding: 0; cursor: pointer; text-align: left; }
      :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 2px; }
      ${MARK_STYLES}

      .dashboard { max-width: 760px; margin: 0 auto; padding: 56px 24px 96px; }
      .dashboard-header {
        display: flex; justify-content: space-between; align-items: center; gap: 24px; margin-bottom: 28px;
      }
      .dashboard-header h1 { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 600; }
      .dashboard-header img { border-radius: 4px; }
      .search-input {
        flex: 0 1 340px; min-width: 0; padding: 9px 12px; background: var(--field);
        border: 1px solid transparent; border-radius: 4px;
      }
      .search-input:focus { outline: none; border-color: var(--text-soft); }
      .search-input::placeholder { color: var(--text-soft); opacity: 1; }

      .filters-bar {
        display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
        gap: 10px 24px; padding-bottom: 14px; border-bottom: 1px solid var(--text);
      }
      .filter-types, .filter-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; }
      .filter-btn, .export-btn, .date-filter { color: var(--text-soft); }
      .filter-btn:hover, .export-btn:hover, .date-filter:hover { color: var(--text); }
      .filter-btn.active { color: var(--text); font-weight: 600; }
      .date-filter { background: var(--ground); border: 0; cursor: pointer; }

      .article-card { border-bottom: 1px solid var(--line); }
      .card-header { padding: 20px 0 18px; cursor: pointer; }
      .card-title {
        display: block; font: 600 19px/1.45 ${font}; margin-bottom: 6px;
        word-break: keep-all; overflow-wrap: anywhere;
      }
      .card-header:hover .card-title { color: var(--accent); }
      .card-meta { display: flex; flex-wrap: wrap; gap: 4px 18px; color: var(--text-soft); }
      .card-actions { display: flex; gap: 18px; margin-left: auto; }
      .card-btn { color: var(--text); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
      .card-btn:hover { text-decoration-color: currentColor; }

      .card-details { padding: 2px 0 22px; }
      .card-details-loading, .card-details-empty { color: var(--text-soft); }
      .detail-item { display: grid; grid-template-columns: 96px 1fr; padding: 10px 0; }
      .detail-type, .detail-context { color: var(--text-soft); }
      .detail-highlight { font: 400 16px/1.75 ${font}; }
      .detail-highlight, .detail-text { word-break: keep-all; overflow-wrap: anywhere; }
      .detail-text { font-size: 15px; line-height: 1.65; margin-top: 4px; }

      .empty-state { display: block; padding: 48px 0; max-width: 46ch; }
      .empty-state h3 { font: 600 19px/1.45 ${font}; margin-bottom: 6px; }
      .empty-state p { font-size: 15px; line-height: 1.65; color: var(--text-soft); }

      @media (max-width: 600px) {
        .dashboard { padding: 28px 20px 64px; }
        .dashboard-header { flex-direction: column; align-items: stretch; gap: 16px; }
        .search-input { flex: none; }
        .card-actions { margin-left: 0; width: 100%; }
        .detail-item { grid-template-columns: 1fr; }
      }
    `;
  }
}
