import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { createApi, ENDPOINT, ROUTE } from '../ui/api.js'
import { apply, KEY, SLOT } from '../ui/index.js'
import { createLensIcon, createPanel } from '../ui/view.js'

const NOW = 1_767_225_600_000

const ENTRIES = [
  { id: 3, server: 'github', tool: 'list_issues', startedAt: NOW - 30_000, durationMs: 4_000, status: 'tool-error', argKeys: ['repo', 'state'], argBytes: 120, resultBytes: 300, errorName: 'HttpError', errorCode: 'HTTP_403', sessionId: 's1', botId: 'b1' },
  { id: 2, server: 'playwright', tool: 'browser_navigate', startedAt: NOW - 60_000, durationMs: 900, status: 'ok', argKeys: ['url'], argBytes: 60, resultBytes: 2_048, blobItems: 1, blobBytes: 6_000 },
  { id: 1, server: 'playwright', tool: 'browser_click', startedAt: NOW - 90_000, durationMs: 120, status: 'ok', argKeys: [], argBytes: 10, resultBytes: 100, nested: true },
]

const answer = (entries = ENTRIES, over = {}) => ({
  capacity: 2000,
  recorded: 3,
  dropped: 0,
  matched: entries.length,
  oldestAt: entries.length === 0 ? null : NOW - 90_000,
  newestAt: entries.length === 0 ? null : NOW - 30_000,
  entries,
  ...over,
})

// A minimal hooks runtime: enough to run the panel, re-render it when its state changes,
// and hand the test the rendered tree.
function createRuntime() {
  const states = []
  const refs = []
  const memos = []
  const effects = []
  let index = 0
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
      const slot = index++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        const value = typeof next === 'function' ? next(states[slot]) : next
        if (!Object.is(value, states[slot])) {
          states[slot] = value
          dirty = true
        }
      }
      return [states[slot], set]
    },
    useRef(initial) {
      const slot = index++
      if (!(slot in refs)) refs[slot] = { current: initial }
      return refs[slot]
    },
    useMemo(fn, deps) {
      const slot = index++
      const prev = memos[slot]
      if (prev !== undefined && sameDeps(prev.deps, deps)) return prev.value
      const value = fn()
      memos[slot] = { deps, value }
      return value
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps) },
    useEffect(fn, deps) {
      const slot = index++
      const prev = effects[slot]
      if (prev !== undefined && sameDeps(prev.deps, deps)) return
      effects[slot] = { deps, fn, cleanup: prev?.cleanup, pending: true }
    },
    useLayoutEffect(fn, deps) { react.useEffect(fn, deps) },
    useSyncExternalStore: () => undefined,
  }
  const runEffects = () => {
    for (const effect of effects) {
      if (effect === undefined || effect.pending !== true) continue
      effect.pending = false
      effect.cleanup?.()
      effect.cleanup = effect.fn()
    }
  }
  const render = (Component, props) => {
    last = { Component, props }
    index = 0
    dirty = false
    tree = Component(props)
    runEffects()
    return tree
  }
  const settle = async () => {
    for (let round = 0; round < 200; round += 1) {
      await new Promise(resolve => setTimeout(resolve, 0))
      if (!dirty) return tree
      render(last.Component, last.props)
    }
    throw new Error('the panel never settled')
  }
  return { react, render, settle }
}

// A host whose answers arrive when the test says so.
function createHost() {
  const calls = []
  const call = (endpoint, payload) => {
    let resolve
    let reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    calls.push({ endpoint, payload, resolve, reject, taken: false })
    return promise
  }
  const take = (endpoint = ENDPOINT) => {
    const entry = calls.find(item => item.endpoint === endpoint && !item.taken)
    if (entry === undefined) throw new Error(`no pending ${endpoint} call`)
    entry.taken = true
    return entry
  }
  const count = (endpoint = ENDPOINT) => calls.filter(item => item.endpoint === endpoint).length
  const pending = (endpoint = ENDPOINT) => calls.filter(item => item.endpoint === endpoint && !item.taken).length
  return { call, take, count, pending, calls }
}

const textOf = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (node.children ?? []).map(textOf).join('')
}

const findAll = (node, match, out = []) => {
  if (node === null || typeof node !== 'object') return out
  if (match(node)) out.push(node)
  for (const child of node.children ?? []) findAll(child, match, out)
  return out
}

