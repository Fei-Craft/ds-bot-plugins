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

test('registers the native plugin when dsBotPlugins is present and mounts through ext:adeck', async () => {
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
  const handle = await desc.mount(host)
  assert.equal(runners.length, 1)
  assert.equal(runners[0].started, 1)
  assert.equal(runners[0].options.version, '1.160.0')
  assert.equal(runners[0].options.cacheDir, '/tmp/adeck-index-test')
  assert.equal(runners[0].policies[0].allow({ id: 's1' }), true)
  assert.equal(disposed.length, 1)
  await handle.dispose()
  assert.equal(runners[0].stopped, 1)
})

test('mount uses fail-closed DS Bot policy (denies groups, non-Bot sessions, and lookup errors)', async () => {
  const warnings = []
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  ctx.logger.warn = (msg) => warnings.push(msg)
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  const groupHost = {
    resolveSessionContext: (id) => {
      if (id === 'boom') throw new Error('lookup exploded')
      if (id === 'non-bot') return { sessionId: id, botId: null, roomId: null }
      return { sessionId: id, botId: 'bot-1', roomId: 'room-1' }
    },
    rt: { state: { plugins: { offFor: {} } } },
  }
  await descriptors[0].mount(groupHost)
  assert.equal(runners[0].policies[0].allow({ id: 'g1' }), false)
  assert.equal(runners[0].policies[0].allow({ id: 'non-bot' }), false)
  assert.equal(runners[0].policies[0].allow({ id: 'boom' }), false)
  assert.ok(warnings.some(w => w.includes('lookup exploded')), warnings.join('\n'))

  // A second mount reuses the runner and swaps its policy.
  const plainHost = fakeHost()
  await descriptors[0].mount(plainHost)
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

test('plain DSH fallback starts on appReady without dsBotPlugins and uses the allow-all policy', async () => {
  const ready = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  assert.equal(runners.length, 0)
  ready[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(runners.length, 1)
  assert.equal(runners[0].started, 1)
  assert.equal(runners[0].policies[0].allow({ id: 'any', session: { header: { id: 'group' } } }), true)
  ctx.disposeAll()
  assert.equal(runners[0].stopped, 1)
})

test('plain fallback does not start once dsBotPlugins registered, and unmount stops the runner', async () => {
  const ready = []
  const descriptors = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-test' }, { createRunner })
  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  ready[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(runners.length, 0)
  await descriptors[0].mount(fakeHost())
  assert.equal(runners.length, 1)
})

test('config defaults are applied and explicit values are kept', async () => {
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
  await descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.version, '1.2.3')
  assert.equal(runners[0].options.checkIntervalHours, 6)
  assert.equal(runners[0].options.cacheDir, '/tmp/adeck-index-config')
})

test('apply(ctx, null) falls back to default config without throwing', async () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, null, { createRunner })
  await descriptors[0].mount(fakeHost())
  assert.equal(runners.length, 1)
  assert.equal(runners[0].options.version, 'latest')
  assert.equal(runners[0].options.checkIntervalHours, 24)
})

test('a pinned version with a leading v is normalized', async () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { version: 'v1.160.0', cacheDir: '/tmp/adeck-index-v' }, { createRunner })
  await descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.version, '1.160.0')
})

