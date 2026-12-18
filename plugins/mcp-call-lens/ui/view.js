// The panel: what the host's MCP call log looks like in the right sidebar.
//
// It only reads. Every figure comes from the host's `mcp-calls` endpoint, which records
// metadata (server, tool, duration, sizes, failure class) and never argument values,
// result content or error text.

import { ENDPOINT } from './api.js'
import { createCharts } from './charts.js'
import { formatBytes, formatClock, formatCount, formatMs, formatRate, STATUS_LABELS } from './lib/format.js'
import { createLogStore } from './lib/store.js'
import { barRows, findAlerts, latencySeries, METRICS, selectEntries, summarize, WINDOWS } from './lib/stats.js'

const MAX_CALLS_SHOWN = 200
const MAX_TOOLS_SHOWN = 12
const DEFAULT_WINDOW = '24h'

export function createLensIcon(React) {
  const h = React.createElement
  return function LensIcon() {
    return h('svg', {
      width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
    },
      h('circle', { cx: 9, cy: 9, r: 5.5 }),
      h('path', { d: 'M13.2 13.2 17 17' }),
      h('path', { d: 'M6.5 9h5M9 6.5v5' }))
  }
}

/**
 * `createPanel(React, { call, getKit, now, pollMs })` returns the component the sidebar
 * renders. `call` is the host route; `getKit` returns the rhpCharts kit when the rhp Charts
 * plugin is installed, or null, in which case the panel draws its own bars.
 */
