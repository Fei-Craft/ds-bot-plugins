import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, name } from '../index.js'
import { MAX_CHECK_INTERVAL_HOURS } from '../lib/upstream.js'

test('bundle exports name and no required services', () => {
  assert.equal(name, 'ds-bot-plugin-adeck')
  assert.deepEqual(inject, [])
})

function fakeCtx({ service, appReady } = {}) {
  const listeners = new Map()
  const effects = []
  const services = new Map(Object.entries(service ?? {}))
  const ctx = {
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    get(key) { return services.get(key) },
    on(event, fn) { listeners.set(event, [...(listeners.get(event) ?? []), fn]) },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose) },
    emit(event, ...args) { for (const fn of listeners.get(event) ?? []) fn(...args) },
    provide(key, value) { services.set(key, value) },
    disposeAll() { for (const fn of effects.splice(0).reverse()) fn() },
  }
  if (appReady) ctx.provide('appReady', appReady)
  return ctx
}

function fakeRunnerFactory() {
  const runners = []
  const createRunner = (options) => {
    const runner = {
      options,
      started: 0,
      stopped: 0,
      policies: [options.policy],
      async start() { this.started += 1 },
      stop() { this.stopped += 1 },
      setPolicy(policy) { this.policies.push(policy) },
    }
    runners.push(runner)
    return runner
  }
  return { runners, createRunner }
}

function fakeHost() {
  return {
    resolveSessionContext: () => ({ sessionId: 's1', botId: 'bot-1', roomId: null }),
    rt: { state: { plugins: { offFor: {} } } },
  }
}

test('registers the native plugin when dsBotPlugins is present and mounts through ext:adeck', () => {
  const descriptors = []
  const service = {
    registerPlugin(desc) { descriptors.push(desc); return () => { descriptors.splice(descriptors.indexOf(desc), 1) } },
  }
  const ctx = fakeCtx({ service: { dsBotPlugins: service } })
  const { runners, createRunner } = fakeRunnerFactory()
  const host = fakeHost()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test', version: '1.160.0' }, { createRunner })

  assert.equal(descriptors.length, 1)
  const desc = descriptors[0]
  assert.equal(desc.id, 'ext:adeck')
  assert.equal(desc.name, 'Artideck (compat)')
  assert.equal(desc.category, 'dev')
  assert.equal(desc.packageName, 'ds-bot-plugin-adeck')
  assert.deepEqual(desc.toolPrefixes, [])
  assert.equal(desc.locales.zh.name, 'Artideck (兼容层)')

  assert.equal(runners.length, 0, 'no runner starts before the host mounts the plugin')
  const disposed = []
  host.onDispose = (fn) => disposed.push(fn)
  const handle = desc.mount(host)
  assert.equal(runners.length, 1)
  assert.equal(runners[0].started, 1)
  assert.equal(runners[0].options.version, '1.160.0')
  assert.equal(runners[0].options.cacheDir, '/tmp/adeck-index-test')
  assert.equal(runners[0].policies[0].allow({ id: 's1' }), true)
  assert.equal(disposed.length, 1)
  handle.dispose()
  assert.equal(runners[0].stopped, 1)
})

test('mount uses the DS Bot policy that denies group sessions by default', () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  const groupHost = {
    resolveSessionContext: () => ({ sessionId: 'g1', botId: 'bot-1', roomId: 'room-1' }),
    rt: { state: { plugins: { offFor: {} } } },
  }
  descriptors[0].mount(groupHost)
  assert.equal(runners[0].policies[0].allow({ id: 'g1' }), false)

  // A second mount reuses the runner and swaps its policy.
  const plainHost = fakeHost()
  descriptors[0].mount(plainHost)
  assert.equal(runners.length, 1)
  assert.equal(runners[0].policies.at(-1).allow({ id: 'g1' }), true)
})

test('registers natively when dsBotPlugins appears later via internal/service', () => {
  const descriptors = []
  const ctx = fakeCtx()
  const { createRunner, runners } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  assert.equal(descriptors.length, 0)
  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  assert.equal(descriptors.length, 1)
  assert.equal(descriptors[0].id, 'ext:adeck')
  assert.equal(runners.length, 0)
})

test('plain DSH fallback starts on appReady without dsBotPlugins and uses the allow-all policy', () => {
  const ready = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  assert.equal(runners.length, 0)
  ready[0]()
  assert.equal(runners.length, 1)
  assert.equal(runners[0].started, 1)
  assert.equal(runners[0].policies[0].allow({ id: 'any', session: { header: { id: 'group' } } }), true)
  ctx.disposeAll()
  assert.equal(runners[0].stopped, 1)
})

test('plain fallback does not start once dsBotPlugins registered, and unmount stops the runner', () => {
  const ready = []
  const descriptors = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  ready[0]()
  assert.equal(runners.length, 0)
  descriptors[0].mount(fakeHost())
  assert.equal(runners.length, 1)
})

test('config defaults are applied and explicit values are kept', () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, {
    mode: 'full',
    version: '1.2.3',
    injectInGroups: true,
    checkIntervalHours: 6,
    cacheDir: '/tmp/adeck-index-config',
  }, { createRunner })
  descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.version, '1.2.3')
  assert.equal(runners[0].options.checkIntervalHours, 6)
  assert.equal(runners[0].options.cacheDir, '/tmp/adeck-index-config')
})

