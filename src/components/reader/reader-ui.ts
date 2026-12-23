import type {
  MemoCallback,
  BookmarkCallback,
  FontChangeCallback,
  OpacityChangeCallback,
  FontSizeChangeCallback,
  ParagraphCountChangeCallback,
  ParagraphSpacingChangeCallback,
  EmailSubscribeCallback,
  HighlightNoteCallback,
  HighlightDeleteCallback,
  GoToParagraphCallback,
  Bookmark,
  HighlightNote,
  ParagraphMetadata,
  OnParagraphChangeCallback,
  PageUnit,
  PageUnitChangeCallback,
  ContentWidthChangeCallback,
  BookmarkDeleteCallback,
} from '../../types';
import { isWheelClick } from '../../core/navigation/scroll-controller';
import type { ScrollController } from '../../core/navigation/scroll-controller';
import { compactText, locateHighlight } from '../../core/navigation/highlight-locator';
import type { HighlightSpan } from '../../core/navigation/highlight-locator';
import { htmlToPlainText, sanitizeReaderHtml, textWeight } from '../../core/extraction/html-utils';
import { OnboardingGuide } from './onboarding-guide';
import { getReaderStyles } from './reader-styles';
import { clearMarks, markIdAt, markSpan, readSelection } from './highlight-marks';
import { SelectionMenu } from './selection-menu';
import { hasHangul, readingFont } from '../theme';

export class ReaderUI {
  private container: HTMLElement;
  private shadowRoot: ShadowRoot;
  private originalOverflow: string = '';
  private exitRequestedCallback: (() => void) | null = null;
  private memoCallback: MemoCallback | null = null;
  private bookmarkCallback: BookmarkCallback | null = null;
  private fontChangeCallback: FontChangeCallback | null = null;
  private opacityChangeCallback: OpacityChangeCallback | null = null;
  private fontSizeChangeCallback: FontSizeChangeCallback | null = null;
  private paragraphCountChangeCallback: ParagraphCountChangeCallback | null = null;
  private paragraphSpacingChangeCallback: ParagraphSpacingChangeCallback | null = null;
  private emailSubscribeCallback: EmailSubscribeCallback | null = null;
  private highlightNoteCallback: HighlightNoteCallback | null = null;
  private highlightDeleteCallback: HighlightDeleteCallback | null = null;
  private goToParagraphCallback: GoToParagraphCallback | null = null;
  private paragraphChangeCallback: OnParagraphChangeCallback | null = null;
  private pageUnitChangeCallback: PageUnitChangeCallback | null = null;
  private contentWidthChangeCallback: ContentWidthChangeCallback | null = null;
  private bookmarkDeleteCallback: BookmarkDeleteCallback | null = null;
  private currentPageUnit: PageUnit = 'paragraph';

  private allBookmarks: Bookmark[] = [];
  private paragraphMetadata: ParagraphMetadata[] = [];
  private allHighlightNotes: HighlightNote[] = [];
  /** Where each of allHighlightNotes is in the pages as split now */
  private highlightSpans: HighlightSpan[][] = [];
  private compactPages: string[] = [];
  private readonly selectionMenu: SelectionMenu;
  private currentUrl: string = '';

  private onboardingGuide: OnboardingGuide;
  private onboardingCompleteCallback: (() => void) | null = null;

  private currentOpacityLevel: number = 1;
  private showSubscriptionPrompt: boolean = false;
  private currentFontIndex: number = 0;
  private currentParagraphIndex: number = 0;
  private currentParagraphText: string = '';
  private isCurrentBookmarked: boolean = false;
  private currentMemo: string = '';

  // The page behind is blurred until it reads as tone: legible shapes back there
  // compete with the text
  private opacityLevels = [
    { opacity: 0.62, blur: 14, label: 'Light' },
    { opacity: 0.8, blur: 16, label: 'Medium' },
    { opacity: 0.92, blur: 18, label: 'Dark' },
    { opacity: 1, blur: 18, label: 'Black' },
  ];

  private fontOptions: { family: string; generic: 'serif' | 'sans-serif'; label: string }[] = [
    { family: "'Charter', 'Georgia'", generic: 'serif', label: 'Charter' },
    {
      family: "'Iowan Old Style', 'Palatino Linotype', Palatino",
      generic: 'serif',
      label: 'Iowan',
    },
    { family: "'Athelas', 'Georgia'", generic: 'serif', label: 'Athelas' },
    { family: "'Georgia'", generic: 'serif', label: 'Georgia' },
    { family: "'Seravek', 'Gill Sans'", generic: 'sans-serif', label: 'Seravek' },
  ];
  private isKoreanArticle = false;

  private fontSizeOptions = [12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32];

  // Reading column width in px (capped to the window in CSS)
  private contentWidthOptions = [560, 620, 680, 760, 840, 920, 1000, 1120];
  private currentContentWidthIndex: number = 2; // 680px

  // Space kept clear above (title bar) and below (toolbar) the reading area
  private static readonly RESERVED_VERTICAL_SPACE = 210;
  // Space kept clear on each side so the text never runs under the page map
  private static readonly RESERVED_HORIZONTAL_SPACE = 420;
  // PDF preview: 60px left offset + 350px max width + 20px gap, on both sides
  private static readonly RESERVED_WITH_SIDE_PREVIEW = 860;
  private currentFontSizeIndex: number = 5; // Default to 22px (closest to 21)

  private paragraphCountOptions: (1 | 3 | 5)[] = [1, 3, 5];
  private currentParagraphCount: 1 | 3 | 5 = 3;

  private paragraphSpacingOptions: (0 | 1 | 2)[] = [0, 1, 2];
  private currentParagraphSpacing: 0 | 1 | 2 = 1;
  private spacingLabels = ['Compact', 'Normal', 'Relaxed'];
  private spacingValues = [8, 24, 48]; // margin in pixels

  constructor() {
    this.container = document.createElement('div');
    this.container.id = 'reader-extension-root';
    Object.assign(this.container.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100vw',
      height: '100vh',
      zIndex: '2147483647',
      background: 'rgba(0, 0, 0, 0.8)',
      backdropFilter: 'blur(16px)',
      WebkitBackdropFilter: 'blur(16px)',
      transition: 'opacity 0.2s ease-out',
      opacity: '0',
      pointerEvents: 'auto',
      outline: 'none',
    });
    this.container.tabIndex = -1;

