import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createApi, ENDPOINTS, ROUTE } from '../ui/api.js'
import { apply, KEY, SERVICE, SLOT } from '../ui/index.js'
import { TABS, createRepoXray, createXrayIcon } from '../ui/view.js'

const DAY = 86_400
const START = 1_767_225_600 - 100 * DAY
const LATEST = START + 200 * DAY

const repos = {
  gitAvailable: true,
  repos: [
    { tag: 't1', name: 'one', head: 'abcdef1234', branch: 'main', branches: 2, commits: 12 },
    { tag: 't2', name: 'two', head: '9999999999', branch: 'dev', branches: 1, commits: 0 },
  ],
}

const report = {
  vitals: { commits: 1200, first: '2024-01-05', latest: '2026-12-01', branches: 3, tier: 'medium', N: 20, window: '1 year ago', since: START, anchorFallback: false, windowCommits: 300, files: 88 },
  hotspots: [{ path: 'src/a.js', count: 40, rank: 1, exists: true }],
  bugMagnets: [{ path: 'src/a.js', count: 12, rank: 1, exists: true }],
  highRisk: [{ path: 'src/a.js', hotRank: 1, bugRank: 1, hotCount: 40, bugCount: 12, exists: true, owner: { name: 'Ada', commits: 30, share: 0.75 }, owners: [] }],
  contributors: [{ rank: 1, name: 'Ada', aliases: [], commits: 600, share: 0.5, first: '2024-01-05', last: '2026-12-01', active: true, window: 200, fixes: 50, dirs: [], monthly: [1, 2, 3] }],
  busFactor: { total: 2, active3m: 1, ratio: 0.5, warn: false, halfCount: 1, topShare: 0.5 },
  momentum: { months: [{ m: '2026-11', n: 30 }, { m: '2026-12', n: 20 }], trend: 'rising', lastAvg: 30, prevAvg: 20, partialMonth: null },
  firefighting: { count: 6, total: 300, rate: 0.02, list: [{ sha: 'abc1234', subj: 'revert: bad', date: '2026-11-01', author: 'Ada', kind: 'revert' }], kinds: [['revert', 4]] },
  problems: [{ level: 'warn', anchor: 'risk', title: '1 high-risk file', detail: 'a.js' }],
  recommendations: { startReading: ['src/a.js'], talkTo: { name: 'Ada', file: 'src/a.js', share: 0.75 }, watchOut: [] },
  activity: { start: '2025-12-18', end: '2026-12-17', daily: { '2026-12-17': 3 } },
}

const rootMap = {
  focus: '',
  size: 'files',
  range: 'all',
  since: null,
  start: START,
  latest: LATEST,
  cutoff: LATEST - 90 * DAY,
  months: ['2025-09'],
  totals: { files: 5, churn: 12, bug: 2, delChurn: 0, delBug: 0, commits: 6 },
  authors: ['Ada', 'Bo'],
  blocks: [
    { path: 'src', name: 'src', kind: 'dir', group: '', zoom: 'src', files: 4, churn: 10, bug: 2, risk: 1, last: LATEST, owners: [[0, 10]], loss: 0.1 },
    { path: 'README.md', name: 'README.md', kind: 'file', group: '', zoom: null, files: 1, churn: 2, bug: 0, risk: 0, last: START + 10 * DAY, owners: [[1, 2]], loss: null },
  ],
  pairs: [],
}

const innerMap = {
  ...rootMap,
  focus: 'src',
  blocks: [{ path: 'src/host', name: 'host', kind: 'dir', group: '', zoom: 'src/host', files: 4, churn: 10, bug: 2, risk: 1, last: LATEST, owners: [[0, 10]], loss: 0.1 }],
}

const deepMap = {
  ...innerMap,
  focus: 'src/host',
  blocks: [
    { path: 'src/host/store.js', name: 'store.js', kind: 'file', group: '', zoom: null, files: 3, churn: 8, bug: 2, risk: 1, last: LATEST, owners: [[0, 8]], loss: 0.1 },
    { path: 'src/host/api.js', name: 'api.js', kind: 'file', group: '', zoom: null, files: 1, churn: 2, bug: 0, risk: 0, last: START + 10 * DAY, owners: [[1, 2]], loss: null },
  ],
}