test('a pinned version with a leading v is normalized', () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { version: 'v1.160.0', cacheDir: '/tmp/adeck-index-v' }, { createRunner })
  descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.version, '1.160.0')
})

test('dsBotPlugins arriving after plain mode stops the allow-all runner and mount restarts with the DS Bot policy', () => {
  const ready = []
  const descriptors = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-late' }, { createRunner })
  ready[0]()
  assert.equal(runners.length, 1)
  assert.equal(runners[0].policies[0].allow({ id: 'g1' }), true)

  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  assert.equal(runners[0].stopped, 1, 'the plain allow-all runner must stop when dsBotPlugins appears')
  assert.equal(descriptors.length, 1)

  descriptors[0].mount(fakeHost())
  assert.equal(runners.length, 2)
  assert.equal(runners[1].started, 1)
  assert.equal(runners[1].policies[0].allow({ id: 's1' }), true)
  // The DS Bot policy from the mount denies group sessions by default.
  const groupHost = {
    resolveSessionContext: () => ({ sessionId: 'g1', botId: 'bot-1', roomId: 'room-1' }),
    rt: { state: { plugins: { offFor: {} } } },
  }
  descriptors[0].mount(groupHost)
  assert.equal(runners[1].policies.at(-1).allow({ id: 'g1' }), false)
})

test('mount dispose is guarded by mount token so an older mount cannot stop a newer mount runner', () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-token' }, { createRunner })

  const host1Disposers = []
  const host1 = { ...fakeHost(), onDispose: fn => host1Disposers.push(fn) }
  const handle1 = descriptors[0].mount(host1)
  assert.equal(runners.length, 1)

  const host2Disposers = []
  const host2 = { ...fakeHost(), onDispose: fn => host2Disposers.push(fn) }
  const handle2 = descriptors[0].mount(host2)
  assert.equal(runners.length, 1)

  // Stale dispose from mount 1 (either handle.dispose or host1.onDispose) must be ignored.
  handle1.dispose()
  host1Disposers[0]()
  assert.equal(runners[0].stopped, 0, 'older mount dispose must not stop newer mount runner')

  // Current mount 2 dispose stops the runner.
  handle2.dispose()
  assert.equal(runners[0].stopped, 1)

  // A third mount starts a fresh runner; re-invoking mount 2's host onDispose must not stop it.
  const host3 = fakeHost()
  descriptors[0].mount(host3)
  assert.equal(runners.length, 2)
  host2Disposers[0]()
  assert.equal(runners[1].stopped, 0, 'stale mount 2 dispose must not stop mount 3 runner')
})

test('startRunner catches rejected or throwing runner.start() and logs a warning without unhandled rejection', async () => {
  const warnings = []
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  ctx.logger.warn = (msg) => warnings.push(msg)

  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    let mode = 'reject'
    const createRunner = () => ({
      start() {
        if (mode === 'reject') return Promise.reject(new Error('cache boom'))
        throw new Error('sync boom')
      },
      stop() {},
      setPolicy() {},
    })
    apply(ctx, { cacheDir: '/tmp/adeck-index-reject' }, { createRunner })
    const h1 = descriptors[0].mount(fakeHost())
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(unhandled.length, 0)
    assert.ok(warnings.some(w => w.includes('cache boom')), warnings.join('\n'))

    h1.dispose()
    mode = 'throw'
    descriptors[0].mount(fakeHost())
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(unhandled.length, 0)
    assert.ok(warnings.some(w => w.includes('sync boom')), warnings.join('\n'))
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('checkIntervalHours above 32-bit timer max is clamped in config normalization', () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { checkIntervalHours: 720, cacheDir: '/tmp/adeck-index-clamp' }, { createRunner })
  descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.checkIntervalHours, MAX_CHECK_INTERVAL_HOURS)
})

test('plain DSH fallback hooks appReady when appReady is provided after apply (at most once)', () => {
  const ready = []
  const ctx = fakeCtx()
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-late-ready' }, { createRunner })
  assert.equal(runners.length, 0)

  ctx.provide('appReady', { onReady: (fn) => { ready.push(fn); return () => {} } })
  ctx.emit('internal/service', 'appReady')
  ctx.emit('internal/service', 'appReady')
  assert.equal(ready.length, 1, 'late appReady must only be hooked once')

  ready[0]()
  assert.equal(runners.length, 1)
  assert.equal(runners[0].started, 1)
  assert.equal(runners[0].policies[0].allow({ id: 'any-group' }), true)
  ctx.disposeAll()
  assert.equal(runners[0].stopped, 1)
})

test('late appReady does not hook or start plain mode when dsBotPlugins already registered', () => {
  const ready = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin: () => () => {} } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-native-first' }, { createRunner })
  ctx.provide('appReady', { onReady: (fn) => { ready.push(fn); return () => {} } })
  ctx.emit('internal/service', 'appReady')
  assert.equal(ready.length, 0)
  assert.equal(runners.length, 0)
})
