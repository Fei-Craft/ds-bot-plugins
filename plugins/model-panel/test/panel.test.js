import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createApi, ROUTE } from '../ui/api.js'
import { apply, KEY, SLOT } from '../ui/index.js'
import { createModelPanel, createModelsIcon } from '../ui/view.js'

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

const answer = value => ({ ok: true, value })

test('createApi posts to the host route and returns the value', async () => {
  const seen = []
  const call = createApi({ fetchImpl: async (url, init) => { seen.push([url, JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => answer({ available: true }) } } })
  assert.deepEqual(await call('providers', {}), { available: true })
  assert.equal(seen[0][0], ROUTE)
  assert.deepEqual(seen[0][1], { endpoint: 'providers', payload: {} })
})

test('createApi turns a refusal, an HTTP error and a foreign body into errors', async () => {
  const refused = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: { code: 'bot/stale', message: 'changed' } }) }) })
  await assert.rejects(refused('provider-save', {}), error => error.code === 'bot/stale' && error.message === 'changed')
  const http = createApi({ fetchImpl: async () => ({ ok: false, status: 503, json: async () => null }) })
  await assert.rejects(http('usage', {}), error => error.code === 'HTTP_503')
  const foreign = createApi({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => 'nope' }) })
  await assert.rejects(foreign('usage', {}), error => error.code === 'bad-response')
})

test('createApi gives up on a request that never answers', async () => {
  const call = createApi({
    timeoutMs: 5,
    fetchImpl: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))) }),
  })
  await assert.rejects(call('usage', {}), error => error.code === 'timeout')
})

test('apply mounts the panel styles and injects into the sidebar slot', () => {
  const React = fakeReact()
  const styles = []
  const injected = []
  let stopped = false
  let styleStopped = false
  const ctx = {
    get: name => (name === 'react' ? React : undefined),
    style: css => { styles.push(css); return () => { styleStopped = true } },
    slots: {
      inject: (name) => { injected.push(name); return () => { stopped = true } },
      register: () => () => {},
    },
  }
  const stop = apply(ctx)
  assert.deepEqual(injected, [SLOT])
  assert.equal(styles.length, 1)
  assert.match(styles[0], /\.dmp-root/)
  assert.equal(typeof stop, 'function')
  stop()
  assert.equal(stopped, true)
  assert.equal(styleStopped, true, 'cleanup must also remove injected panel styles')
})

test('the injected callback registers the tab with its label, icon and width', () => {
  const React = fakeReact()
  const registered = []
  let callback
  const ctx = {
    get: () => React,
    style: () => () => {},
    slots: {
      inject: (name, cb) => { callback = cb; return () => {} },
      register: (spec, component) => { registered.push({ spec, component }); return () => { disposed = true } },
    },
  }
  let disposed = false
  apply(ctx)
  const cleanup = callback()
  assert.equal(typeof cleanup, 'function')
  cleanup()
  assert.equal(disposed, true)
  const { spec, component } = registered[0]
  assert.equal(spec.name, SLOT)
  assert.equal(spec.key, KEY)
  assert.equal(spec.meta.label, 'Models')
  assert.equal(typeof spec.meta.icon, 'function')
  assert.deepEqual(spec.meta.width, { min: 320, initial: 400, max: 560 })
  assert.deepEqual(spec.inject('session-1'), { sessionId: 'session-1' })
  assert.equal(typeof component, 'function')
})

test('apply does nothing without the host React', () => {
  let touched = false
  const result = apply({ get: () => undefined, style: () => { touched = true }, slots: { inject: () => { touched = true } } })
  assert.equal(result, undefined)
  assert.equal(touched, false)
})

test('the panel and its icon build from the host hooks', () => {
  const React = fakeReact()
  assert.equal(typeof createModelPanel(React, { call: async () => ({}), timeZone: 'UTC' }), 'function')
  const icon = createModelsIcon(React)()
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props['aria-hidden'], true)
})

// A minimal hooks runtime: enough to run the panel, re-render it when its state
// changes, and hand the test the rendered tree.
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
  const take = (endpoint, match = () => true) => {
    const entry = calls.find(item => item.endpoint === endpoint && !item.taken && match(item))
    if (entry === undefined) throw new Error(`no pending ${endpoint} call`)
    entry.taken = true
    return entry
  }
  const count = (endpoint, match = () => true) => calls.filter(item => item.endpoint === endpoint && match(item)).length
  return { call, take, count }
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

