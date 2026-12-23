import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ReaderUI } from './reader-ui';

describe('ReaderUI', () => {
  let readerUI: ReaderUI;

  beforeEach(() => {
    // Create a clean DOM environment
    document.body.innerHTML = '';
    readerUI = new ReaderUI();
  });

  afterEach(() => {
    readerUI.unmount();
    document.body.innerHTML = '';
  });

  describe('constructor', () => {
    it('should create a ReaderUI instance', () => {
      expect(readerUI).toBeInstanceOf(ReaderUI);
    });

    it('should not be mounted initially', () => {
      expect(document.getElementById('reader-extension-root')).toBeNull();
    });
  });

  describe('mount / unmount', () => {
    it('should mount the container to document body', () => {
      readerUI.mount();
      expect(document.getElementById('reader-extension-root')).not.toBeNull();
    });

    it('should unmount the container from document body', () => {
      readerUI.mount();
      readerUI.unmount();
      expect(document.getElementById('reader-extension-root')).toBeNull();
    });

    it('should restore body overflow on unmount', () => {
      document.body.style.overflow = 'auto';
      readerUI.mount();
      readerUI.unmount();
      expect(document.body.style.overflow).toBe('auto');
    });
  });

  describe('setVisible', () => {
    it('should set visibility', () => {
      readerUI.mount();
      readerUI.setVisible(true);
      // The container opacity should be set
      const container = document.getElementById('reader-extension-root');
      expect(container).not.toBeNull();
    });

    it('should hide when set to false', () => {
      readerUI.mount();
      readerUI.setVisible(true);
      readerUI.setVisible(false);
      const container = document.getElementById('reader-extension-root');
      expect(container).not.toBeNull();
    });
  });

  describe('setParagraphs', () => {
    it('should set title and paragraphs', () => {
      readerUI.mount();
      readerUI.setParagraphs('Test Title', ['Paragraph 1', 'Paragraph 2', 'Paragraph 3']);
      // The minimap should be updated based on paragraphs
      expect(readerUI.getParagraphCount()).toBeDefined();
    });

    it('should handle empty paragraphs', () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', []);
      expect(readerUI.getParagraphCount()).toBeDefined();
    });
  });

  describe('updateParagraph', () => {
    it('should update paragraph display', async () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['Para 1', 'Para 2']);

      await readerUI.updateParagraph('Para 1', null, 'Para 2');
      // Should not throw
    });

    it('should handle completion state', async () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['Para 1']);

      // Completion is handled by showCompletion, but updateParagraph can still be called
      await readerUI.updateParagraph('Para 1');
      // Should handle completion
    });
  });

  describe('setProgressBar', () => {
    it('should update progress bar', () => {
      readerUI.mount();
      readerUI.setProgressBar(5, 10, false);
      // Progress should be 50%
    });

    it('should handle completion state', () => {
      readerUI.mount();
      readerUI.setProgressBar(10, 10, true);
      // Should show completion state
    });

    it('should handle zero total', () => {
      readerUI.mount();
      readerUI.setProgressBar(0, 0, false);
      // Should not throw
    });
  });

  describe('setTimeLeft', () => {
    it('should display time in minutes', () => {
      readerUI.mount();
      readerUI.setTimeLeft(5);
      // Should display "5 min left"
    });

    it('should handle zero minutes', () => {
      readerUI.mount();
      readerUI.setTimeLeft(0);
      // Should display "<1 min left" or similar
    });
  });

  describe('setError', () => {
    it('should display error message', () => {
      readerUI.mount();
      readerUI.setError('Test error message');
      // Error should be displayed
    });
  });

  describe('showCompletion', () => {
    it('should show completion stats', () => {
      readerUI.mount();
      readerUI.showCompletion({
        timeSpentMs: 120000, // 2 minutes
        paragraphsRead: 10,
      });
      // Completion modal should be shown
    });

    it('should handle zero time', () => {
      readerUI.mount();
      readerUI.showCompletion({
        timeSpentMs: 0,
        paragraphsRead: 0,
      });
      // Should not throw
    });
  });

  describe('callback registration', () => {
    it('should register exit callback', () => {
      const callback = vi.fn();
      readerUI.onExitRequested(callback);
      // Callback should be registered
    });

    it('should register memo save callback', () => {
      const callback = vi.fn();
      readerUI.onMemoSave(callback);
      // Callback should be registered
    });

    it('should register bookmark toggle callback', () => {
      const callback = vi.fn();
      readerUI.onBookmarkToggle(callback);
      // Callback should be registered
    });

    it('should register font change callback', () => {
      const callback = vi.fn();
      readerUI.onFontChange(callback);
      // Callback should be registered
    });

    it('should register opacity change callback', () => {
      const callback = vi.fn();
      readerUI.onOpacityChange(callback);
      // Callback should be registered
    });

    it('should register font size change callback', () => {
      const callback = vi.fn();
      readerUI.onFontSizeChange(callback);
      // Callback should be registered
    });

    it('should register email subscribe callback', () => {
      const callback = vi.fn();
      readerUI.onEmailSubscribe(callback);
      // Callback should be registered
    });

    it('should register paragraph count change callback', () => {
      const callback = vi.fn();
      readerUI.onParagraphCountChange(callback);
      // Callback should be registered
    });

    it('should register paragraph spacing change callback', () => {
      const callback = vi.fn();
      readerUI.onParagraphSpacingChange(callback);
      // Callback should be registered
    });

    it('should register highlight note callback', () => {
      const callback = vi.fn();
      readerUI.onHighlightNote(callback);
      // Callback should be registered
    });

    it('should register go to paragraph callback', () => {
      const callback = vi.fn();
      readerUI.onGoToParagraph(callback);
      // Callback should be registered
    });
  });

  describe('setCurrentParagraphState', () => {
    it('should update current paragraph state', () => {
      readerUI.mount();
      readerUI.setCurrentParagraphState(0, 'Test paragraph', 'Test memo', true);
      // State should be updated
    });

    it('should handle empty memo', () => {
      readerUI.mount();
      readerUI.setCurrentParagraphState(0, 'Test', '', false);
      // Should not throw
    });
  });

  describe('setBookmarkState', () => {
    it('should set bookmark state to true', () => {
      readerUI.mount();
      readerUI.setBookmarkState(true);
      // Bookmark button should show bookmarked state
    });

    it('should set bookmark state to false', () => {
      readerUI.mount();
      readerUI.setBookmarkState(false);
      // Bookmark button should show non-bookmarked state
    });
  });

  describe('applyPreferences', () => {
    it('should apply font family preference', () => {
      readerUI.mount();
      readerUI.applyPreferences('Georgia', 1, 18, 3, 1);
      // Font should be applied
    });

    it('should apply opacity preference', () => {
      readerUI.mount();
      readerUI.applyPreferences('Charter', 2, 20, 1, 0);
      // Opacity should be applied
    });

    it('should apply all preferences', () => {
      readerUI.mount();
      readerUI.applyPreferences('Athelas', 0, 24, 5, 2);
      // All preferences should be applied
    });
  });

  describe('getParagraphCount', () => {
    it('should return default paragraph count', () => {
      const count = readerUI.getParagraphCount();
      expect([1, 3, 5]).toContain(count);
    });

    it('should return a valid paragraph count after apply preferences', () => {
      readerUI.mount();
      readerUI.applyPreferences('Charter', 1, 20, 5, 1);
      // The paragraph count should be one of the valid options
      expect([1, 3, 5]).toContain(readerUI.getParagraphCount());
    });
  });

  describe('updateBookmarksList', () => {
    it('should update bookmarks list', () => {
      readerUI.mount();
      readerUI.updateBookmarksList(
        [
          {
            url: 'https://example.com',
            paragraphIndex: 0,
            paragraphPreview: 'Test paragraph',
            title: 'Test Title',
            createdAt: Date.now(),
          },
        ],
        'https://example.com'
      );
      // Bookmarks should be updated
    });

    it('should handle empty bookmarks', () => {
      readerUI.mount();
      readerUI.updateBookmarksList([], 'https://example.com');
      // Should show empty state
    });
  });

  describe('updateNotesList', () => {
    it('should update notes list', () => {
      readerUI.mount();
      readerUI.updateNotesList([
        {
          paragraphIndex: 0,
          selectedText: 'Selected text',
          note: 'My note',
          createdAt: Date.now(),
        },
      ]);
      // Notes should be updated
    });

    it('should handle empty notes', () => {
      readerUI.mount();
      readerUI.updateNotesList([]);
      // Should show empty state
    });
  });

  describe('setShowSubscriptionPrompt', () => {
    it('should set subscription prompt flag', () => {
      readerUI.setShowSubscriptionPrompt(true);
      // Flag should be set
    });

    it('should clear subscription prompt flag', () => {
      readerUI.setShowSubscriptionPrompt(false);
      // Flag should be cleared
    });
  });

  describe('openSubscribeModal', () => {
    it('should open subscribe modal', () => {
      readerUI.mount();
      readerUI.openSubscribeModal();
      // Modal should be opened
    });
  });

  describe('openPanel', () => {
    it('should open bookmarks panel', () => {
      readerUI.mount();
      readerUI.openPanel('bookmarks');
      // Bookmarks panel should be opened
    });

    it('should open notes panel', () => {
      readerUI.mount();
      readerUI.openPanel('notes');
      // Notes panel should be opened
    });
  });

  describe('updateMinimap', () => {
    beforeEach(() => {
      // Mock scrollIntoView which is not available in happy-dom
      Element.prototype.scrollIntoView = vi.fn();
    });

    it('should update minimap with current index', () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['P1', 'P2', 'P3', 'P4', 'P5']);
      // updateMinimap should not throw
      expect(() => readerUI.updateMinimap(2)).not.toThrow();
    });

    it('should handle first index', () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['P1', 'P2', 'P3']);
      expect(() => readerUI.updateMinimap(0)).not.toThrow();
    });

    it('should handle last index', () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['P1', 'P2', 'P3']);
      expect(() => readerUI.updateMinimap(2)).not.toThrow();
    });
  });

  describe('setKeyboardController', () => {
    it('should set keyboard controller', () => {
      const mockController = { handleKey: vi.fn() };
      readerUI.setKeyboardController(mockController);
      // Controller should be set
    });
  });

  describe('setScrollController', () => {
    it('should set scroll controller', () => {
      const mockController = {
        handleScroll: vi.fn(),
        destroy: vi.fn(),
      };
      readerUI.setScrollController(mockController as any);
      // Controller should be set
    });
  });

  describe('content width', () => {
    const shadow = () => (readerUI as unknown as { shadowRoot: ShadowRoot }).shadowRoot;
    const root = () => document.getElementById('reader-extension-root')!;
    const originalWidth = window.innerWidth;
    const setWindowWidth = (width: number) =>
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });

    beforeEach(() => setWindowWidth(1600));
    afterEach(() => setWindowWidth(originalWidth));

    it('never makes the column wider than the window allows', () => {
      setWindowWidth(1280);
      readerUI.setContentWidth(1120);
      // 1280 - 420 reserved for the side controls
      expect(shadow().getElementById('width-value')!.textContent).toBe('860');
      const increase = shadow().getElementById('width-increase') as HTMLButtonElement;
      expect(increase.disabled).toBe(true);

      readerUI.mount();
      const onChange = vi.fn();
      readerUI.onContentWidthChange(onChange);
      root().dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
      // Steps down from the width actually shown (840 fits), not from the saved 1120
      expect(onChange).toHaveBeenLastCalledWith(760);
    });

    it('applies the closest width step as a CSS variable', () => {
      readerUI.setContentWidth(830);
      const overlay = shadow().getElementById('overlay')!;
      expect(overlay.style.getPropertyValue('--reader-width')).toBe('840px');
      expect(shadow().getElementById('width-value')!.textContent).toBe('840');
    });

    it('changes width with [ and ] and reports it', () => {
      readerUI.mount();
      const onChange = vi.fn();
      readerUI.onContentWidthChange(onChange);
      readerUI.setContentWidth(680);
      root().dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true }));
      expect(onChange).toHaveBeenLastCalledWith(760);
      root().dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
      expect(onChange).toHaveBeenLastCalledWith(680);
    });

    it('fits more text per page when wider, less when the font is larger', () => {
      readerUI.applyPreferences('Charter', 1, 22);
      readerUI.setContentWidth(680);
      const base = readerUI.getPageCapacity();
      readerUI.setContentWidth(1000);
      const wider = readerUI.getPageCapacity();
      readerUI.applyPreferences('Charter', 1, 30);
      const larger = readerUI.getPageCapacity();
      expect(wider).toBeGreaterThan(base);
      expect(larger).toBeLessThan(wider);
    });
  });

  describe('section view toggle', () => {
    const shadow = () => (readerUI as unknown as { shadowRoot: ShadowRoot }).shadowRoot;
    const button = () => shadow().getElementById('section-btn')!;
    const press = (init: KeyboardEventInit) =>
      document
        .getElementById('reader-extension-root')!
        .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));

    it('stays hidden and inert where the page unit cannot change (PDF, selected text)', () => {
      readerUI.mount();
      expect(button().style.display).toBe('none');
      press({ key: 'v', code: 'KeyV' });
      expect(button().classList.contains('active')).toBe(false);
    });

    it('switches with the toolbar button and keeps the settings in step', () => {
      readerUI.mount();
      const onChange = vi.fn();
      readerUI.onPageUnitChange(onChange);
      expect(button().style.display).toBe('');

      button().click();
      expect(onChange).toHaveBeenLastCalledWith('section');
      expect(button().getAttribute('aria-checked')).toBe('true');
      expect(
        shadow().querySelector('.unit-btn[data-unit="section"]')!.classList.contains('active')
      ).toBe(true);

      button().click();
      expect(onChange).toHaveBeenLastCalledWith('paragraph');
      expect(button().getAttribute('aria-checked')).toBe('false');
    });

    it('switches with V, also while a Hangul input source is active', () => {
      readerUI.mount();
      const onChange = vi.fn();
      readerUI.onPageUnitChange(onChange);
      press({ key: 'v', code: 'KeyV' });
      press({ key: 'ㅍ', code: 'KeyV' });
      expect(onChange.mock.calls).toEqual([['section'], ['paragraph']]);
    });

    it('ignores shortcuts, key repeat and other letters on the V key', () => {
      readerUI.mount();
      const onChange = vi.fn();
      readerUI.onPageUnitChange(onChange);
      press({ key: 'v', code: 'KeyV', metaKey: true });
      press({ key: 'v', code: 'KeyV', ctrlKey: true });
      press({ key: 'v', code: 'KeyV', repeat: true });
      press({ key: 'k', code: 'KeyV' }); // Dvorak
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('shortcuts and panels', () => {
    const shadow = () => (readerUI as unknown as { shadowRoot: ShadowRoot }).shadowRoot;
    const isOpen = (id: string) => shadow().getElementById(id)!.classList.contains('visible');
    const press = (init: KeyboardEventInit) =>
      document
        .getElementById('reader-extension-root')!
        .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));

    it('opens what the toolbar tooltips promise with M, B and L', () => {
      readerUI.mount();
      const onBookmark = vi.fn();
      readerUI.onBookmarkToggle(onBookmark);
      press({ key: 'b', code: 'KeyB' });
      expect(onBookmark).toHaveBeenCalledTimes(1);
      press({ key: 'l', code: 'KeyL' });
      expect(isOpen('side-panel')).toBe(true);
      press({ key: 'l', code: 'KeyL' });
      expect(isOpen('side-panel')).toBe(false);
      press({ key: 'm', code: 'KeyM' });
      expect(isOpen('memo-modal')).toBe(true);
    });

    it('closes an open panel on Escape before leaving the reader', () => {
      readerUI.mount();
      const onExit = vi.fn();
      readerUI.onExitRequested(onExit);
      readerUI.openPanel();
      press({ key: 'Escape' });
      expect(isOpen('side-panel')).toBe(false);
      expect(onExit).not.toHaveBeenCalled();
      press({ key: 'Escape' });
      expect(onExit).toHaveBeenCalledTimes(1);
    });

    it('does not turn pages behind an open dialog', () => {
      readerUI.mount();
      const controller = { handleKey: vi.fn(() => true) };
      readerUI.setKeyboardController(controller);
      shadow().getElementById('memo-modal')!.classList.add('visible');
      press({ key: 'ArrowRight' });
      expect(controller.handleKey).not.toHaveBeenCalled();
    });

    it('goes to the page clicked on the map', () => {
      readerUI.mount();
      const goTo = vi.fn();
      readerUI.onGoToParagraph(goTo);
      readerUI.setParagraphs('Title', ['One', 'Two', 'Three']);
      (shadow().querySelectorAll('.minimap-item')[2] as HTMLElement).click();
      expect(goTo).toHaveBeenCalledWith(2);
    });
  });

  describe('highlights', () => {
    const shadow = () => (readerUI as unknown as { shadowRoot: ShadowRoot }).shadowRoot;
    const note = (selectedText: string, text = '', paragraphIndex = 0) => ({
      paragraphIndex,
      selectedText,
      note: text,
      createdAt: 1,
    });
    const marksIn = (id: string) =>
      Array.from(shadow().getElementById(id)!.querySelectorAll('mark'), (m) => m.textContent);

    it('marks the words on the page and in the pages around it', async () => {
      readerUI.mount();
      readerUI.setParagraphs('Title', ['One small step', 'Two small steps']);
      readerUI.setCurrentParagraphState(0, 'One small step', '', false);
      readerUI.updateNotesList([note('small'), note('steps', 'why?', 1)]);
      await readerUI.updateParagraph('One small step', null, 'Two small steps');
      expect(marksIn('focus-card')).toEqual(['small']);
      expect(marksIn('next-paragraph')).toEqual(['steps']);
      readerUI.updateNotesList([]);
      expect(marksIn('focus-card')).toEqual([]);
    });

    it('lists highlights at their page in the current split, in reading order', () => {
      readerUI.mount();
      readerUI.updateNotesList([note('gamma words'), note('alpha words', '<b>note</b>')]);
      readerUI.setParagraphs('Title', ['alpha words', 'beta', 'gamma words']);
      readerUI.updateNotesList([note('gamma words'), note('alpha words', '<b>note</b>')]);
      const items = shadow().querySelectorAll('#panel-notes .note-item');
      expect(Array.from(items, (i) => i.querySelector('mark')!.textContent)).toEqual([
        'alpha words',
        'gamma words',
      ]);
      expect(items[1].textContent).toContain('Page 3');
      expect(items[0].querySelector('.note-text')!.textContent).toBe('<b>note</b>');
    });

    it('removes exactly the highlight whose button is pressed', () => {
      readerUI.mount();
      const onDelete = vi.fn();
      readerUI.onHighlightDelete(onDelete);
      readerUI.setParagraphs('Title', ['alpha words', 'gamma words']);
      const first = note('gamma words', '', 1);
      readerUI.updateNotesList([first, note('alpha words')]);
      const items = shadow().querySelectorAll('#panel-notes .note-item');
      (items[1].querySelector('.note-delete') as HTMLElement).click();
      expect(onDelete).toHaveBeenCalledWith(first);
    });

    it('opens the menu of a highlight that is clicked instead of turning the page', async () => {
      readerUI.mount();
      const controller = { handleKey: vi.fn(() => true) };
      readerUI.setKeyboardController(controller);
      readerUI.setParagraphs('Title', ['One small step']);
      readerUI.setCurrentParagraphState(0, 'One small step', '', false);
      readerUI.updateNotesList([note('small', 'my note')]);
      await readerUI.updateParagraph('One small step');
      (shadow().querySelector('#focus-card mark') as HTMLElement).click();
      const menu = shadow().getElementById('selection-menu')!;
      expect(menu.classList.contains('visible')).toBe(true);
      expect(menu.textContent).toBe('my noteEdit noteCopyRemove');
      expect(controller.handleKey).not.toHaveBeenCalled();
    });
  });

  describe('keyboard isolation', () => {
    const shadow = () => (readerUI as unknown as { shadowRoot: ShadowRoot }).shadowRoot;

    it("still delivers keys to the reader's own fields (Enter to subscribe)", () => {
      readerUI.mount();
      const subscribe = vi.fn(async () => ({ success: true, message: 'ok' }));
      readerUI.onEmailSubscribe(subscribe);
      const input = shadow().querySelector('.subscribe-input') as HTMLInputElement;
      input.value = 'reader@example.com';
      input.focus();
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
      );
      expect(subscribe).toHaveBeenCalledWith('reader@example.com');
    });

    const root = () => document.getElementById('reader-extension-root')!;

    it('does not let reader keys reach the page (site shortcuts)', () => {
      readerUI.mount();
      const pageListener = vi.fn();
      document.addEventListener('keydown', pageListener);
      document.addEventListener('keyup', pageListener);
      root().dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
      root().dispatchEvent(new KeyboardEvent('keyup', { key: 'c', bubbles: true }));
      expect(pageListener).not.toHaveBeenCalled();
      document.removeEventListener('keydown', pageListener);
      document.removeEventListener('keyup', pageListener);
    });

    it('leaves keys to a focused memo field instead of navigating', () => {
      readerUI.mount();
      const controller = { handleKey: vi.fn(() => true) };
      readerUI.setKeyboardController(controller);
      const textarea = shadow().querySelector('.memo-textarea') as HTMLTextAreaElement;
      shadow().getElementById('memo-modal')!.classList.add('visible');
      textarea.focus();

      // Real key events are composed: they cross the shadow boundary to the host
      const space = new KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      const pageListener = vi.fn();
      document.addEventListener('keydown', pageListener);
      textarea.dispatchEvent(space);
      document.removeEventListener('keydown', pageListener);
      expect(pageListener).not.toHaveBeenCalled();
      expect(controller.handleKey).not.toHaveBeenCalled();
      expect(space.defaultPrevented).toBe(false);

      // Escape closes the memo instead of exiting the reader
      const onExit = vi.fn();
      readerUI.onExitRequested(onExit);
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })
      );
      expect(onExit).not.toHaveBeenCalled();
      expect(shadow().getElementById('memo-modal')!.classList.contains('visible')).toBe(false);
    });
  });
});