const file = {
  path: 'src/a.js',
  exists: true,
  total: 10,
  fixes: 3,
  firstAdd: '2024-01-01',
  owners: [{ name: 'Ada', commits: 7, share: 0.7 }],
  ownerCount: 1,
  months: [['2024-01', 4], ['2024-02', 6]],
  commits: [{ sha: 'aaa1111', subj: 'fix: thing', date: '2024-02-01', author: 'Ada', bot: false, fix: true, fire: false, status: 'M' }],
  coupling: { revs: 8, strong: [{ path: 'src/b.js', shared: 5, degree: 0.625, exists: true, kind: 'normal' }], weak: [], maxChangeset: 30, minRevs: 5, minShared: 5, minDegree: 0.3 },
}

const person = {
  name: 'Ada',
  bot: false,
  aliases: [],
  emails: ['ada@example.com'],
  commits: 9,
  merges: 1,
  fixes: 3,
  first: '2024-01-01',
  last: '2024-02-01',
  months: [['2024-01', 4]],
  files: [{ path: 'src/a.js', count: 7, exists: true }],
  dirs: [['(root)', 2], ['src', 7]],
  recent: [{ sha: 'aaa1111', subj: 'fix: thing', date: '2024-02-01', fix: true, fire: false }],
}

const tech = {
  languages: [{ name: 'JavaScript', files: 5, share: 0.8 }],
  docs: [],
  groups: [{ category: '前端', items: [{ name: 'React', category: '前端', evidence: ['package.json → react'], count: 1 }] }],
  packageManagers: [{ name: 'npm', n: 1 }],
  manifests: [{ name: 'package.json', n: 1 }],
  packages: 1,
  otherDeps: [],
  files: 6,
}

const answer = value => ({ ok: true, status: 200, json: async () => ({ ok: true, value }) })

test('createApi posts to the host route and returns the value', async () => {
  const seen = []
  const api = createApi({ fetchImpl: async (url, init) => { seen.push([url, init.credentials, JSON.parse(init.body)]); return answer({ gitAvailable: true }) } })
  assert.deepEqual(await api.call('repo-analysis-repos', { sessionId: 's1' }), { gitAvailable: true })
  assert.deepEqual(seen, [[ROUTE, 'same-origin', { endpoint: 'repo-analysis-repos', payload: { sessionId: 's1' } }]])
})

test('createApi sends every endpoint with the session and the chosen repository', async () => {
  const seen = []
  const api = createApi({ fetchImpl: async (url, init) => { seen.push(JSON.parse(init.body)); return answer(null) } })
  await api.repos('s1')
  await api.report('s1', 't1')
  await api.map('s1', 't1', { focus: 'src', size: 'churn', range: '3', maxBlocks: 28 })
  await api.file('s1', 't1', 'src/a.js')
  await api.person('s1', 't1', 'Ada')
  await api.search('s1', 't1', 'a', 20)
  await api.tech('s1', 't1')
  assert.deepEqual(seen, [
    { endpoint: ENDPOINTS.repos, payload: { sessionId: 's1' } },
    { endpoint: ENDPOINTS.report, payload: { sessionId: 's1', tag: 't1' } },
    { endpoint: ENDPOINTS.map, payload: { sessionId: 's1', tag: 't1', focus: 'src', size: 'churn', range: '3', maxBlocks: 28 } },
    { endpoint: ENDPOINTS.file, payload: { sessionId: 's1', tag: 't1', path: 'src/a.js' } },
    { endpoint: ENDPOINTS.person, payload: { sessionId: 's1', tag: 't1', name: 'Ada' } },
    { endpoint: ENDPOINTS.search, payload: { sessionId: 's1', tag: 't1', q: 'a', limit: 20 } },
    { endpoint: ENDPOINTS.tech, payload: { sessionId: 's1', tag: 't1' } },
  ])
})

test('createApi turns a refusal, an HTTP error and a foreign body into errors', async () => {
  const refused = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: { code: 'bot/not-found', message: 'Unknown session' } }) }) })
  await assert.rejects(refused.call('repo-analysis-report', {}), error => error.code === 'bot/not-found' && error.message === 'Unknown session')
  const http = createApi({ fetchImpl: async () => ({ ok: false, status: 503, json: async () => null }) })
  await assert.rejects(http.call('repo-analysis-repos', {}), error => error.code === 'HTTP_503')
  const foreign = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => 'nope' }) })
  await assert.rejects(foreign.call('repo-analysis-repos', {}), error => error.code === 'bad-response')
})