const button = (tree, label) => {
  const found = findAll(tree, node => node.type === 'button' && (node.props['aria-label'] === label || textOf(node) === label))
  if (found.length === 0) throw new Error(`no button ${label}`)
  return found[0]
}

const kit = { defineChart: factory => ({ factory }), ChartHost: function ChartHost() {} }

// A mounted panel keeps a polling timer, so every test takes it down again.
const mounted = []
afterEach(() => { for (const unmount of mounted.splice(0)) unmount() })

const panelOn = (host, { getKit = () => null, pollMs = 60_000, props = { visible: true } } = {}) => {
  const runtime = createRuntime()
  const Panel = createPanel(runtime.react, { call: host.call, getKit, now: () => NOW, pollMs })
  mounted.push(() => runtime.render(Panel, { visible: false }))
  return {
    runtime,
    tree: runtime.render(Panel, props),
    rerender: next => runtime.render(Panel, next),
  }
}

test('createApi posts to the host route and returns the value', async () => {
  const seen = []
  const call = createApi({ fetchImpl: async (url, init) => { seen.push([url, JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => ({ ok: true, value: { entries: [] } }) } } })
  assert.deepEqual(await call(ENDPOINT, { limit: 2000 }), { entries: [] })
  assert.equal(seen[0][0], ROUTE)
  assert.deepEqual(seen[0][1], { endpoint: 'mcp-calls', payload: { limit: 2000 } })
})

test('createApi turns a refusal, an HTTP error, a foreign body and a hang into errors', async () => {
  const refused = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: { code: 'bot/not-found', message: 'Unknown endpoint mcp-calls' } }) }) })
  await assert.rejects(refused(ENDPOINT, {}), error => error.code === 'bot/not-found' && error.message === 'Unknown endpoint mcp-calls')
  const http = createApi({ fetchImpl: async () => ({ ok: false, status: 503, json: async () => null }) })
  await assert.rejects(http(ENDPOINT, {}), error => error.code === 'HTTP_503')
  const foreign = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => 'nope' }) })
  await assert.rejects(foreign(ENDPOINT, {}), error => error.code === 'bad-response')
  const hanging = createApi({
    timeoutMs: 5,
    fetchImpl: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))) }),
  })
  await assert.rejects(hanging(ENDPOINT, {}), error => error.code === 'timeout')
})

test('apply mounts the panel styles and injects into the sidebar slot, and unloading takes both down', () => {
  const styles = []
  const stopped = []
  const ctx = {
    get: name => (name === 'react' ? { createElement: () => ({}) } : undefined),
    style: css => { styles.push(css); return () => stopped.push('style') },
    slots: {
      inject: () => () => stopped.push('slot'),
      register: () => () => {},
    },
  }
  const stop = apply(ctx)
  assert.equal(styles.length, 1)
  assert.match(styles[0], /\.mcl-root/)
  stop()
  assert.deepEqual(stopped, ['slot', 'style'])
})

test('the injected callback registers the tab with its label, icon and width', () => {
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) }
  const registered = []
  let callback
  let disposed = false
  const ctx = {
    get: name => (name === 'react' ? React : undefined),
    style: () => () => {},
    slots: {
      inject: (name, cb) => { callback = cb; return () => {} },
      register: (spec, component) => { registered.push({ spec, component }); return () => { disposed = true } },
    },
  }
  apply(ctx)
  callback()()
  assert.equal(disposed, true)
  const { spec, component } = registered[0]
  assert.equal(spec.name, SLOT)
  assert.equal(spec.key, KEY)
  assert.equal(spec.meta.label, 'MCP Lens')
  assert.equal(typeof spec.meta.icon, 'function')
  assert.deepEqual(spec.meta.width, { min: 320, initial: 420, max: 760 })
  assert.deepEqual(spec.inject('session-1'), { sessionId: 'session-1' })
  assert.equal(typeof component, 'function')
  assert.equal(createLensIcon(React)().type, 'svg')
})

test('apply does nothing without the host React', () => {
  let touched = false
  const result = apply({ get: () => undefined, style: () => { touched = true }, slots: { inject: () => { touched = true } } })
  assert.equal(result, undefined)
  assert.equal(touched, false)
})

