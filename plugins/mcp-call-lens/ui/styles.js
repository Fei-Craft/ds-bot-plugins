// Panel styles, mounted through ctx.style so they never touch document.head.
// Colours follow the host's --bt-* tokens and fall back to the light theme when the
// window does not define them.

export const panelCss = `
.mcl-root { display: flex; flex-direction: column; gap: 12px; height: 100%; min-width: 0; padding: 12px; overflow: auto; box-sizing: border-box;
  color: var(--bt-ink, #141414); font: 13px/1.5 var(--bt-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.mcl-root *, .mcl-root *::before, .mcl-root *::after { box-sizing: border-box; }
.mcl-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mcl-title { font-size: 15px; font-weight: 600; margin: 0; flex: 1 1 auto; min-width: 0; }
.mcl-btn { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.mcl-btn:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.mcl-btn:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 2px; }
.mcl-btn:disabled { opacity: .45; cursor: not-allowed; }
.mcl-btn[aria-pressed="true"] { background: var(--bt-ink, #141414); color: var(--bt-user-ink, #fcfcfc); border-color: transparent; }
.mcl-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.mcl-status { min-height: 18px; font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow-wrap: anywhere; }
.mcl-status[data-tone="error"] { color: var(--bt-danger, #e02135); }
.mcl-note { font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); border: 1px solid var(--bt-line, rgba(20,20,20,.08));
  border-radius: 8px; padding: 8px 10px; background: var(--bt-main, #fcfcfc); overflow-wrap: anywhere; }
.mcl-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 8px; }
.mcl-kpi { border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 10px; background: var(--bt-card, #ffffff); padding: 6px 8px; min-width: 0; }
.mcl-kpi-label { font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.mcl-kpi-value { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcl-section { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mcl-section-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mcl-section-title { font-size: 12px; font-weight: 600; margin: 0; flex: 1 1 auto; }
.mcl-alert { border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-left-width: 3px; border-radius: 8px; background: var(--bt-card, #ffffff); padding: 6px 8px; }
.mcl-alert[data-severity="warning"] { border-left-color: var(--bt-warn, #8a5a00); }
.mcl-alert[data-severity="critical"] { border-left-color: var(--bt-danger, #e02135); }
.mcl-alert[data-severity="info"] { border-left-color: var(--bt-accent, #4d6bfe); }
.mcl-alert-title { font-weight: 600; overflow-wrap: anywhere; }
.mcl-alert-detail { font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow-wrap: anywhere; }
.mcl-alert-hint { font-size: 12px; color: var(--bt-ink-3, rgba(20,20,20,.36)); overflow-wrap: anywhere; }
.mcl-chart { min-height: 40px; }
.mcl-fallback-row { display: grid; grid-template-columns: minmax(0, 9em) 1fr auto; gap: 8px; align-items: center; }
.mcl-fallback-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.mcl-bar { height: 6px; border-radius: 999px; background: var(--bt-hover, rgba(119,119,119,.09)); overflow: hidden; }
.mcl-bar-fill { height: 100%; border-radius: 999px; background: var(--bt-accent, #4d6bfe); }
.mcl-fallback-value { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.mcl-table { display: flex; flex-direction: column; border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 10px; background: var(--bt-card, #ffffff); overflow: hidden; }
.mcl-tr { display: grid; grid-template-columns: minmax(0, 1fr) repeat(4, auto); gap: 8px; align-items: center; padding: 5px 8px; min-width: 0; }
.mcl-tr + .mcl-tr { border-top: 1px solid var(--bt-line, rgba(20,20,20,.08)); }
.mcl-tr[data-head="true"] { font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.mcl-tr-btn { all: unset; cursor: pointer; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.mcl-tr-btn:hover { text-decoration: underline; }
.mcl-tr-btn:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 2px; }
.mcl-tr-btn[aria-pressed="true"] { color: var(--bt-accent, #4d6bfe); }
.mcl-td { font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; font-size: 12px; }
.mcl-td-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcl-badge { font-size: 11px; padding: 0 6px; border-radius: 999px; white-space: nowrap; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.mcl-badge[data-tone="ok"] { color: var(--bt-green, #00c972); border-color: var(--bt-green, #00c972); }
.mcl-badge[data-tone="bad"] { color: var(--bt-danger, #e02135); border-color: var(--bt-danger, #e02135); }
.mcl-call { border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 10px; background: var(--bt-card, #ffffff); overflow: hidden; }
.mcl-call + .mcl-call { margin-top: 6px; }
.mcl-call-btn { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 8px; align-items: center; width: 100%; padding: 6px 8px;
  border: none; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mcl-call-btn:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.mcl-call-btn:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: -2px; }
.mcl-call-time { font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); font-variant-numeric: tabular-nums; }
.mcl-call-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mcl-call-ms { font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.mcl-call-detail { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px 8px; border-top: 1px solid var(--bt-line, rgba(20,20,20,.08)); font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow-wrap: anywhere; }
.mcl-keys { display: flex; gap: 4px; flex-wrap: wrap; }
.mcl-key { font-family: var(--bt-mono, ui-monospace, Menlo, Consolas, monospace); font-size: 11px; padding: 0 6px; border-radius: 6px; background: var(--bt-hover, rgba(119,119,119,.09)); }
.mcl-search { flex: 1 1 140px; min-width: 0; height: 30px; padding: 0 10px; border-radius: 8px;
  border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); background: var(--bt-card, #ffffff); color: inherit; font: inherit; }
.mcl-search:focus { outline: none; border-color: var(--bt-accent, #4d6bfe); }
.mcl-empty { padding: 16px 10px; text-align: center; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.mcl-foot { font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); overflow-wrap: anywhere; }
`
