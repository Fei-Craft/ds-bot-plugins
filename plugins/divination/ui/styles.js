// Sidebar styling. Every colour comes from the host's `--bt-*` tokens, so the app
// follows the light and dark themes without carrying a palette of its own. The host
// sanitizes this sheet before mounting it: no `url()`, no `@import`.

export const STYLE_TEXT = `
.dvg { display: flex; flex-direction: column; gap: 12px; padding: 12px; min-width: 0; color: var(--bt-ink); font-family: var(--bt-font); font-size: 13px; line-height: 1.6; }
.dvg *, .dvg *::before, .dvg *::after { box-sizing: border-box; }
.dvg-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dvg-panel[hidden] { display: none; }
.dvg-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 12px; border: 1px solid var(--bt-line); border-radius: 12px; background: var(--bt-card); box-shadow: var(--bt-card-shadow); }
.dvg-tabs { display: flex; flex-wrap: wrap; gap: 4px; }
.dvg-tab { appearance: none; border: 0; background: transparent; color: var(--bt-ink-2); padding: 6px 10px; border-radius: 8px; font: inherit; cursor: pointer; }
.dvg-tab:hover { background: var(--bt-hover); }
.dvg-tab[aria-selected="true"] { background: var(--bt-active); color: var(--bt-ink); font-weight: 600; }
.dvg-h { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.dvg-sec { margin: 0; font-size: 12px; font-weight: 600; color: var(--bt-ink-2); }
.dvg-sub { margin: 0; font-size: 12px; color: var(--bt-ink-2); overflow-wrap: anywhere; }
.dvg-hint { margin: 0; font-size: 12px; color: var(--bt-ink-3); }
.dvg-note { margin: 0; font-size: 11px; color: var(--bt-ink-3); }
.dvg-text { margin: 0; overflow-wrap: anywhere; }
.dvg-empty { margin: 0; font-size: 12px; color: var(--bt-ink-3); }
.dvg-label { display: block; margin-bottom: 4px; font-size: 12px; color: var(--bt-ink-2); }
.dvg-input { width: 100%; min-width: 0; padding: 7px 9px; border: 1px solid var(--bt-line-2); border-radius: 8px; background: var(--bt-main); color: var(--bt-ink); font: inherit; }
.dvg-btn { appearance: none; padding: 7px 12px; border: 1px solid var(--bt-line-2); border-radius: 8px; background: var(--bt-card); color: var(--bt-ink); font: inherit; cursor: pointer; }
.dvg-btn:hover:not(:disabled) { background: var(--bt-hover); }
.dvg-btn:disabled { opacity: .5; cursor: default; }
.dvg-btn.is-primary { border-color: var(--bt-accent); background: var(--bt-accent); color: #fff; }
.dvg-btn.is-danger { color: var(--bt-danger); }
.dvg-btn[aria-pressed="true"] { border-color: var(--bt-accent); background: var(--bt-accent-soft); color: var(--bt-ink); font-weight: 600; }
.dvg-input:focus-visible, .dvg-btn:focus-visible, .dvg-tab:focus-visible, .dvg-cell:focus-visible { outline: 2px solid var(--bt-accent); outline-offset: 1px; }
.dvg-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dvg-row > .dvg-input { flex: 1 1 120px; }
.dvg-methods { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 6px; }
.dvg-error { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--bt-danger-soft); color: var(--bt-danger); font-size: 12px; }
.dvg-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dvg-badge { flex: none; padding: 2px 8px; border-radius: 999px; background: var(--bt-accent-soft); color: var(--bt-accent); font-size: 12px; font-weight: 600; white-space: nowrap; }
.dvg-verdict { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: var(--bt-tag-bg); }
.dvg-verdict-lead { display: flex; align-items: baseline; gap: 8px; margin: 0; }
.dvg-verdict-mark { font-size: 22px; font-weight: 700; }
.dvg-verdict-tail { font-size: 13px; color: var(--bt-ink-2); }
.dvg-picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
.dvg-list { margin: 4px 0 0; padding-left: 18px; }
.dvg-list li { margin: 2px 0; overflow-wrap: anywhere; }
.dvg-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.dvg-figure { display: flex; flex-direction: column; gap: 6px; }
.dvg-figure-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.dvg-figure-title { font-size: 12px; color: var(--bt-ink-2); }
.dvg-figure-name { font-size: 14px; font-weight: 600; }
.dvg-figure-symbol { font-size: 15px; letter-spacing: 1px; }
.dvg-lines { display: flex; flex-direction: column; gap: 6px; }
.dvg-line { display: grid; grid-template-columns: 2.4em 4.4em 2.4em minmax(40px, 1fr); align-items: center; gap: 6px; font-size: 12px; }
.dvg-line-na, .dvg-line-kin { color: var(--bt-ink-2); white-space: nowrap; }
.dvg-bar { display: block; height: 8px; border-radius: 4px; background: var(--bt-ink); }
.dvg-bar.is-yin { display: flex; gap: 14%; background: none; }
.dvg-bar.is-yin::before, .dvg-bar.is-yin::after { content: ''; flex: 1 1 0; border-radius: 4px; background: var(--bt-ink); }
.dvg-line.is-moving .dvg-bar { background: var(--bt-accent); }
.dvg-line.is-moving .dvg-bar.is-yin::before, .dvg-line.is-moving .dvg-bar.is-yin::after { background: var(--bt-accent); }
.dvg-line-tags { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px; }
.dvg-tag { padding: 1px 6px; border-radius: 6px; background: var(--bt-tag-bg); color: var(--bt-tag-ink); font-size: 11px; }
.dvg-tag.is-role { color: var(--bt-accent); font-weight: 600; }
.dvg-tag.is-moving { color: var(--bt-accent); }
.dvg-tag.is-god { background: var(--bt-accent-soft); color: var(--bt-accent); }
.dvg-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 10px; margin: 0; }
.dvg-facts dt { font-size: 12px; color: var(--bt-ink-2); }
.dvg-facts dd { margin: 0; overflow-wrap: anywhere; }
.dvg-insights { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.dvg-insights li { display: flex; flex-direction: column; gap: 2px; }
.dvg-insights strong { font-size: 12px; color: var(--bt-ink-2); }
.dvg-insights span { overflow-wrap: anywhere; }
.dvg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; }
.dvg-cell { appearance: none; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px; border: 1px solid var(--bt-line); border-radius: 8px; background: var(--bt-card); color: inherit; font: inherit; cursor: pointer; }
.dvg-cell:hover { background: var(--bt-hover); }
.dvg-cell[aria-pressed="true"] { border-color: var(--bt-accent); background: var(--bt-accent-soft); }
.dvg-cell-order { font-size: 10px; color: var(--bt-ink-3); }
.dvg-cell-symbol { font-size: 14px; }
.dvg-cell-name { font-size: 12px; }
.dvg-hours { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 6px; }
.dvg-hour { padding: 6px 8px; border: 1px solid var(--bt-line); border-radius: 8px; font-size: 12px; }
.dvg-hour.is-current { border-color: var(--bt-accent); background: var(--bt-accent-soft); }
.dvg-hour.is-bad { color: var(--bt-ink-2); }
.dvg-tosses { margin: 0; padding-left: 20px; font-size: 12px; color: var(--bt-ink-2); }
.dvg-entry { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 8px 0; border-top: 1px solid var(--bt-line); }
.dvg-entry:first-child { border-top: 0; padding-top: 0; }
`
