// The panel's two charts, defined through the rhpCharts kit so this plugin never imports a
// chart runtime of its own. A chart is `defineChart((rhp) => (props) => element)`; the kit
// loads the runtime the first time a chart is drawn.
//
// Authoring rules under DS Bot's CSP (no run-time compilation):
//   - rhp components are made with `createComponent`, plain elements with `h` (called, so
//     a slat returns one element);
//   - a value that must stay reactive is a getter (`get to() { return d.value }`);
//   - a value rhp expects to be a function itself (a slat, `order`, `key`) is passed as it is;
//   - a component child is made inside the parent's `children` getter and kept.
import { formatBytes, formatCount, formatMs } from './lib/format.js'
import { barDomain, latencyDomain } from './lib/stats.js'

function formatMetric(metric, value) {
  if (metric === 'p95') return formatMs(value)
  if (metric === 'resultBytes') return formatBytes(value)
  return formatCount(value)
}

const ROW_CSS = `
  .mcl-plot-row { outline: none; }
  .mcl-plot-row:focus-visible { background: var(--rhp-surface); }
  .mcl-plot-name { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--rhp-muted); }
  .mcl-plot-value { font-size: 12px; font-weight: 600; color: var(--rhp-ink); font-variant-numeric: tabular-nums; }
  .mcl-plot-line { stroke-width: 1.5px; }
`

/** `{ rankedBars, latencyLines }`, or null when the kit is not there. */
export function createCharts(kit) {
  if (!kit || typeof kit.defineChart !== 'function' || typeof kit.ChartHost !== 'function') return null
  const { defineChart } = kit

  const rankedBars = defineChart(({ Bar, Chart, Label, Plot, createComponent, createMemo, h, nice, slat, sortBy }) => {
    const Row = slat({ thickness: 28, room: { start: 'auto', end: 64 }, css: ROW_CSS }, d => h('div', { class: 'mcl-plot-row' },
      createComponent(Label, { edge: 'start', class: 'mcl-plot-name', get children() { return String(d.name ?? '') } }),
      createComponent(Bar, { get to() { return d.value }, color: 'series-1' }),
      createComponent(Label, { get at() { return d.value }, class: 'mcl-plot-value', get children() { return formatMetric(d.metric, d.value) } }),
    )())
    return function rankedBarsChart(props) {
      const rows = () => props.rows ?? []
      const scale = createMemo(() => nice(...barDomain(rows())))
      let plot
      return createComponent(Chart, {
        get scale() { return [scale().min, scale().max] },
        get ticks() { return scale().ticks },
        get theme() { return props.theme },
        get label() { return props.label ?? 'Servers' },
        get children() {
          return (plot ??= createComponent(Plot, {
            get rows() { return rows() },
            key: 'name',
            order: sortBy('value', 'desc'),
            keyboard: true,
            children: Row,
          }))
        },
      })
    }
  })

  const latencyLines = defineChart(({ Chart, Label, Line, Plot, createComponent, createMemo, h, nice, slat }) => {
    const Row = slat({ thickness: 32, room: { start: 'auto', end: 64 }, css: ROW_CSS }, d => h('div', { class: 'mcl-plot-row' },
      createComponent(Label, { edge: 'start', class: 'mcl-plot-name', get children() { return String(d.name ?? '') } }),
      createComponent(Line, { get points() { return d.points ?? [] }, color: 'series-1', class: 'mcl-plot-line' }),
      createComponent(Label, { edge: 'end', class: 'mcl-plot-value', get children() { return formatMs(d.last) } }),
    )())
    return function latencyLinesChart(props) {
      const rows = () => props.rows ?? []
      const scale = createMemo(() => nice(...latencyDomain(rows())))
      let plot
      return createComponent(Chart, {
        get scale() { return [scale().min, scale().max] },
        ticks: false,
        grid: false,
        get theme() { return props.theme },
        get label() { return props.label ?? 'Latency over time' },
        get children() {
          return (plot ??= createComponent(Plot, {
            get rows() { return rows() },
            key: 'name',
            keyboard: true,
            children: Row,
          }))
        },
      })
    }
  })

  return { rankedBars, latencyLines }
}