test('createApi gives up on a request that never answers', async () => {
  const api = createApi({
    timeoutMs: 5,
    fetchImpl: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))) }),
  })
  await assert.rejects(api.call('repo-analysis-repos', {}), error => error.code === 'timeout')
})

test('createApi tells a cancelled request apart from one that timed out', async () => {
  const hanging = () => createApi({
    timeoutMs: 50,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }),
  })
  const controller = new AbortController()
  const pending = hanging().call('repo-analysis-repos', {}, controller.signal)
  controller.abort()
  await assert.rejects(pending, error => error.code === 'aborted' && error.message === 'The request was cancelled')

  let reached = false
  const never = createApi({ fetchImpl: async () => { reached = true; return answer(null) } })
  await assert.rejects(never.call('repo-analysis-repos', {}, controller.signal), error => error.code === 'aborted')
  assert.equal(reached, false, 'a request that is already cancelled never reaches the host')
})

const fakeReact = () => ({
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: 'Fragment',
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useMemo: fn => fn(),
  useCallback: fn => fn,
  useRef: value => ({ current: value }),
  useSyncExternalStore: () => undefined,
})

const fakeKit = () => ({ ChartHost: () => null, defineChart: factory => ({ factory, build: rhp => factory(rhp) }) })

const ctxWith = (React, kit, slots) => ({
  get: name => (name === 'react' ? React : name === SERVICE ? kit : undefined),
  style: () => () => {},
  slots,
})

test('apply mounts the panel styles and injects into the sidebar slot', () => {
  const styles = []
  const injected = []
  let stopped = false
  let unstyled = false
  const ctx = ctxWith(fakeReact(), fakeKit(), {
    inject: (name) => { injected.push(name); return () => { stopped = true } },
    register: () => () => {},
  })
  ctx.style = css => { styles.push(css); return () => { unstyled = true } }
  const stop = apply(ctx)
  assert.deepEqual(injected, [SLOT])
  assert.equal(styles.length, 1)
  assert.match(styles[0], /\.drx-root/)
  assert.equal(typeof stop, 'function')
  stop()
  assert.equal(stopped, true)
  assert.equal(unstyled, true, 'the unload releases the styles together with the slot')
})

test('the injected callback registers the tab with its label, icon, width and session', () => {
  let callback
  let disposed = false
  const registered = []
  const ctx = ctxWith(fakeReact(), fakeKit(), {
    inject: (name, cb) => { callback = cb; return () => {} },
    register: (spec, component) => { registered.push({ spec, component }); return () => { disposed = true } },
  })
  apply(ctx)
  callback()
  const { spec, component } = registered[0]
  assert.equal(spec.name, SLOT)
  assert.equal(spec.key, KEY)
  assert.equal(spec.meta.label, 'Repo X-Ray')
  assert.equal(typeof spec.meta.icon, 'function')
  assert.deepEqual(spec.meta.width, { min: 240, initial: 400, max: 560 })
  assert.equal(spec.meta.teamOnly, true, 'the host authorizes team Bot conversations only')
  assert.deepEqual(spec.inject('session-1'), { sessionId: 'session-1' })
  assert.equal(typeof component, 'function')
  const icon = spec.meta.icon()
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props['aria-hidden'], true)
  assert.equal(disposed, false)
})

test('apply does nothing without the host React or without the chart kit', () => {
  let touched = false
  const slots = { inject: () => { touched = true }, register: () => { touched = true } }
  assert.equal(apply(ctxWith(undefined, fakeKit(), slots)), undefined)
  assert.equal(apply(ctxWith(fakeReact(), undefined, slots)), undefined)
  assert.equal(touched, false)
})

