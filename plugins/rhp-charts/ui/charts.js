// Two charts defined the way another side app defines them, as worked examples: neither imports
// the runtime, both get it from the kit when they are first drawn.
//
// Authoring rules under DS Bot's CSP (no eval):
//   - a chart is `defineChart((rhp) => (props) => element)`, so the side app never imports the runtime;
//   - rhp components are made with `rhp.createComponent`, never with rhp's `html` template;
//   - a value that must stay reactive is a getter (`get to() { return d.value }`); rhp reads the
//     prop's value, so a function would be written into the chart as text;
//   - a value that rhp expects to be a function itself (a slat, `order`, `key`) is passed as it is;
//   - a component child is made inside the parent's `children` getter and kept, so it is created
//     once, in the parent's context, and the parent's effects never rebuild it.
import { defineChart } from './kit.js'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

function format(value) {
  return typeof value === 'number' && Number.isFinite(value) ? number.format(value) : ''
}

/** The value domain of ranked bars: the finite values, always containing 0, or [0, 1] with none. */
export function barDomain(rows) {
  let lo = 0
  let hi = 0
  let seen = false
  for (const row of rows ?? []) {
    const value = row?.value
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    seen = true
    if (value < lo) lo = value
    if (value > hi) hi = value
  }
  return seen ? [lo, hi] : [0, 1]
}

/** The x domain of sparkline rows: every finite x of every point, or [0, 1] with none. */
export function sparkDomain(rows) {
  let lo = Infinity
  let hi = -Infinity
  for (const row of rows ?? []) {
    for (const point of row?.points ?? []) {
      const x = point?.[0]
      if (typeof x !== 'number' || !Number.isFinite(x)) continue
      if (x < lo) lo = x
      if (x > hi) hi = x
    }
  }
  return lo <= hi ? [lo, hi] : [0, 1]
}

/** Ranked horizontal bars: `{ rows: [{ name, value }], theme, label }`. */
export const rankedBars = defineChart(({ Bar, Chart, Label, Plot, createComponent, createMemo, h, nice, slat, sortBy }) => {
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
    createComponent(Label, { edge: 'start', class: 'name', get children() { return String(d.name ?? '') } }),
    createComponent(Bar, { get to() { return d.value }, color: 'series-1' }),
    createComponent(Label, { get at() { return d.value }, class: 'value', get children() { return format(d.value) } }),
  )())

  return function rankedBarsChart(props) {
    const rows = () => props.rows ?? []
    const scale = createMemo(() => nice(...barDomain(rows())))
    let plot
    return createComponent(Chart, {
      get scale() { return [scale().min, scale().max] },
      get ticks() { return scale().ticks },
      get theme() { return props.theme },
      get label() { return props.label ?? 'Ranked bars' },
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
})

/** One sparkline per row: `{ rows: [{ name, points: [[x, y], ...], last }], theme, label }`. */
export const sparkRows = defineChart(({ Chart, Label, Line, Plot, createComponent, createMemo, h, nice, slat }) => {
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
    createComponent(Label, { edge: 'start', class: 'name', get children() { return String(d.name ?? '') } }),
    createComponent(Line, { get points() { return d.points ?? [] }, color: 'series-1', class: 'spark' }),
    createComponent(Label, { edge: 'end', class: 'value', get children() { return format(d.last) } }),
  )())

  return function sparkRowsChart(props) {
    const rows = () => props.rows ?? []
    const scale = createMemo(() => nice(...sparkDomain(rows())))
    let plot
    return createComponent(Chart, {
      get scale() { return [scale().min, scale().max] },
      ticks: false,
      grid: false,
      get theme() { return props.theme },
      get label() { return props.label ?? 'Sparklines' },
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
})
