// The panel itself: a sidebar view over the host's model routes and usage.
// It uses only the hooks the host hands a UI plugin (ctx.get('react')).

import {
  botsByRef, failedRoute, filterRows, formatContext, formatTokens, groupByFamily,
  normalizeRoute, planModels, sameModels, summarizeUsage,
} from './lib/model.js'

const RANGES = [{ hours: 24, label: '24h' }, { hours: 168, label: '7d' }, { hours: 720, label: '30d' }]
const CHIPS = [{ id: 'all', label: 'All' }, { id: 'on', label: 'Enabled' }, { id: 'off', label: 'Disabled' }]
const REASONS = {
  'read-only': 'This route cannot be edited here.',
  overrides: 'This route keeps per-model overrides; edit it in Settings.',
  declared: 'A hand-declared route keeps only the models it lists; add or remove them in Settings.',
  'no-catalog': 'The host lists no catalog behind this route, so a model removed here could not be brought back.',
  'not-set-up': 'This route is not set up.',
  'detail-failed': 'This route could not be read.',
}

const text = error => String(error?.message ?? error ?? 'Something went wrong')
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function planReason(plan) {
  if (plan.reason === 'empty') return 'A route keeps at least one model: an empty list would serve the whole catalog again.'
  if (plan.reason === 'too-many') return `A route keeps at most ${plan.max} models.`
  if (plan.reason === 'duplicate') return 'Two models share an id; edit the route in Settings.'
  if (plan.reason === 'lost') return `${plan.id} is not in the route's catalog; turning it off here could not be undone.`
  return REASONS[plan.reason] ?? 'This route cannot be edited here.'
}

export function createModelsIcon(React) {
  const h = React.createElement
  return function ModelsIcon() {
    return h('svg', { width: 16, height: 16, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: 'M4 5.5h8M4 10h12M4 14.5h8' }),
      h('circle', { cx: '15', cy: '5.5', r: '1.5' }),
      h('circle', { cx: '15', cy: '14.5', r: '1.5' }))
  }
}

