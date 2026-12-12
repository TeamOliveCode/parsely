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

      .page-memo-btn {
        position: fixed;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: #1a1a1a;
        border: 2px solid #00ff9f;
        color: #00ff9f;
        font-size: 18px;
        cursor: pointer;
        display: none;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
        z-index: 2147483646;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
        transition: transform 0.15s ease, background 0.15s ease;
        line-height: 1;
      }
      .page-memo-btn:hover {
        background: #00ff9f;
        color: #000;
        transform: scale(1.1);
      }
      .page-memo-btn.visible {
        display: flex;
      }

      .page-memo-modal {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(0, 0, 0, 0.5);
        display: none;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
        z-index: 2147483646;
      }
      .page-memo-modal.visible {
        display: flex;
      }

      .modal-content {
        background: #1a1a1a;
        border-radius: 12px;
        padding: 24px;
        width: 90%;
        max-width: 500px;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }

      .preview-text {
        background: rgba(255, 213, 0, 0.15);
        padding: 12px 14px;
        border-left: 3px solid #ffd500;
        border-radius: 0 8px 8px 0;
        font-size: 0.9rem;
        font-style: italic;
        color: #e0e0e0;
        line-height: 1.5;
        margin-bottom: 16px;
        max-height: 120px;
        overflow-y: auto;
        word-break: break-word;
      }

      .memo-textarea {
        width: 100%;
        min-height: 100px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 8px;
        padding: 12px;
        color: #e0e0e0;
        font-size: 0.95rem;
        font-family: inherit;
        resize: vertical;
        outline: none;
        box-sizing: border-box;
        transition: border-color 0.2s ease;
      }
      .memo-textarea:focus {
        border-color: #ffd500;
      }

      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 16px;
      }

      .btn {
        padding: 10px 20px;
        border: none;
        border-radius: 8px;
        font-size: 0.9rem;
        cursor: pointer;
        font-weight: 500;
        transition: all 0.2s ease;
      }
      .btn-cancel {
        background: rgba(255, 255, 255, 0.1);
        color: #fff;
      }
      .btn-cancel:hover {
        background: rgba(255, 255, 255, 0.2);
      }
      .btn-save {
        background: #00ff9f;
        color: #000;
      }
      .btn-save:hover {
        background: #33ffb3;
      }
    `;
    this.shadowRoot.appendChild(style);

    // Floating button
    const btn = document.createElement('button');
    btn.className = 'page-memo-btn';
    btn.innerHTML = '✎';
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
        <div class="preview-text"></div>
        <textarea class="memo-textarea" placeholder="Add your note..."></textarea>
        <div class="modal-actions">
          <button class="btn btn-cancel">Cancel</button>
          <button class="btn btn-save">Save</button>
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
        this.showButton(rect.left + rect.width / 2 - 18, rect.bottom + 8);
      } else {
        this.hideButton();
      }
    }, 300);
  };

  private showButton(x: number, y: number) {
    if (!this.floatingBtn) return;
    // Ensure button stays within viewport
    const clampedX = Math.max(8, Math.min(x, window.innerWidth - 44));
    const clampedY = Math.max(8, Math.min(y, window.innerHeight - 44));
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
    const preview = this.modalEl.querySelector('.preview-text') as HTMLElement;
    const textarea = this.modalEl.querySelector('.memo-textarea') as HTMLTextAreaElement;
    if (preview) preview.textContent = this.selectedText;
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