export function createPanel(React, { call, getKit = () => null, now = () => Date.now(), pollMs = 5_000 }) {
  const { createElement: h, Fragment, useCallback, useEffect, useMemo, useRef, useState } = React

  return function McpCallLensPanel(props = {}) {
    const visible = props.visible !== false
    const active = props.active !== false

    const storeRef = useRef(null)
    if (storeRef.current === null) storeRef.current = createLogStore()
    const [snapshot, setSnapshot] = useState(() => storeRef.current.snapshot)
    const [kit, setKit] = useState(() => getKit())
    const [windowId, setWindowId] = useState(DEFAULT_WINDOW)
    const [server, setServer] = useState(null)
    const [errorsOnly, setErrorsOnly] = useState(false)
    const [query, setQuery] = useState('')
    const [metric, setMetric] = useState('calls')
    const [auto, setAuto] = useState(true)
    const [openId, setOpenId] = useState(null)

    // A read that answers after a newer one never overwrites it, and nothing lands
    // after the panel is gone.
    const seq = useRef(0)
    const alive = useRef(true)
    useEffect(() => {
      alive.current = true
      return () => { alive.current = false }
    }, [])

    const load = useCallback(async () => {
      const mine = ++seq.current
      const store = storeRef.current
      try {
        let answer = await call(ENDPOINT, store.request())
        if (!alive.current || mine !== seq.current) return
        let merged = store.merge(answer)
        // A page with a hole in it, or one the host cut short, is followed by a full read
        // in the same round, so a manual Refresh never leaves the panel with a gap.
        if (store.needsFull()) {
          answer = await call(ENDPOINT, store.request())
          if (!alive.current || mine !== seq.current) return
          merged = store.merge(answer)
        }
        setSnapshot(merged)
        // The chart kit belongs to another plugin, which may load after this one.
        const next = getKit()
        setKit(previous => (previous === next ? previous : next))
      } catch (error) {
        if (!alive.current || mine !== seq.current) return
        setSnapshot(store.fail(error))
      }
    }, [])

    useEffect(() => {
      if (!visible) return undefined
      void load()
      if (!auto || !active) return undefined
      const timer = setInterval(() => { void load() }, pollMs)
      return () => clearInterval(timer)
    }, [visible, active, auto, load])

    const timeWindow = WINDOWS.find(entry => entry.id === windowId) ?? WINDOWS.find(entry => entry.id === DEFAULT_WINDOW)
    const scoped = useMemo(
      () => selectEntries(snapshot.entries, { now: now(), windowMs: timeWindow.ms }),
      [snapshot.entries, timeWindow.ms],
    )
    const servers = useMemo(() => summarize(scoped).servers, [scoped])
    const shown = useMemo(() => selectEntries(scoped, { server, errorsOnly, query }), [scoped, server, errorsOnly, query])
    const totals = useMemo(() => summarize(shown), [shown])
    const alerts = useMemo(() => findAlerts(shown), [shown])
    const bars = useMemo(() => barRows(servers, metric).map(row => ({ ...row, metric })), [servers, metric])
    const lines = useMemo(() => latencySeries(shown), [shown])
    const charts = useMemo(() => createCharts(kit), [kit])

    if (!visible) return h('div', { className: 'mcl-root', 'data-state': 'hidden' })

    const meta = snapshot.meta
    const metricLabel = METRICS.find(entry => entry.id === metric)?.label ?? 'Calls'
    const status = snapshot.status === 'unsupported'
      ? h('div', { className: 'mcl-note' },
        'This DS Bot has no MCP call log yet. The panel reads the host\u2019s ',
        h('code', null, ENDPOINT),
        ' endpoint, which a DS Bot build without it does not answer.')
      : snapshot.status === 'error'
        ? h('div', { className: 'mcl-status', 'data-tone': 'error' }, `Could not read the call log: ${snapshot.error}`)
        : h('div', { className: 'mcl-status' },
          `${formatCount(totals.calls)} calls in ${timeWindow.label.toLowerCase()}`,
          meta === null ? '' : ` \u00b7 host buffer ${formatCount(Math.min(meta.recorded, meta.capacity))}/${formatCount(meta.capacity)}`,
          meta !== null && meta.dropped > 0 ? ` \u00b7 ${formatCount(meta.dropped)} dropped` : '')

    // The server filter stays visible and removable whatever the window holds, so a
    // server that has no calls in the current window can never strand the filter.
    const filterBar = server === null ? null : h('div', { className: 'mcl-chips', role: 'group', 'aria-label': 'Active filter' },
      h('span', { className: 'mcl-badge' }, `Server: ${server}`),
      h('button', { type: 'button', className: 'mcl-btn', onClick: () => setServer(null) }, 'Show all'))

    const kpi = (label, value) => h('div', { className: 'mcl-kpi' },
      h('div', { className: 'mcl-kpi-label' }, label),
      h('div', { className: 'mcl-kpi-value', title: value }, value))

    const kpis = h('div', { className: 'mcl-kpis' },
      kpi('Calls', formatCount(totals.calls)),
      kpi('Failures', `${formatCount(totals.errors)} \u00b7 ${formatRate(totals.errorRate)}`),
      kpi('p50', formatMs(totals.p50)),
      kpi('p95', formatMs(totals.p95)),
      kpi('Slowest', formatMs(totals.max)),
      kpi('Returned', formatBytes(totals.resultBytes)))

    const alertList = alerts.length === 0 ? null : h('section', { className: 'mcl-section', 'aria-label': 'Alerts' },
      h('h3', { className: 'mcl-section-title' }, `Alerts (${alerts.length})`),
      alerts.map(alert => h('div', { key: alert.id, className: 'mcl-alert', 'data-severity': alert.severity },
        h('div', { className: 'mcl-alert-title' }, alert.title),
        h('div', { className: 'mcl-alert-detail' }, alert.detail),
        h('div', { className: 'mcl-alert-hint' }, alert.hint))))

    const maxBar = bars.reduce((top, row) => Math.max(top, row.value), 0)
    const fallbackBars = h('div', { className: 'mcl-section' },
      bars.map(row => h('div', { key: row.name, className: 'mcl-fallback-row' },
        h('span', { className: 'mcl-fallback-name', title: row.name }, row.name),
        h('div', { className: 'mcl-bar' },
          h('div', { className: 'mcl-bar-fill', style: { width: `${maxBar > 0 ? Math.round((row.value / maxBar) * 100) : 0}%` } })),
        h('span', { className: 'mcl-fallback-value' },
          metric === 'p95' ? formatMs(row.value) : metric === 'resultBytes' ? formatBytes(row.value) : formatCount(row.value)))))

    const chartSection = bars.length === 0 ? null : h('section', { className: 'mcl-section', 'aria-label': 'Charts' },
      h('div', { className: 'mcl-section-head' },
        h('h3', { className: 'mcl-section-title' }, 'By server'),
        h('div', { className: 'mcl-chips', role: 'group', 'aria-label': 'Chart metric' },
          METRICS.map(entry => h('button', {
            key: entry.id, type: 'button', className: 'mcl-btn', 'aria-pressed': String(metric === entry.id),
            onClick: () => setMetric(entry.id),
          }, entry.label)))),
      charts === null
        ? fallbackBars
        : h(kit.ChartHost, { chart: charts.rankedBars, rows: bars, label: metricLabel, className: 'mcl-chart' }),
      lines.length === 0 || charts === null ? null : h(kit.ChartHost, { chart: charts.latencyLines, rows: lines, label: 'Latency over time', className: 'mcl-chart' }),
      charts === null ? null : h('div', { className: 'mcl-foot' }, 'Lines: one point per call, oldest to newest; the number at the end is the p95 of the calls drawn.'))

    const cell = (value, title) => h('span', { className: 'mcl-td', title }, value)

    const serverTable = servers.length === 0 ? null : h('section', { className: 'mcl-section', 'aria-label': 'Servers' },
      h('div', { className: 'mcl-section-head' },
        h('h3', { className: 'mcl-section-title' }, 'Servers')),
      h('div', { className: 'mcl-table', role: 'table' },
        h('div', { className: 'mcl-tr', 'data-head': 'true', role: 'row' },
          h('span', { className: 'mcl-td-name', role: 'columnheader' }, 'Server'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Calls'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Failed'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'p95'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Returned')),
        servers.map(row => h('div', { key: row.server, className: 'mcl-tr', role: 'row' },
          h('button', {
            type: 'button', className: 'mcl-tr-btn', 'aria-pressed': String(server === row.server), title: row.server,
            onClick: () => setServer(current => (current === row.server ? null : row.server)),
          }, row.server),
          cell(formatCount(row.calls)),
          cell(`${formatCount(row.errors)} \u00b7 ${formatRate(row.errorRate)}`),
          cell(formatMs(row.p95)),
          cell(formatBytes(row.resultBytes))))))

    const toolTable = totals.tools.length === 0 ? null : h('section', { className: 'mcl-section', 'aria-label': 'Tools' },
      h('h3', { className: 'mcl-section-title' }, `Tools (${formatCount(totals.tools.length)})`),
      h('div', { className: 'mcl-table', role: 'table' },
        h('div', { className: 'mcl-tr', 'data-head': 'true', role: 'row' },
          h('span', { className: 'mcl-td-name', role: 'columnheader' }, 'Tool'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Calls'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Failed'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'p95'),
          h('span', { className: 'mcl-td', role: 'columnheader' }, 'Returned')),
        totals.tools.slice(0, MAX_TOOLS_SHOWN).map(row => h('div', { key: `${row.server}\u0000${row.tool}`, className: 'mcl-tr', role: 'row' },
          h('span', { className: 'mcl-td-name', title: `${row.server} / ${row.tool}` }, row.tool),
          cell(formatCount(row.calls)),
          cell(formatCount(row.errors)),
          cell(formatMs(row.p95)),
          cell(formatBytes(row.resultBytes))))))

    const calls = shown.slice(0, MAX_CALLS_SHOWN)
    const callList = h('section', { className: 'mcl-section', 'aria-label': 'Calls' },
      h('div', { className: 'mcl-section-head' },
        h('h3', { className: 'mcl-section-title' }, `Calls (${formatCount(shown.length)})`),
        h('input', {
          className: 'mcl-search', type: 'search', value: query, placeholder: 'Search server or tool',
          'aria-label': 'Search server or tool', onChange: event => setQuery(event.target.value),
        }),
        h('button', {
          type: 'button', className: 'mcl-btn', 'aria-pressed': String(errorsOnly),
          onClick: () => setErrorsOnly(value => !value),
        }, 'Failures only')),
      shown.length > calls.length ? h('div', { className: 'mcl-foot' }, `Showing the latest ${calls.length} of ${formatCount(shown.length)} calls.`) : null,
      calls.length === 0
        ? h('div', { className: 'mcl-empty' }, snapshot.entries.length === 0
          ? 'No MCP calls yet. They show up here as soon as a Bot calls an MCP tool.'
          : 'No calls match these filters.')
        : calls.map(entry => {
          const open = openId === entry.id
          const failed = entry.status !== 'ok'
          return h('div', { key: entry.id, className: 'mcl-call' },
            h('button', {
              type: 'button', className: 'mcl-call-btn', 'aria-expanded': String(open),
              onClick: () => setOpenId(current => (current === entry.id ? null : entry.id)),
            },
              h('span', { className: 'mcl-call-time' }, formatClock(entry.startedAt)),
              h('span', { className: 'mcl-call-name', title: `${entry.server} / ${entry.tool}` }, `${entry.server} / ${entry.tool}`),
              h('span', { className: 'mcl-call-ms' }, formatMs(entry.durationMs)),
              h('span', { className: 'mcl-badge', 'data-tone': failed ? 'bad' : 'ok' }, STATUS_LABELS[entry.status])),
            open ? h('div', { className: 'mcl-call-detail' },
              h('div', null, `Sent ${formatBytes(entry.argBytes ?? 0)} \u00b7 returned ${formatBytes(entry.resultBytes ?? 0)}`,
                entry.blobItems ? ` \u00b7 ${formatCount(entry.blobItems)} inline binary item(s), ${formatBytes(entry.blobBytes ?? 0)}` : ''),
              entry.argKeys.length > 0
                ? h('div', { className: 'mcl-keys' }, entry.argKeys.map(key => h('span', { key, className: 'mcl-key' }, key)))
                : h('div', null, 'No named arguments'),
              failed && (entry.errorName || entry.errorCode)
                ? h('div', null, `Failure: ${[entry.errorName, entry.errorCode].filter(Boolean).join(' \u00b7 ')}`)
                : null,
              h('div', null, [entry.botId ? `Bot ${entry.botId}` : null, entry.sessionId ? `session ${entry.sessionId}` : null,
                entry.nested ? 'inside run_code' : null].filter(Boolean).join(' \u00b7 '))) : null)
        }))

    return h('div', { className: 'mcl-root' },
      h('div', { className: 'mcl-head' },
        h('h2', { className: 'mcl-title' }, 'MCP Call Lens'),
        h('button', {
          type: 'button', className: 'mcl-btn', disabled: snapshot.status === 'loading', onClick: () => { void load() },
        }, 'Refresh'),
        h('button', {
          type: 'button', className: 'mcl-btn', 'aria-pressed': String(auto), onClick: () => setAuto(value => !value),
        }, 'Auto')),
      h('div', { className: 'mcl-chips', role: 'group', 'aria-label': 'Time window' },
        WINDOWS.map(entry => h('button', {
          key: entry.id, type: 'button', className: 'mcl-btn', 'aria-pressed': String(timeWindow.id === entry.id),
          onClick: () => setWindowId(entry.id),
        }, entry.label))),
      status,
      filterBar,
      // Without the endpoint there is nothing to show but the note.
      snapshot.status === 'unsupported' ? null : h(Fragment, null, kpis, alertList, chartSection, serverTable, toolTable, callList),
      h('div', { className: 'mcl-foot' },
        'Metadata only: the host records server, tool, duration, sizes and failure class, and never argument values, result content or error text.'))
  }
}