// A minimal hooks runtime: enough to render the panel and its child components, re-render
// it when any state changes, and hand the test the rendered tree.
function createRuntime() {
  const instances = new Map()
  let current = null
  let dirty = false
  let tree = null
  let last = null
  const sameDeps = (a, b) => a === undefined || b === undefined || (a.length === b.length && a.every((value, i) => Object.is(value, b[i])))
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false),
    }),
    Fragment: 'Fragment',
    useState(initial) {
      const owner = current
      const slot = owner.index++
      if (!(slot in owner.states)) owner.states[slot] = typeof initial === 'function' ? initial() : initial
      return [owner.states[slot], (next) => {
        const value = typeof next === 'function' ? next(owner.states[slot]) : next
        if (!Object.is(value, owner.states[slot])) {
          owner.states[slot] = value
          dirty = true
        }
      }]
    },
    useRef(initial) {
      const slot = current.index++
      if (!(slot in current.refs)) current.refs[slot] = { current: initial }
      return current.refs[slot]
    },
    useMemo(fn, deps) {
      const slot = current.index++
      const previous = current.memos[slot]
      if (previous !== undefined && sameDeps(previous.deps, deps)) return previous.value
      const value = fn()
      current.memos[slot] = { deps, value }
      return value
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps) },
    useEffect(fn, deps) {
      const slot = current.index++
      const previous = current.effects[slot]
      if (previous !== undefined && sameDeps(previous.deps, deps)) return
      current.effects[slot] = { deps, fn, cleanup: previous?.cleanup, pending: true }
    },
    useLayoutEffect(fn, deps) { react.useEffect(fn, deps) },
    useSyncExternalStore: () => undefined,
  }

  function instanceFor(path, type) {
    const key = `${path}|${type.name}`
    let instance = instances.get(key)
    if (instance === undefined) {
      instance = { states: [], refs: [], memos: [], effects: [], index: 0, live: false }
      instances.set(key, instance)
    }
    instance.index = 0
    instance.live = true
    return instance
  }

  function renderNode(node, path) {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${path}.${index}`))
    if (node === null || typeof node !== 'object') return node
    if (typeof node.type === 'function') {
      const instance = instanceFor(path, node.type)
      const owner = current
      current = instance
      let output
      try {
        const children = node.children
        output = node.type(children.length === 0 ? node.props : { ...node.props, children: children.length === 1 ? children[0] : children })
      } finally { current = owner }
      return renderNode(output, `${path}>`)
    }
    if (node.type === 'Fragment') return renderNode(node.children, path)
    return { ...node, children: node.children.map((child, index) => renderNode(child, `${path}.${index}`)) }
  }

  function commit() {
    for (const instance of instances.values()) {
      for (const effect of instance.effects) {
        if (effect === undefined || effect.pending !== true) continue
        effect.pending = false
        effect.cleanup?.()
        effect.cleanup = effect.fn()
      }
    }
    for (const [key, instance] of [...instances]) {
      if (instance.live) continue
      for (const effect of instance.effects) effect?.cleanup?.()
      instances.delete(key)
    }
  }

  function render(Component, props) {
    last = { Component, props }
    dirty = false
    for (const instance of instances.values()) instance.live = false
    tree = renderNode({ type: Component, props, children: [] }, '')
    commit()
    return tree
  }

  async function settle() {
    for (let round = 0; round < 200; round += 1) {
      await new Promise(resolve => setTimeout(resolve, 0))
      if (!dirty) return tree
      render(last.Component, last.props)
    }
    throw new Error('the panel never settled')
  }

  return { react, render, settle }
}

// A host whose api/bot route answers from a table. A route may be a value, a function of the
// payload, a promise, or an Error to refuse with.
function createHost(routes = {}) {
  const calls = []
  const cancelled = []
  const fetchImpl = async (url, init) => {
    const { endpoint, payload } = JSON.parse(init.body)
    calls.push({ url, credentials: init.credentials, endpoint, payload })
    const route = routes[endpoint]
    const work = Promise.resolve().then(() => (route === undefined
      ? new Error(`no route for ${endpoint}`)
      : typeof route === 'function' ? route(payload) : route))
    // The real host honours the request signal, so a cancelled request never answers.
    const stop = new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        cancelled.push(endpoint)
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      }, { once: true })
    })
    const value = await Promise.race([work, stop])
    const body = value instanceof Error
      ? { ok: false, error: { code: value.code ?? 'bot/error', message: value.message } }
      : { ok: true, value }
    return { ok: true, status: 200, json: async () => body }
  }
  return {
    api: createApi({ fetchImpl }),
    calls,
    count: endpoint => calls.filter(call => call.endpoint === endpoint).length,
    last: endpoint => calls.filter(call => call.endpoint === endpoint).at(-1),
    cancelled: endpoint => cancelled.filter(name => name === endpoint).length,
  }
}

const textOf = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children ?? []).map(textOf).join('')
}

const findAll = (node, match, out = []) => {
  if (node === null || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, match, out)
    return out
  }
  if (match(node)) out.push(node)
  for (const child of node.children ?? []) findAll(child, match, out)
  return out
}

const button = (tree, label) => {
  const found = findAll(tree, node => node.type === 'button' && (node.props['aria-label'] === label || textOf(node) === label))
  if (found.length === 0) throw new Error(`no button ${label}`)
  return found[0]
}

const fileRow = (tree, path) => {
  const found = findAll(tree, node => node.type === 'button' && node.props.className === 'drx-row' && node.props.title === path)
  if (found.length === 0) throw new Error(`no row for ${path}`)
  return found[0]
}

const rowStartingWith = (tree, prefix) => {
  const found = findAll(tree, node => node.type === 'button' && node.props.className === 'drx-row' && textOf(node).startsWith(prefix))
  if (found.length === 0) throw new Error(`no row starting with ${prefix}`)
  return found[0]
}

const tile = (tree, kind) => {
  const found = findAll(tree, node => node.props?.className === 'drx-tile' && node.props?.['data-kind'] === kind)
  if (found.length === 0) throw new Error(`no ${kind} tile`)
  return found[0]
}

const currentCrumb = tree => textOf(findAll(tree, node => node.props?.['aria-current'] === 'true')[0])

const panelOn = (host, props = {}) => {
  const runtime = createRuntime()
  const Panel = createRepoXray(runtime.react, { api: host.api, charts: { monthlyBars: 'bars', activityLine: 'line' }, kit: { ChartHost: () => null } })
  return { runtime, tree: runtime.render(Panel, { sessionId: 's1', visible: true, ...props }) }
}

const ready = (extra = {}) => createHost({ [ENDPOINTS.repos]: repos, [ENDPOINTS.report]: report, ...extra })

test('the panel shows a skeleton, then the repository with commits and its overview', async () => {
  const host = ready()
  const { runtime, tree: first } = panelOn(host)
  assert.equal(findAll(first, node => node.props?.['aria-label'] === 'Loading').length, 1)
  const tree = await runtime.settle()
  assert.deepEqual(host.calls[0], { url: ROUTE, credentials: 'same-origin', endpoint: ENDPOINTS.repos, payload: { sessionId: 's1' } })
  assert.deepEqual(host.last(ENDPOINTS.report).payload, { sessionId: 's1', tag: 't1' })
  const text = textOf(tree)
  assert.match(text, /one/)
  assert.match(text, /two/)
  assert.match(text, /main · abcdef1 · 12 commits/)
  assert.match(text, /1,200/)
  assert.match(text, /1 high-risk file/)
  assert.match(text, /revert: bad/)
  assert.match(text, /Rising · last 3 months 30 commits a month, the 3 before 20/)
  assert.equal(host.count(ENDPOINTS.map), 0, 'the other tabs read nothing until they are opened')
  assert.deepEqual(TABS.map(tab => tab.id), ['overview', 'map', 'risk', 'people', 'search', 'stack'])
})

test('the panel tells apart no Git, no repository and no commits', async () => {
  const noGit = createHost({ [ENDPOINTS.repos]: { gitAvailable: false, repos: [] } })
  assert.match(textOf(await panelOn(noGit).runtime.settle()), /Git is not available on this host/)

  const noRepo = createHost({ [ENDPOINTS.repos]: { gitAvailable: true, repos: [] } })
  assert.match(textOf(await panelOn(noRepo).runtime.settle()), /No Git repository in this session’s folders/)

  const noCommits = createHost({ [ENDPOINTS.repos]: { gitAvailable: true, repos: [{ tag: 't', name: 'empty', head: '', branch: '', branches: 0, commits: 0 }] } })
  assert.match(textOf(await panelOn(noCommits).runtime.settle()), /This repository has no commits yet\./)
  assert.equal(noCommits.count(ENDPOINTS.report), 0)

  // The host never sends its internal `empty`: the git branch answers bot/invalid and the model
  // branch bot/refused, both with this sentence.
  for (const code of ['bot/invalid', 'bot/refused']) {
    const host = createHost({ [ENDPOINTS.repos]: repos, [ENDPOINTS.report]: () => Object.assign(new Error('This repository has no commits yet'), { code }) })
    const tree = await panelOn(host).runtime.settle()
    assert.match(textOf(tree), /This repository has no commits yet\./)
    assert.equal(findAll(tree, node => node.props?.role === 'alert').length, 0, `${code} is a state, not a failure`)
    assert.equal(findAll(tree, node => node.type === 'button' && textOf(node) === 'Retry').length, 0)
  }
})

test('a failed call shows the host message and Retry asks again', async () => {
  let fail = true
  const host = createHost({ [ENDPOINTS.repos]: () => (fail ? new Error('the host is restarting') : repos) })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  assert.match(textOf(tree), /the host is restarting/)
  assert.equal(host.count(ENDPOINTS.repos), 1)
  fail = false
  button(tree, 'Retry').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.repos), 2)
  assert.match(textOf(tree), /main · abcdef1 · 12 commits/)
})

test('a hidden panel asks the host nothing', async () => {
  const host = ready()
  const { runtime } = panelOn(host, { visible: false })
  await runtime.settle()
  assert.equal(host.calls.length, 0)
})

test('Refresh re-reads the repository and what is on screen', async () => {
  const host = ready({ [ENDPOINTS.map]: rootMap })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Map').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.map), 1)
  button(tree, 'Refresh').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.repos), 2)
  assert.equal(host.count(ENDPOINTS.report), 2)
  assert.equal(host.count(ENDPOINTS.map), 2)
})

test('a risk row opens the file detail and Back returns to the list', async () => {
  const host = ready({ [ENDPOINTS.file]: file })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Risk').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /#1 hot · #1 bug/)
  assert.match(textOf(tree), /Ada · 75% of its changes/)
  fileRow(tree, 'src/a.js').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.file).payload, { sessionId: 's1', tag: 't1', path: 'src/a.js' })
  const text = textOf(tree)
  assert.match(text, /fix: thing/)
  assert.match(text, /b\.js/)
  assert.match(text, /5 commits/)
  button(tree, 'Back').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /#1 hot · #1 bug/)
  assert.equal(host.count(ENDPOINTS.file), 1)
})

test('a contributor row opens the person detail', async () => {
  const host = ready({ [ENDPOINTS.person]: person })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'People').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /1\. Ada · active/)
  rowStartingWith(tree, '1. Ada').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.person).payload, { sessionId: 's1', tag: 't1', name: 'Ada' })
  const text = textOf(tree)
  assert.match(text, /ada@example\.com/)
  assert.match(text, /Repository root 2/)
  assert.match(text, /fix: thing/)
})

test('the map drills into a folder, the breadcrumb leads back and a file tile opens', async () => {
  const host = ready({
    [ENDPOINTS.map]: payload => (payload.focus === '' ? rootMap : payload.focus === 'src' ? innerMap : deepMap),
    [ENDPOINTS.file]: file,
  })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Map').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.map).payload, { sessionId: 's1', tag: 't1', focus: '', size: 'files', range: 'all', maxBlocks: 28 })
  assert.match(textOf(tree), /5 files · 12 changes · 2 fixes/)
  tile(tree, 'dir').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.last(ENDPOINTS.map).payload.focus, 'src')
  assert.equal(currentCrumb(tree), 'src')
  tile(tree, 'dir').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.last(ENDPOINTS.map).payload.focus, 'src/host')
  assert.equal(currentCrumb(tree), 'host')
  button(tree, 'src').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.last(ENDPOINTS.map).payload.focus, 'src')
  button(tree, 'Repository').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.last(ENDPOINTS.map).payload.focus, '')
  assert.equal(currentCrumb(tree), 'Repository')
  tile(tree, 'file').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.file).payload, { sessionId: 's1', tag: 't1', path: 'README.md' })
})

test('a block too small to draw is listed under the map and opens from there', async () => {
  const lopsided = {
    ...rootMap,
    totals: { ...rootMap.totals, files: 5001 },
    blocks: [
      { path: 'src', name: 'src', kind: 'dir', group: '', zoom: 'src', files: 5000, churn: 10, bug: 2, risk: 0, last: LATEST, owners: [[0, 10]], loss: 0.1 },
      { path: 'tiny.js', name: 'tiny.js', kind: 'file', group: '', zoom: null, files: 1, churn: 0, bug: 0, risk: 0, last: null, owners: [], loss: null },
    ],
  }
  const host = ready({ [ENDPOINTS.map]: lopsided, [ENDPOINTS.file]: file })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Map').props.onClick()
  tree = await runtime.settle()
  assert.equal(findAll(tree, node => node.props?.className === 'drx-tile').length, 1)
  assert.match(textOf(tree), /Too small to draw/)
  assert.equal(host.count(ENDPOINTS.file), 0, 'the row asks for the file only when it is opened')
  fileRow(tree, 'tiny.js').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.file).payload, { sessionId: 's1', tag: 't1', path: 'tiny.js' })
})

test('a slow map answer for a folder the user left never lands', async () => {
  let release
  const slow = new Promise(resolve => { release = resolve })
  const host = ready({ [ENDPOINTS.map]: payload => (payload.focus === 'src' ? slow : rootMap) })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Map').props.onClick()
  tree = await runtime.settle()
  tile(tree, 'dir').props.onClick()
  tree = await runtime.settle()
  assert.equal(currentCrumb(tree), 'src', 'the trail shows the folder that is loading')
  assert.equal(findAll(tree, node => node.props?.['aria-label'] === 'Loading').length, 1)
  button(tree, 'Repository').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.last(ENDPOINTS.map).payload.focus, '')
  assert.equal(currentCrumb(tree), 'Repository')
  release(innerMap)
  tree = await runtime.settle()
  assert.equal(currentCrumb(tree), 'Repository')
  assert.equal(findAll(tree, node => node.props?.className === 'drx-tile' && textOf(node).startsWith('host')).length, 0)
})

test('search asks the host once the typing settles', async () => {
  const host = ready({ [ENDPOINTS.search]: { files: [{ path: 'src/a.js', count: 7, exists: true }], people: [{ name: 'Ada', commits: 9, bot: false }] } })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Search').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /Type part of a file path or a contributor name\./)
  findAll(tree, node => node.type === 'input')[0].props.onChange({ target: { value: 'a.js' } })
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.search), 0)
  await new Promise(resolve => setTimeout(resolve, 300))
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.search), 1)
  assert.deepEqual(host.last(ENDPOINTS.search).payload, { sessionId: 's1', tag: 't1', q: 'a.js', limit: 20 })
  assert.match(textOf(tree), /a\.js/)
  assert.match(textOf(tree), /Ada/)
})

test('the stack tab shows what the host detected, and says so when it detected nothing', async () => {
  const host = ready({ [ENDPOINTS.tech]: tech })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Stack').props.onClick()
  tree = await runtime.settle()
  assert.deepEqual(host.last(ENDPOINTS.tech).payload, { sessionId: 's1', tag: 't1' })
  const text = textOf(tree)
  assert.match(text, /JavaScript/)
  assert.match(text, /Frontend/)
  assert.match(text, /React/)
  assert.match(text, /npm/)

  const nothing = ready({ [ENDPOINTS.tech]: null })
  const other = panelOn(nothing)
  let blank = await other.runtime.settle()
  button(blank, 'Stack').props.onClick()
  blank = await other.runtime.settle()
  assert.match(textOf(blank), /The host detected no languages, frameworks or tooling in this repository\./)
})

test('switching repository closes a detail that belongs to the other one', async () => {
  const two = {
    gitAvailable: true,
    repos: [
      { tag: 't1', name: 'one', head: 'a', branch: 'main', branches: 1, commits: 3 },
      { tag: 't2', name: 'two', head: 'b', branch: 'main', branches: 1, commits: 4 },
    ],
  }
  const host = createHost({ [ENDPOINTS.repos]: two, [ENDPOINTS.report]: report, [ENDPOINTS.file]: file })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Risk').props.onClick()
  tree = await runtime.settle()
  fileRow(tree, 'src/a.js').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.file), 1)
  button(tree, 'two').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.count(ENDPOINTS.file), 1, 'the other repository is not asked for the first repository’s file')
  assert.deepEqual(host.last(ENDPOINTS.report).payload, { sessionId: 's1', tag: 't2' })
})

test('a read that was cancelled, timed out or refused for its size is a plain note', async () => {
  const shown = async (code, message) => {
    const host = createHost({ [ENDPOINTS.repos]: repos, [ENDPOINTS.report]: () => Object.assign(new Error(message), { code }) })
    const tree = await panelOn(host).runtime.settle()
    return {
      text: textOf(tree),
      alerts: findAll(tree, node => node.props?.role === 'alert').length,
      retries: findAll(tree, node => node.type === 'button' && textOf(node) === 'Retry').length,
    }
  }
  for (const [code, message] of [
    ['bot/timeout', 'git took too long and was stopped'],
    ['bot/too-large', 'git returned more output than the analysis reads'],
    ['bot/aborted', 'The analysis was cancelled'],
  ]) {
    const { text, alerts, retries } = await shown(code, message)
    assert.ok(text.includes(message), `${code} shows the host's own sentence`)
    assert.equal(alerts, 0, `${code} is not a failure`)
    assert.equal(retries, 0)
  }
  for (const [code, message] of [['bot/unavailable', 'git is not installed on this computer'], ['bot/invalid', 'A Session id is needed']]) {
    const { alerts, retries } = await shown(code, message)
    assert.equal(alerts, 1, `${code} stays a failure`)
    assert.equal(retries, 1)
  }
})

