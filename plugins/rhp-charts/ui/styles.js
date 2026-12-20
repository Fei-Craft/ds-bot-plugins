// The panel's own CSS. Everything reads DS Bot's design tokens, so it follows every theme.
export const PANEL_CSS = `
.rhpc-root { display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0; padding: 14px; box-sizing: border-box; overflow: auto; color: var(--bt-ink); font-family: var(--bt-font); font-size: 13px; }
.rhpc-head { display: grid; gap: 2px; }
.rhpc-title { font-size: 14px; font-weight: 600; }
.rhpc-sub { font-size: 12px; color: var(--bt-ink-3); }
.rhpc-choices { display: flex; flex-wrap: wrap; gap: 6px; }
.rhpc-chip { height: 28px; padding: 0 12px; border: 1px solid var(--bt-line-2); border-radius: 999px; background: var(--bt-card); color: var(--bt-ink-2); font: inherit; font-size: 12px; cursor: pointer; }
.rhpc-chip:hover { background: var(--bt-hover); color: var(--bt-ink); }
.rhpc-chip[aria-pressed="true"] { border-color: var(--bt-accent); background: var(--bt-accent-soft); color: var(--bt-ink); }
.rhpc-chip:focus-visible { outline: 2px solid var(--bt-accent); outline-offset: 2px; }
.rhpc-card { padding: 12px; border: 1px solid var(--bt-line); border-radius: 12px; background: var(--bt-card); }
.rhpc-note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--bt-ink-3); }
`
