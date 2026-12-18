// Commit activity: how many of the loaded commits landed on each day, and the
// chart that draws it. The chart is built from the host's rhpCharts kit when the
// rhp Charts plugin is installed; the panel falls back to plain bars when it is not.

/**
 * One bucket per day for the last `days` days, oldest first, counted in the
 * reader's own time zone. Days with no commit stay in the list with value 0, so
 * the shape of the week survives a quiet stretch.
 * @param {{ date: string }[]} commits
 * @param {{ days?: number, now?: number }} [options]
 * @returns {{ day: string, value: number }[]}
 */
export function bucketByDay(commits, options = {}) {
  const days = Math.max(1, Math.min(60, Math.trunc(options.days ?? 14)))
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const end = new Date(now)
  const buckets = new Map()
  for (let index = days - 1; index >= 0; index -= 1) {
    // Local calendar arithmetic, one day at a time: a fixed millisecond step would
    // land on the wrong day in a negative-offset zone and skip or repeat a day
    // across a daylight-saving switch.
    const key = dayKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - index))
    buckets.set(key, { day: key, value: 0 })
  }
  for (const commit of commits ?? []) {
    const at = new Date(commit?.date ?? '')
    if (Number.isNaN(at.getTime())) continue
    const key = dayKey(at)
    const bucket = buckets.get(key)
    if (bucket) bucket.value += 1
  }
  return [...buckets.values()]
}

function dayKey(at) {
  const month = String(at.getMonth() + 1).padStart(2, '0')
  const day = String(at.getDate()).padStart(2, '0')
  return `${at.getFullYear()}-${month}-${day}`
}

/** The x domain of the activity points: every finite x, or [0, 1] with none. */
export function activityDomain(points) {
  let lo = Infinity
  let hi = -Infinity
  for (const point of points ?? []) {
    const x = point?.[0]
    if (typeof x !== 'number' || !Number.isFinite(x)) continue
    if (x < lo) lo = x
    if (x > hi) hi = x
  }
  return lo <= hi ? [lo, hi] : [0, 1]
}

/**
 * The activity chart, defined the way the rhp Charts kit expects: the module
 * never imports the runtime, the factory receives it when the chart is drawn.
 * @param {(factory: Function) => object} defineChart
 */
export function createActivityChart(defineChart) {
  return defineChart(({ Chart, Label, Line, Plot, createComponent, createMemo, h, nice, slat }) => {
    // The last value is a count, not an x position: it docks in the end slot the row
    // reserves for it, and a getter keeps it in step with new data.
    const ActivityRow = slat({
      thickness: 34,
      room: { start: 'auto', end: 44 },
      css: `
        .row { outline: none; }
        .row:focus-visible { background: var(--rhp-surface); }
        .name { max-width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--rhp-muted); }
        .line { stroke-width: 1.5px; }
        .value { font-size: 12px; font-weight: 600; color: var(--rhp-ink); font-variant-numeric: tabular-nums; }
      `,
    }, (d) => h('div', { class: 'row' },
      createComponent(Label, { edge: 'start', class: 'name', get children() { return String(d.name ?? '') } }),
      createComponent(Line, { get points() { return d.points ?? [] }, color: 'series-1', class: 'line' }),
      createComponent(Label, { edge: 'end', class: 'value', get children() { return String(d.last ?? '') } }),
    )())

    return function activityChart(props) {
      const rows = () => props.rows ?? []
      const scale = createMemo(() => nice(...activityDomain(rows().flatMap(row => row?.points ?? []))))
      let plot
      return createComponent(Chart, {
        get scale() { return [scale().min, scale().max] },
        ticks: false,
        grid: false,
        get theme() { return props.theme },
        get label() { return props.label ?? 'Commits per day' },
        get children() {
          return (plot ??= createComponent(Plot, {
            get rows() { return rows() },
            key: 'name',
            children: ActivityRow,
          }))
        },
      })
    }
  })
}

/** The chart props for one activity row, ready for ChartHost or the fallback. */
export function activityProps(buckets, label = '提交节奏') {
  const points = (buckets ?? []).map((bucket, index) => [index, bucket.value])
  const last = points.length > 0 ? points[points.length - 1][1] : 0
  return { rows: [{ name: label, points, last }], label }
}