test('without a session the panel asks the host nothing and says so', async () => {
  for (const sessionId of ['', null]) {
    const host = ready()
    const tree = await panelOn(host, { sessionId }).runtime.settle()
    assert.equal(host.calls.length, 0)
    assert.match(textOf(tree), /No conversation is selected/)
    assert.equal(findAll(tree, node => node.props?.role === 'alert').length, 0)
  }
})

test('a request for a folder the user left is cancelled, and a cancelled read is not a failure', async () => {
  let release
  const slow = new Promise(resolve => { release = resolve })
  const host = ready({ [ENDPOINTS.map]: payload => (payload.focus === 'src' ? slow : rootMap) })
  const { runtime } = panelOn(host)
  let tree = await runtime.settle()
  button(tree, 'Map').props.onClick()
  tree = await runtime.settle()
  tile(tree, 'dir').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.cancelled(ENDPOINTS.map), 0)
  button(tree, 'Repository').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.cancelled(ENDPOINTS.map), 1, 'the folder the user left is cancelled')
  assert.equal(host.last(ENDPOINTS.map).payload.focus, '')
  assert.equal(currentCrumb(tree), 'Repository')
  assert.equal(findAll(tree, node => node.props?.['aria-label'] === 'Loading').length, 0)
  release(innerMap)
  tree = await runtime.settle()
  assert.equal(currentCrumb(tree), 'Repository')
  assert.equal(findAll(tree, node => node.props?.role === 'alert').length, 0, 'a cancelled read is not a failure')
})

