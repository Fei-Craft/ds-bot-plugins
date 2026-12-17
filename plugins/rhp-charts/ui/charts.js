// Two charts written against the vendored runtime, as worked examples for other side apps.
//
// Authoring rules under DS Bot's CSP (no eval):
//   - rhp components are made with `createComponent`, never with rhp's `html` template;
//   - a value that must stay reactive is a getter (`get to() { return d.value }`); rhp reads the
//     prop's value, so a function would be written into the chart as text;
//   - a value that rhp expects to be a function itself (a slat, `order`, `key`) is passed as it is;
//   - a component child is made inside the parent's `children` getter and kept, so it is created
//     once, in the parent's context, and the parent's effects never rebuild it.
import { Bar, Chart, Label, Line, Plot, createComponent, extent, h, nice, slat, sortBy } from './vendor/rhp.js'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

const RankedRow = slat({
  thickness: 30,
  room: { start: 'auto', end: 48 },
  css: `
    .row { outline: none; }
    .row:focus-visible { background: var(--rhp-surface); }
    .name { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--rhp-muted); }
    .value { font-size: 12px; font-weight: 600; color: var(--rhp-ink); font-variant-numeric: tabular-nums; }
  `,
}, (d) => h('div', { class: 'row' },
  createComponent(Label, { edge: 'start', class: 'name', get children() { return d.name } }),
  createComponent(Bar, { get to() { return d.value }, color: 'series-1' }),
  createComponent(Label, { get at() { return d.value }, class: 'value', get children() { return number.format(d.value) } }),
)())

/** Ranked horizontal bars: `{ rows: [{ name, value }], theme, label }`. */
export function rankedBars(props) {
  const rows = () => props.rows ?? []
  const scale = () => nice(0, Math.max(1, ...rows().map((row) => row.value)))
  let plot
  return createComponent(Chart, {
    get scale() { return [scale().min, scale().max] },
    get ticks() { return scale().ticks },
    get theme() { return props.theme },
    label: props.label ?? 'Ranked bars',
    get children() {
      return (plot ??= createComponent(Plot, {
        get rows() { return rows() },
        key: 'name',
        order: sortBy('value', 'desc'),
        keyboard: true,
        children: RankedRow,
      }))
    },
  })
}

const SparkRow = slat({
  thickness: 34,
  room: { start: 'auto', end: 48 },
  css: `
    .row { outline: none; }
    .row:focus-visible { background: var(--rhp-surface); }
    .name { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--rhp-muted); }
    .spark { stroke-width: 1.5px; }
    .value { font-size: 12px; font-weight: 600; color: var(--rhp-ink); font-variant-numeric: tabular-nums; }
  `,
}, (d) => h('div', { class: 'row' },
  createComponent(Label, { edge: 'start', class: 'name', get children() { return d.name } }),
  createComponent(Line, { get points() { return d.points }, color: 'series-1', class: 'spark' }),
  createComponent(Label, { edge: 'end', class: 'value', get children() { return number.format(d.last) } }),
)())

/** One sparkline per row: `{ rows: [{ name, points: [[x, y], ...], last }], theme, label }`. */
export function sparkRows(props) {
  const rows = () => props.rows ?? []
  const xs = () => rows().flatMap((row) => row.points.map((point) => point[0]))
  const scale = () => {
    const [lo, hi] = extent(xs())
    return nice(lo, hi)
  }
  let plot
  return createComponent(Chart, {
    get scale() { return [scale().min, scale().max] },
    ticks: false,
    grid: false,
    get theme() { return props.theme },
    label: props.label ?? 'Sparklines',
    get children() {
      return (plot ??= createComponent(Plot, {
        get rows() { return rows() },
        key: 'name',
        keyboard: true,
        children: SparkRow,
      }))
    },
  })
}
