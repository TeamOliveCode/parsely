import { ProgressStorage } from '../../features/storage/progress-storage';
import { DashboardUI } from '../../components/dashboard/dashboard-ui';
import type { ArticleEntry } from '../../types';

const loadingEl = document.getElementById('loading')!;
const app = document.getElementById('app')!;

async function migrateExistingData(): Promise<void> {
  const existingIndex = await ProgressStorage.getArticleIndex();
  if (existingIndex.length > 0) return; // Already migrated

  // Scan all storage keys to build article index from existing data
  const allData = await browser.storage.local.get(null);
  const urlSet = new Set<string>();

  // Collect URLs from memos, notes, progress
  for (const key of Object.keys(allData)) {
    if (key.startsWith('reader_memos:')) {
      urlSet.add(key.replace('reader_memos:', ''));
    } else if (key.startsWith('reader_notes:')) {
      urlSet.add(key.replace('reader_notes:', ''));
    } else if (key.startsWith('reader_progress:')) {
      urlSet.add(key.replace('reader_progress:', ''));
    } else if (key.startsWith('page_memos:')) {
      urlSet.add(key.replace('page_memos:', ''));
    }
  }

  // Collect URLs from bookmarks
  const bookmarks = await ProgressStorage.getBookmarks();
  for (const b of bookmarks) {
    urlSet.add(b.url);
  }

  // Build index entries
  for (const url of urlSet) {
    const data = await ProgressStorage.getArticleData(url);
    const hasContent =
      data.memos.length > 0 ||
      data.notes.length > 0 ||
      data.bookmarks.length > 0 ||
      data.pageMemos.length > 0;

    if (!hasContent) continue;

    // Try to find title from bookmarks
    const bookmark = bookmarks.find((b) => b.url === url);
    let title = bookmark?.title || '';
    if (!title) {
      try {
        const urlObj = new URL(url);
        title = urlObj.pathname.split('/').pop() || urlObj.hostname;
      } catch {
        title = url;
      }
    }

    let siteName: string | null = null;
    try {
      siteName = new URL(url).hostname;
    } catch {
      // ignore
    }

    const allDates = [
      ...data.memos.map((m) => m.createdAt),
      ...data.notes.map((n) => n.createdAt),
      ...data.bookmarks.map((b) => b.createdAt),
      ...data.pageMemos.map((p) => p.createdAt),
    ];
    const firstDate = allDates.length > 0 ? Math.min(...allDates) : Date.now();
    const lastDate = allDates.length > 0 ? Math.max(...allDates) : Date.now();

    const entry: ArticleEntry = {
      url,
      title,
      siteName,
      firstReadAt: firstDate,
      lastActivityAt: lastDate,
      totalParagraphs: 0,
      memoCount: data.memos.length,
      bookmarkCount: data.bookmarks.length,
      noteCount: data.notes.length + data.pageMemos.length,
    };

    await ProgressStorage.upsertArticleEntry(entry);
  }
}

async function init() {
  try {
    // Migrate existing data first
    await migrateExistingData();

    // Load article index
    const articleIndex = await ProgressStorage.getArticleIndex();

    // Hide loading, show dashboard
    loadingEl.style.display = 'none';

    const dashboard = new DashboardUI(app);
    dashboard.render(articleIndex);
  } catch (error) {
    console.error('Dashboard init error:', error);
    loadingEl.innerHTML = `
      <p style="color: #ff6b6b; font-size: 1rem;">Failed to load dashboard</p>
      <p style="opacity: 0.7; font-size: 0.85rem; margin-top: 8px;">${error instanceof Error ? error.message : 'Unknown error'}</p>
    `;
  }
}

init();