test('the map measures the box it draws in, and measures the next one after a drill-down', async () => {
  const observers = []
  class FakeResizeObserver {
    constructor(measure) { this.measure = measure; this.node = null; observers.push(this) }
    observe(node) { this.node = node }
    disconnect() { this.node = null }
  }
  const original = globalThis.ResizeObserver
  globalThis.ResizeObserver = FakeResizeObserver
  try {
    const host = ready({ [ENDPOINTS.map]: payload => (payload.focus === '' ? rootMap : innerMap) })
    const { runtime } = panelOn(host)
    let tree = await runtime.settle()
    button(tree, 'Map').props.onClick()
    tree = await runtime.settle()

    const boxOf = () => findAll(tree, node => node.props?.className === 'drx-map')[0]
    const watching = () => observers.filter(observer => observer.node !== null).map(observer => observer.node)
    assert.equal(boxOf().props.style.height, '240px', 'nothing is measured before the box exists')
    assert.deepEqual(watching(), [])

    const narrow = { clientWidth: 240 }
    boxOf().props.ref(narrow)
    tree = await runtime.settle()
    assert.equal(boxOf().props.style.height, '192px', 'the map is laid out at the width of its box')
    assert.deepEqual(watching(), [narrow])

    // A drill-down builds a new box; the panel measures that one too and lets the old one go.
    tile(tree, 'dir').props.onClick()
    tree = await runtime.settle()
    const wide = { clientWidth: 520 }
    boxOf().props.ref(wide)
    tree = await runtime.settle()
    assert.equal(boxOf().props.style.height, '416px')
    assert.deepEqual(watching(), [wide])
  } finally {
    if (original === undefined) delete globalThis.ResizeObserver
    else globalThis.ResizeObserver = original
  }
})
