// The panel: a sidebar view over the host's read-only repo-analysis endpoints.
// It uses only the hooks the host hands a UI plugin (ctx.get('react')).

import { CANCELLED } from './api.js'
import { createParts } from './parts.js'
import { createOverview } from './overview.js'
import { createCodeMap } from './map.js'
import { createLists } from './lists.js'
import { createDetail } from './detail.js'
import { MAP_BLOCKS } from './lib/codemap.js'
import { normalizeRepos, pickRepo } from './lib/report.js'
import { plural, shortSha } from './lib/format.js'

export const TABS = Object.freeze([
  { id: 'overview', label: 'Overview' },
  { id: 'map', label: 'Map' },
  { id: 'risk', label: 'Risk' },
  { id: 'people', label: 'People' },
  { id: 'search', label: 'Search' },
  { id: 'stack', label: 'Stack' },
])

export function createXrayIcon(React) {
  const h = React.createElement
  return function XrayIcon() {
    return h('svg', { width: 16, height: 16, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('rect', { x: 3, y: 3, width: 14, height: 14, rx: 2 }),
      h('path', { d: 'M3 9.5h8v7.5M11 3v6.5h6' }))
  }
}

export function createRepoXray(React, { api, charts, kit }) {
  const { createElement: h, Fragment, useCallback, useEffect, useMemo, useRef, useState } = React
  const parts = createParts(React)
  const { Chips, Failure, Note, Skeleton } = parts
  const Overview = createOverview(React, { charts, kit, parts })
  const CodeMap = createCodeMap(React, { parts })
  const { Risk, People, Search, Tech } = createLists(React, { parts })
  const { FileDetail, PersonDetail } = createDetail(React, { charts, kit, parts })

  // One request per key: an answer for an older key never lands, the value of a key that is no
  // longer current is never shown, and a request nobody waits for is cancelled, so the host stops
  // the git work behind it instead of finishing a build for a folder the user has left.
  function useRequest(key, runner, enabled) {
    const [state, setState] = useState({ key, phase: 'idle', value: undefined, error: null })
    const seq = useRef(0)
    const alive = useRef(true)
    const flight = useRef(null)
    useEffect(() => {
      alive.current = true
      return () => { alive.current = false; flight.current?.abort() }
    }, [])
    const run = useCallback(() => {
      flight.current?.abort()
      const controller = new AbortController()
      flight.current = controller
      const mine = ++seq.current
      setState({ key, phase: 'loading', value: undefined, error: null })
      return Promise.resolve().then(() => runner(controller.signal)).then(
        value => { if (alive.current && mine === seq.current) setState({ key, phase: 'ok', value, error: null }) },
        error => {
          // A cancelled request is not an answer: it never becomes a state of its own.
          if (!alive.current || mine !== seq.current || error?.code === CANCELLED) return
          setState({ key, phase: 'error', value: undefined, error })
        })
    }, [key, runner])
    useEffect(() => {
      if (!enabled) return undefined
      run()
      return () => flight.current?.abort()
    }, [run, enabled])
    if (!enabled) return [{ key, phase: 'idle', value: undefined, error: null }, run]
    return [state.key === key ? state : { key, phase: 'loading', value: undefined, error: null }, run]
  }

  return function RepoXray({ sessionId = '', visible = true }) {
    // The host may hand over null when no conversation is selected; the default only covers undefined.
    const session = String(sessionId ?? '')
    const active = visible && session !== ''
    const [nonce, setNonce] = useState(0)
    const [tag, setTag] = useState('')
    const [tab, setTab] = useState('overview')
    const [detail, setDetail] = useState(null)
    const [riskLens, setRiskLens] = useState('high')
    const [lens, setLens] = useState('heat')
    const [view, setView] = useState({ tag: '', focus: '', size: 'files', range: 'all' })
    const [query, setQuery] = useState('')
    const [typed, setTyped] = useState('')

    useEffect(() => {
      const timer = setTimeout(() => setTyped(query.trim()), 250)
      return () => clearTimeout(timer)
    }, [query])

    const loadRepos = useCallback(signal => api.repos(session, signal), [api, session])
    const [reposState, reloadRepos] = useRequest(`${session}:repos:${nonce}`, loadRepos, active)
    const repos = useMemo(() => normalizeRepos(reposState.value), [reposState.value])
    const repo = useMemo(() => pickRepo(repos.repos, tag), [repos.repos, tag])
    const currentTag = repo?.tag ?? ''
    const hasCommits = repo !== null && repo.commits > 0
    const ready = active && hasCommits
    const open = detail !== null && detail.tag === currentTag && hasCommits ? detail : null
    const filePath = open?.kind === 'file' ? open.path : ''
    const personName = open?.kind === 'person' ? open.name : ''
    const mapView = view.tag === currentTag ? view : { tag: currentTag, focus: '', size: view.size, range: view.range }
    const inTab = id => ready && open === null && tab === id

    const loadReport = useCallback(signal => api.report(session, currentTag, signal), [api, session, currentTag])
    const [reportState, reloadReport] = useRequest(`${currentTag}:report:${nonce}`, loadReport, ready)

    const loadMap = useCallback(signal => api.map(session, currentTag, {
      focus: mapView.focus,
      size: mapView.size,
      range: mapView.range,
      maxBlocks: MAP_BLOCKS,
    }, signal), [api, session, currentTag, mapView.focus, mapView.size, mapView.range])
    const [mapState, reloadMap] = useRequest(`${currentTag}:map:${mapView.focus}:${mapView.size}:${mapView.range}:${nonce}`, loadMap, inTab('map'))

    const loadTech = useCallback(signal => api.tech(session, currentTag, signal), [api, session, currentTag])
    const [techState, reloadTech] = useRequest(`${currentTag}:tech:${nonce}`, loadTech, inTab('stack'))

    const loadSearch = useCallback(signal => api.search(session, currentTag, typed, 20, signal), [api, session, currentTag, typed])
    const [searchState, reloadSearch] = useRequest(`${currentTag}:search:${typed}:${nonce}`, loadSearch, inTab('search') && typed !== '')

    const loadFile = useCallback(signal => api.file(session, currentTag, filePath, signal), [api, session, currentTag, filePath])
    const [fileState, reloadFile] = useRequest(`${currentTag}:file:${filePath}:${nonce}`, loadFile, active && filePath !== '')

    const loadPerson = useCallback(signal => api.person(session, currentTag, personName, signal), [api, session, currentTag, personName])
    const [personState, reloadPerson] = useRequest(`${currentTag}:person:${personName}:${nonce}`, loadPerson, active && personName !== '')

    const openFile = useCallback(path => setDetail({ kind: 'file', path, tag: currentTag }), [currentTag])
    const openPerson = useCallback(name => setDetail({ kind: 'person', name, tag: currentTag }), [currentTag])
    const showMap = useCallback(next => setView({ ...next, tag: currentTag }), [currentTag])

    function content() {
      if (session === '') return h(Note, null, 'No conversation is selected, so there is no repository to analyse.')
      if (reposState.phase === 'error') return h(Failure, { error: reposState.error, onRetry: reloadRepos })
      if (reposState.phase !== 'ok') return h(Skeleton, { rows: 4 })
      if (!repos.gitAvailable) return h(Note, null, 'Git is not available on this host, so no repository can be read.')
      if (repo === null) return h(Note, null, 'No Git repository in this session’s folders.')
      const head = h(Fragment, null,
        repos.repos.length > 1
          ? h(Chips, { label: 'Repository', items: repos.repos.map(item => ({ id: item.tag, label: item.name })), value: currentTag, onChange: setTag })
          : null,
        h('div', { className: 'drx-repo' },
          h('span', { className: 'drx-repo-name' }, repo.name),
          h('span', { className: 'drx-sub' }, [repo.branch, shortSha(repo.head), plural(repo.commits, 'commit')].filter(Boolean).join(' · '))))
      if (!hasCommits) return h(Fragment, null, head, h(Note, null, 'This repository has no commits yet.'))
      if (open !== null) {
        return h(Fragment, null, head,
          h('button', { type: 'button', className: 'drx-btn', onClick: () => setDetail(null) }, 'Back'),
          open.kind === 'file'
            ? h(FileDetail, { state: fileState, onRetry: reloadFile, onOpenFile: openFile, onOpenPerson: openPerson })
            : h(PersonDetail, { state: personState, onRetry: reloadPerson, onOpenFile: openFile, onOpenPerson: openPerson }))
      }
      return h(Fragment, null, head,
        h(Chips, { label: 'View', items: TABS, value: tab, onChange: setTab }),
        tab === 'overview' ? h(Overview, { state: reportState, onRetry: reloadReport, onOpenFile: openFile, onOpenPerson: openPerson })
          : tab === 'map' ? h(CodeMap, { state: mapState, view: mapView, lens, onView: showMap, onLens: setLens, onOpenFile: openFile, onRetry: reloadMap })
          : tab === 'risk' ? h(Risk, { state: reportState, onRetry: reloadReport, lens: riskLens, onLens: setRiskLens, onOpenFile: openFile })
          : tab === 'people' ? h(People, { state: reportState, onRetry: reloadReport, onOpenPerson: openPerson })
          : tab === 'search' ? h(Search, { state: searchState, query, onQuery: setQuery, onOpenFile: openFile, onOpenPerson: openPerson, onRetry: reloadSearch })
          : h(Tech, { state: techState, onRetry: reloadTech }))
    }

    return h('div', { className: 'drx-root' },
      h('header', { className: 'drx-head' },
        h('h2', { className: 'drx-title' }, 'Repo X-Ray'),
        h('button', {
          type: 'button',
          className: 'drx-btn',
          disabled: reposState.phase === 'loading',
          onClick: () => setNonce(current => current + 1),
        }, reposState.phase === 'loading' ? 'Refreshing…' : 'Refresh')),
      content())
  }
}
