import { DARK_TOKENS, MARK_STYLES } from '../theme';

interface ReaderStyleOptions {
  reservedVertical: number;
  reservedHorizontal: number;
}

export function getReaderStyles({
  reservedVertical,
  reservedHorizontal,
}: ReaderStyleOptions): string {
  return `
    :host { display: block; }
    #overlay {
      ${DARK_TOKENS}
      --reader-width: 680px;
      --reader-max-height: max(240px, calc(100vh - ${reservedVertical}px));
      --edge: 32px;
      position: fixed; inset: 0; box-sizing: border-box; padding: 60px;
      display: flex; flex-direction: column; justify-content: center; align-items: center;
      overflow: hidden; color: var(--text); font: 400 13px/1.45 var(--ui-font);
    }
    button, input, textarea { font: inherit; color: inherit; }
    button { background: none; border: 0; padding: 0; cursor: pointer; }
    :focus-visible { outline: 2px solid var(--leaf); outline-offset: 3px; border-radius: 3px; }
    ${MARK_STYLES}

    /* Everything around the text steps back while the reader is turning pages */
    #status, #toolbar, #page-map { transition: opacity 0.35s ease; }
    #overlay.quiet #status, #overlay.quiet #toolbar { opacity: 0.25; }
    #overlay.quiet #page-map { opacity: 0.6; }
    #overlay.quiet #toolbar:focus-within { opacity: 1; }

    #reader-extension-slot-left {
      position: fixed; left: var(--edge); top: 50%; transform: translateY(-50%);
      max-width: 350px; max-height: 70vh; z-index: 10;
    }
    @media (max-width: 1260px) { #reader-extension-slot-left { display: none; } }

    /* ---- Head ---- */
    #status {
      position: fixed; top: 28px; left: var(--edge); right: var(--edge);
      display: flex; justify-content: space-between; align-items: baseline; gap: 32px;
      color: var(--text-soft);
    }
    #title-indicator { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #right-header { display: flex; align-items: baseline; gap: 24px; white-space: nowrap; }
    #time-left { font-variant-numeric: tabular-nums; }
    #close-btn:hover { color: var(--text); }
    #close-btn kbd { font: inherit; color: var(--text-faint); margin-left: 6px; }

    /* ---- Text ---- */
    #paragraph-container {
      position: relative; width: 100%;
      max-width: min(
        var(--reader-width),
        max(560px, calc(100vw - var(--reader-reserved-x, ${reservedHorizontal}px))),
        calc(100vw - 48px)
      );
      max-height: var(--reader-max-height); overflow-y: auto;
      scrollbar-width: none; -ms-overflow-style: none;
    }
    #paragraph-container::-webkit-scrollbar { display: none; }
    #paragraph-container.runs-off {
      mask-image: linear-gradient(to bottom, transparent, black 40px, black calc(100% - 40px), transparent);
      -webkit-mask-image: linear-gradient(to bottom, transparent, black 40px, black calc(100% - 40px), transparent);
    }
    #paragraph-container:has(+ #completion-card.visible) { display: none; }
    #focus-card, .context-paragraph {
      font-family: 'Charter', 'Georgia', serif; font-size: 21px; line-height: 1.65;
      text-align: left; overflow-y: auto; overflow-wrap: break-word;
      scrollbar-width: none; -ms-overflow-style: none;
    }
    #focus-card::-webkit-scrollbar, .context-paragraph::-webkit-scrollbar { display: none; }
    /* Korean wraps between words, not in the middle of one */
    #overlay.hangul #focus-card, #overlay.hangul .context-paragraph { word-break: keep-all; }
    #focus-card {
      width: 100%; max-height: var(--reader-max-height); cursor: default; user-select: text;
      transition: opacity 0.1s ease-out;
    }
    .card-hidden { opacity: 0; }
    .loading { font: 400 15px/1.5 var(--ui-font); color: var(--text-soft); text-align: center; }
    .error { color: var(--danger); opacity: 1 !important; }

    /* A page taller than the screen: fade the edge that has more text beyond it */
    #focus-card.more-below {
      mask-image: linear-gradient(to bottom, black calc(100% - 3em), transparent);
      -webkit-mask-image: linear-gradient(to bottom, black calc(100% - 3em), transparent);
    }
    #focus-card.more-above {
      mask-image: linear-gradient(to bottom, transparent, black 3em);
      -webkit-mask-image: linear-gradient(to bottom, transparent, black 3em);
    }
    #focus-card.more-above.more-below {
      mask-image: linear-gradient(to bottom, transparent, black 3em, black calc(100% - 3em), transparent);
      -webkit-mask-image: linear-gradient(to bottom, transparent, black 3em, black calc(100% - 3em), transparent);
    }
    #more-hint {
      position: fixed; bottom: 72px; left: 50%; transform: translateX(-50%);
      color: var(--text-faint); pointer-events: none; opacity: 0; transition: opacity 0.2s ease;
    }
    #more-hint.visible { opacity: 1; }

    #paragraph-container a {
      color: inherit; text-decoration: underline; text-decoration-thickness: 1px;
      text-decoration-color: color-mix(in srgb, var(--leaf) 60%, transparent);
      text-underline-offset: 0.22em;
    }
    #paragraph-container a:hover { text-decoration-color: var(--leaf); text-decoration-thickness: 2px; }
    #paragraph-container p { margin: 0 0 0.7em; }
    #paragraph-container p:last-child { margin-bottom: 0; }
    #paragraph-container h1, #paragraph-container h2, #paragraph-container h3,
    #paragraph-container h4, #paragraph-container h5, #paragraph-container h6 {
      font-size: 1.12em; font-weight: 700; line-height: 1.35; margin: 0 0 0.6em;
    }
    #paragraph-container h1 { font-size: 1.4em; line-height: 1.3; }
    #paragraph-container h2 { font-size: 1.22em; }
    #paragraph-container :is(h1, h2, h3, h4, h5, h6):last-child { margin-bottom: 0; }
    #paragraph-container ul, #paragraph-container ol { margin: 0 0 0.7em; padding-left: 1.25em; }
    /* Room for numbers of two digits, and three with a little overhang */
    #paragraph-container ol { padding-left: 2em; }
    #paragraph-container ul:last-child, #paragraph-container ol:last-child { margin-bottom: 0; }
    #paragraph-container li { margin: 0.3em 0; }
    #paragraph-container li::marker { color: var(--text-faint); }
    #paragraph-container li ul, #paragraph-container li ol { margin: 0.25em 0 0.4em; }
    #paragraph-container li li { font-size: 0.94em; }
    /* Hangul has no italic; a slanted imitation is harder to read than none */
    #paragraph-container em, #paragraph-container i { font-synthesis-style: none; color: #fff; }
    #paragraph-container strong, #paragraph-container b { color: #fff; font-weight: 700; }
    /* The reader's own highlights: the ink must not push the letters apart */
    #paragraph-container mark { padding: 0.08em 0; }
    #focus-card mark.reader-mark { cursor: pointer; }
    #paragraph-container mark :is(a, em, i, strong, b) { color: inherit; }
    /* Quotations are set in from both sides and a size down, as in a book */
    #paragraph-container blockquote {
      margin: 0 1.6em 0.8em; font-size: 0.95em; color: rgba(237, 237, 234, 0.88);
    }
    #paragraph-container p + blockquote { margin-top: 1em; }
    #paragraph-container blockquote:last-child { margin-bottom: 0; }
    #paragraph-container code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.84em;
      background: var(--field); padding: 0.1em 0.3em; border-radius: 3px;
    }
    #paragraph-container pre {
      margin: 0 0 0.9em; padding: 0.9em 1.1em; white-space: pre-wrap; word-break: normal;
      font: 0.76em/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: rgba(0, 0, 0, 0.32); border-radius: 4px; tab-size: 2;
    }
    #paragraph-container pre:last-child { margin-bottom: 0; }
    #paragraph-container pre code { font: inherit; background: none; padding: 0; }
    #paragraph-container .parsely-section-label {
      font: 400 13px/1.45 var(--ui-font); color: var(--text-faint); margin: 0 0 14px;
    }
    #paragraph-container .parsely-table { overflow-x: auto; margin: 0 0 0.7em; }
    #paragraph-container .parsely-table:last-child { margin-bottom: 0; }
    #paragraph-container table {
      border-collapse: collapse; font-size: 0.8em; line-height: 1.45;
      font-variant-numeric: tabular-nums; border-bottom: 1px solid var(--text-faint);
    }
    #paragraph-container th, #paragraph-container td {
      padding: 0.45em 1.4em 0.45em 0; text-align: left; vertical-align: top;
      border-top: 1px solid var(--line);
    }
    #paragraph-container tr:first-child > th { border-top: 0; border-bottom: 1px solid var(--text-faint); }
    #paragraph-container th { font-weight: 700; }
    #paragraph-container caption { text-align: left; color: var(--text-soft); padding-bottom: 0.5em; }
    #paragraph-container figure { margin: 0; }
    /* White behind images: diagrams with a transparent background are drawn for light pages */
    #paragraph-container img {
      display: block; max-width: 100%; max-height: calc(var(--reader-max-height) - 4em);
      height: auto; margin: 0 auto; object-fit: contain; background: #fff; border-radius: 2px;
    }
    #paragraph-container figcaption {
      font: 400 13.5px/1.55 var(--ui-font); color: var(--text-soft);
      text-align: center; margin: 14px auto 0; max-width: 52ch;
    }
    #paragraph-container dl { margin: 0 0 0.7em; }
    #paragraph-container dl:last-child { margin-bottom: 0; }
    #paragraph-container dt { font-weight: 700; }
    #paragraph-container dd { margin: 0 0 0.4em 1.25em; }

    /* Formulas: browsers draw them, except for how the columns of an equation line up */
    #paragraph-container math[display='block'] {
      margin: 0.75em 0; max-width: 100%; overflow-x: auto; overflow-y: hidden;
      padding: 0.15em 0; scrollbar-width: none;
    }
    #paragraph-container mtd[columnalign='right'] { text-align: right; padding-right: 0.1em; }
    #paragraph-container mtd[columnalign='left'] { text-align: left; padding-left: 0.1em; }
    #paragraph-container menclose[notation~='box'] { border: 1px solid; padding: 0.3em; }

    /* Videos and demos: a poster with a play sign, or a line of text, that opens the original */
    #paragraph-container .parsely-embed a:has(img) { display: block; position: relative; width: fit-content; margin: 0 auto; }
    #paragraph-container .parsely-embed a:has(img)::before,
    #paragraph-container .parsely-embed a:has(img)::after {
      content: ''; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
    }
    #paragraph-container .parsely-embed a:has(img)::before {
      width: 60px; height: 60px; border-radius: 50%; background: rgba(15, 17, 16, 0.78);
      transition: background 0.12s ease;
    }
    #paragraph-container .parsely-embed a:has(img):hover::before { background: var(--stem); }
    #paragraph-container .parsely-embed a:has(img)::after {
      margin-left: 3px; border-left: 18px solid #fff;
      border-top: 11px solid transparent; border-bottom: 11px solid transparent;
    }
    .context-paragraph .parsely-embed a::before, .context-paragraph .parsely-embed a::after { display: none; }
    /* YouTube's picture is 4:3, with black bars around the video */
    #focus-card .parsely-embed img[src^='https://i.ytimg.com/'] {
      width: min(100%, 580px); aspect-ratio: 16 / 9; object-fit: cover;
    }
    #paragraph-container .parsely-embed:not(:has(img)) {
      margin: 0 0 0.9em; padding: 0.75em 1.1em; background: var(--field); border-radius: 4px;
    }
    #paragraph-container .parsely-embed:not(:has(img)):last-child { margin-bottom: 0; }
    #paragraph-container .parsely-embed:not(:has(img)) figcaption {
      margin: 0; max-width: none; text-align: left; font-size: 15px;
    }
    #paragraph-container .image-unavailable {
      font: 400 13.5px/1.55 var(--ui-font); color: var(--text-soft);
      text-align: center; padding: 2.5em 1em; background: var(--field); border-radius: 2px;
    }

    /* ---- Text before and after ---- */
    .context-paragraph {
      position: relative; max-height: 4.95em; pointer-events: none; user-select: none;
    }
    .context-paragraph.level-1 { opacity: 0.32; }
    .context-paragraph.level-2 { opacity: 0.16; }
    .context-paragraph img { max-height: 4.5em !important; width: auto; }
    .context-paragraph.prev, .context-paragraph.prev2 {
      mask-image: linear-gradient(to bottom, transparent, black 60%);
      -webkit-mask-image: linear-gradient(to bottom, transparent, black 60%);
    }
    .context-paragraph.next, .context-paragraph.next2 {
      mask-image: linear-gradient(to bottom, black 40%, transparent);
      -webkit-mask-image: linear-gradient(to bottom, black 40%, transparent);
    }
    .context-paragraph.prev { margin-bottom: 24px; }
    .context-paragraph.next { margin-top: 24px; }
    .context-paragraph.prev2 { margin-bottom: 16px; }
    .context-paragraph.next2 { margin-top: 16px; }

    /* ---- Page map: the article in miniature, one line per page. As in the app icon,
       the line being read is the long, light one. ---- */
    #page-map {
      position: fixed; right: var(--edge); top: 50%; transform: translateY(-50%);
      width: 36px; display: flex; flex-direction: column; gap: 12px;
    }
    #minimap { max-height: 56vh; overflow: hidden; cursor: pointer; }
    .minimap-item { display: flex; align-items: center; }
    .minimap-item::before {
      content: ''; display: block; width: var(--length, 50%); height: 2px;
      background: rgba(237, 237, 234, 0.26); transition: width 0.18s ease;
    }
    .minimap-item.image::before { height: calc(100% - 3px); }
    .minimap-item.read::before { background: color-mix(in srgb, var(--stem) 55%, var(--leaf)); }
    .minimap-item.active::before { width: 100%; height: max(3px, 40%); background: var(--leaf); }
    #minimap-counter { align-self: flex-end; color: var(--text-soft); font-variant-numeric: tabular-nums; white-space: nowrap; }

    #progress-bar-container { position: fixed; bottom: 0; left: 0; width: 100%; height: 2px; pointer-events: none; }
    #progress-bar { height: 100%; width: 0%; background: var(--stem); transition: width 0.2s ease; }

    /* ---- Foot ---- */
    #toolbar {
      position: fixed; bottom: 18px; left: var(--edge); right: var(--edge);
      display: flex; align-items: center; gap: 24px;
    }
    .toolbar-btn {
      height: 36px; color: var(--text-soft); white-space: nowrap; text-decoration: none;
      display: inline-flex; align-items: center; gap: 9px; transition: color 0.12s ease;
    }
    .toolbar-btn:hover { color: var(--text); }
    .toolbar-btn.active, .toolbar-btn.has-content { color: var(--leaf); }
    .toolbar-space { flex: 1; }
    #settings-btn { font: 400 19px/1 'Charter', 'Georgia', serif; }
    .switch {
      width: 26px; height: 14px; border-radius: 7px; background: rgba(237, 237, 234, 0.22);
      position: relative; transition: background 0.15s ease;
    }
    .switch::after {
      content: ''; position: absolute; top: 2px; left: 2px; width: 10px; height: 10px;
      border-radius: 50%; background: var(--text); transition: transform 0.15s ease;
    }
    [aria-checked='true'] .switch { background: var(--stem); }
    [aria-checked='true'] .switch::after { transform: translateX(12px); background: var(--leaf); }
    @media (max-width: 760px) {
      #toolbar { gap: 16px; }
      #feedback-btn, #dashboard-btn { display: none; }
      #page-map { right: 12px; width: 16px; }
      #minimap-counter { display: none; }
    }

    /* ---- Display settings ---- */
    #settings-panel {
      display: none; position: fixed; right: var(--edge); bottom: 64px; width: 316px;
      max-height: calc(100vh - 96px); overflow-y: auto; box-sizing: border-box;
      padding: 10px 20px 14px; background: var(--surface); border-radius: 8px;
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45); z-index: 20;
    }
    #settings-panel.visible { display: block; }
    .settings-row {
      display: grid; grid-template-columns: 92px 1fr; align-items: center; min-height: 38px;
    }
    .settings-row.top { align-items: start; padding-top: 9px; }
    .settings-label { color: var(--text-soft); }
    .settings-group { border-top: 1px solid var(--line); margin-top: 8px; padding-top: 8px; }
    .settings-choices { display: flex; gap: 16px; }
    .settings-choices button, .font-option {
      padding: 4px 0; color: var(--text-faint); transition: color 0.12s ease;
    }
    .settings-choices button:hover, .font-option:hover { color: var(--text); }
    .settings-choices button.active, .font-option.active {
      color: var(--text); text-decoration: underline; text-decoration-color: var(--leaf);
      text-decoration-thickness: 2px; text-underline-offset: 6px;
    }
    #font-options { display: flex; flex-wrap: wrap; gap: 4px 18px; padding-bottom: 8px; }
    .font-option { font-size: 16px; }
    .stepper { display: flex; align-items: center; gap: 4px; }
    .font-size-btn {
      width: 28px; height: 28px; border-radius: 4px; background: var(--field);
      font-size: 16px; line-height: 1; transition: background 0.12s ease;
    }
    .font-size-btn:hover { background: rgba(255, 255, 255, 0.14); }
    .font-size-btn:disabled { opacity: 0.35; cursor: default; background: var(--field); }
    .font-size-value { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
    .settings-action-btn { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
    .shortcut-key { margin-right: 14px; }

    .opacity-slider-track { position: relative; height: 20px; display: flex; align-items: center; }
    .opacity-slider-track::before {
      content: ''; position: absolute; left: 0; right: 0; height: 2px; background: var(--line);
    }
    .opacity-ticks { position: absolute; inset: 0 7px; }
    .opacity-tick {
      position: absolute; top: 50%; width: 2px; height: 8px; margin: -4px 0 0 -1px;
      background: var(--text-faint); cursor: pointer;
    }
    .opacity-slider {
      -webkit-appearance: none; appearance: none; position: relative; width: 100%; height: 20px;
      margin: 0; background: none; cursor: pointer;
    }
    .opacity-slider::-webkit-slider-thumb {
      -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: var(--text);
    }
    .opacity-slider::-moz-range-thumb {
      width: 14px; height: 14px; border: 0; border-radius: 50%; background: var(--text);
    }

    /* ---- Memo, note and subscribe dialogs ---- */
    #memo-modal, #subscribe-modal, #highlight-modal {
      display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45);
      justify-content: center; align-items: center; z-index: 100;
    }
    #memo-modal.visible, #subscribe-modal.visible, #highlight-modal.visible { display: flex; }
    .memo-content, .subscribe-content, .highlight-modal-content {
      box-sizing: border-box; width: calc(100% - 48px); max-width: 460px; padding: 24px;
      background: var(--surface); border-radius: 8px; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
    }
    .memo-title, .subscribe-title { font-size: 17px; font-weight: 600; margin-bottom: 14px; }
    .memo-textarea, .highlight-textarea, .subscribe-input {
      display: block; width: 100%; box-sizing: border-box; padding: 11px 13px; resize: none;
      font-size: 15px; line-height: 1.6; background: var(--field);
      border: 1px solid transparent; border-radius: 4px;
    }
    .memo-textarea { height: 150px; }
    .highlight-textarea { height: 104px; }
    .memo-textarea:focus, .highlight-textarea:focus, .subscribe-input:focus {
      outline: none; border-color: var(--text-faint);
    }
    ::placeholder { color: var(--text-faint); opacity: 1; }
    .highlight-preview {
      margin-bottom: 18px; max-height: 130px; overflow-y: auto;
      font: 400 17px/1.75 var(--reading-font, serif); word-break: keep-all; overflow-wrap: break-word;
    }
    .memo-actions, .highlight-actions, .subscribe-actions {
      display: flex; justify-content: flex-end; align-items: center; gap: 20px; margin-top: 18px;
    }
    .memo-btn-cancel, .highlight-btn-cancel, .subscribe-skip { color: var(--text-soft); }
    .memo-btn-cancel:hover, .highlight-btn-cancel:hover, .subscribe-skip:hover { color: var(--text); }
    .memo-btn-save, .highlight-btn-save, .subscribe-btn {
      padding: 8px 16px; border-radius: 4px; background: var(--text); color: #23261f; font-weight: 600;
      transition: background 0.12s ease;
    }
    .memo-btn-save:hover, .highlight-btn-save:hover, .subscribe-btn:hover { background: #fff; }
    .subscribe-btn:disabled { opacity: 0.5; cursor: default; }
    .subscribe-title { margin-bottom: 8px; }
    .subscribe-desc { font-size: 14.5px; line-height: 1.6; color: var(--text-soft); margin-bottom: 18px; }
    .subscribe-error { color: var(--danger); margin-top: 10px; }

    /* ---- Library ---- */
    #panel-overlay { display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.35); z-index: 160; }
    #panel-overlay.visible { display: block; }
    #side-panel {
      position: fixed; top: 0; right: 0; width: 380px; max-width: 90vw; height: 100vh; z-index: 170;
      display: flex; flex-direction: column; background: var(--surface);
      visibility: hidden; transform: translateX(100%);
      transition: transform 0.22s ease-out, visibility 0s 0.22s;
    }
    #side-panel.visible { visibility: visible; transform: none; transition: transform 0.22s ease-out; }
    .panel-header {
      display: flex; justify-content: space-between; align-items: baseline; padding: 26px 28px 14px;
    }
    .panel-tabs { display: flex; gap: 20px; }
    .panel-tab { font-size: 17px; font-weight: 600; color: var(--text-faint); }
    .panel-tab:hover, .panel-tab.active { color: var(--text); }
    .panel-close { color: var(--text-soft); }
    .panel-close:hover { color: var(--text); }
    .panel-content { flex: 1; overflow-y: auto; padding: 0 28px 28px; }
    .panel-empty { color: var(--text-soft); font-size: 14.5px; line-height: 1.6; padding-top: 10px; }
    .bookmark-item, .note-item {
      position: relative; padding: 16px 0; border-top: 1px solid var(--line); cursor: pointer;
    }
    .bookmark-item:first-child, .note-item:first-child { border-top: 0; }
    .bookmark-preview, .note-highlight {
      font: 400 16px/1.65 var(--reading-font, serif); word-break: keep-all; overflow-wrap: break-word;
      display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
    }
    .bookmark-item:hover .bookmark-preview { color: #fff; }
    .note-text { font-size: 14.5px; line-height: 1.6; margin-top: 10px; }
    .note-text:empty { display: none; }
    .item-foot { display: flex; justify-content: space-between; margin-top: 8px; color: var(--text-faint); }
    .bookmark-delete, .note-delete { color: var(--text-faint); opacity: 0; transition: opacity 0.12s ease; }
    :is(.bookmark-item, .note-item):is(:hover, :focus-within) :is(.bookmark-delete, .note-delete) { opacity: 1; }
    .bookmark-delete:hover, .note-delete:hover { color: var(--danger); }

    #toast {
      position: fixed; bottom: 72px; left: 50%; transform: translateX(-50%); z-index: 200;
      padding: 8px 14px; border-radius: 4px; background: var(--text); color: #23261f;
      opacity: 0; transition: opacity 0.18s ease; pointer-events: none;
    }
    #toast.visible { opacity: 1; }

    #completion-card { display: none; text-align: left; width: 100%; max-width: var(--reader-width); }
    #completion-card.visible { display: block; }
    .completion-title { font: 700 30px/1.3 'Charter', 'Georgia', serif; margin-bottom: 8px; }
    .completion-stats { font-size: 16px; color: var(--text-soft); margin: 0; }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition: none !important; animation: none !important; }
    }
  `;
}