    this.shadowRoot = this.container.attachShadow({ mode: 'closed' });
    this.onboardingGuide = new OnboardingGuide(this.shadowRoot);
    this.selectionMenu = new SelectionMenu(this.shadowRoot);
    this.renderInitial();
    this.setupEvents();
  }

  private renderInitial() {
    const style = document.createElement('style');
    style.textContent = this.getStyles();
    this.shadowRoot.appendChild(style);

    const overlay = document.createElement('div');
    overlay.id = 'overlay';
    overlay.innerHTML = this.getOverlayHTML();
    this.shadowRoot.appendChild(overlay);

    this.setupMemoModalEvents();
    this.setupSubscribeModalEvents();
    this.setupPanelEvents();
    this.setupHighlightModalEvents();
    this.setupTextSelection();
    this.setupToolbarButtons();
    this.setupSettingsPanel();
    this.setupOnboarding();
  }

  private getStyles(): string {
    return (
      getReaderStyles({
        reservedVertical: ReaderUI.RESERVED_VERTICAL_SPACE,
        reservedHorizontal: ReaderUI.RESERVED_HORIZONTAL_SPACE,
      }) +
      SelectionMenu.getStyles() +
      this.onboardingGuide.getStyles()
    );
  }

  private getOverlayHTML(): string {
    const isMac = navigator.userAgent.includes('Mac');
    return `
      <div id="reader-extension-slot-left"></div>
      <div id="status">
        <div id="title-indicator"></div>
        <div id="right-header">
          <div id="time-left"></div>
          <button id="close-btn">Close<kbd>Esc</kbd></button>
        </div>
      </div>
      <div id="paragraph-container">
        <div id="prev2-paragraph" class="context-paragraph prev2 level-2"></div>
        <div id="prev-paragraph" class="context-paragraph prev level-1"></div>
        <div id="focus-card"></div>
        <div id="next-paragraph" class="context-paragraph next level-1"></div>
        <div id="next2-paragraph" class="context-paragraph next2 level-2"></div>
      </div>
      <div id="completion-card">
        <div class="completion-title">Finished</div>
        <p class="completion-stats">You read <span id="stat-count"></span> in <span id="stat-time"></span>.</p>
      </div>
      <div id="more-hint">More below: ↓ or Space</div>
      <div id="page-map">
        <div id="minimap"></div>
        <div id="minimap-counter"></div>
      </div>
      <div id="toolbar">
        <button class="toolbar-btn" id="section-btn" role="switch" aria-checked="false" title="Show paragraphs together with their lists, a section at a time (V)" style="display: none;">Whole sections<span class="switch"></span></button>
        <button class="toolbar-btn" id="memo-btn" title="Write a memo for this page (M)">Memo</button>
        <button class="toolbar-btn" id="bookmark-btn" title="Bookmark this page (B)">Bookmark</button>
        <span class="toolbar-space"></span>
        <button class="toolbar-btn" id="library-btn" title="Bookmarks and highlights in this article (L)">Library</button>
        <button class="toolbar-btn" id="dashboard-btn" title="Everything you have saved (D)">Dashboard</button>
        <a class="toolbar-btn" id="feedback-btn" href="mailto:contact@olive-labs.com?subject=Parsely Feedback">Feedback</a>
        <button class="toolbar-btn" id="settings-btn" title="Display settings" aria-label="Display settings">Aa</button>
      </div>
      <div id="progress-bar-container"><div id="progress-bar"></div></div>
      <div id="settings-panel">
        <div class="settings-row">
          <div class="settings-label">Dimming</div>
          <div class="opacity-slider-track">
            <div class="opacity-ticks">
              <div class="opacity-tick" data-level="0" style="left: 0%"></div>
              <div class="opacity-tick" data-level="1" style="left: 33.33%"></div>
              <div class="opacity-tick" data-level="2" style="left: 66.66%"></div>
              <div class="opacity-tick" data-level="3" style="left: 100%"></div>
            </div>
            <input type="range" id="opacity-slider" class="opacity-slider" min="0" max="100" value="33" aria-label="Dimming" />
          </div>
        </div>
        <div class="settings-row">
          <div class="settings-label">Text size</div>
          <div class="stepper">
            <button class="font-size-btn" id="font-size-decrease" aria-label="Smaller text">−</button>
            <span class="font-size-value" id="font-size-value">22</span>
            <button class="font-size-btn" id="font-size-increase" aria-label="Larger text">+</button>
          </div>
        </div>
        <div class="settings-row">
          <div class="settings-label">Width</div>
          <div class="stepper">
            <button class="font-size-btn" id="width-decrease" title="Narrower ([)" aria-label="Narrower">−</button>
            <span class="font-size-value" id="width-value">680</span>
            <button class="font-size-btn" id="width-increase" title="Wider (])" aria-label="Wider">+</button>
          </div>
        </div>
        <div class="settings-row top">
          <div class="settings-label">Typeface</div>
          <div id="font-options"></div>
        </div>
        <div class="settings-group">
          <div class="settings-row" id="page-unit-section" style="display: none;">
            <div class="settings-label">One page is</div>
            <div class="settings-choices">
              <button class="unit-btn active" data-unit="paragraph">a paragraph</button>
              <button class="unit-btn" data-unit="section">a section</button>
            </div>
          </div>
          <div class="settings-row">
            <div class="settings-label">On screen</div>
            <div class="settings-choices">
              <button class="count-btn" data-count="1">1 page</button>
              <button class="count-btn active" data-count="3">3</button>
              <button class="count-btn" data-count="5">5</button>
            </div>
          </div>
          <div class="settings-row">
            <div class="settings-label">Spacing</div>
            <div class="settings-choices">
              <button class="spacing-btn" data-spacing="0">Compact</button>
              <button class="spacing-btn active" data-spacing="1">Normal</button>
              <button class="spacing-btn" data-spacing="2">Relaxed</button>
            </div>
          </div>
        </div>
        <div class="settings-group">
          <div class="settings-row">
            <div class="settings-label">Page memos</div>
            <div class="settings-choices">
              <button class="page-memo-toggle-btn" id="page-memo-toggle" data-enabled="false" title="Select text on any page to save a memo">Off</button>
            </div>
          </div>
          <div class="settings-row">
            <div class="settings-label">Open with</div>
            <div><span class="shortcut-key">${isMac ? '⌃⇧R' : 'Alt+R'}</span><button class="settings-action-btn" id="shortcuts-btn">Change</button></div>
          </div>
        </div>
      </div>
      <div id="memo-modal">
        <div class="memo-content">
          <div class="memo-title">Memo</div>
          <textarea class="memo-textarea" placeholder="What do you want to remember about this page?"></textarea>
          <div class="memo-actions"><button class="memo-btn memo-btn-cancel">Cancel</button><button class="memo-btn memo-btn-save">Save memo</button></div>
        </div>
      </div>
      <div id="toast" role="status"></div>
      <div id="subscribe-modal">
        <div class="subscribe-content">
          <div class="subscribe-title">Get a monthly reading report</div>
          <div class="subscribe-desc">What you read, how you read it, and new features before anyone else, by email once a month.</div>
          <input type="email" class="subscribe-input" placeholder="you@example.com" aria-label="Email" />
          <div class="subscribe-error" style="display: none;"></div>
          <div class="subscribe-actions"><button class="subscribe-skip">Maybe later</button><button class="subscribe-btn">Subscribe</button></div>
        </div>
      </div>
      <div id="panel-overlay"></div>
      <div id="side-panel">
        <div class="panel-header">
          <div class="panel-tabs">
            <button class="panel-tab active" data-tab="bookmarks">Bookmarks</button>
            <button class="panel-tab" data-tab="notes">Highlights</button>
          </div>
          <button class="panel-close">Close</button>
        </div>
        <div class="panel-content" id="panel-bookmarks"></div>
        <div class="panel-content" id="panel-notes" style="display: none;"></div>
      </div>
      ${SelectionMenu.getHTML()}
      <div id="highlight-modal">
        <div class="highlight-modal-content">
          <div class="highlight-preview"><mark id="highlight-preview-text"></mark></div>
          <textarea class="highlight-textarea" placeholder="Add a note"></textarea>
          <div class="highlight-actions"><button class="highlight-btn highlight-btn-cancel">Cancel</button><button class="highlight-btn highlight-btn-save">Save note</button></div>
        </div>
      </div>
      ${this.onboardingGuide.getHTML()}
    `;
  }

  private changeContentWidth(delta: number): void {
    // Step from the width actually shown (a saved width may exceed this window)
    const max = this.getMaxContentWidth();
    let current = this.currentContentWidthIndex;
    while (current > 0 && this.contentWidthOptions[current] > max) current--;
    const newIndex = current + delta;
    if (newIndex < 0 || newIndex >= this.contentWidthOptions.length) return;
    if (delta > 0 && this.contentWidthOptions[newIndex] > max) return;
    this.currentContentWidthIndex = newIndex;
    this.applyContentWidth();
    this.contentWidthChangeCallback?.(this.contentWidthOptions[newIndex]);
  }

  private applyContentWidth(): void {
    const width = this.contentWidthOptions[this.currentContentWidthIndex];
    const overlay = this.shadowRoot.getElementById('overlay');
    overlay?.style.setProperty('--reader-width', `${width}px`);
    overlay?.style.setProperty('--reader-reserved-x', `${this.getReservedHorizontalSpace()}px`);
    this.relayout();
  }

  /** Widest column the window allows (the CSS caps the width the same way). */
  private getMaxContentWidth(): number {
    return Math.min(
      Math.max(this.contentWidthOptions[0], window.innerWidth - this.getReservedHorizontalSpace()),
      window.innerWidth - 48
    );
  }

  /**
   * Horizontal space kept free around the column. With the PDF preview showing on
   * the left (wide windows only), the column must stay clear of it on both sides.
   */
  private getReservedHorizontalSpace(): number {
    const slot = this.shadowRoot.getElementById('reader-extension-slot-left');
    const previewShown = !!slot && slot.childElementCount > 0 && window.innerWidth > 1260;
    return previewShown ? ReaderUI.RESERVED_WITH_SIDE_PREVIEW : ReaderUI.RESERVED_HORIZONTAL_SPACE;
  }

  /** Show the width actually used and disable + once the window is the limit. */
  private updateWidthControls(): void {
    const chosen = this.contentWidthOptions[this.currentContentWidthIndex];
    const max = this.getMaxContentWidth();
    const value = this.shadowRoot.getElementById('width-value');
    if (value) value.textContent = `${Math.min(chosen, max)}`;
    const decrease = this.shadowRoot.getElementById('width-decrease') as HTMLButtonElement | null;
    const increase = this.shadowRoot.getElementById('width-increase') as HTMLButtonElement | null;
    if (decrease) decrease.disabled = this.currentContentWidthIndex === 0;
    if (increase)
      increase.disabled =
        this.currentContentWidthIndex === this.contentWidthOptions.length - 1 || chosen >= max;
  }

  /** Set the reading column width (px); the closest available step is used. */
  public setContentWidth(width: number): void {
    let closest = 0;
    this.contentWidthOptions.forEach((option, i) => {
      if (Math.abs(option - width) < Math.abs(this.contentWidthOptions[closest] - width))
        closest = i;
    });
    this.currentContentWidthIndex = closest;
    this.applyContentWidth();
  }

  public onContentWidthChange(callback: ContentWidthChangeCallback): void {
    this.contentWidthChangeCallback = callback;
  }

  /**
   * How much text fits on one page at the current width, font size and window
   * height, in textWeight units. Used to size section pages.
   */
  public getPageCapacity(): number {
    const fontSize = this.fontSizeOptions[this.currentFontSizeIndex];
    const width = Math.min(
      this.contentWidthOptions[this.currentContentWidthIndex],
      this.getMaxContentWidth()
    );
    const height = Math.max(240, window.innerHeight - ReaderUI.RESERVED_VERTICAL_SPACE);
    const lines = (height * 0.9) / (fontSize * 1.65);
    // A narrow (Latin) character is about half the font size wide
    const weightPerLine = width / (fontSize * 0.5);
    // Leave room for list indents, margins and partly filled lines
    return Math.max(300, Math.round(lines * weightPerLine * 0.85));
  }

  private changeFontSize(delta: number): void {
    const newIndex = this.currentFontSizeIndex + delta;
    if (newIndex < 0 || newIndex >= this.fontSizeOptions.length) return;
    this.currentFontSizeIndex = newIndex;
    this.applyFontSize();
    this.updateFontSizeButtons();
    if (this.fontSizeChangeCallback) {
      this.fontSizeChangeCallback(this.fontSizeOptions[newIndex]);
    }
  }

  private applyFontSize(): void {
    const fontSize = this.fontSizeOptions[this.currentFontSizeIndex];
    this.getReadingElements().forEach((el) => (el.style.fontSize = `${fontSize}px`));
    this.relayout();
  }

  /** The focus card and all context paragraphs (font settings apply to each). */
  private getReadingElements(): HTMLElement[] {
    return ['focus-card', 'prev-paragraph', 'next-paragraph', 'prev2-paragraph', 'next2-paragraph']
      .map((id) => this.shadowRoot.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
  }

  private updateFontSizeButtons(): void {
    const value = this.shadowRoot.getElementById('font-size-value');
    const decreaseBtn = this.shadowRoot.getElementById('font-size-decrease') as HTMLButtonElement;
    const increaseBtn = this.shadowRoot.getElementById('font-size-increase') as HTMLButtonElement;
    if (value) value.textContent = `${this.fontSizeOptions[this.currentFontSizeIndex]}`;
    if (decreaseBtn) decreaseBtn.disabled = this.currentFontSizeIndex === 0;
    if (increaseBtn)
      increaseBtn.disabled = this.currentFontSizeIndex === this.fontSizeOptions.length - 1;
  }

  private setupToolbarButtons(): void {
    this.shadowRoot
      .getElementById('memo-btn')
      ?.addEventListener('click', () => this.openMemoModal());
    this.shadowRoot
      .getElementById('bookmark-btn')
      ?.addEventListener('click', () => this.toggleBookmark());
    this.shadowRoot
      .getElementById('library-btn')
      ?.addEventListener('click', () => this.openPanel('bookmarks'));
    this.shadowRoot
      .getElementById('dashboard-btn')
      ?.addEventListener('click', () => this.openDashboard());
    this.shadowRoot
      .getElementById('close-btn')
      ?.addEventListener('click', () => this.exitRequestedCallback?.());
    this.shadowRoot.getElementById('minimap')?.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('.minimap-item');
      if (item) this.goToParagraphCallback?.(parseInt(item.dataset.index || '0'));
    });
    this.shadowRoot
      .getElementById('section-btn')
      ?.addEventListener('click', () => this.togglePageUnit());
  }

  private openDashboard(): void {
    browser.runtime.sendMessage({ type: 'OPEN_DASHBOARD' });
  }

  private setupSettingsPanel(): void {
    const settingsBtn = this.shadowRoot.getElementById('settings-btn');
    const settingsPanel = this.shadowRoot.getElementById('settings-panel');

    // Toggle settings panel
    settingsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSettingsPanel();
    });

    // Prevent clicks inside panel from closing it
    settingsPanel?.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    // Close panel when clicking outside
    this.container.addEventListener('click', () => {
      settingsPanel?.classList.remove('visible');
    });

    // Shortcuts button
    this.shadowRoot.getElementById('shortcuts-btn')?.addEventListener('click', () => {
      browser.runtime.sendMessage({ type: 'OPEN_SHORTCUTS_PAGE' });
    });

    // Paragraph count buttons
    this.shadowRoot.querySelectorAll('.count-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const count = parseInt((btn as HTMLElement).dataset.count || '3') as 1 | 3 | 5;
        this.setParagraphCount(count);
      });
    });

    // Page unit buttons
    this.shadowRoot.querySelectorAll('.unit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.changePageUnit(
          (btn as HTMLElement).dataset.unit === 'section' ? 'section' : 'paragraph'
        );
      });
    });

    // Spacing buttons
    this.shadowRoot.querySelectorAll('.spacing-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spacing = parseInt((btn as HTMLElement).dataset.spacing || '1') as 0 | 1 | 2;
        this.setParagraphSpacing(spacing);
      });
    });

    // Font options
    const fontOptions = this.shadowRoot.getElementById('font-options');
    if (fontOptions) {
      this.fontOptions.forEach((font, index) => {
        const option = document.createElement('button');
        option.className = 'font-option' + (index === this.currentFontIndex ? ' active' : '');
        option.textContent = font.label;
        option.style.fontFamily = `${font.family}, ${font.generic}`;
        option.addEventListener('click', () => this.setFont(index));
        fontOptions.appendChild(option);
      });
    }

    // Font size buttons
    this.shadowRoot
      .getElementById('font-size-decrease')
      ?.addEventListener('click', () => this.changeFontSize(-1));
    this.shadowRoot
      .getElementById('font-size-increase')
      ?.addEventListener('click', () => this.changeFontSize(1));
    this.updateFontSizeButtons();

    // Width buttons
    this.shadowRoot
      .getElementById('width-decrease')
      ?.addEventListener('click', () => this.changeContentWidth(-1));
    this.shadowRoot
      .getElementById('width-increase')
      ?.addEventListener('click', () => this.changeContentWidth(1));
    this.applyContentWidth();

    this.setupOpacitySlider();

    // Page Memos toggle
    const pageMemoToggle = this.shadowRoot.getElementById('page-memo-toggle');
    pageMemoToggle?.addEventListener('click', () => {
      const isEnabled = pageMemoToggle.dataset.enabled === 'true';
      const newEnabled = !isEnabled;
      pageMemoToggle.dataset.enabled = String(newEnabled);
      pageMemoToggle.textContent = newEnabled ? 'On' : 'Off';
      pageMemoToggle.classList.toggle('active', newEnabled);
      browser.runtime.sendMessage({ type: 'TOGGLE_PAGE_MEMOS_FROM_SETTINGS', enabled: newEnabled });
    });

    // Initialize page memo toggle state
    this.initPageMemoToggle();
  }

  private async initPageMemoToggle(): Promise<void> {
    try {
      const { ProgressStorage } = await import('../../features/storage/progress-storage');
      const prefs = await ProgressStorage.getPreferences();
      const toggle = this.shadowRoot.getElementById('page-memo-toggle');
      if (toggle) {
        toggle.dataset.enabled = String(prefs.pageMemosEnabled);
        toggle.textContent = prefs.pageMemosEnabled ? 'On' : 'Off';
        toggle.classList.toggle('active', prefs.pageMemosEnabled);
      }
    } catch {
      // Extension context invalidated
    }
  }

  private toggleSettingsPanel(): void {
    const panel = this.shadowRoot.getElementById('settings-panel');
    panel?.classList.toggle('visible');
  }

  private setParagraphCount(count: 1 | 3 | 5): void {
    this.currentParagraphCount = count;
    this.shadowRoot.querySelectorAll('.count-btn').forEach((btn) => {
      btn.classList.toggle('active', parseInt((btn as HTMLElement).dataset.count || '3') === count);
    });
    this.updateParagraphVisibility();
    if (this.paragraphCountChangeCallback) {
      this.paragraphCountChangeCallback(count);
    }
  }

  /** Show the given page unit as selected (does not notify). */
  public setPageUnit(unit: PageUnit): void {
    this.currentPageUnit = unit;
    this.shadowRoot.querySelectorAll('.unit-btn').forEach((btn) => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.unit === unit);
    });
    const toggle = this.shadowRoot.getElementById('section-btn');
    toggle?.classList.toggle('active', unit === 'section');
    toggle?.setAttribute('aria-checked', String(unit === 'section'));
  }

  /** Registering a handler also shows the page unit controls (articles only, not PDFs). */
  public onPageUnitChange(callback: PageUnitChangeCallback): void {
    this.pageUnitChangeCallback = callback;
    for (const id of ['page-unit-section', 'section-btn']) {
      const el = this.shadowRoot.getElementById(id);
      if (el) el.style.display = '';
    }
  }

  private changePageUnit(unit: PageUnit): void {
    if (!this.pageUnitChangeCallback || unit === this.currentPageUnit) return;
    this.setPageUnit(unit);
    this.pageUnitChangeCallback(unit);
    this.showToast(unit === 'section' ? 'One section per page' : 'One paragraph per page');
  }

  private togglePageUnit(): void {
    this.changePageUnit(this.currentPageUnit === 'section' ? 'paragraph' : 'section');
  }

  private setParagraphSpacing(spacing: 0 | 1 | 2): void {
    this.currentParagraphSpacing = spacing;
    this.shadowRoot.querySelectorAll('.spacing-btn').forEach((btn) => {
      btn.classList.toggle(
        'active',
        parseInt((btn as HTMLElement).dataset.spacing || '1') === spacing
      );
    });
    this.applyParagraphSpacing();
    if (this.paragraphSpacingChangeCallback) {
      this.paragraphSpacingChangeCallback(spacing);
    }
  }

  private applyParagraphSpacing(): void {
    const margin = this.spacingValues[this.currentParagraphSpacing];
    const prev = this.shadowRoot.getElementById('prev-paragraph');
    const next = this.shadowRoot.getElementById('next-paragraph');
    if (prev) prev.style.marginBottom = `${margin}px`;
    if (next) next.style.marginTop = `${margin}px`;
  }

  private updateParagraphVisibility(): void {
    const prev = this.shadowRoot.getElementById('prev-paragraph');
    const next = this.shadowRoot.getElementById('next-paragraph');
    const prev2 = this.shadowRoot.getElementById('prev2-paragraph');
    const next2 = this.shadowRoot.getElementById('next2-paragraph');

    const showLevel1 = this.currentParagraphCount >= 3;
    const showLevel2 = this.currentParagraphCount >= 5;

    // Level 1: prev/next
    if (prev) prev.style.display = showLevel1 && prev.innerHTML.trim() ? 'block' : 'none';
    if (next) next.style.display = showLevel1 && next.innerHTML.trim() ? 'block' : 'none';

    // Level 2: prev2/next2
    if (prev2) prev2.style.display = showLevel2 && prev2.innerHTML.trim() ? 'block' : 'none';
    if (next2) next2.style.display = showLevel2 && next2.innerHTML.trim() ? 'block' : 'none';
  }

  private openMemoModal(): void {
    const modal = this.shadowRoot.getElementById('memo-modal');
    const textarea = this.shadowRoot.querySelector('.memo-textarea') as HTMLTextAreaElement;
    if (modal && textarea) {
      textarea.value = this.currentMemo;
      modal.classList.add('visible');
      textarea.focus();
    }
  }

  private closeMemoModal(): void {
    this.shadowRoot.getElementById('memo-modal')?.classList.remove('visible');
    this.container.focus();
  }

  private setupMemoModalEvents(): void {
    const modal = this.shadowRoot.getElementById('memo-modal');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) this.closeMemoModal();
    });
    this.shadowRoot
      .querySelector('.memo-btn-cancel')
      ?.addEventListener('click', () => this.closeMemoModal());
    this.shadowRoot
      .querySelector('.memo-btn-save')
      ?.addEventListener('click', () => this.saveMemo());
  }

  private saveMemo(): void {
    const textarea = this.shadowRoot.querySelector('.memo-textarea') as HTMLTextAreaElement;
    if (textarea && this.memoCallback) {
      this.currentMemo = textarea.value;
      this.memoCallback(this.currentParagraphIndex, textarea.value);
      this.updateMemoButtonState();
      this.closeMemoModal();
      this.showToast(textarea.value ? 'Memo saved' : 'Memo deleted');
    }
  }

  private setupSubscribeModalEvents(): void {
    const modal = this.shadowRoot.getElementById('subscribe-modal');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) this.closeSubscribeModal();
    });
    this.shadowRoot
      .querySelector('.subscribe-btn')
      ?.addEventListener('click', () => this.handleSubscribe());
    this.shadowRoot
      .querySelector('.subscribe-skip')
      ?.addEventListener('click', () => this.closeSubscribeModal());
    const input = this.shadowRoot.querySelector('.subscribe-input') as HTMLInputElement;
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.handleSubscribe();
    });
  }

  private async handleSubscribe(): Promise<void> {
    const input = this.shadowRoot.querySelector('.subscribe-input') as HTMLInputElement;
    const btn = this.shadowRoot.querySelector('.subscribe-btn') as HTMLButtonElement;
    if (!input || !btn || !this.emailSubscribeCallback) return;
    const email = input.value.trim();
    if (!email) {
      this.showSubscribeError('Please enter your email');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Subscribing...';
    try {
      const result = await this.emailSubscribeCallback(email);
      if (result.success) {
        const content = this.shadowRoot.querySelector('.subscribe-content');
        if (content) {
          content.innerHTML = `<div class="subscribe-title">You're subscribed</div><div class="subscribe-desc">${result.message}</div><div class="subscribe-actions"><button class="subscribe-btn">Continue reading</button></div>`;
          content
            .querySelector('.subscribe-btn')
            ?.addEventListener('click', () => this.closeSubscribeModal());
        }
      } else {
        this.showSubscribeError(result.message);
        btn.disabled = false;
        btn.textContent = 'Subscribe';
      }
    } catch {
      this.showSubscribeError('Something went wrong. Please try again.');
      btn.disabled = false;
      btn.textContent = 'Subscribe';
    }
  }

  private showSubscribeError(message: string): void {
    const errorDiv = this.shadowRoot.querySelector('.subscribe-error') as HTMLElement;
    if (errorDiv) {
      errorDiv.textContent = message;
      errorDiv.style.display = 'block';
    }
  }

  public openSubscribeModal(): void {
    if (this.showSubscriptionPrompt) {
      this.shadowRoot.getElementById('subscribe-modal')?.classList.add('visible');
    }
  }

  private closeSubscribeModal(): void {
    this.shadowRoot.getElementById('subscribe-modal')?.classList.remove('visible');
    this.container.focus();
  }

  private setupPanelEvents(): void {
    // Until the host fills them in, the lists say how to add something
    this.updateBookmarksList([], '');
    this.updateNotesList([]);
    this.shadowRoot
      .getElementById('panel-overlay')
      ?.addEventListener('click', () => this.closePanel());
    this.shadowRoot
      .querySelector('.panel-close')
      ?.addEventListener('click', () => this.closePanel());
    this.shadowRoot.querySelectorAll('.panel-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const tabName = (tab as HTMLElement).dataset.tab;
        if (tabName) this.switchPanelTab(tabName);
      });
    });
  }

  private switchPanelTab(tabName: string): void {
    this.shadowRoot.querySelectorAll('.panel-tab').forEach((tab) => {
      tab.classList.toggle('active', (tab as HTMLElement).dataset.tab === tabName);
    });
    const bookmarksPanel = this.shadowRoot.getElementById('panel-bookmarks');
    const notesPanel = this.shadowRoot.getElementById('panel-notes');
    if (bookmarksPanel && notesPanel) {
      bookmarksPanel.style.display = tabName === 'bookmarks' ? 'block' : 'none';
      notesPanel.style.display = tabName === 'notes' ? 'block' : 'none';
    }
  }

  public openPanel(tab: 'bookmarks' | 'notes' = 'bookmarks'): void {
    this.shadowRoot.getElementById('side-panel')?.classList.add('visible');
    this.shadowRoot.getElementById('panel-overlay')?.classList.add('visible');
    this.switchPanelTab(tab);
  }

  private togglePanel(): void {
    const isOpen = this.shadowRoot.getElementById('side-panel')?.classList.contains('visible');
    if (isOpen) this.closePanel();
    else this.openPanel('bookmarks');
  }

  private closePanel(): void {
    this.shadowRoot.getElementById('side-panel')?.classList.remove('visible');
    this.shadowRoot.getElementById('panel-overlay')?.classList.remove('visible');
  }

  public updateBookmarksList(bookmarks: Bookmark[], currentUrl: string): void {
    this.allBookmarks = bookmarks;
    this.currentUrl = currentUrl;
    const container = this.shadowRoot.getElementById('panel-bookmarks');
    if (!container) return;
    const currentBookmarks = bookmarks.filter((b) => b.url === currentUrl);
    if (currentBookmarks.length === 0) {
      container.innerHTML = `<div class="panel-empty">No bookmarks in this article. Press B on a page you want to come back to.</div>`;
      return;
    }
    container.innerHTML = currentBookmarks
      .sort((a, b) => a.paragraphIndex - b.paragraphIndex)
      .map(
        (bookmark, position) => `
        <div class="bookmark-item" data-index="${bookmark.paragraphIndex}" data-position="${position}">
          <div class="bookmark-preview">${this.escapeHtml(htmlToPlainText(bookmark.paragraphPreview))}</div>
          <div class="item-foot">Page ${bookmark.paragraphIndex + 1}<button class="bookmark-delete" data-index="${bookmark.paragraphIndex}" data-position="${position}">Remove</button></div>
        </div>
      `
      )
      .join('');
    container.querySelectorAll('.bookmark-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).classList.contains('bookmark-delete')) return;
        const index = parseInt((item as HTMLElement).dataset.index || '0');
        if (this.goToParagraphCallback) {
          const bookmark =
            currentBookmarks[parseInt((item as HTMLElement).dataset.position || '-1')];
          this.goToParagraphCallback(index, bookmark?.paragraphPreview);
          this.closePanel();
        }
      });
    });
    container.querySelectorAll('.bookmark-delete').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const index = parseInt((btn as HTMLElement).dataset.index || '0');
        const bookmark = currentBookmarks[parseInt((btn as HTMLElement).dataset.position || '-1')];
        // Delete exactly this bookmark when the host can (indexes may repeat across splits)
        if (this.bookmarkDeleteCallback && bookmark) this.bookmarkDeleteCallback(bookmark);
        else if (this.bookmarkCallback) this.bookmarkCallback(index, '');
      });
    });
  }

  public updateNotesList(notes: HighlightNote[]): void {
    this.allHighlightNotes = notes;
    this.locateHighlights();
    const container = this.shadowRoot.getElementById('panel-notes');
    if (!container) return;
    if (notes.length === 0) {
      container.innerHTML = `<div class="panel-empty">No highlights in this article. Select a passage while reading to highlight it or add a note.</div>`;
      return;
    }
    const pageOf = (index: number) =>
      this.highlightSpans[index][0]?.page ?? notes[index].paragraphIndex;
    container.innerHTML = notes
      .map((_, index) => index)
      .sort(
        (a, b) =>
          pageOf(a) - pageOf(b) ||
          (this.highlightSpans[a][0]?.start ?? 0) - (this.highlightSpans[b][0]?.start ?? 0)
      )
      .map(
        (index) => `
        <div class="note-item" data-index="${pageOf(index)}" data-note-idx="${index}">
          <div class="note-highlight"><mark>${this.escapeHtml(notes[index].selectedText)}</mark></div>
          <div class="note-text">${this.escapeHtml(notes[index].note)}</div>
          <div class="item-foot">Page ${pageOf(index) + 1}<button class="note-delete" data-note-idx="${index}">Remove</button></div>
        </div>
      `
      )
      .join('');
    container.querySelectorAll('.note-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).classList.contains('note-delete')) return;
        const index = parseInt((item as HTMLElement).dataset.index || '0');
        if (this.goToParagraphCallback) {
          const note = notes[parseInt((item as HTMLElement).dataset.noteIdx || '-1')];
          this.goToParagraphCallback(index, note?.selectedText);
          this.closePanel();
        }
      });
    });
    container.querySelectorAll('.note-delete').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const note = notes[parseInt((btn as HTMLElement).dataset.noteIdx || '-1')];
        if (note) this.highlightDeleteCallback?.(note);
      });
    });
  }

  /** Find the highlights in the current pages and mark those on screen. */
  private locateHighlights(): void {
    this.highlightSpans = this.allHighlightNotes.map((note) =>
      locateHighlight(this.compactPages, note)
    );
    this.renderHighlights();
  }

  private renderHighlights(): void {
    [
      'prev2-paragraph',
      'prev-paragraph',
      'focus-card',
      'next-paragraph',
      'next2-paragraph',
    ].forEach((id, i) => {
      const el = this.shadowRoot.getElementById(id);
      if (!el) return;
      const page = this.currentParagraphIndex + i - 2;
      clearMarks(el);
      this.highlightSpans.forEach((spans, noteIndex) => {
        for (const span of spans) {
          if (span.page !== page) continue;
          const words = this.compactPages[page].slice(span.start, span.end);
          const { note } = this.allHighlightNotes[noteIndex];
          markSpan(el, span.start, span.end, words, String(noteIndex), note);
        }
      });
    });
  }

  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  /** What the note dialog is about: words just selected, or a saved highlight */
  private pendingHighlight: Omit<HighlightNote, 'createdAt'> | null = null;
  private menuClosedByPress = false;

  private setupHighlightModalEvents(): void {
    const modal = this.shadowRoot.getElementById('highlight-modal');
    modal?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === modal) this.closeHighlightModal();
    });
    this.shadowRoot.querySelector('.highlight-btn-cancel')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeHighlightModal();
    });
    this.shadowRoot.querySelector('.highlight-btn-save')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.saveHighlightNote();
    });
  }

  private setupTextSelection(): void {
    this.selectionMenu.setup();
    // Listening inside the shadow root: outside it, events only name the host element
    this.shadowRoot.addEventListener(
      'mousedown',
      (e) => {
        if (this.selectionMenu.contains(e.target)) return;
        // A click that only closes the menu does not turn the page as well
        this.menuClosedByPress = this.selectionMenu.isOpen;
        this.selectionMenu.hide();
      },
      { capture: true }
    );
    // On the whole reader: a drag may end outside the text it started in
    this.shadowRoot.addEventListener('mouseup', (e) => {
      if ((e as MouseEvent).button !== 0 || this.selectionMenu.contains(e.target)) return;
      // The browser settles the selection after this event
      setTimeout(() => this.showSelectionMenu());
    });
    this.shadowRoot
      .getElementById('focus-card')
      ?.addEventListener('scroll', () => this.selectionMenu.hide(), { passive: true });
  }

  /** The selected part of the current page, or null. */
  private getSelectedRange(): Range | null {
    const card = this.shadowRoot.getElementById('focus-card');
    // Browsers differ in how a selection inside a shadow root can be read
    const root = this.shadowRoot as ShadowRoot & { getSelection?: () => Selection | null };
    const selection = (root.getSelection?.() ?? window.getSelection()) as
      | (Selection & {
          getComposedRanges?: (options: { shadowRoots: ShadowRoot[] }) => StaticRange[];
        })
      | null;
    if (!card || !selection || selection.rangeCount === 0) return null;
    let source: AbstractRange = selection.getRangeAt(0);
    if (!root.getSelection && !this.shadowRoot.contains(source.startContainer)) {
      source = selection.getComposedRanges?.({ shadowRoots: [this.shadowRoot] })[0] ?? source;
    }
    const hasStart = card.contains(source.startContainer);
    const hasEnd = card.contains(source.endContainer);
    if (!hasStart && !hasEnd) return null;
    const range = document.createRange();
    range.selectNodeContents(card);
    if (hasStart) range.setStart(source.startContainer, source.startOffset);
    if (hasEnd) range.setEnd(source.endContainer, source.endOffset);
    return range.collapsed ? null : range;
  }

  private clearSelection(): void {
    window.getSelection()?.removeAllRanges();
  }

  private showSelectionMenu(): void {
    const card = this.shadowRoot.getElementById('focus-card');
    const range = this.isDialogOpen() ? null : this.getSelectedRange();
    if (!card || !range) return;
    const { text, start, end, before, after } = readSelection(card, range);
    if (text.length < 2) return;
    const words = range.getBoundingClientRect();

    const existing = this.highlightSpans.findIndex((spans) =>
      spans.some((s) => s.page === this.currentParagraphIndex && s.start === start && s.end === end)
    );
    if (existing >= 0) {
      this.showHighlightMenu(existing, words);
      return;
    }

    const selected = window.getSelection()?.toString().trim() || '';
    // The browser's text keeps line breaks between blocks
    const selectedText = compactText(selected) === text ? selected : range.toString().trim();
    const highlight = {
      paragraphIndex: this.currentParagraphIndex,
      selectedText,
      note: '',
      before,
      after,
    };
    this.selectionMenu.show(words, [
      {
        label: 'Highlight',
        key: 'h',
        run: () => {
          this.highlightNoteCallback?.(highlight);
          this.clearSelection();
        },
      },
      { label: 'Add note', key: 'n', run: () => this.openHighlightModal(highlight) },
      { label: 'Copy', key: 'c', run: () => this.copyText(selectedText) },
    ]);
  }

  /** The menu of a saved highlight, with its note. */
  private showHighlightMenu(index: number, words: DOMRect): void {
    const highlight = this.allHighlightNotes[index];
    if (!highlight) return;
    this.selectionMenu.show(
      words,
      [
        {
          label: highlight.note ? 'Edit note' : 'Add note',
          key: 'n',
          run: () => this.openHighlightModal(highlight),
        },
        { label: 'Copy', key: 'c', run: () => this.copyText(highlight.selectedText) },
        {
          label: 'Remove',
          run: () => {
            this.highlightDeleteCallback?.(highlight);
            this.clearSelection();
          },
        },
      ],
      highlight.note
    );
  }

  private async copyText(text: string): Promise<void> {
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Not available on plain http pages, or refused by the page's policy
      copied = this.copyWithCommand(text);
    }
    this.clearSelection();
    this.showToast(copied ? 'Copied' : 'Could not copy. Select the text and use the keyboard.');
  }

  private copyWithCommand(text: string): boolean {
    const field = document.createElement('textarea');
    field.value = text;
    field.style.cssText = 'position: fixed; opacity: 0;';
    this.shadowRoot.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    this.container.focus();
    return copied;
  }

  private openHighlightModal(highlight: Omit<HighlightNote, 'createdAt'>): void {
    const modal = this.shadowRoot.getElementById('highlight-modal');
    const preview = this.shadowRoot.getElementById('highlight-preview-text');
    const textarea = this.shadowRoot.querySelector('.highlight-textarea') as HTMLTextAreaElement;
    if (modal && preview && textarea) {
      this.pendingHighlight = highlight;
      preview.textContent = highlight.selectedText;
      textarea.value = highlight.note;
      modal.classList.add('visible');
      textarea.focus();
    }
  }

  private closeHighlightModal(): void {
    this.shadowRoot.getElementById('highlight-modal')?.classList.remove('visible');
    this.container.focus();
    this.pendingHighlight = null;
    this.clearSelection();
  }

  private saveHighlightNote(): void {
    const textarea = this.shadowRoot.querySelector('.highlight-textarea') as HTMLTextAreaElement;
    if (textarea && this.highlightNoteCallback && this.pendingHighlight) {
      const { paragraphIndex, selectedText, before, after } = this.pendingHighlight;
      const note = textarea.value.trim();
      this.highlightNoteCallback({ paragraphIndex, selectedText, before, after, note });
      this.showToast(note ? 'Note saved' : 'Saved without a note');
      this.closeHighlightModal();
    }
  }

  public onHighlightDelete(callback: HighlightDeleteCallback): void {
    this.highlightDeleteCallback = callback;
  }

  public onHighlightNote(callback: HighlightNoteCallback): void {
    this.highlightNoteCallback = callback;
  }
  public onGoToParagraph(callback: GoToParagraphCallback): void {
    this.goToParagraphCallback = callback;
  }
  public setShowSubscriptionPrompt(show: boolean): void {
    this.showSubscriptionPrompt = show;
  }

  private updateMemoButtonState(): void {
    const btn = this.shadowRoot.getElementById('memo-btn');
    if (btn) btn.classList.toggle('has-content', !!this.currentMemo);
  }

  private toggleBookmark(): void {
    if (this.bookmarkCallback)
      this.bookmarkCallback(this.currentParagraphIndex, this.currentParagraphText);
  }

  public setBookmarkState(isBookmarked: boolean): void {
    this.isCurrentBookmarked = isBookmarked;
    const btn = this.shadowRoot.getElementById('bookmark-btn');
    if (btn) btn.classList.toggle('active', isBookmarked);
    if (isBookmarked) this.showToast('Bookmark added');
  }

  private setFont(index: number): void {
    this.currentFontIndex = index;
    const font = this.fontOptions[index];
    this.applyFontFamily();
    this.shadowRoot
      .querySelectorAll('.font-option')
      .forEach((opt, i) => opt.classList.toggle('active', i === index));
    if (this.fontChangeCallback) this.fontChangeCallback(font.label);
  }

  private applyFontFamily(): void {
    const { family, generic } = this.fontOptions[this.currentFontIndex];
    const font = readingFont(this.isKoreanArticle, family, generic);
    this.getReadingElements().forEach((el) => (el.style.fontFamily = font));
    // Quoted passages in the dialogs and the library follow the reader's typeface
    this.shadowRoot.getElementById('overlay')?.style.setProperty('--reading-font', font);
  }

  private showToast(message: string): void {
    const toast = this.shadowRoot.getElementById('toast');
    if (toast) {
      toast.textContent = message;
      toast.classList.add('visible');
      setTimeout(() => toast.classList.remove('visible'), 2000);
    }
  }

  private setupOpacitySlider(): void {
    const slider = this.shadowRoot.getElementById('opacity-slider') as HTMLInputElement;
    const ticks = this.shadowRoot.querySelectorAll('.opacity-tick');

    if (slider) {
      // Slider input event (while dragging)
      slider.addEventListener('input', () => {
        const value = parseInt(slider.value);
        this.applyOpacityFromSlider(value);
      });

      // Slider change event (on release) - snap to nearest preset
      slider.addEventListener('change', () => {
        const value = parseInt(slider.value);
        const snappedLevel = this.getClosestPresetLevel(value);
        const snappedValue = this.levelToSliderValue(snappedLevel);
        slider.value = snappedValue.toString();
        this.setOpacityLevel(snappedLevel);
      });
    }

    // Tick click events (dots on slider track)
    ticks.forEach((tick) => {
      tick.addEventListener('click', () => {
        const level = parseInt((tick as HTMLElement).dataset.level || '1');
        this.setOpacityLevel(level);
      });
    });
  }

  private levelToSliderValue(level: number): number {
    // Map 0-3 levels to 0-100 slider values (0, 33, 67, 100)
    return Math.round((level / 3) * 100);
  }

  private getClosestPresetLevel(sliderValue: number): number {
    // Find the closest preset level with snap threshold
    const level = (sliderValue / 100) * 3;
    return Math.round(level);
  }

  private applyOpacityFromSlider(sliderValue: number): void {
    // Interpolate between opacity levels based on slider value
    const normalizedValue = sliderValue / 100;
    const levelFloat = normalizedValue * 3;
    const lowerLevel = Math.floor(levelFloat);
    const upperLevel = Math.min(lowerLevel + 1, 3);
    const t = levelFloat - lowerLevel;

    const lowerConfig = this.opacityLevels[lowerLevel];
    const upperConfig = this.opacityLevels[upperLevel];

    const opacity = lowerConfig.opacity + (upperConfig.opacity - lowerConfig.opacity) * t;
    const blur = lowerConfig.blur + (upperConfig.blur - lowerConfig.blur) * t;

    this.container.style.background = `rgba(0, 0, 0, ${opacity})`;
    this.container.style.backdropFilter = `blur(${blur}px)`;
    (this.container.style as any).WebkitBackdropFilter = `blur(${blur}px)`;
  }

  private setOpacityLevel(level: number): void {
    this.currentOpacityLevel = level;
    const config = this.opacityLevels[level];
    this.container.style.background = `rgba(0, 0, 0, ${config.opacity})`;
    this.container.style.backdropFilter = `blur(${config.blur}px)`;
    (this.container.style as any).WebkitBackdropFilter = `blur(${config.blur}px)`;
    // Sync slider value
    const slider = this.shadowRoot.getElementById('opacity-slider') as HTMLInputElement;
    if (slider) {
      slider.value = this.levelToSliderValue(level).toString();
    }
    if (this.opacityChangeCallback) this.opacityChangeCallback(level);
  }

  private keyboardController: any = null;
  private scrollController: ScrollController | null = null;
  public setKeyboardController(controller: any) {
    this.keyboardController = controller;
  }
  public setScrollController(controller: ScrollController) {
    this.scrollController = controller;
  }

  private totalParagraphs: number = 0;

  public setParagraphs(title: string, paragraphs: string[], metadata?: ParagraphMetadata[]) {
    const titleIndicator = this.shadowRoot.getElementById('title-indicator');
    if (titleIndicator) titleIndicator.textContent = title;
    this.totalParagraphs = paragraphs.length;
    this.paragraphMetadata = metadata || [];
    const plainPages = paragraphs.map(htmlToPlainText);
    this.compactPages = plainPages.map(compactText);
    this.locateHighlights();
    const minimap = this.shadowRoot.getElementById('minimap');
    if (minimap) {
      minimap.innerHTML = '';
      const itemHeight = Math.max(
        5,
        Math.min(11, Math.floor(420 / Math.max(1, paragraphs.length)))
      );
      paragraphs.forEach((paragraph, i) => {
        const item = document.createElement('div');
        const weight = textWeight(plainPages[i]);
        const isImage = /<img\b/.test(paragraph);
        item.className = isImage ? 'minimap-item image' : 'minimap-item';
        // The line grows with the page's text; square root keeps short pages visible
        const length = isImage ? 0.44 : Math.min(0.72, 0.16 + 0.56 * Math.sqrt(weight / 700));
        item.style.setProperty('--length', `${Math.round(length * 100)}%`);
        item.style.height = `${isImage ? Math.round(itemHeight * 1.5) : itemHeight}px`;
        item.dataset.index = i.toString();
        minimap.appendChild(item);
      });
    }
    this.isKoreanArticle = paragraphs.some(hasHangul);
    this.shadowRoot.getElementById('overlay')?.classList.toggle('hangul', this.isKoreanArticle);
    this.applyFontFamily();
  }

  public updateMinimap(currentIndex: number) {
    const minimap = this.shadowRoot.getElementById('minimap');
    const counter = this.shadowRoot.getElementById('minimap-counter');
    if (minimap) {
      const items = minimap.querySelectorAll('.minimap-item');
      items.forEach((item, i) => {
        item.classList.remove('active');
        if (i < currentIndex) item.classList.add('read');
        else if (i === currentIndex) {
          item.classList.add('active');
          item.classList.remove('read');
        } else item.classList.remove('read');
      });
      const activeItem = minimap.querySelector('.minimap-item.active') as HTMLElement;
      if (activeItem) {
        const minimapRect = minimap.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        const relativeTop = itemRect.top - minimapRect.top;
        if (relativeTop < 20 || relativeTop > minimap.clientHeight - 20) {
          activeItem.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    }
    if (counter) counter.textContent = `${currentIndex + 1} / ${this.totalParagraphs}`;
  }

  public setTimeLeft(minutes: number) {
    const timeLeft = this.shadowRoot.getElementById('time-left');
    if (!timeLeft) return;
    if (minutes <= 0) timeLeft.textContent = '';
    else if (minutes < 1) timeLeft.textContent = '< 1 min left';
    else timeLeft.textContent = `${minutes} min left`;
  }

  public setProgressBar(current: number, total: number, isCompleted: boolean = false) {
    const bar = this.shadowRoot.getElementById('progress-bar');
    if (bar && total > 0) {
      const percentage = isCompleted ? 100 : ((current + 1) / total) * 100;
      bar.style.width = `${percentage}%`;
    }
  }

  public async updateParagraph(
    text: string,
    prevText: string | null = null,
    nextText: string | null = null,
    prev2Text: string | null = null,
    next2Text: string | null = null
  ) {
    const card = this.shadowRoot.getElementById('focus-card');
    const completion = this.shadowRoot.getElementById('completion-card');
    const prevParagraph = this.shadowRoot.getElementById('prev-paragraph');
    const nextParagraph = this.shadowRoot.getElementById('next-paragraph');
    const prev2Paragraph = this.shadowRoot.getElementById('prev2-paragraph');
    const next2Paragraph = this.shadowRoot.getElementById('next2-paragraph');
    const container = this.shadowRoot.getElementById('paragraph-container');

    if (card && completion) {
      completion.classList.remove('visible');
      card.style.display = 'block';
      card.classList.add('card-hidden');
      await new Promise((r) => setTimeout(r, 100));
      // Use innerHTML for links, lists and images (sanitized to a safe subset)
      card.innerHTML = this.sanitizeHtml(text);
      card.scrollTop = 0;
      this.handleImageErrors(card);

      // Show/hide context paragraphs based on paragraphCount setting
      const showLevel1 = this.currentParagraphCount >= 3;
      const showLevel2 = this.currentParagraphCount >= 5;

      if (prev2Paragraph) {
        prev2Paragraph.innerHTML = prev2Text ? this.sanitizeHtml(prev2Text) : '';
        prev2Paragraph.style.display = showLevel2 && prev2Text ? 'block' : 'none';
        // Scroll to bottom to show end of paragraph (natural reading flow)
        prev2Paragraph.scrollTop = prev2Paragraph.scrollHeight;
      }
      if (prevParagraph) {
        prevParagraph.innerHTML = prevText ? this.sanitizeHtml(prevText) : '';
        prevParagraph.style.display = showLevel1 && prevText ? 'block' : 'none';
        // Scroll to bottom to show end of paragraph (natural reading flow)
        prevParagraph.scrollTop = prevParagraph.scrollHeight;
      }
      if (nextParagraph) {
        nextParagraph.innerHTML = nextText ? this.sanitizeHtml(nextText) : '';
        nextParagraph.style.display = showLevel1 && nextText ? 'block' : 'none';
      }
      if (next2Paragraph) {
        next2Paragraph.innerHTML = next2Text ? this.sanitizeHtml(next2Text) : '';
        next2Paragraph.style.display = showLevel2 && next2Text ? 'block' : 'none';
      }

      this.selectionMenu.hide();
      this.renderHighlights();

      // Center the card using measured positions; images change sizes as they load
      container?.querySelectorAll('img').forEach((img) => {
        if (!img.complete) img.addEventListener('load', () => this.relayout(), { once: true });
      });
      this.relayout();
      this.onboardingGuide.refresh();
      card.classList.remove('card-hidden');
    }
  }

  /** Replace images that fail to load with a short notice instead of a broken icon. */
  private handleImageErrors(root: HTMLElement): void {
    root.querySelectorAll('img').forEach((img) => {
      img.addEventListener(
        'error',
        () => {
          const notice = document.createElement('div');
          notice.className = 'image-unavailable';
          notice.textContent = img.alt ? `Image unavailable: ${img.alt}` : 'Image unavailable';
          img.replaceWith(notice);
        },
        { once: true }
      );
    });
  }

  /**
   * Sanitize page HTML to the reader-safe subset (structure, emphasis, links, images).
   * Defense-in-depth: content is already built from sanitized parts.
   */
  private sanitizeHtml(html: string): string {
    return sanitizeReaderHtml(html);
  }

  public showCompletion(stats: { timeSpentMs: number; paragraphsRead: number }) {
    const card = this.shadowRoot.getElementById('focus-card');
    const completion = this.shadowRoot.getElementById('completion-card');
    const timeStat = this.shadowRoot.getElementById('stat-time');
    const countStat = this.shadowRoot.getElementById('stat-count');
    const timeLeft = this.shadowRoot.getElementById('time-left');
    if (card && completion && timeStat && countStat) {
      card.style.display = 'none';
      completion.classList.add('visible');
      const mins = Math.floor(stats.timeSpentMs / 60000);
      const secs = Math.floor((stats.timeSpentMs % 60000) / 1000);
      timeStat.textContent = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      countStat.textContent = `${stats.paragraphsRead} ${stats.paragraphsRead === 1 ? 'page' : 'pages'}`;
      if (timeLeft) timeLeft.textContent = '';
    }
  }

  /** Shown while the article is still arriving; the first page replaces it. */
  public showLoading(): void {
    const card = this.shadowRoot.getElementById('focus-card');
    if (!card) return;
    const notice = document.createElement('p');
    notice.className = 'loading';
    notice.textContent = 'Waiting for the article to load';
    card.replaceChildren(notice);
  }

  public setError(message: string) {
    const status = this.shadowRoot.getElementById('status');
    const card = this.shadowRoot.getElementById('focus-card');
    if (status) status.textContent = '';
    if (card) {
      card.textContent = message;
      card.classList.add('error');
    }
  }

  private setupEvents() {
    this.container.addEventListener(
      'wheel',
      (e) => {
        // Let open panels (settings, library) scroll natively
        if (
          this.shadowRoot.querySelector('#settings-panel.visible:hover, #side-panel.visible:hover')
        ) {
          e.stopPropagation();
          return;
        }
        // Nor turn pages behind a dialog, whose text field may scroll
        if (this.isDialogOpen()) {
          e.stopPropagation();
          if (!this.shadowRoot.querySelector('textarea:hover, .highlight-preview:hover'))
            e.preventDefault();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        // Pinching sends wheel events with ctrlKey set
        if (e.ctrlKey || !this.scrollController) return;
        this.setQuiet(true);
        this.scrollController.handleWheel(e.deltaY, {
          notch: isWheelClick(e),
          time: e.timeStamp,
          // A page taller than the screen scrolls first, then the wheel turns the page
          scrollWithin: (deltaY) => this.scrollFocusCard(deltaY),
        });
      },
      { passive: false, capture: true }
    );
    // Keys pressed in the reader never reach the page: sites' own shortcuts
    // (e.g. GeekNews single-letter keys) would otherwise fire, even while typing a memo.
    // Stopped while bubbling, after the reader's own fields have handled them.
    for (const type of ['keydown', 'keyup', 'keypress'] as const) {
      this.container.addEventListener(type, (e) => e.stopPropagation());
    }
    this.container.addEventListener(
      'keydown',
      (e) => {
        // Typing in a memo/note field: keys belong to the field
        if (this.isTypingInField()) {
          if (e.key === 'Escape') this.closeAllModals();
          return;
        }

        // Enter and Space press the button that has focus; dialogs keep their keys
        const focused = this.shadowRoot.activeElement;
        if ((e.key === 'Enter' && focused) || (e.key === ' ' && focused?.tagName === 'BUTTON')) {
          return;
        }
        if (this.isDialogOpen()) {
          if (e.key === 'Escape') this.closeAllModals();
          return;
        }

        if (e.key === 'Escape') {
          // An open menu or panel closes first; the next Escape leaves the reader
          if (this.selectionMenu.isOpen) {
            this.selectionMenu.hide();
            this.clearSelection();
            return;
          }
          if (this.closeOpenPanel()) return;
          if (this.exitRequestedCallback) this.exitRequestedCallback();
          return;
        }

        if (e.key === '[' || e.key === ']') {
          this.changeContentWidth(e.key === '[' ? -1 : 1);
          e.preventDefault();
          return;
        }

        if (this.handleLetterShortcut(e)) {
          e.preventDefault();
          return;
        }

        // A page taller than the screen: Down/Space/PageDown scroll it before turning the page
        if (this.scrollFocusCardByKey(e.key, e.shiftKey)) {
          e.preventDefault();
          return;
        }

        if (this.keyboardController) {
          const handled = this.keyboardController.handleKey(e.key);
          if (handled) {
            this.setQuiet(true);
            e.preventDefault();
            e.stopPropagation();
          }
        }
        if (
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown'].includes(
            e.key
          )
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true }
    );
    this.setupClickNavigation();
    // A clicked button would keep the focus, and with it Space and Enter. Runs before the
    // button's own handler, which may move the focus on to a text field.
    this.container.addEventListener(
      'click',
      (e) => {
        if (e.detail > 0 && !this.isTypingInField()) this.container.focus();
      },
      { capture: true }
    );
    this.container.addEventListener('mousemove', (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.setQuiet(false);
    });

    const card = this.shadowRoot.getElementById('focus-card');
    card?.addEventListener('scroll', () => this.updateOverflowState(), { passive: true });
    window.addEventListener('resize', this.handleResize);
  }

  /** V, M, B, L and D: the shortcuts named in the toolbar's tooltips. */
  private handleLetterShortcut(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    // With a Hangul (or other non-Latin) input source `key` is not a Latin letter:
    // use the physical key instead
    const letter = /^[a-z]$/i.test(e.key)
      ? e.key.toLowerCase()
      : /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase();
    const actions: Record<string, () => void> = {
      v: () => this.togglePageUnit(),
      m: () => this.openMemoModal(),
      b: () => this.toggleBookmark(),
      l: () => this.togglePanel(),
      d: () => this.openDashboard(),
    };
    if (letter && !e.repeat && this.selectionMenu.runKey(letter)) return true;
    const action = letter ? actions[letter] : undefined;
    if (!action) return false;
    if (!e.repeat) action();
    return true;
  }

  /** Close the library or the display settings if open. Returns true if one was. */
  private closeOpenPanel(): boolean {
    const open = ['side-panel', 'settings-panel'].some((id) =>
      this.shadowRoot.getElementById(id)?.classList.contains('visible')
    );
    this.closePanel();
    this.shadowRoot.getElementById('settings-panel')?.classList.remove('visible');
    if (open) this.container.focus();
    return open;
  }

  private isDialogOpen(): boolean {
    return ['memo-modal', 'highlight-modal', 'subscribe-modal'].some((id) =>
      this.shadowRoot.getElementById(id)?.classList.contains('visible')
    );
  }

  /** Fade the controls while pages are being turned; moving the pointer brings them back. */
  private setQuiet(quiet: boolean): void {
    this.shadowRoot.getElementById('overlay')?.classList.toggle('quiet', quiet);
  }

  private isTypingInField(): boolean {
    const active = this.shadowRoot.activeElement as HTMLElement | null;
    if (!active) return false;
    return (
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'INPUT' ||
      active.tagName === 'SELECT' ||
      active.isContentEditable
    );
  }

  private closeAllModals(): void {
    this.closeMemoModal();
    this.closeHighlightModal();
    this.closeSubscribeModal();
    (this.shadowRoot.activeElement as HTMLElement | null)?.blur();
    this.container.focus();
  }

  /** Keyboard paging inside an overflowing card. Returns true if it scrolled. */
  private scrollFocusCardByKey(key: string, shift: boolean): boolean {
    const forward = key === 'ArrowDown' || key === 'PageDown' || (key === ' ' && !shift);
    const backward = key === 'ArrowUp' || key === 'PageUp' || (key === ' ' && shift);
    if (!forward && !backward) return false;
    const card = this.shadowRoot.getElementById('focus-card');
    if (!card) return false;
    const step = Math.max(40, card.clientHeight * 0.85);
    return this.scrollFocusCard(forward ? step : -step, 'smooth');
  }

  /** Update the fade on the card's edges and the "more below" hint. */
  private updateOverflowState(): void {
    const card = this.shadowRoot.getElementById('focus-card');
    const hint = this.shadowRoot.getElementById('more-hint');
    if (!card) return;
    const maxScroll = card.scrollHeight - card.clientHeight;
    const overflowing = maxScroll > 2 && card.style.display !== 'none';
    const moreBelow = overflowing && card.scrollTop < maxScroll - 1;
    card.classList.toggle('more-below', moreBelow);
    card.classList.toggle('more-above', overflowing && card.scrollTop > 1);
    hint?.classList.toggle('visible', moreBelow);
  }

  /**
   * Put the focus card in the middle of the reading area (or at its top when the
   * card is taller), using real positions so margins and spacing never cut it off.
   */
  private centerFocusCard(): void {
    const container = this.shadowRoot.getElementById('paragraph-container');
    const card = this.shadowRoot.getElementById('focus-card');
    if (!container || !card || card.style.display === 'none') return;
    const spare = container.clientHeight - card.offsetHeight;
    container.scrollTop = card.offsetTop - Math.max(0, spare / 2);
    // Neighbouring text runs off the reading area: fade it out instead of cutting it
    const runsOff = container.scrollHeight > container.clientHeight + 1;
    container.classList.toggle('runs-off', runsOff && spare > 80);
  }

  /** Re-measure after anything that changes sizes (content, font, width, images, window). */
  private relayout(): void {
    this.shadowRoot
      .getElementById('overlay')
      ?.style.setProperty('--reader-reserved-x', `${this.getReservedHorizontalSpace()}px`);
    this.updateWidthControls();
    this.centerFocusCard();
    this.updateOverflowState();
  }

  private readonly handleResize = () => this.relayout();

  /** Scroll the focus card if it overflows in that direction. Returns true if it scrolled. */
  private scrollFocusCard(deltaY: number, behavior: ScrollBehavior = 'auto'): boolean {
    const card = this.shadowRoot.getElementById('focus-card');
    if (!card || card.style.display === 'none') return false;
    const maxScroll = card.scrollHeight - card.clientHeight;
    if (maxScroll <= 2) return false;
    const atTop = card.scrollTop <= 1;
    const atBottom = card.scrollTop >= maxScroll - 1;
    if ((deltaY > 0 && atBottom) || (deltaY < 0 && atTop)) return false;
    card.scrollBy({ top: deltaY, behavior });
    return true;
  }

  private setupClickNavigation(): void {
    const paragraphContainer = this.shadowRoot.getElementById('paragraph-container');
    if (!paragraphContainer) return;

    paragraphContainer.addEventListener('click', (e) => {
      // Ignore clicks on links (including text inside them)
      if ((e.target as HTMLElement).closest('a')) return;

      // Ignore if highlight modal is open
      const highlightModal = this.shadowRoot.getElementById('highlight-modal');
      if (highlightModal?.classList.contains('visible')) return;

      // Ignore if text is selected (user is highlighting)
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;

      // A highlight opens its menu
      const highlight = markIdAt(e.target);
      if (highlight !== null) {
        const mark = (e.target as Element).closest('mark')!;
        this.showHighlightMenu(Number(highlight), mark.getBoundingClientRect());
        return;
      }

      if (this.menuClosedByPress) return;

      // Navigate to next paragraph
      if (this.keyboardController) {
        this.keyboardController.handleKey('ArrowRight');
      }
    });
  }

  public mount() {
    if (!document.body.contains(this.container)) {
      this.originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.body.appendChild(this.container);
      requestAnimationFrame(() => {
        this.container.style.opacity = '1';
        this.container.focus();
      });
    }
  }

  public unmount() {
    if (document.body.contains(this.container)) {
      document.body.style.overflow = this.originalOverflow;
      document.body.removeChild(this.container);
    }
    if (this.scrollController) {
      this.scrollController.destroy();
      this.scrollController = null;
    }
    this.keyboardController = null;
    this.exitRequestedCallback = null;
    window.removeEventListener('resize', this.handleResize);
    this.container.innerHTML = '';
  }

  public onExitRequested(callback: () => void) {
    this.exitRequestedCallback = callback;
  }
  public setVisible(visible: boolean) {
    this.container.style.opacity = visible ? '1' : '0';
  }
  public onMemoSave(callback: MemoCallback): void {
    this.memoCallback = callback;
  }
  public onBookmarkToggle(callback: BookmarkCallback): void {
    this.bookmarkCallback = callback;
  }
  public onBookmarkDelete(callback: BookmarkDeleteCallback): void {
    this.bookmarkDeleteCallback = callback;
  }
  public onFontChange(callback: FontChangeCallback): void {
    this.fontChangeCallback = callback;
  }
  public onOpacityChange(callback: OpacityChangeCallback): void {
    this.opacityChangeCallback = callback;
  }
  public onFontSizeChange(callback: FontSizeChangeCallback): void {
    this.fontSizeChangeCallback = callback;
  }
  public onEmailSubscribe(callback: EmailSubscribeCallback): void {
    this.emailSubscribeCallback = callback;
  }

  public setCurrentParagraphState(
    index: number,
    text: string,
    memo: string,
    isBookmarked: boolean
  ): void {
    this.currentParagraphIndex = index;
    this.currentParagraphText = text;
    this.currentMemo = memo;
    this.isCurrentBookmarked = isBookmarked;
    this.renderHighlights();
    this.updateMemoButtonState();
    this.setBookmarkButtonState(isBookmarked);

    // Notify paragraph change callback (for PDF preview updates)
    if (this.paragraphChangeCallback) {
      const metadata = this.paragraphMetadata[index] || null;
      this.paragraphChangeCallback(index, metadata);
    }
  }

  private setBookmarkButtonState(isBookmarked: boolean): void {
    const btn = this.shadowRoot.getElementById('bookmark-btn');
    if (btn) btn.classList.toggle('active', isBookmarked);
  }

  public applyPreferences(
    fontFamily: string,
    opacityLevel: number,
    fontSize: number = 22,
    paragraphCount: 1 | 3 | 5 = 3,
    paragraphSpacing: 0 | 1 | 2 = 1
  ): void {
    const fontIndex = this.fontOptions.findIndex((f) => f.label === fontFamily);
    if (fontIndex >= 0) this.setFont(fontIndex);
    if (opacityLevel >= 0 && opacityLevel < this.opacityLevels.length)
      this.setOpacityLevel(opacityLevel);

    // Find closest font size in options
    let fontSizeIndex = this.fontSizeOptions.indexOf(fontSize);
    if (fontSizeIndex < 0) {
      // Find closest match
      fontSizeIndex = this.fontSizeOptions.findIndex((size) => size >= fontSize);
      if (fontSizeIndex < 0) fontSizeIndex = this.fontSizeOptions.length - 1;
    }
    this.currentFontSizeIndex = fontSizeIndex;
    this.applyFontSize();
    this.updateFontSizeButtons();

    // Apply paragraph count
    this.currentParagraphCount = paragraphCount;
    this.shadowRoot.querySelectorAll('.count-btn').forEach((btn) => {
      btn.classList.toggle(
        'active',
        parseInt((btn as HTMLElement).dataset.count || '3') === paragraphCount
      );
    });
    this.updateParagraphVisibility();

    // Apply paragraph spacing
    this.currentParagraphSpacing = paragraphSpacing;
    this.shadowRoot.querySelectorAll('.spacing-btn').forEach((btn) => {
      btn.classList.toggle(
        'active',
        parseInt((btn as HTMLElement).dataset.spacing || '1') === paragraphSpacing
      );
    });
    this.applyParagraphSpacing();
  }

  public onParagraphCountChange(callback: ParagraphCountChangeCallback): void {
    this.paragraphCountChangeCallback = callback;
  }

  public onParagraphSpacingChange(callback: ParagraphSpacingChangeCallback): void {
    this.paragraphSpacingChangeCallback = callback;
  }

  public getParagraphCount(): 1 | 3 | 5 {
    return this.currentParagraphCount;
  }

  private setupOnboarding(): void {
    this.onboardingGuide.setup();
    this.onboardingGuide.onComplete(() => {
      if (this.onboardingCompleteCallback) {
        this.onboardingCompleteCallback();
      }
    });
  }

  public showOnboarding(): void {
    this.onboardingGuide.show();
  }

  public hideOnboarding(): void {
    this.onboardingGuide.hide();
  }

  public onOnboardingComplete(callback: () => void): void {
    this.onboardingCompleteCallback = callback;
  }

  // Extension point: get slot element for injecting custom content (e.g., PDF preview)
  public getExtensionSlot(position: 'left'): HTMLElement | null {
    return this.shadowRoot.getElementById(`reader-extension-slot-${position}`);
  }

  // Get current paragraph metadata (for PDF position tracking)
  public getCurrentParagraphMetadata(): ParagraphMetadata | null {
    return this.paragraphMetadata[this.currentParagraphIndex] || null;
  }

  // Register callback for paragraph changes (for PDF preview updates)
  public onParagraphChange(callback: OnParagraphChangeCallback): void {
    this.paragraphChangeCallback = callback;
  }
}
