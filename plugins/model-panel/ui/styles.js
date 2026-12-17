// Panel styles, mounted through ctx.style so they never touch document.head.
// Colours follow the host's --bt-* tokens and fall back to the light theme when the
// window does not define them.

export const panelCss = `
.dmp-root { display: flex; flex-direction: column; gap: 10px; height: 100%; min-width: 0; padding: 12px; overflow: auto; box-sizing: border-box;
  color: var(--bt-ink, #141414); font: 13px/1.5 var(--bt-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.dmp-root *, .dmp-root *::before, .dmp-root *::after { box-sizing: border-box; }
.dmp-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dmp-title { font-size: 15px; font-weight: 600; margin: 0; flex: 1 1 auto; min-width: 0; }
.dmp-tabs { display: inline-flex; gap: 4px; }
.dmp-btn { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.dmp-btn:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.dmp-btn:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 2px; }
.dmp-btn:disabled { opacity: .45; cursor: not-allowed; }
.dmp-btn[aria-pressed="true"], .dmp-tab[aria-selected="true"] { background: var(--bt-ink, #141414); color: var(--bt-user-ink, #fcfcfc); border-color: transparent; }
.dmp-btn.dmp-danger { color: var(--bt-danger, #e02135); }
.dmp-summary { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.dmp-tool { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dmp-search { flex: 1 1 140px; min-width: 0; height: 30px; padding: 0 10px; border-radius: 8px;
  border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); background: var(--bt-card, #ffffff); color: inherit; font: inherit; }
.dmp-search:focus { outline: none; border-color: var(--bt-accent, #4d6bfe); }
.dmp-count { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; white-space: nowrap; }
.dmp-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.dmp-status { min-height: 18px; font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow-wrap: anywhere; }
.dmp-status[data-tone="error"] { color: var(--bt-danger, #e02135); }
.dmp-note { font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); border: 1px solid var(--bt-line, rgba(20,20,20,.08));
  border-radius: 8px; padding: 6px 8px; background: var(--bt-main, #fcfcfc); }
.dmp-list { display: flex; flex-direction: column; gap: 8px; }
.dmp-route { border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 12px; background: var(--bt-card, #ffffff); overflow: hidden; }
.dmp-route-head { display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; background: var(--bt-main, #fcfcfc); }
.dmp-route-btn { display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0; padding: 2px 0; border: none; background: none;
  color: inherit; font: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.dmp-route-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dmp-route-btn:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 2px; }
.dmp-caret { flex: none; color: var(--bt-ink-3, rgba(20,20,20,.36)); transition: transform 150ms ease-out; }
.dmp-route-btn[aria-expanded="false"] .dmp-caret { transform: rotate(-90deg); }
.dmp-route-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dmp-route-count { font-size: 12px; font-weight: 400; color: var(--bt-ink-2, rgba(20,20,20,.6)); white-space: nowrap; }
.dmp-route-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.dmp-badge { font-size: 11px; padding: 1px 8px; border-radius: 999px; white-space: nowrap;
  border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.dmp-badge[data-tone="on"] { color: var(--bt-green, #00c972); border-color: var(--bt-green, #00c972); }
.dmp-badge[data-tone="warn"] { color: var(--bt-warn, #8a5a00); border-color: var(--bt-warn, #8a5a00); }
.dmp-family { padding: 4px 10px 2px; font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); text-transform: none; }
.dmp-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-top: 1px solid var(--bt-line, rgba(20,20,20,.08)); }
.dmp-row-main { flex: 1 1 0; min-width: 0; }
.dmp-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dmp-row-id { font-family: var(--bt-mono, ui-monospace, Menlo, Consolas, monospace); font-size: 11px;
  color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dmp-row-meta { display: flex; gap: 4px; flex: none; align-items: center; flex-wrap: wrap; justify-content: flex-end; max-width: 50%; }
.dmp-empty { padding: 20px 10px; text-align: center; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.dmp-usage-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-top: 1px solid var(--bt-line, rgba(20,20,20,.08)); }
.dmp-usage-top { display: flex; gap: 8px; align-items: baseline; min-width: 0; }
.dmp-usage-name { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dmp-usage-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.dmp-bar { height: 6px; border-radius: 999px; background: var(--bt-hover, rgba(119,119,119,.09)); overflow: hidden; }
.dmp-bar-fill { height: 100%; border-radius: 999px; background: var(--bt-accent, #4d6bfe); }
.dmp-usage-sub { font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow-wrap: anywhere; }
@media (prefers-reduced-motion: reduce) { .dmp-caret { transition: none; } }
`