const providersView = (...ids) => ({ available: true, providers: ids.map(id => ({ id, name: id, key: { configured: true, writable: true } })), addable: [] })
const detailOf = (id, models, over = {}) => ({
  id,
  name: id,
  revision: 1,
  writable: true,
  fields: ['baseURL', 'models', 'modelOverrides', 'retryPolicy'],
  models: { user: null, overrides: null, inherited: [], installed: [], served: [], maxModels: 50, ...models },
  ...over,
})
const noState = { defaultModel: null, bots: [] }
const noUsage = { owners: [], models: [], kinds: [], rows: [], now: '2026-01-01 00', scanning: false }

// Answers the load that is waiting on `providers`, then its reads.
const answerLoad = async (runtime, host, { providers, details, state = noState, usage = noUsage }) => {
  await runtime.settle()
  host.take('providers').resolve(providers)
  await runtime.settle()
  for (const [id, detail] of Object.entries(details)) host.take('provider-detail', entry => entry.payload.provider === id).resolve(detail)
  await runtime.settle()
  host.take('state').resolve(state)
  host.take('usage').resolve(usage)
  return runtime.settle()
}

const panelOn = (host) => {
  const runtime = createRuntime()
  const Panel = createModelPanel(runtime.react, { call: host.call, timeZone: 'UTC', now: () => 1_767_225_600_000 })
  return {
    runtime,
    tree: runtime.render(Panel, { visible: true }),
    // The tab going away and coming back, which loads again.
    hide: () => runtime.render(Panel, { visible: false }),
    show: () => runtime.render(Panel, { visible: true }),
  }
}

test('a slow load that answers after a newer one never overwrites it', async () => {
  const host = createHost()
  const { runtime, hide, show } = panelOn(host)
  const slow = host.take('providers')

  hide()
  show()
  let tree = await answerLoad(runtime, host, {
    providers: providersView('new-a', 'new-b'),
    details: {
      'new-a': detailOf('new-a', { user: [{ id: 'm/one' }, { id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }, { id: 'm/three' }] }, { revision: 2 }),
      'new-b': detailOf('new-b', { user: [{ id: 'x/one' }], installed: [{ id: 'x/one' }] }, { revision: 3 }),
    },
  })
  assert.match(textOf(tree), /2 routes · 4 models/)

  slow.resolve(providersView('old'))
  tree = await runtime.settle()
  assert.equal(host.count('provider-detail', entry => entry.payload.provider === 'old'), 0, 'the superseded load reads nothing more')
  assert.match(textOf(tree), /2 routes · 4 models/)

  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  assert.equal(host.take('provider-save').payload.revision, 2, 'the toggle carries the revision the newest load read')
})

test('a write started while a load is in flight drops that load', async () => {
  const host = createHost()
  const { runtime, tree: first } = panelOn(host)
  let tree = await answerLoad(runtime, host, {
    providers: providersView('r'),
    details: { r: detailOf('r', { user: [{ id: 'm/one' }, { id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }, { id: 'm/three' }] }, { revision: 5 }) },
  })
  assert.match(textOf(tree), /1 route · 3 models/)

  button(tree, 'Refresh').props.onClick()
  const stale = host.take('providers')
  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  const write = host.take('provider-save')
  assert.equal(write.payload.revision, 5)
  assert.equal(button(tree, 'Refresh').props.disabled, true, 'a refresh waits for the write')

  stale.resolve(providersView('r'))
  tree = await runtime.settle()
  assert.equal(host.count('provider-detail'), 1, 'the load the write superseded reads nothing more')

  const saved = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }, { id: 'm/three' }] }, { revision: 6 })
  write.resolve(saved)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: saved } })
  assert.match(textOf(tree), /3 models · 1 on/)
  assert.match(textOf(tree), /Saved r: 1 model kept\./)
})

test('undo on a route stored as an empty list restores the inherited list', async () => {
  const host = createHost()
  const { runtime, tree: first } = panelOn(host)
  let tree = await answerLoad(runtime, host, {
    providers: providersView('r'),
    details: { r: detailOf('r', { user: [], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 4 }) },
  })
  assert.match(textOf(tree), /2 models · 2 on/)

  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  const write = host.take('provider-save')
  assert.deepEqual(write.payload.patch.models, [{ id: 'm/two' }])
  const saved = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 5 })
  write.resolve(saved)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: saved } })
  assert.match(textOf(tree), /2 models · 1 on/)

  button(tree, 'Undo last change').props.onClick()
  tree = await runtime.settle()
  host.take('provider-detail', entry => entry.payload.provider === 'r').resolve(saved)
  tree = await runtime.settle()
  const undone = host.take('provider-save')
  assert.equal(undone.payload.patch.models, null)
  assert.equal(undone.payload.revision, 5)
})