export function createModelPanel(React, { call, timeZone, now = () => Date.now() }) {
  const { createElement: h, Fragment, useState, useEffect, useMemo, useCallback, useRef } = React

  return function ModelPanel(props) {
    const visible = props?.visible !== false
    const [snap, setSnap] = useState({ phase: 'loading' })
    const [refreshing, setRefreshing] = useState(false)
    const [tab, setTab] = useState('models')
    const [query, setQuery] = useState('')
    const [chip, setChip] = useState('all')
    const [collapsed, setCollapsed] = useState({})
    const [range, setRange] = useState(24)
    const [busy, setBusy] = useState('')
    const [status, setStatus] = useState(null)
    const [undo, setUndo] = useState(null)
    const alive = useRef(true)
    const loadSeq = useRef(0)

    useEffect(() => {
      alive.current = true
      return () => { alive.current = false }
    }, [])

    // Every load takes the next number, and a write takes one too, so a read still in
    // flight can no longer land after it with what it saw before the write.
    const supersede = useCallback(() => {
      loadSeq.current += 1
      setRefreshing(false)
    }, [])

    const load = useCallback(async ({ silent = false } = {}) => {
      const seq = ++loadSeq.current
      const current = () => alive.current && seq === loadSeq.current
      if (!silent) setRefreshing(true)
      try {
        const providersView = await call('providers', {})
        if (!current()) return
        if (providersView?.available === false) {
          setSnap({ phase: 'ok', available: false, routes: [], state: null, usage: null, lastUpdated: now() })
          return
        }
        const providers = Array.isArray(providersView?.providers) ? providersView.providers : []
        const read = await Promise.all(providers.map(async (provider) => {
          try { return { provider, detail: await call('provider-detail', { provider: provider.id }) } } catch (error) { return { provider, error } }
        }))
        const [state, usage] = await Promise.all([
          call('state', {}).catch(() => null),
          call('usage', { timeZone }).catch(() => null),
        ])
        if (!current()) return
        setSnap({
          phase: 'ok',
          available: true,
          routes: read.map(({ provider, detail, error }) => (error === undefined ? normalizeRoute(provider, detail) : failedRoute(provider, text(error)))),
          state,
          usage,
          lastUpdated: now(),
        })
      } catch (error) {
        if (!current()) return
        setSnap(prev => (prev.phase === 'ok' ? prev : { phase: 'error', message: text(error) }))
        setStatus({ tone: 'error', text: text(error) })
      } finally {
        if (current()) setRefreshing(false)
      }
    }, [call, timeZone, now])

    useEffect(() => {
      if (visible) load()
    }, [visible, load])

    const save = useCallback(async (route, changes) => {
      const plan = planModels(route, changes)
      if (!plan.ok) {
        setStatus({ tone: 'error', text: planReason(plan) })
        return
      }
      supersede()
      setBusy(route.id)
      try {
        const body = { provider: route.id, patch: { models: plan.models } }
        if (route.revision !== undefined) body.revision = route.revision
        const saved = await call('provider-save', body)
        if (!alive.current) return
        setUndo({ id: route.id, name: route.name, previous: route.explicit, wrote: plan.models, revision: saved?.revision })
        setStatus({ tone: 'ok', text: `Saved ${route.name}: ${plural(plan.models.length, 'model')} kept.` })
        await load({ silent: true })
      } catch (error) {
        if (!alive.current) return
        setStatus({ tone: 'error', text: text(error) })
        await load({ silent: true })
      } finally {
        if (alive.current) setBusy('')
      }
    }, [call, load, supersede])

    const revert = useCallback(async () => {
      if (undo === null) return
      supersede()
      setBusy(undo.id)
      try {
        const detail = await call('provider-detail', { provider: undo.id })
        const current = normalizeRoute({ id: undo.id, name: undo.name }, detail)
        if (!current.editable) {
          if (!alive.current) return
          setUndo(null)
          setStatus({ tone: 'error', text: REASONS[current.reason] ?? 'This route cannot be edited here.' })
          await load({ silent: true })
          return
        }
        const revisionChanged = undo.revision !== undefined && detail?.revision !== undefined && detail.revision !== undo.revision
        if (revisionChanged || !sameModels(current.explicit, undo.wrote)) {
          if (!alive.current) return
          setUndo(null)
          setStatus({ tone: 'error', text: `${undo.name} changed since the last change; nothing was undone.` })
          await load({ silent: true })
          return
        }
        const body = { provider: undo.id, patch: { models: undo.previous } }
        const revision = undo.revision ?? detail?.revision
        if (revision !== undefined) body.revision = revision
        await call('provider-save', body)
        if (!alive.current) return
        setUndo(null)
        setStatus({ tone: 'ok', text: `Reverted the last change to ${undo.name}.` })
        await load({ silent: true })
      } catch (error) {
        if (!alive.current) return
        setStatus({ tone: 'error', text: text(error) })
        await load({ silent: true })
      } finally {
        if (alive.current) setBusy('')
      }
    }, [undo, call, load, supersede])

    const bots = useMemo(() => botsByRef(snap.state), [snap.state])
    const usage = useMemo(
      () => (snap.usage ? summarizeUsage(snap.usage, { hours: range, timeZone, now: now() }) : null),
      [snap.usage, range, timeZone, now],
    )
    const routes = snap.phase === 'ok' && Array.isArray(snap.routes) ? snap.routes : []
    const modelCount = routes.reduce((sum, route) => sum + route.rows.length, 0)
    const shown = useMemo(
      () => routes.map(route => ({ route, rows: filterRows(route.rows, { query, chip }) })),
      [routes, query, chip],
    )
    const shownCount = shown.reduce((sum, entry) => sum + entry.rows.length, 0)
    const allCollapsed = routes.length > 0 && routes.every(route => collapsed[route.id] === true)
    const defaultRef = typeof snap.state?.defaultModel === 'string' ? snap.state.defaultModel : ''

    const toggleAll = () => {
      const next = !allCollapsed
      setCollapsed(Object.fromEntries(routes.map(route => [route.id, next])))
    }

    const renderRow = (route, row) => {
      const inUse = bots.get(`${route.id}/${row.id}`) ?? []
      const context = formatContext(row.contextWindow)
      return h('div', { key: row.id, className: 'dmp-row' },
        h('div', { className: 'dmp-row-main' },
          h('div', { className: 'dmp-row-name', title: row.name }, row.name),
          h('div', { className: 'dmp-row-id', title: row.id }, row.id)),
        h('div', { className: 'dmp-row-meta' },
          context === '' ? null : h('span', { className: 'dmp-badge', title: 'Context window' }, `${context} ctx`),
          row.acceptsImages === true ? h('span', { className: 'dmp-badge' }, 'Images') : null,
          inUse.length > 0 ? h('span', { className: 'dmp-badge', title: inUse.join(', ') }, `${inUse.length} in use`) : null),
        h('button', {
          type: 'button',
          className: 'dmp-btn',
          'aria-pressed': row.enabled,
          'aria-label': `${row.enabled ? 'Disable' : 'Enable'} ${row.id}`,
          disabled: !route.editable || busy !== '',
          onClick: () => save(route, new Map([[row.id, !row.enabled]])),
        }, row.enabled ? 'Enabled' : 'Disabled'))
    }

    const renderRoute = ({ route, rows }) => {
      const isCollapsed = collapsed[route.id] === true
      const enabledCount = route.rows.filter(row => row.enabled).length
      const changes = value => new Map(rows.map(row => [row.id, value]))
      const keyMissing = route.key?.configured === false
      const bulk = route.editable && rows.length > 0
      return h('section', { key: route.id, className: 'dmp-route' },
        h('div', { className: 'dmp-route-head' },
          h('button', {
            type: 'button',
            className: 'dmp-route-btn',
            'aria-expanded': !isCollapsed,
            onClick: () => setCollapsed(prev => ({ ...prev, [route.id]: !isCollapsed })),
          },
            h('span', { className: 'dmp-caret', 'aria-hidden': true }, '▾'),
            h('span', { className: 'dmp-route-name', title: route.name }, route.name),
            h('span', { className: 'dmp-route-count' }, `${plural(route.rows.length, 'model')} · ${enabledCount} on`)),
          keyMissing || bulk
            ? h('div', { className: 'dmp-route-meta' },
              keyMissing ? h('span', { className: 'dmp-badge', 'data-tone': 'warn' }, 'Key missing') : null,
              bulk
                ? h('div', { className: 'dmp-route-actions' },
                  h('button', { type: 'button', className: 'dmp-btn', disabled: busy !== '', onClick: () => save(route, changes(true)) }, 'Enable shown'),
                  h('button', { type: 'button', className: 'dmp-btn dmp-danger', disabled: busy !== '', onClick: () => save(route, changes(false)) }, 'Disable shown'))
                : null)
            : null),
        isCollapsed ? null : h(Fragment, null,
          route.error !== '' ? h('div', { className: 'dmp-note' }, route.error) : null,
          !route.editable && route.rows.length > 0 ? h('div', { className: 'dmp-note' }, REASONS[route.reason] ?? 'This route cannot be edited here.') : null,
          route.editable && route.explicit !== null ? h('div', { className: 'dmp-note' }, 'This route keeps a fixed model list. Models the endpoint adds later stay off until they are enabled here.') : null,
          rows.length === 0 ? h('div', { className: 'dmp-empty' }, route.rows.length === 0 ? 'No models on this route.' : 'No models match the search or filter.') : null,
          groupByFamily(rows).map(group => h(Fragment, { key: group.family },
            group.family === 'other' ? null : h('div', { className: 'dmp-family' }, group.family),
            group.rows.map(row => renderRow(route, row))))))
    }

    const renderUsage = () => {
      if (snap.usage === null || snap.usage === undefined) return h('div', { className: 'dmp-empty' }, 'Usage is not available on this host.')
      const list = usage?.models ?? []
      const top = list.length > 0 ? list[0].total : 0
      return h(Fragment, null,
        h('div', { className: 'dmp-chips' },
          RANGES.map(item => h('button', {
            key: item.hours,
            type: 'button',
            className: 'dmp-btn',
            'aria-pressed': range === item.hours,
            onClick: () => setRange(item.hours),
          }, item.label))),
        usage?.scanning === true ? h('div', { className: 'dmp-note' }, 'The host is still reading older sessions; these figures grow as it goes.') : null,
        h('div', { className: 'dmp-summary dmp-usage-total' },
          `${formatTokens(usage?.totals.total ?? 0)} tokens · ${formatTokens(usage?.totals.calls ?? 0)} calls in ${RANGES.find(item => item.hours === range)?.label ?? ''}`),
        h('section', { className: 'dmp-route' },
          list.length === 0
            ? h('div', { className: 'dmp-empty' }, 'No calls in this window.')
            : list.map(model => h('div', { key: model.key, className: 'dmp-usage-row' },
              h('div', { className: 'dmp-usage-top' },
                h('span', { className: 'dmp-usage-name', title: model.key }, model.name),
                h('span', { className: 'dmp-usage-num' }, formatTokens(model.total))),
              h('div', { className: 'dmp-bar', 'aria-hidden': true },
                h('div', { className: 'dmp-bar-fill', style: { width: `${top > 0 ? Math.max(2, Math.round((model.total / top) * 100)) : 0}%` } })),
              h('div', { className: 'dmp-usage-sub' },
                `${model.providerName} · in ${formatTokens(model.input)} · cache ${formatTokens(model.cacheRead + model.cacheWrite)} · out ${formatTokens(model.output)} · ${formatTokens(model.calls)} calls`)))))
    }

    if (snap.phase === 'loading') return h('div', { className: 'dmp-root' }, h('div', { className: 'dmp-empty', role: 'status' }, 'Loading…'))
    if (snap.phase === 'error') {
      return h('div', { className: 'dmp-root' },
        h('div', { className: 'dmp-empty', role: 'alert' }, snap.message),
        h('button', { type: 'button', className: 'dmp-btn', onClick: () => load() }, 'Retry'))
    }
    if (snap.available === false) {
      return h('div', { className: 'dmp-root' },
        h('div', { className: 'dmp-head' },
          h('h2', { className: 'dmp-title' }, 'Models'),
          h('button', { type: 'button', className: 'dmp-btn', disabled: refreshing || busy !== '', onClick: () => load() }, refreshing ? 'Refreshing…' : 'Refresh')),
        status === null ? null : h('div', { className: 'dmp-status', 'data-tone': status.tone, role: status.tone === 'error' ? 'alert' : 'status' }, status.text),
        h('div', { className: 'dmp-empty' }, 'This host cannot set up model providers.'))
    }

    return h('div', { className: 'dmp-root' },
      h('div', { className: 'dmp-head' },
        h('h2', { className: 'dmp-title' }, 'Models'),
        h('div', { className: 'dmp-tabs', role: 'tablist' },
          h('button', { type: 'button', role: 'tab', className: 'dmp-btn dmp-tab', 'aria-selected': tab === 'models', onClick: () => setTab('models') }, 'Models'),
          h('button', { type: 'button', role: 'tab', className: 'dmp-btn dmp-tab', 'aria-selected': tab === 'usage', onClick: () => setTab('usage') }, 'Usage')),
        h('button', { type: 'button', className: 'dmp-btn', disabled: refreshing || busy !== '', onClick: () => load() }, refreshing ? 'Refreshing…' : 'Refresh')),
      h('div', { className: 'dmp-summary' },
        `${plural(routes.length, 'route')} · ${plural(modelCount, 'model')}${defaultRef === '' ? '' : ` · default ${defaultRef}`}`),
      status === null ? null : h('div', { className: 'dmp-status', 'data-tone': status.tone, role: status.tone === 'error' ? 'alert' : 'status' }, status.text),
      tab === 'usage' ? renderUsage() : h(Fragment, null,
        h('div', { className: 'dmp-tool' },
          h('input', {
            type: 'search',
            className: 'dmp-search',
            value: query,
            placeholder: 'Search models…',
            'aria-label': 'Search models',
            onChange: event => setQuery(event.target.value),
          }),
          h('span', { className: 'dmp-count', role: 'status' }, `${shownCount} of ${modelCount} shown`)),
        h('div', { className: 'dmp-chips' },
          CHIPS.map(item => h('button', {
            key: item.id,
            type: 'button',
            className: 'dmp-btn',
            'aria-pressed': chip === item.id,
            onClick: () => setChip(item.id),
          }, item.label)),
          h('button', { type: 'button', className: 'dmp-btn', onClick: toggleAll }, allCollapsed ? 'Expand all' : 'Collapse all'),
          undo === null ? null : h('button', { type: 'button', className: 'dmp-btn', disabled: busy !== '', onClick: revert }, 'Undo last change')),
        h('div', { className: 'dmp-list' },
          routes.length === 0 ? h('div', { className: 'dmp-empty' }, 'No model routes are set up.') : shown.map(renderRoute))))
  }
}
