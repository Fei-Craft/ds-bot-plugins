// The panel's charts, defined through the rhpCharts kit so this plugin never imports a chart
// runtime. The kit hands each factory the runtime the first time the chart is drawn.

export function createCharts(kit) {
  const { defineChart } = kit

  // Vertical columns over time: ${ rows: [{ m, n }], label, height, theme }`.
  const monthlyBars = defineChart(({ Bar, Chart, Plot, createComponent, createMemo, h, nice, slat }) => {
    const Column = slat({}, (d) => h('div', { class: 'drx-col' },
      createComponent(Bar, { get to() { return d.n }, color: 'series-1' }))())

    return function monthlyBarsChart(props) {
      const rows = () => props.rows ?? []
      const scale = createMemo(() => nice(0, Math.max(1, ...rows().map(row => Number(row?.n) || 0))))
      let plot
      return createComponent(Chart, {
        orientation: 'vertical',
        get height() { return props.height ?? 132 },
        get scale() { return [scale().min, scale().max] },
        get ticks() { return scale().ticks },
        get theme() { return props.theme },
        get label() { return props.label ?? 'Commits per month' },
        get children() {
          return (plot ??= createComponent(Plot, { get rows() { return rows() }, key: 'm', children: Column }))
        },
      })
    }
  })

  // One filled line over time: ${ points: [[x, y], ...], label, height, theme }`.
  const activityLine = defineChart(({ Chart, Line, Plot, createComponent, h, slat }) => {
    const Row = slat({}, (d) => h('div', { class: 'drx-line' },
      createComponent(Line, { get points() { return d.points }, fill: true, color: 'series-1' }))())

    return function activityLineChart(props) {
      const points = () => props.points ?? []
      let plot
      return createComponent(Chart, {
        get height() { return props.height ?? 72 },
        get scale() { return [0, Math.max(1, points().length - 1)] },
        ticks: false,
        grid: false,
        get theme() { return props.theme },
        get label() { return props.label ?? 'Commits per day' },
        get children() {
          // The chart takes its height from a row that fills it; a bare Line would have none.
          return (plot ??= createComponent(Plot, { get rows() { return [{ points: points() }] }, children: Row }))
        },
      })
    }
  })

  return { monthlyBars, activityLine }
}
