export interface SelectionAction {
  label: string;
  /** Letter that runs the action while the menu is open */
  key?: string;
  run: () => void;
}

const GAP = 10;
const EDGE = 12;

/** The small menu next to selected or highlighted words. */
export class SelectionMenu {
  private actions: SelectionAction[] = [];

  constructor(private readonly shadowRoot: ShadowRoot) {}

  static getHTML(): string {
    return '<div id="selection-menu" role="menu"><div class="selection-note"></div><div class="selection-actions"></div></div>';
  }

  static getStyles(): string {
    return `
      #selection-menu {
        position: fixed; display: none; max-width: 300px; z-index: 90;
        background: var(--text); color: #23261f; border-radius: 5px;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
      }
      #selection-menu.visible { display: block; }
      .selection-actions { display: flex; padding: 4px; }
      .selection-actions button { padding: 6px 11px; white-space: nowrap; border-radius: 3px; }
      .selection-actions button:hover { background: rgba(35, 38, 31, 0.1); }
      .selection-actions button:focus-visible { outline-color: var(--stem); outline-offset: -2px; }
      .selection-note {
        padding: 11px 15px 3px; font-size: 14.5px; line-height: 1.55; overflow-wrap: break-word;
        display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden;
      }
      .selection-note:empty { display: none; }
    `;
  }

  setup(): void {
    // Pressing a button must not clear the selection it is about
    this.element?.addEventListener('mousedown', (e) => e.preventDefault());
    this.element?.addEventListener('click', (e) => {
      e.stopPropagation();
      const button = (e.target as Element).closest<HTMLElement>('button');
      if (button) this.run(this.actions[Number(button.dataset.action)]);
    });
  }

  private get element(): HTMLElement | null {
    return this.shadowRoot.getElementById('selection-menu');
  }

  get isOpen(): boolean {
    return !!this.element?.classList.contains('visible');
  }

  contains(target: EventTarget | null): boolean {
    return !!this.element?.contains(target as Node | null);
  }

  show(words: DOMRect, actions: SelectionAction[], note = ''): void {
    const menu = this.element;
    if (!menu) return;
    this.actions = actions;
    menu.querySelector('.selection-note')!.textContent = note;
    menu.querySelector('.selection-actions')!.replaceChildren(
      ...actions.map(({ label, key }, i) => {
        const button = document.createElement('button');
        button.textContent = label;
        button.dataset.action = String(i);
        button.setAttribute('role', 'menuitem');
        if (key) button.title = `${label} (${key.toUpperCase()})`;
        return button;
      })
    );
    menu.classList.add('visible');

    // Above the words, or below them if there is no room
    const { width, height } = menu.getBoundingClientRect();
    const above = words.top - height - GAP;
    const top = above >= EDGE ? above : words.bottom + GAP;
    const left = words.left + words.width / 2 - width / 2;
    menu.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`;
    menu.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))}px`;
  }

  hide(): void {
    this.element?.classList.remove('visible');
  }

  /** Runs the action with this shortcut. Returns false if the menu has none. */
  runKey(key: string): boolean {
    const action = this.isOpen ? this.actions.find((a) => a.key === key) : undefined;
    this.run(action);
    return !!action;
  }

  private run(action?: SelectionAction): void {
    if (!action) return;
    this.hide();
    action.run();
  }
}
