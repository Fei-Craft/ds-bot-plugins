// Panel styles, mounted through ctx.style so they never touch document.head.
// Colours follow the host's --bt-* tokens and fall back to the light theme when
// the window does not define them.

export const panelCss = `
.st-root { display: flex; flex-direction: column; gap: 12px; height: 100%; min-width: 0; padding: 12px; overflow: auto; box-sizing: border-box;
  color: var(--bt-ink, #141414); font: 13px/1.5 var(--bt-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.st-root *, .st-root *::before, .st-root *::after { box-sizing: border-box; }
.st-head { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.st-head-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.st-title { font-size: 15px; font-weight: 600; margin: 0; flex: 1 1 auto; min-width: 0; }
.st-langs { display: inline-flex; gap: 2px; }
.st-sub { margin: 0; color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.st-btn { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.st-btn:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.st-btn:focus-visible, .st-step:focus-visible, .st-select:focus-visible, .st-search:focus-visible, .st-link:focus-visible,
.st-card-summary:focus-visible, .st-block-title:focus-visible { outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 2px; }
.st-btn:disabled { opacity: .45; cursor: not-allowed; }
.st-btn-ghost { border-color: transparent; background: transparent; color: var(--bt-ink-2, rgba(20,20,20,.6)); padding: 0 8px; }
.st-btn-ghost:hover { color: var(--bt-ink, #141414); }
/* A pressed control keeps its own colours under the pointer, so it stays readable. */
.st-btn[aria-pressed="true"], .st-tab[aria-selected="true"],
.st-btn[aria-pressed="true"]:hover, .st-tab[aria-selected="true"]:hover { background: var(--bt-ink, #141414); color: var(--bt-main, #fcfcfc); border-color: transparent; }
.st-select { width: 100%; min-width: 0; height: 30px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; }
.st-section { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.st-section-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.st-section-title { margin: 0; font-size: 13px; font-weight: 600; flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.st-count { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.st-steps { display: flex; flex-direction: column; border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 12px; background: var(--bt-card, #ffffff); overflow: hidden; }
.st-step { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; padding: 6px 10px; border: 0; border-top: 1px solid var(--bt-line, rgba(20,20,20,.08));
  background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.st-step:first-child { border-top: 0; }
.st-step:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.st-step[aria-current="true"] { background: var(--bt-hover, rgba(119,119,119,.09)); box-shadow: inset 2px 0 0 var(--bt-accent, #4d6bfe); }
.st-step-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-step-meta { flex: none; color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.st-badge { font-size: 11px; padding: 1px 8px; border-radius: 999px; white-space: nowrap; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.st-badge[data-tone="ok"] { color: var(--bt-green, #00c972); border-color: var(--bt-green, #00c972); }
.st-badge[data-tone="warn"] { color: var(--bt-warn, #8a5a00); border-color: var(--bt-warn, #8a5a00); }
.st-badge[data-tone="error"] { color: var(--bt-danger, #e02135); border-color: var(--bt-danger, #e02135); }
.st-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 6px; margin: 0; }
.st-kpi { min-width: 0; padding: 6px 8px; border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 8px; background: var(--bt-card, #ffffff); }
.st-kpi dt { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 11px; }
.st-kpi dd { margin: 0; font-size: 12px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.st-kv { display: flex; flex-direction: column; gap: 2px; margin: 0; font-size: 12px; }
.st-kv div { display: flex; gap: 8px; min-width: 0; }
.st-kv dt { color: var(--bt-ink-2, rgba(20,20,20,.6)); flex: none; }
.st-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.st-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.st-tool { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.st-search { flex: 1 1 140px; min-width: 0; height: 30px; padding: 0 10px; border-radius: 8px;
  border: 1px solid var(--bt-line-2, rgba(20,20,20,.15)); background: var(--bt-card, #ffffff); color: inherit; font: inherit; }
.st-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.st-panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.st-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.st-card { min-width: 0; border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 12px; background: var(--bt-card, #ffffff); overflow: hidden; }
.st-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 10px; background: var(--bt-main, #fcfcfc); }
.st-card-summary { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; padding: 6px 10px; cursor: pointer; overflow-wrap: anywhere; }
.st-role { font-weight: 600; }
.st-source, .st-size { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.st-size { margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.st-blocks { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; min-width: 0; }
.st-block { min-width: 0; margin: 0; }
.st-block-title { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 11px; overflow-wrap: anywhere; }
.st-block-reasoning { padding-left: 8px; border-left: 2px solid var(--bt-line-2, rgba(20,20,20,.15)); color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.st-block-error { color: var(--bt-danger, #e02135); }
.st-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.st-pre { margin: 0; padding: 6px 8px; max-height: 320px; overflow: auto; border-radius: 8px; background: var(--bt-main, #fcfcfc);
  font-family: var(--bt-mono, ui-monospace, Menlo, Consolas, monospace); font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
.st-hit { background: color-mix(in srgb, var(--bt-warn, #8a5a00) 30%, transparent); color: inherit; border-radius: 2px; }
.st-link { border: 0; padding: 0; background: none; color: var(--bt-accent, #4d6bfe); font: inherit; cursor: pointer; }
.st-note { margin: 0; color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.st-empty { margin: 0; padding: 16px 10px; text-align: center; color: var(--bt-ink-3, rgba(20,20,20,.36)); overflow-wrap: anywhere; }
.st-tools-list { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.st-tools-list li { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.st-tool-name { font-family: var(--bt-mono, ui-monospace, Menlo, Consolas, monospace); font-size: 12px; overflow-wrap: anywhere; }
.st-tool-desc { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.st-event-seq { font-family: var(--bt-mono, ui-monospace, Menlo, Consolas, monospace); font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.st-event-type { font-weight: 600; }
.st-event-text { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; min-width: 0; }
@media (prefers-reduced-motion: reduce) { .st-root * { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }
`