test('undo refuses to overwrite a route that gained per-model overrides in Settings', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  let tree = await answerLoad(runtime, host, {
    providers: providersView('r'),
    details: { r: detailOf('r', { user: [{ id: 'm/one' }, { id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 1 }) },
  })

  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  const write = host.take('provider-save')
  const saved = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 2 })
  write.resolve(saved)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: saved } })

  // User adds modelOverrides in Settings without changing the models list itself.
  const withOverrides = detailOf('r', {
    user: [{ id: 'm/two' }],
    overrides: { 'm/two': { maxTokens: 4096 } },
    installed: [{ id: 'm/one' }, { id: 'm/two' }],
  }, { revision: 3 })

  button(tree, 'Undo last change').props.onClick()
  tree = await runtime.settle()
  host.take('provider-detail', entry => entry.payload.provider === 'r').resolve(withOverrides)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: withOverrides } })

  assert.equal(host.count('provider-save'), 1, 'undo must not send a second provider-save when overrides exist')
  assert.match(textOf(tree), /per-model overrides; edit it in Settings\./)
  assert.throws(() => button(tree, 'Undo last change'), /no button/, 'undo must be cleared after refusal')
})

test('undo refuses to overwrite a route that became read-only or declared', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  let tree = await answerLoad(runtime, host, {
    providers: providersView('r'),
    details: { r: detailOf('r', { user: [{ id: 'm/one' }, { id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 1 }) },
  })

  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  const saved = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 2 })
  host.take('provider-save').resolve(saved)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: saved } })

  // Route becomes non-editable (declared) even with same revision and same models list.
  const declared = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 2, declared: true })
  button(tree, 'Undo last change').props.onClick()
  tree = await runtime.settle()
  host.take('provider-detail', entry => entry.payload.provider === 'r').resolve(declared)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: declared } })

  assert.equal(host.count('provider-save'), 1, 'undo must not write to a non-editable route')
  assert.match(textOf(tree), /hand-declared route keeps only the models it lists/)
  assert.throws(() => button(tree, 'Undo last change'), /no button/)
})

test('undo refuses to overwrite when route revision advanced since the last save', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  let tree = await answerLoad(runtime, host, {
    providers: providersView('r'),
    details: { r: detailOf('r', { user: [{ id: 'm/one' }, { id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 1 }) },
  })

  button(tree, 'Disable m/one').props.onClick()
  tree = await runtime.settle()
  const saved = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 2 })
  host.take('provider-save').resolve(saved)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: saved } })

  // Route stayed editable with identical models, but revision advanced (e.g. another field edited in Settings).
  const bumped = detailOf('r', { user: [{ id: 'm/two' }], installed: [{ id: 'm/one' }, { id: 'm/two' }] }, { revision: 3 })
  button(tree, 'Undo last change').props.onClick()
  tree = await runtime.settle()
  host.take('provider-detail', entry => entry.payload.provider === 'r').resolve(bumped)
  tree = await answerLoad(runtime, host, { providers: providersView('r'), details: { r: bumped } })

  assert.equal(host.count('provider-save'), 1, 'undo must abort when revision changed')
  assert.match(textOf(tree), /r changed since the last change; nothing was undone\./)
  assert.throws(() => button(tree, 'Undo last change'), /no button/)
})

test('unavailable providers short-circuit the panel without rendering toolbar or duplicate empty state', async () => {
  const host = createHost()
  const { runtime } = panelOn(host)
  await runtime.settle()
  host.take('providers').resolve({ available: false })
  const tree = await runtime.settle()

  assert.match(textOf(tree), /This host cannot set up model providers\./)
  assert.doesNotMatch(textOf(tree), /No model routes are set up\./)
  assert.doesNotMatch(textOf(tree), /0 of 0 shown/)
  assert.equal(findAll(tree, node => node.type === 'input').length, 0, 'no search toolbar when unavailable')
  assert.equal(findAll(tree, node => node.props?.role === 'tab').length, 0, 'no tabs when unavailable')
  assert.ok(button(tree, 'Refresh'), 'Refresh stays available to retry')
})
