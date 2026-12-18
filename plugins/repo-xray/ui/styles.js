// Panel styles, mounted through ctx.style so they never touch document.head.
// Colours follow the host's --bt-* tokens and fall back to the light theme when the
// window does not define them. Everything wraps, so the panel holds at 240px.

export const panelCss = `
.drx-root { display: flex; flex-direction: column; gap: 10px; height: 100%; min-width: 0; padding: 12px; overflow: auto; box-sizing: border-box;
  color: var(--bt-ink, #141414); font: 13px/1.5 var(--bt-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.drx-root *, .drx-root *::before, .drx-root *::after { box-sizing: border-box; }
.drx-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.drx-title { font-size: 15px; font-weight: 600; margin: 0; flex: 1 1 auto; min-width: 0; }
.drx-btn { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.drx-btn:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.drx-btn:disabled { opacity: .45; cursor: not-allowed; }
.drx-btn:focus-visible, .drx-chip:focus-visible, .drx-row:focus-visible, .drx-tile:focus-visible, .drx-crumb:focus-visible, .drx-link:focus-visible {
  outline: 2px solid var(--bt-accent, #4d6bfe); outline-offset: 1px; }
.drx-sub { color: var(--bt-ink-2, rgba(20,20,20,.6)); font-size: 12px; overflow-wrap: anywhere; }
.drx-chips { display: flex; gap: 4px; flex-wrap: wrap; }
.drx-chip { height: 24px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
.drx-chip:hover { background: var(--bt-hover, rgba(119,119,119,.09)); }
.drx-chip[aria-pressed="true"] { background: var(--bt-ink, #141414); color: var(--bt-main, #fcfcfc); border-color: transparent; }
.drx-repo { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.drx-repo-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-section { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.drx-h { font-size: 11px; font-weight: 600; margin: 0; color: var(--bt-ink-2, rgba(20,20,20,.6)); text-transform: uppercase; letter-spacing: .04em; }
.drx-note { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6));
  border: 1px solid var(--bt-line, rgba(20,20,20,.08)); border-radius: 8px; padding: 6px 8px; background: var(--bt-main, #fcfcfc); overflow-wrap: anywhere; }
.drx-note[data-tone="warn"] { color: var(--bt-danger, #e02135); border-color: var(--bt-danger, #e02135); }
.drx-skeleton { display: flex; flex-direction: column; gap: 8px; padding: 4px 0; }
.drx-skeleton-bar { height: 12px; border-radius: 6px; background: var(--bt-hover, rgba(119,119,119,.09)); }
.drx-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(88px, 1fr)); gap: 6px; }
.drx-stat { display: flex; flex-direction: column; min-width: 0; padding: 6px 8px; border: 1px solid var(--bt-line, rgba(20,20,20,.08));
  border-radius: 8px; background: var(--bt-card, #ffffff); }
.drx-stat-value { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-stat-label { font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.drx-list, .drx-commits, .drx-problems, .drx-bullets { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; min-width: 0; }
.drx-list > li, .drx-commits > li { display: flex; flex-direction: column; gap: 3px; padding: 6px 0; border-top: 1px solid var(--bt-line, rgba(20,20,20,.08)); min-width: 0; }
.drx-list > li:first-child, .drx-commits > li:first-child { border-top: none; }
.drx-row { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; padding: 0; border: none; background: none;
  color: inherit; font: inherit; text-align: left; cursor: pointer; }
.drx-row-main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.drx-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-row-sub { font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-row-meta { flex: none; max-width: 45%; font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); font-variant-numeric: tabular-nums;
  text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.drx-row:hover .drx-row-name { text-decoration: underline; }
.drx-row-foot { display: flex; flex-direction: column; gap: 2px; }
.drx-pair { flex-direction: row !important; align-items: center; justify-content: space-between; }
.drx-meter { display: block; height: 4px; border-radius: 999px; background: var(--bt-hover, rgba(119,119,119,.09)); overflow: hidden; }
.drx-meter-fill { display: block; height: 100%; border-radius: 999px; background: var(--bt-accent, #4d6bfe); }
.drx-meter-fill[data-tone="warn"] { background: var(--bt-danger, #e02135); }
.drx-problems { gap: 6px; }
.drx-problem { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--bt-line, rgba(20,20,20,.08));
  border-left: 3px solid var(--bt-accent, #4d6bfe); background: var(--bt-card, #ffffff); overflow-wrap: anywhere; }
.drx-problem[data-level="warn"] { border-left-color: var(--bt-danger, #e02135); }
.drx-problem[data-level="good"] { border-left-color: var(--bt-green, #00c972); }
.drx-problem-tag { font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.drx-problem-title { font-size: 12px; }
.drx-problem-detail { font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.drx-bullets { gap: 2px; font-size: 12px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.drx-bullets > li { padding-left: 12px; position: relative; }
.drx-bullets > li::before { content: "•"; position: absolute; left: 2px; }
.drx-link { padding: 0; border: none; background: none; color: var(--bt-accent, #4d6bfe); font: inherit; cursor: pointer; text-decoration: underline; }
.drx-chart { min-height: 72px; }
.drx-axis { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.drx-commit-subject { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-commit-meta { font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-search { width: 100%; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  background: var(--bt-card, #ffffff); color: inherit; font: inherit; }
.drx-search:focus { outline: none; border-color: var(--bt-accent, #4d6bfe); }
.drx-detail-head { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.drx-detail-name { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.drx-tags { display: flex; gap: 4px; flex-wrap: wrap; }
.drx-tag { font-size: 11px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--bt-line-2, rgba(20,20,20,.15));
  color: var(--bt-ink-2, rgba(20,20,20,.6)); white-space: nowrap; }
.drx-controls { display: flex; flex-direction: column; gap: 6px; }
.drx-crumbs { display: flex; gap: 2px; flex-wrap: wrap; align-items: center; font-size: 12px; }
.drx-crumb { padding: 0 2px; border: none; background: none; color: var(--bt-accent, #4d6bfe); font: inherit; cursor: pointer; overflow-wrap: anywhere; text-align: left; }
.drx-crumb[aria-current="true"] { color: inherit; cursor: default; font-weight: 600; }
.drx-crumb-sep { color: var(--bt-ink-3, rgba(20,20,20,.36)); }
.drx-map { position: relative; width: 100%; border-radius: 8px; overflow: hidden; background: var(--bt-hover, rgba(119,119,119,.09)); }
.drx-tile { position: absolute; display: flex; flex-direction: column; align-items: flex-start; gap: 0; min-width: 0; margin: 0; padding: 2px 4px;
  border: 1px solid var(--bt-card, #ffffff); border-radius: 4px; background: var(--bt-hover, rgba(119,119,119,.09)); color: inherit;
  font: inherit; font-size: 11px; line-height: 1.25; text-align: left; overflow: hidden; cursor: pointer; }
span.drx-tile[data-kind="other"] { cursor: default; }
.drx-tile-name, .drx-tile-sub { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.drx-tile-sub { font-size: 10px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.drx-legend { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 11px; color: var(--bt-ink-2, rgba(20,20,20,.6)); }
.drx-ramp { flex: 1 1 60px; height: 6px; border-radius: 999px;
  background: linear-gradient(to right, color-mix(in srgb, var(--bt-accent, #4d6bfe) 12%, transparent), color-mix(in srgb, var(--bt-accent, #4d6bfe) 70%, transparent)); }
.drx-swatch { display: inline-block; width: 10px; height: 10px; margin-right: 4px; border-radius: 3px; vertical-align: -1px; }
@media (prefers-reduced-motion: reduce) { .drx-root * { transition: none !important; } }
`
