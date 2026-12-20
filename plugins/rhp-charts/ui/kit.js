// The chart kit: what a side app needs to draw an rhp chart in DS Bot's right panel.
//
// DS Bot's renderer runs under a Content-Security-Policy with `script-src 'self'`, so nothing here
// may compile code at run time. rhp's own `html` tagged template does (`new Function`), so the
// vendored runtime leaves it out and charts are written with `createComponent` and `h` instead.
// See README.md for the authoring rules.

let loading = null

/**
 * The vendored rhp runtime (rhp, Solid and Solid's hyperscript), loaded on first use.
 * A failed load is not kept, so the next call tries again. `importRuntime` is the module loader:
 * it defaults to the vendored file, and a host or a test can hand in another one.
 */
export function loadRhp(importRuntime = () => import('./vendor/rhp.js')) {
  if (loading === null) {
    loading = Promise.resolve().then(importRuntime).catch((error) => {
      loading = null
      throw error
    })
  }
  return loading
}

/** Deep copy of plain data, so a chart's store never holds the app's own arrays and objects. */
export function copy(value) {
  if (Array.isArray(value)) return value.map(copy)
  if (value === null || typeof value !== 'object') return value
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return value
  const out = proto === null ? Object.create(null) : {}
  for (const key of Object.keys(value)) {
    // A plain assignment would let a `__proto__` key run the prototype setter and change what the
    // copy inherits from; an own data property keeps the key and leaves the prototype alone.
    Object.defineProperty(out, key, { value: copy(value[key]), enumerable: true, writable: true, configurable: true })
  }
  return out
}

/** The props whose value is not the same as before, for a chart that is already drawn. */
export function changedProps(before, after) {
  const changed = {}
  const from = before ?? {}
  const to = after ?? {}
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (from[key] !== to[key]) changed[key] = to[key]
  }
  return changed
}

/**
 * A chart another side app defines without importing the runtime:
 * `defineChart((rhp) => (props) => …)`. The factory runs once per runtime, the first time the
 * chart is drawn, and `ChartHost` loads the runtime for it.
 */
export function defineChart(factory) {
  const built = new WeakMap()
  return {
    factory,
    build(rhp) {
      if (!built.has(rhp)) built.set(rhp, factory(rhp))
      return built.get(rhp)
    },
  }
}

function chartFunction(chart, rhp) {
  if (typeof chart === 'function') return chart
  if (chart && typeof chart.build === 'function') return chart.build(rhp)
  throw new TypeError('rhp-charts: a chart is a function of props, or one made by defineChart()')
}

const THEME_TOKENS = {
  ink: '--bt-ink',
  muted: '--bt-ink-2',
  grid: '--bt-line-2',
  surface: '--bt-card',
  positive: '--bt-green',
  negative: '--bt-danger',
  font: '--bt-font',
}
const SERIES_TOKENS = ['--bt-accent', '--bt-green', '--bt-star', '--bt-danger']

/** An rhp theme from DS Bot's design tokens, read by `read(tokenName) -> css value`. */
export function chartThemeFrom(read) {
  const theme = {}
  for (const [key, token] of Object.entries(THEME_TOKENS)) {
    const value = read(token)
    if (value) theme[key] = value
  }
  const series = SERIES_TOKENS.map(read).filter(Boolean)
  if (series.length > 0) theme.series = series
  return theme
}

/** The theme a chart drawn in `element` takes from the host's tokens, light or dark. */
export function readChartTheme(element) {
  const style = getComputedStyle(element)
  return chartThemeFrom((token) => style.getPropertyValue(token).trim())
}

/** Whether two theme objects from `chartThemeFrom` have identical values. */
export function sameTheme(a, b) {
  if (a === b) return true
  if (!a || !b) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    const va = a[key]
    const vb = b[key]
    if (key === 'series' && Array.isArray(va) && Array.isArray(vb)) {
      if (va.length !== vb.length) return false
      for (let i = 0; i < va.length; i += 1) {
        if (va[i] !== vb[i]) return false
      }
      continue
    }
    if (va !== vb) return false
  }
  return true
}