test('the panel reads the log, then reads only what is new', async () => {
  const host = createHost()
  const { runtime, tree: first } = panelOn(host)
  const initial = host.take()
  assert.deepEqual(initial.payload, { limit: 2000 })
  assert.match(textOf(first), /MCP Call Lens/)

  initial.resolve(answer())
  let tree = await runtime.settle()
  assert.match(textOf(tree), /3 calls in 24 hours/)
  assert.match(textOf(tree), /host buffer 3\/2,000/)
  assert.match(textOf(tree), /1 · 33%/)
  assert.match(textOf(tree), /github \/ list_issues is slow/)
  assert.match(textOf(tree), /playwright \/ browser_navigate returned inline binary data/)
  assert.match(textOf(tree), /Calls \(3\)/)

  button(tree, 'Refresh').props.onClick()
  assert.deepEqual(host.take().payload, { since: NOW - 30_000, limit: 500 })
})

test('a server, failures only, the search and the window narrow what the panel shows', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer())
  let tree = await runtime.settle()

  button(tree, 'github').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /1 calls in 24 hours/)
  assert.match(textOf(tree), /Calls \(1\)/)
  assert.match(textOf(tree), /Show all/)

  button(tree, 'Show all').props.onClick()
  button(tree, 'Failures only').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /Calls \(1\)/)

  button(tree, 'Failures only').props.onClick()
  findAll(tree, node => node.type === 'input')[0].props.onChange({ target: { value: 'click' } })
  tree = await runtime.settle()
  assert.match(textOf(tree), /Calls \(1\)/)
  assert.match(textOf(tree), /playwright \/ browser_click/)

  findAll(tree, node => node.type === 'input')[0].props.onChange({ target: { value: '' } })
  button(tree, '5 min').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /3 calls in 5 min/)
})

test('a page with a hole in it is followed by a full read in the same round', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer())
  let tree = await runtime.settle()

  button(tree, 'Refresh').props.onClick()
  const page = host.take()
  assert.deepEqual(page.payload, { since: NOW - 30_000, limit: 500 })
  // The host has ids 4 and 5 the page does not carry: a slow call that started before the
  // cursor, and one the page was cut short of.
  page.resolve(answer([ENTRIES[0]], { recorded: 5, matched: 1, newestAt: NOW - 10_000 }))
  await runtime.settle()

  const full = host.take()
  assert.deepEqual(full.payload, { limit: 2000 })
  full.resolve(answer([...ENTRIES, { ...ENTRIES[1], id: 4, tool: 'browser_snapshot', startedAt: NOW - 120_000, durationMs: 12_000 }], { recorded: 5, matched: 4 }))
  tree = await runtime.settle()
  assert.match(textOf(tree), /4 calls in 24 hours/)
  assert.match(textOf(tree), /playwright \/ browser_snapshot is slow/)
})

test('a server filter stays visible and removable when the window no longer holds that server', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer([...ENTRIES, { id: 4, server: 'mail', tool: 'send', startedAt: NOW - 3 * 3_600_000, durationMs: 300, status: 'ok', argKeys: [], argBytes: 10, resultBytes: 20 }], { recorded: 4 }))
  let tree = await runtime.settle()

  button(tree, 'mail').props.onClick()
  button(tree, '1 hour').props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /Server: mail/)
  assert.match(textOf(tree), /0 calls in 1 hour/)
  assert.equal(findAll(tree, node => node.type === 'button' && textOf(node) === 'Show all').length, 1)

  button(tree, 'Show all').props.onClick()
  tree = await runtime.settle()
  assert.equal(findAll(tree, node => node.type === 'button' && textOf(node) === 'Show all').length, 0)
  assert.match(textOf(tree), /3 calls in 1 hour/)
})

test('a call opens to show its sizes, argument names and failure class, and never a value', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer())
  let tree = await runtime.settle()

  const call = findAll(tree, node => node.type === 'button' && textOf(node).includes('github / list_issues'))[0]
  call.props.onClick()
  tree = await runtime.settle()
  const text = textOf(tree)
  assert.match(text, /Sent 120 B · returned 300 B/)
  assert.match(text, /repo/)
  assert.match(text, /state/)
  assert.match(text, /Failure: HttpError · HTTP_403/)
  assert.match(text, /Bot b1 · session s1/)

  const nested = findAll(tree, node => node.type === 'button' && textOf(node).includes('browser_click'))[0]
  nested.props.onClick()
  tree = await runtime.settle()
  assert.match(textOf(tree), /No named arguments/)
  assert.match(textOf(tree), /inside run_code/)
})

