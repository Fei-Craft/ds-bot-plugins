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
  const ctx = {
    get: name => (name === 'react' ? React : undefined),
    style: css => { styles.push(css); return () => {} },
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