test('dsBotPlugins arriving after plain mode stops the allow-all runner and mount restarts with the DS Bot policy', async () => {
  const ready = []
  const descriptors = []
  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-late' }, { createRunner })
  ready[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(runners.length, 1)
  assert.equal(runners[0].policies[0].allow({ id: 'g1' }), true)

  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  assert.equal(runners[0].stopped, 1, 'the plain allow-all runner must stop when dsBotPlugins appears')
  assert.equal(descriptors.length, 1)

  await descriptors[0].mount(fakeHost())
  assert.equal(runners.length, 2)
  assert.equal(runners[1].started, 1)
  assert.equal(runners[1].policies[0].allow({ id: 's1' }), true)
  // The DS Bot policy from the mount denies group sessions by default.
  const groupHost = {
    resolveSessionContext: () => ({ sessionId: 'g1', botId: 'bot-1', roomId: 'room-1' }),
    rt: { state: { plugins: { offFor: {} } } },
  }
  await descriptors[0].mount(groupHost)
  assert.equal(runners[1].policies.at(-1).allow({ id: 'g1' }), false)
})

test('mount awaits async stopRunner disposal during plain->native transition and rapid remount (no overlapping fibers)', async () => {
  const ready = []
  const descriptors = []
  const events = []
  let activeFibers = 0
  let maxConcurrentFibers = 0
  const releaseDisposes = []

  const ctx = fakeCtx({ appReady: { onReady: (fn) => { ready.push(fn); return () => {} } } })
  let runnerSeq = 0
  const createRunner = (options) => {
    const id = ++runnerSeq
    let liveFiber = null
    return {
      options,
      async start() {
        events.push(`start:${id}`)
        liveFiber = options.activate({ apply: () => {} }, options.policy)
      },
      stop() {
        events.push(`stop-begin:${id}`)
        const prev = liveFiber
        liveFiber = null
        return prev ? prev.dispose() : Promise.resolve()
      },
      setPolicy() {},
    }
  }
  const activate = () => {
    activeFibers += 1
    maxConcurrentFibers = Math.max(maxConcurrentFibers, activeFibers)
    const num = runnerSeq
    events.push(`activate:${num}`)
    return {
      dispose: () => new Promise((resolve) => {
        events.push(`dispose-wait:${num}`)
        releaseDisposes.push(() => {
          activeFibers -= 1
          events.push(`dispose-done:${num}`)
          resolve()
        })
      }),
    }
  }

  apply(ctx, { cacheDir: '/tmp/adeck-index-serial' }, { createRunner, activate })
  ready[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(activeFibers, 1)

  // Transition plain -> native: plain fiber begins slow async dispose.
  ctx.provide('dsBotPlugins', { registerPlugin(desc) { descriptors.push(desc); return () => {} } })
  ctx.emit('internal/service', 'dsBotPlugins')
  assert.equal(releaseDisposes.length, 1)

  // Native mount starts while plain fiber is still disposing.
  const mount1Promise = descriptors[0].mount(fakeHost())
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(runnerSeq, 1, 'new native runner must NOT start while plain fiber is still disposing')
  assert.equal(activeFibers, 1)

  // Finish plain fiber disposal -> now native runner activates.
  releaseDisposes.shift()()
  const handle1 = await mount1Promise
  assert.equal(runnerSeq, 2)
  assert.equal(activeFibers, 1)
  assert.equal(maxConcurrentFibers, 1, 'fibers must never overlap during plain->native transition')

  // Rapid remount: dispose mount 1 (slow async dispose) and immediately mount 2.
  const dispose1Promise = handle1.dispose()
  assert.equal(releaseDisposes.length, 1)
  const mount2Promise = descriptors[0].mount(fakeHost())
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(runnerSeq, 2, 'remount must NOT start while prior native fiber is still disposing')

  releaseDisposes.shift()()
  await dispose1Promise
  const handle2 = await mount2Promise
  assert.equal(runnerSeq, 3)
  assert.equal(activeFibers, 1)
  assert.equal(maxConcurrentFibers, 1, 'fibers must never overlap during rapid remount')

  // Cancelled mount while awaiting pendingStop must never activate.
  const dispose2Promise = handle2.dispose()
  assert.equal(releaseDisposes.length, 1)
  const host3Disposers = []
  const mount3Promise = descriptors[0].mount({ ...fakeHost(), onDispose: fn => host3Disposers.push(fn) })
  host3Disposers[0]()
  releaseDisposes.shift()()
  await dispose2Promise
  await mount3Promise
  assert.equal(runnerSeq, 3, 'a mount cancelled while awaiting pendingStop must not start a runner')
  assert.equal(activeFibers, 0)
  assert.equal(maxConcurrentFibers, 1)
})

test('mount dispose is guarded by mount token so an older mount cannot stop a newer mount runner', async () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { cacheDir: '/tmp/adeck-index-token' }, { createRunner })

  const host1Disposers = []
  const host1 = { ...fakeHost(), onDispose: fn => host1Disposers.push(fn) }
  const handle1 = await descriptors[0].mount(host1)
  assert.equal(runners.length, 1)

  const host2Disposers = []
  const host2 = { ...fakeHost(), onDispose: fn => host2Disposers.push(fn) }
  const handle2 = await descriptors[0].mount(host2)
  assert.equal(runners.length, 1)

  // Stale dispose from mount 1 (either handle.dispose or host1.onDispose) must be ignored.
  await handle1.dispose()
  host1Disposers[0]()
  assert.equal(runners[0].stopped, 0, 'older mount dispose must not stop newer mount runner')

  // Current mount 2 dispose stops the runner.
  await handle2.dispose()
  assert.equal(runners[0].stopped, 1)

  // A third mount starts a fresh runner; re-invoking mount 2's host onDispose must not stop it.
  const host3 = fakeHost()
  await descriptors[0].mount(host3)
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
    const h1 = await descriptors[0].mount(fakeHost())
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(unhandled.length, 0)
    assert.ok(warnings.some(w => w.includes('cache boom')), warnings.join('\n'))

    await h1.dispose()
    mode = 'throw'
    await descriptors[0].mount(fakeHost())
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(unhandled.length, 0)
    assert.ok(warnings.some(w => w.includes('sync boom')), warnings.join('\n'))
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('checkIntervalHours above 32-bit timer max is clamped in config normalization', async () => {
  const descriptors = []
  const ctx = fakeCtx({
    service: { dsBotPlugins: { registerPlugin(desc) { descriptors.push(desc); return () => {} } } },
  })
  const { runners, createRunner } = fakeRunnerFactory()
  apply(ctx, { checkIntervalHours: 720, cacheDir: '/tmp/adeck-index-clamp' }, { createRunner })
  await descriptors[0].mount(fakeHost())
  assert.equal(runners[0].options.checkIntervalHours, MAX_CHECK_INTERVAL_HOURS)
})

test('plain DSH fallback hooks appReady when appReady is provided after apply (at most once)', async () => {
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
  await new Promise(resolve => setImmediate(resolve))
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
