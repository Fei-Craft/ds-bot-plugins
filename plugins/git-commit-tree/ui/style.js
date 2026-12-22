// Panel styles for the Git Commit Tree side app.
//
// Layout follows git-tree by Microbiosis (Apache-2.0, see ../NOTICE.md), rewritten
// for a narrow sidebar: one column, a fixed row height so the lane canvas lines up
// with the list, and host theme tokens instead of the original page's own theme.
//
// Every colour comes from a --bt-* token so light, dark and custom themes work.

export const PANEL_CSS = `
.gct-root {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  box-sizing: border-box;
  padding: 12px;
  overflow: hidden;
  color: var(--bt-ink);
  font-family: var(--bt-font);
  font-size: 13px;
  line-height: 1.5;
}
.gct-root[data-state="error"] { justify-content: flex-start; }
/* Only the commit list gives up height; every other section keeps its own, so a short
   panel squeezes the list instead of clipping the header, the stats or the filters. */
.gct-root > * { flex: none; }

.gct-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.gct-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.gct-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gct-icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--bt-ink-2);
  cursor: pointer;
}
.gct-icon-btn:hover { background: var(--bt-hover); color: var(--bt-ink); }
.gct-icon-btn:disabled { opacity: .5; cursor: default; }
.gct-icon-btn[data-busy="true"] .gct-icon { animation: gct-spin 900ms linear infinite; }
.gct-icon-btn:focus-visible,
.gct-btn:focus-visible,
.gct-input:focus-visible,
.gct-select:focus-visible,
.gct-rows:focus-visible,
.gct-chip:focus-visible,
.gct-parent:focus-visible {
  outline: 2px solid var(--bt-accent);
  outline-offset: 1px;
}
@keyframes gct-spin { to { transform: rotate(360deg); } }

.gct-root-line {
  margin: 0;
  color: var(--bt-ink-2);
  font-family: var(--bt-mono);
  font-size: 11px;
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  direction: rtl;
  text-align: left;
}

.gct-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.gct-stat {
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--bt-line);
  border-radius: 8px;
  background: var(--bt-card);
}
.gct-stat-value {
  color: var(--bt-ink);
  font-family: var(--bt-mono);
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.gct-stat-label { color: var(--bt-ink-2); font-size: 11px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.gct-worktree { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--bt-ink-2); font-size: 12px; line-height: 18px; }
.gct-worktree strong { color: var(--bt-ink); font-weight: 600; }
.gct-worktree-path { font-family: var(--bt-mono); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }

.gct-activity { display: flex; flex-direction: column; gap: 2px; }
.gct-activity-fallback { display: flex; align-items: flex-end; gap: 2px; height: 34px; }
.gct-activity-bar { flex: 1; min-width: 2px; border-radius: 2px 2px 0 0; background: var(--bt-accent); opacity: .75; }
.gct-activity-bar[data-empty="true"] { opacity: .18; }
.gct-activity-caption { color: var(--bt-ink-2); font-size: 11px; line-height: 15px; }

.gct-filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }
.gct-filters-row { grid-column: 1 / -1; display: flex; gap: 6px; }
.gct-input,
.gct-select {
  width: 100%;
  min-width: 0;
  height: 30px;
  box-sizing: border-box;
  padding: 0 8px;
  border: 1px solid var(--bt-line);
  border-radius: 8px;
  background: var(--bt-card);
  color: var(--bt-ink);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
}
.gct-input::placeholder { color: var(--bt-ink-2); }
.gct-input:hover,
.gct-select:hover { border-color: var(--bt-line-2); }
.gct-btn {
  flex: none;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--bt-line);
  border-radius: 8px;
  background: var(--bt-card);
  color: var(--bt-ink);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.gct-btn:hover { border-color: var(--bt-line-2); }
.gct-btn:disabled { opacity: .5; cursor: default; }
.gct-btn-primary { border-color: transparent; background: var(--bt-ink); color: var(--bt-main); font-weight: 600; }
.gct-btn-primary:hover { border-color: transparent; }

.gct-list-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: var(--bt-ink-2); font-size: 11px; line-height: 15px; }
.gct-list-head strong { color: var(--bt-ink); font-weight: 600; }

.gct-graph-wrap { position: relative; flex: 1 1 auto; min-height: 88px; overflow: auto; border: 1px solid var(--bt-line); border-radius: 10px; background: var(--bt-card); }
.gct-canvas { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
.gct-path { fill: none; stroke: var(--gct-lane, var(--bt-line-2)); stroke-width: 1.5px; stroke-linecap: round; }
.gct-lane-0 { --gct-lane: var(--bt-accent); }
.gct-lane-1 { --gct-lane: var(--bt-green); }
.gct-lane-2 { --gct-lane: var(--bt-star); }
.gct-lane-3 { --gct-lane: var(--bt-danger); }
.gct-dot { fill: var(--gct-lane, var(--bt-line-2)); stroke: var(--bt-card); stroke-width: 1.5px; }
.gct-dot[data-selected="true"] { r: 5; }
.gct-graph-wrap[data-hover="true"] .gct-path:not(.is-related) { opacity: .28; }

.gct-rows { margin: 0; padding: 0; list-style: none; outline: none; }
.gct-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--gct-row-height, 34px);
  box-sizing: border-box;
  padding-right: 8px;
  cursor: pointer;
}
.gct-row:hover { background: var(--bt-hover); }
.gct-row[aria-selected="true"] { background: var(--bt-active, var(--bt-hover)); box-shadow: inset 2px 0 0 var(--bt-accent); }
.gct-graph-wrap[data-hover="true"] .gct-row:not(.is-hovered) { opacity: .5; }
.gct-row-lane { flex: none; height: 100%; }
.gct-row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 1px; }
.gct-row-subject { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--bt-ink); font-size: 12px; line-height: 16px; }
.gct-row-subject-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gct-row-icon { flex: none; display: inline-flex; color: var(--bt-ink-2); }
.gct-row-meta { color: var(--bt-ink-2); font-size: 11px; line-height: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.gct-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 9em;
  padding: 0 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--bt-accent) 14%, transparent);
  color: var(--bt-ink);
  font-size: 10px;
  line-height: 15px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gct-chip[data-kind="tag"] { background: color-mix(in srgb, var(--bt-star) 20%, transparent); }

.gct-more { display: flex; align-items: center; justify-content: center; padding: 8px; }
.gct-note { padding: 10px; color: var(--bt-ink-2); font-size: 12px; line-height: 18px; text-align: center; }
.gct-error { padding: 10px; color: var(--bt-danger); font-size: 12px; line-height: 18px; }

/* The detail shares the leftover height with the list instead of claiming a fixed one:
   a short panel shrinks both and each scrolls inside itself, rather than overflowing the
   root and cutting the bottom of the detail off. */
.gct-detail {
  flex: 0 1 auto;
  max-height: 44%;
  min-height: 0;
  overflow: auto;
  box-sizing: border-box;
  padding: 10px;
  border: 1px solid var(--bt-line);
  border-radius: 10px;
  background: var(--bt-card);
}
.gct-detail-subject { margin: 0 0 6px; color: var(--bt-ink); font-size: 13px; line-height: 19px; font-weight: 600; overflow-wrap: anywhere; }
.gct-facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; margin: 0 0 8px; }
.gct-facts dt { color: var(--bt-ink-2); font-size: 11px; line-height: 17px; white-space: nowrap; }
.gct-facts dd { margin: 0; min-width: 0; color: var(--bt-ink); font-size: 12px; line-height: 17px; overflow-wrap: anywhere; }
.gct-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.gct-parent {
  max-width: 100%;
  padding: 0 5px;
  border: 1px solid var(--bt-line);
  border-radius: 5px;
  background: transparent;
  color: var(--bt-ink);
  font-family: var(--bt-mono);
  font-size: 11px;
  line-height: 15px;
  cursor: pointer;
}
.gct-parent:hover { border-color: var(--bt-line-2); }
.gct-files { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 11px; line-height: 16px; }
.gct-files th { color: var(--bt-ink-2); font-weight: 400; text-align: left; padding: 2px 6px 2px 0; }
.gct-files td { padding: 2px 6px 2px 0; border-top: 1px solid var(--bt-line); color: var(--bt-ink); vertical-align: top; }
.gct-files td.gct-num { font-family: var(--bt-mono); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.gct-files td.gct-add { color: var(--bt-green); }
.gct-files td.gct-del { color: var(--bt-danger); }
.gct-files-path { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gct-body {
  margin: 6px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--bt-hover);
  color: var(--bt-ink);
  font-family: var(--bt-mono);
  font-size: 11px;
  line-height: 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@container (max-width: 340px) {
  .gct-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .gct-filters { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  /* Cancel the animation instead of shortening it: a 0.01ms iteration of an infinite
     spin turns the refresh icon faster than the 900ms one it replaces. */
  .gct-root * { transition-duration: 0.01ms !important; animation: none !important; }
}
`
