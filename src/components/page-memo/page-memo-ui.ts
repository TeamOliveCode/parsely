import { DARK_TOKENS, MARK_STYLES, hasHangul, readingFont } from '../theme';

const BUTTON_WIDTH = 84;
const BUTTON_HEIGHT = 34;

export class PageMemoUI {
  private container: HTMLElement;
  private shadowRoot: ShadowRoot;
  private floatingBtn: HTMLElement | null = null;
  private modalEl: HTMLElement | null = null;
  private selectedText: string = '';
  private saveCallback: ((selectedText: string, note: string) => void) | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private mounted = false;

  constructor() {
    this.container = document.createElement('div');
    this.container.id = 'parsely-page-memo-root';
    Object.assign(this.container.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '0',
      height: '0',
      zIndex: '2147483646',
      pointerEvents: 'none',
    });
    this.shadowRoot = this.container.attachShadow({ mode: 'closed' });
    this.render();
  }

  private render() {
    const style = document.createElement('style');
    style.textContent = `
      :host { display: block; }
      .page-memo-btn, .page-memo-modal { ${DARK_TOKENS} color: var(--text); font: 400 14px/1.45 var(--ui-font); }
      button, textarea { font: inherit; color: inherit; }
      button { border: 0; background: none; padding: 0; cursor: pointer; }
      :focus-visible { outline: 2px solid var(--leaf); outline-offset: 3px; border-radius: 3px; }
      ${MARK_STYLES}
      .page-memo-btn {
        position: fixed; display: none; box-sizing: border-box; width: ${BUTTON_WIDTH}px; height: ${BUTTON_HEIGHT}px;
        align-items: center; justify-content: center; pointer-events: auto; z-index: 2147483646;
        background: var(--surface); border-radius: 4px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
      }
      .page-memo-btn:hover { background: #343935; }
      .page-memo-btn.visible { display: flex; }
      .page-memo-modal {
        position: fixed; inset: 0; width: 100vw; height: 100vh; display: none;
        align-items: center; justify-content: center; pointer-events: auto; z-index: 2147483646;
        background: rgba(0, 0, 0, 0.45);
      }
      .page-memo-modal.visible { display: flex; }
      .modal-content {
        box-sizing: border-box; width: calc(100% - 48px); max-width: 460px; padding: 24px;
        background: var(--surface); border-radius: 8px; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
      }
      .preview-text {
        margin-bottom: 18px; max-height: 130px; overflow-y: auto;
        font: 400 17px/1.75 'Charter', 'Georgia', serif; word-break: keep-all; overflow-wrap: break-word;
      }
      .memo-textarea {
        display: block; width: 100%; height: 104px; box-sizing: border-box; padding: 11px 13px;
        font-size: 15px; line-height: 1.6; resize: vertical;
        background: var(--field); border: 1px solid transparent; border-radius: 4px;
      }
      .memo-textarea:focus { outline: none; border-color: var(--text-faint); }
      .memo-textarea::placeholder { color: var(--text-faint); opacity: 1; }
      .modal-actions { display: flex; justify-content: flex-end; align-items: center; gap: 20px; margin-top: 18px; }
      .btn-cancel { color: var(--text-soft); }
      .btn-cancel:hover { color: var(--text); }
      .btn-save { padding: 8px 16px; border-radius: 4px; background: var(--text); color: #23261f; font-weight: 600; }
      .btn-save:hover { background: #fff; }
    `;
    this.shadowRoot.appendChild(style);

    // Floating button
    const btn = document.createElement('button');
    btn.className = 'page-memo-btn';
    btn.textContent = 'Add memo';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openModal();
    });
    this.shadowRoot.appendChild(btn);
    this.floatingBtn = btn;

    // Modal
    const modal = document.createElement('div');
    modal.className = 'page-memo-modal';
    modal.innerHTML = `
      <div class="modal-content">
        <div class="preview-text"><mark></mark></div>
        <textarea class="memo-textarea" placeholder="Add a note (optional)"></textarea>
        <div class="modal-actions">
          <button class="btn btn-cancel">Cancel</button>
          <button class="btn btn-save">Save memo</button>
        </div>
      </div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.closeModal();
    });
    modal.querySelector('.btn-cancel')?.addEventListener('click', () => this.closeModal());
    modal.querySelector('.btn-save')?.addEventListener('click', () => this.save());
    // Enter to save (with Cmd/Ctrl)
    modal.querySelector('.memo-textarea')?.addEventListener('keydown', (e) => {
      const ke = e as KeyboardEvent;
      if (ke.key === 'Enter' && (ke.metaKey || ke.ctrlKey)) {
        this.save();
      }
      if (ke.key === 'Escape') {
        this.closeModal();
      }
    });
    this.shadowRoot.appendChild(modal);
    this.modalEl = modal;
  }

  mount() {
    if (this.mounted) return;
    document.body.appendChild(this.container);
    this.mounted = true;
    document.addEventListener('mouseup', this.handleMouseUp);
    document.addEventListener('mousedown', this.handleMouseDown);
  }

  unmount() {
    if (!this.mounted) return;
    document.removeEventListener('mouseup', this.handleMouseUp);
    document.removeEventListener('mousedown', this.handleMouseDown);
    this.hideButton();
    this.closeModal();
    this.container.remove();
    this.mounted = false;
  }

  onSave(callback: (selectedText: string, note: string) => void) {
    this.saveCallback = callback;
  }

  private handleMouseDown = () => {
    this.hideButton();
  };

  private handleMouseUp = () => {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      const selection = window.getSelection();
      const text = selection?.toString().trim() || '';
      if (text.length >= 3 && selection && selection.rangeCount > 0) {
        this.selectedText = text;
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        this.showButton(rect.left + rect.width / 2 - BUTTON_WIDTH / 2, rect.bottom + 8);
      } else {
        this.hideButton();
      }
    }, 300);
  };

  private showButton(x: number, y: number) {
    if (!this.floatingBtn) return;
    // Ensure button stays within viewport
    const clampedX = Math.max(8, Math.min(x, window.innerWidth - BUTTON_WIDTH - 8));
    const clampedY = Math.max(8, Math.min(y, window.innerHeight - BUTTON_HEIGHT - 8));
    this.floatingBtn.style.left = `${clampedX}px`;
    this.floatingBtn.style.top = `${clampedY}px`;
    this.floatingBtn.classList.add('visible');
  }

  private hideButton() {
    this.floatingBtn?.classList.remove('visible');
  }

  private openModal() {
    if (!this.modalEl) return;
    this.hideButton();
    const preview = this.modalEl.querySelector('.preview-text mark') as HTMLElement;
    const textarea = this.modalEl.querySelector('.memo-textarea') as HTMLTextAreaElement;
    if (preview) {
      preview.textContent = this.selectedText;
      preview.style.fontFamily = readingFont(hasHangul(this.selectedText));
    }
    if (textarea) {
      textarea.value = '';
      setTimeout(() => textarea.focus(), 50);
    }
    this.modalEl.classList.add('visible');
  }

  private closeModal() {
    this.modalEl?.classList.remove('visible');
  }

  private save() {
    const textarea = this.modalEl?.querySelector('.memo-textarea') as HTMLTextAreaElement;
    const note = textarea?.value.trim() || '';
    if (this.saveCallback && this.selectedText) {
      this.saveCallback(this.selectedText, note);
    }
    this.closeModal();
  }
}