test('a host without the endpoint says so instead of showing an empty panel', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().reject(Object.assign(new Error('Unknown endpoint mcp-calls'), { code: 'bot/not-found' }))
  const tree = await runtime.settle()
  assert.match(textOf(tree), /This DS Bot has no MCP call log yet/)
  assert.equal(findAll(tree, node => node.type === 'button' && textOf(node) === 'Failures only').length, 0)
})

test('a failed read keeps the entries the panel already has', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer())
  let tree = await runtime.settle()
  button(tree, 'Refresh').props.onClick()
  host.take().reject(new Error('The host is restarting'))
  tree = await runtime.settle()
  assert.match(textOf(tree), /Could not read the call log: The host is restarting/)
  assert.match(textOf(tree), /Calls \(3\)/)
})

test('a slow read that answers after a newer one never overwrites it', async () => {
  const host = createHost()
  const { runtime, tree: first } = panelOn(host)
  await runtime.settle()
  const slow = host.take()
  button(first, 'Refresh').props.onClick()
  const fresh = host.take()

  fresh.resolve(answer([ENTRIES[0]], { recorded: 3 }))
  let tree = await runtime.settle()
  assert.match(textOf(tree), /1 calls in 24 hours/)

  slow.resolve(answer(ENTRIES))
  tree = await runtime.settle()
  assert.match(textOf(tree), /1 calls in 24 hours/)
  assert.match(textOf(tree), /Calls \(1\)/)
})

test('a hidden panel reads nothing, and Auto off stops the polling', async () => {
  const host = createHost()
  const { runtime, rerender } = panelOn(host, { pollMs: 5, props: { visible: false } })
  await runtime.settle()
  assert.equal(host.count(), 0)

  rerender({ visible: true })
  await runtime.settle()
  assert.equal(host.pending(), 1)
  host.take().resolve(answer())
  await runtime.settle()
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.ok(host.count() >= 2, 'the panel polls while it is visible')

  let tree = await runtime.settle()
  button(tree, 'Auto').props.onClick()
  tree = await runtime.settle()
  const settled = host.count()
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(host.count(), settled)
  for (const call of host.calls) if (!call.taken) call.resolve(answer())
})

test('the chart kit draws the charts when it is there, and plain bars when it is not', async () => {
  const without = createHost()
  const plain = panelOn(without)
  await plain.runtime.settle()
  without.take().resolve(answer())
  let tree = await plain.runtime.settle()
  assert.equal(findAll(tree, node => node.type === kit.ChartHost).length, 0)
  assert.equal(findAll(tree, node => node.props?.className === 'mcl-bar-fill').length, 2)

  const withKit = createHost()
  let installed = false
  const drawn = panelOn(withKit, { getKit: () => (installed ? kit : null) })
  await drawn.runtime.settle()
  withKit.take().resolve(answer())
  tree = await drawn.runtime.settle()
  assert.equal(findAll(tree, node => node.type === kit.ChartHost).length, 0)

  // The other plugin loads later: the next read picks its kit up.
  installed = true
  button(tree, 'Refresh').props.onClick()
  withKit.take().resolve(answer())
  tree = await drawn.runtime.settle()
  const charts = findAll(tree, node => node.type === kit.ChartHost)
  assert.equal(charts.length, 2)
  assert.deepEqual(charts[0].props.rows.map(row => row.name), ['playwright', 'github'])
  assert.equal(charts[0].props.rows[0].metric, 'calls')
  assert.equal(charts[1].props.rows.length, 2)

  button(tree, 'p95 latency').props.onClick()
  tree = await drawn.runtime.settle()
  assert.equal(findAll(tree, node => node.type === kit.ChartHost)[0].props.label, 'p95 latency')
})

test('an empty log says so', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take().resolve(answer([], { recorded: 0 }))
  const tree = await runtime.settle()
  assert.match(textOf(tree), /0 calls in 24 hours/)
  assert.match(textOf(tree), /No MCP calls yet/)
})
