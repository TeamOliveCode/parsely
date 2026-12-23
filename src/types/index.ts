// Extracted article from page
export interface ExtractedArticle {
  title: string;
  content: string;
  textContent: string;
  byline: string | null;
  excerpt: string | null;
  siteName: string | null;
}

// User memo on a paragraph
export interface Memo {
  paragraphIndex: number;
  text: string;
  createdAt: number;
  // Start of the page's text when saved; finds the page again if the article
  // is split differently later (page unit, width, font size). Absent on old memos.
  anchor?: string;
}

// User bookmark
export interface Bookmark {
  url: string;
  title: string;
  paragraphIndex: number;
  paragraphPreview: string;
  createdAt: number;
}

// Highlight annotation
export interface HighlightNote {
  paragraphIndex: number;
  selectedText: string;
  note: string; // empty: highlighted without a note
  createdAt: number;
  // Text around the words, to find them again (see highlight-locator)
  before?: string;
  after?: string;
}

// How article content is split into reader pages
// - paragraph: one paragraph / list item per page (default)
// - section: a heading together with its paragraphs or list, packed to fit one screen
export type PageUnit = 'paragraph' | 'section';

// User preferences
export interface UserPreferences {
  fontFamily: string;
  opacityLevel: number;
  fontSize: number;
  paragraphCount: 1 | 3 | 5;
  paragraphSpacing: 0 | 1 | 2; // 0: compact, 1: normal, 2: relaxed
  pageMemosEnabled: boolean;
  pageUnit: PageUnit;
  contentWidth: number; // reading column width in px
}

// Global article index entry
export interface ArticleEntry {
  url: string;
  title: string;
  siteName: string | null;
  firstReadAt: number;
  lastActivityAt: number;
  totalParagraphs: number;
  memoCount: number;
  bookmarkCount: number;
  noteCount: number;
}

// Pre-reader page memo (outside reader, text selection on any page)
export interface PageMemo {
  id: string;
  selectedText: string;
  note: string;
  createdAt: number;
}

// Search result for dashboard
export interface SearchResult {
  type: 'memo' | 'note' | 'bookmark' | 'page_memo';
  url: string;
  articleTitle: string;
  text: string;
  context: string;
  createdAt: number;
  paragraphIndex?: number;
}

// Dashboard filter options
export interface DashboardFilters {
  types: ('memo' | 'note' | 'bookmark' | 'page_memo')[];
  dateRange: { start: number | null; end: number | null };
  articleUrl: string | null;
}

// Subscription status
export interface SubscriptionStatus {
  useCount: number;
  hasSubscribed: boolean;
  dismissedAt?: number;
}

// Onboarding status
export interface OnboardingStatus {
  hasSeenOnboarding: boolean;
  completedAt?: number;
}

// State change listener type
export type StateChangeListener = (
  index: number,
  text: string,
  remainingMinutes: number,
  isCompleted: boolean
) => void;

// UI callback types
export type MemoCallback = (paragraphIndex: number, text: string) => void;
export type BookmarkCallback = (paragraphIndex: number, paragraphText: string) => void;
export type FontChangeCallback = (fontFamily: string) => void;
export type OpacityChangeCallback = (level: number) => void;
export type FontSizeChangeCallback = (fontSize: number) => void;
export type ParagraphCountChangeCallback = (count: 1 | 3 | 5) => void;
export type ParagraphSpacingChangeCallback = (spacing: 0 | 1 | 2) => void;
export type EmailSubscribeCallback = (
  email: string
) => Promise<{ success: boolean; message: string }>;
// Add a highlight, or change the note of an existing one
export type HighlightNoteCallback = (highlight: Omit<HighlightNote, 'createdAt'>) => void;
export type HighlightDeleteCallback = (highlight: HighlightNote) => void;
// hintText: text the target page should contain (bookmark preview, noted text),
// used to relocate the page if the split changed since it was saved
export type GoToParagraphCallback = (paragraphIndex: number, hintText?: string) => void;
export type PageUnitChangeCallback = (unit: PageUnit) => void;
export type BookmarkDeleteCallback = (bookmark: Bookmark) => void;
export type ContentWidthChangeCallback = (width: number) => void;

// Paragraph metadata for PDF position tracking
export interface ParagraphMetadata {
  pageNum?: number;
  startY?: number;
  endY?: number;
  x?: number;
  width?: number;
}

// Callback when paragraph changes (for PDF preview updates)
export type OnParagraphChangeCallback = (index: number, metadata: ParagraphMetadata | null) => void;