/** Calls `listener` when the host's theme may have changed; returns what stops watching. */
export function watchTheme(listener) {
  if (typeof document === 'undefined') return () => {}
  const observer = new MutationObserver(() => listener())
  for (const node of [document.documentElement, document.body]) {
    if (node) observer.observe(node, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class', 'style'] })
  }
  const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
  media?.addEventListener?.('change', listener)
  return () => {
    observer.disconnect()
    media?.removeEventListener?.('change', listener)
  }
}

/**
 * Draws `chart` into `element`. A chart is a function of props, `(props, rhp) => element`, or one
 * made by `defineChart()`. Returns `set(next)`, which hands the chart the props that changed,
 * and `dispose()`.
 */
export function mountChart(rhp, chart, element, props = {}) {
  const draw = chartFunction(chart, rhp)
  const [state, setState] = rhp.createStore(copy(props))
  const dispose = rhp.render(() => draw(state, rhp), element)
  return {
    set(next) {
      setState(rhp.reconcile({ ...rhp.unwrap(state), ...copy(next) }))
    },
    dispose,
  }
}

/**
 * A React component that draws one chart and keeps it in step with its props and the host theme.
 * `chart` is a chart function or a `defineChart()` chart, defined at the top level of a module;
 * every other prop goes to the chart, except `className` and `style`, which go on the element the
 * chart is drawn into.
 */
export function createChartHost(React, deps = {}) {
  const { createElement, useEffect, useLayoutEffect, useRef, useState } = React
  const useBeforePaint = useLayoutEffect || useEffect
  const load = deps.loadRhp ?? loadRhp
  const mount = deps.mountChart ?? mountChart
  const readTheme = deps.readChartTheme ?? readChartTheme
  const observeTheme = deps.watchTheme ?? watchTheme

  return function ChartHost({ chart, className, style, ...props }) {
    const box = useRef(null)
    const drawn = useRef(null)
    const latest = useRef(props)
    latest.current = props
    const [failure, setFailure] = useState(null)
    const activeFailure = failure && Object.is(failure.chart, chart) ? failure.message : null

    useBeforePaint(() => {
      let alive = true
      let stopTheme = () => {}
      let mounted = null
      const teardown = () => {
        stopTheme()
        stopTheme = () => {}
        if (mounted) {
          const toDispose = mounted
          mounted = null
          if (drawn.current?.mounted === toDispose) drawn.current = null
          toDispose.dispose()
        }
      }

      setFailure(null)

      Promise.resolve()
        .then(load)
        .then((rhp) => {
          const element = box.current
          if (!alive || !element) return
          let theme = readTheme(element)
          mounted = mount(rhp, chart, element, { ...latest.current, theme })
          drawn.current = {
            chart,
            props: latest.current,
            mounted,
          }
          stopTheme = observeTheme(() => {
            if (!alive) return
            const nextTheme = readTheme(element)
            if (sameTheme(theme, nextTheme)) return
            theme = nextTheme
            drawn.current?.mounted.set({ theme })
          })
        })
        .catch((error) => {
          teardown()
          if (alive) {
            setFailure({
              chart,
              message: String(error && error.message ? error.message : error),
            })
          }
        })

      return () => {
        alive = false
        teardown()
      }
    }, [chart])

    useEffect(() => {
      const now = drawn.current
      if (!now) return
      const changed = changedProps(now.props, props)
      now.props = props
      if (Object.keys(changed).length > 0) now.mounted.set(changed)
    })

    if (activeFailure) return createElement('div', { className: 'rhpc-note' }, `Chart failed to load: ${activeFailure}`)
    return createElement('div', { ref: box, className, style })
  }
}

/** The kit a side app gets from the `rhpCharts` UI service. */
export function createChartKit(React) {
  return {
    loadRhp,
    defineChart,
    mountChart,
    readChartTheme,
    watchTheme,
    ChartHost: createChartHost(React),
  }
}
