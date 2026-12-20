import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activate,
  createAllowAllPolicy,
  createDsBotPolicy,
  gateCtx,
} from '../lib/gate.js'

function bootstrapMessage(text = 'route bootstrap') {
  return { role: 'user', content: [{ type: 'text', text }], source: { kind: 'plugin:adeck', form: 'snapshot', summary: 'x' } }
}

function plainMessage(text) {
  return { role: 'user', content: [{ type: 'text', text }], source: { kind: 'plugin:other', form: 'snapshot' } }
}

/** A fake cordis-like context; `plugin()` starts a nested one, like cordis does. */
function fakeCtx() {
  const handlers = new Map()
  const injects = []
  const effects = []
  const plugins = []
  const ctx = {
    on(event, handler, options) {
      handlers.set(event, { handler, options })
      return () => handlers.delete(event)
    },
    inject(deps, callback) {
      injects.push({ deps, callback })
      return { deps }
    },
    plugin(spec, config) {
      const child = fakeCtx()
      plugins.push({ spec, config, child })
      if (typeof spec === 'function') spec(child.ctx, config)
      else if (spec && typeof spec.apply === 'function') spec.apply(child.ctx, config)
      return { dispose: () => {} }
    },
    effect(fn) {
      effects.push(fn)
      return () => {}
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  }
  return { ctx, handlers, injects, effects, plugins }
}

function fakeSub() {
  const root = fakeCtx()
  const sub = { ...root.ctx, custom: 'passthrough' }
  return {
    sub,
    handlers: root.handlers,
    injects: root.injects,
    effects: root.effects,
    plugins: root.plugins,
  }
}

function runHandler(handlers, event, args, next = () => Promise.resolve({ messages: [] })) {
  const entry = handlers.get(event)
  assert.ok(entry, `no handler registered for ${event}`)
  return entry.handler(args, next)
}

test('gateCtx passes non-on/inject reads through untouched', () => {
  const { sub } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'artifacts')
  assert.equal(gated.custom, 'passthrough')
  assert.equal(gated.logger, sub.logger)
})

test('gateCtx leaves unrelated events untouched', () => {
  const { sub, handlers } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'full')
  const original = async () => 'ok'
  gated.on('some/event', original, { prepend: true })
  assert.equal(handlers.get('some/event').handler, original)
  assert.deepEqual(handlers.get('some/event').options, { prepend: true })
})

test('artifacts mode: denied session skips the upstream handler and still calls next', async () => {
  const { sub, handlers } = fakeSub()
  const gated = gateCtx(sub, { allow: () => false }, 'artifacts')
  let upstreamCalled = false
  gated.on('agent/pre-step', async () => {
    upstreamCalled = true
    return { messages: [bootstrapMessage()] }
  }, { prepend: true })
  let nextCalled = false
  const decision = await runHandler(handlers, 'agent/pre-step', { agent: { id: 's1' } }, () => {
    nextCalled = true
    return Promise.resolve({ kind: 'accept', messages: [plainMessage()] })
  })
  assert.equal(upstreamCalled, false)
  assert.equal(nextCalled, true)
  assert.deepEqual(decision.messages.map(m => m.source.kind), ['plugin:other'])
})

test('artifacts mode: allowed session strips only the bootstrap message', async () => {
  const { sub, handlers } = fakeSub()
  const gated = gateCtx(sub, { allow: () => true }, 'artifacts')
  gated.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    return { ...decision, messages: [bootstrapMessage(), ...decision.messages] }
  })
  const decision = await runHandler(handlers, 'agent/pre-step', { agent: { id: 's1' } }, () => {
    return Promise.resolve({ kind: 'accept', messages: [plainMessage('user says hi')] })
  })
  assert.equal(decision.messages.length, 1)
  assert.equal(decision.messages[0].source.kind, 'plugin:other')
})

test('artifacts mode: a bootstrap-only decision keeps other fields', async () => {
  const { sub, handlers } = fakeSub()
  const gated = gateCtx(sub, { allow: () => true }, 'artifacts')
  gated.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    return { ...decision, messages: [bootstrapMessage()] }
  })
  const decision = await runHandler(handlers, 'agent/pre-step', { agent: { id: 's1' } }, () => Promise.resolve({ kind: 'accept', messages: [] }))
  assert.deepEqual(decision, { kind: 'accept', messages: [] })
})

test('full mode: leaves the decision unchanged, bootstrap included', async () => {
  const { sub, handlers } = fakeSub()
  const gated = gateCtx(sub, { allow: () => true }, 'full')
  const initial = { messages: [bootstrapMessage()] }
  gated.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    return { ...decision, messages: [bootstrapMessage(), ...decision.messages] }
  })
  const decision = await runHandler(handlers, 'agent/pre-step', { agent: { id: 's1' } }, () => Promise.resolve(initial))
  assert.equal(decision.messages.length, 2)
  assert.equal(decision.messages[0].source.kind, 'plugin:adeck')
})

test('artifacts mode: skills provider only lists adeck-artifacts and adeck-interface-craft', async () => {
  const { sub, injects } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'artifacts')
  let registered
  gated.inject(['skills'], (child) => {
    child.skills.registerProvider(() => ({
      name: 'adeck',
      list: async () => [
        { name: 'adeck-artifacts' },
        { name: 'adeck-route' },
        { name: 'adeck-interface-craft' },
        { name: 'adeck-verifying' },
      ],
      get: async (candidate) => ({ name: candidate.name, content: 'x' }),
    }))
  })
  assert.equal(injects.length, 1)
  const child = { skills: { registerProvider: (factory) => { registered = factory; return () => {} } } }
  injects[0].callback(child)
  const provider = registered({ signal: undefined, invalidate: () => {} })
  const listed = await provider.list()
  assert.deepEqual(listed.map(item => item.name), ['adeck-artifacts', 'adeck-interface-craft'])
  assert.equal(await provider.get({ name: 'adeck-route' }), undefined)
  assert.equal((await provider.get({ name: 'adeck-artifacts' })).name, 'adeck-artifacts')
})

test('artifacts mode: candidate observation shape is filtered too', async () => {
  const { sub, injects } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'artifacts')
  gated.inject(['skills'], (child) => {
    child.skills.registerProvider(() => ({
      name: 'adeck',
      list: async () => ({ candidates: [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }], complete: true }),
      get: async () => undefined,
    }))
  })
  let registered
  injects[0].callback({ skills: { registerProvider: (factory) => { registered = factory; return () => {} } } })
  const provider = registered({ signal: undefined, invalidate: () => {} })
  const listed = await provider.list()
  assert.deepEqual(listed.candidates.map(c => c.name), ['adeck-artifacts'])
  assert.equal(listed.complete, true)
})

test('full mode: skills provider passes through unfiltered', async () => {
  const { sub, injects } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'full')
  let registered
  gated.inject(['skills'], (child) => {
    child.skills.registerProvider(() => ({
      name: 'adeck',
      list: async () => [{ name: 'adeck-route' }, { name: 'adeck-artifacts' }],
      get: async candidate => ({ name: candidate.name }),
    }))
  })
  assert.equal(injects[0].deps[0], 'skills')
  injects[0].callback({ skills: { registerProvider: (factory) => { registered = factory; return () => {} } } })
  const provider = registered({ signal: undefined, invalidate: () => {} })
  assert.deepEqual((await provider.list()).map(item => item.name), ['adeck-route', 'adeck-artifacts'])
  assert.equal((await provider.get({ name: 'adeck-route' })).name, 'adeck-route')
})

test('DS Bot policy: group sessions are denied by default and allowed with injectInGroups', () => {
  const host = {
    resolveSessionContext: (id) => id === 'group-1'
      ? { sessionId: id, botId: 'bot-1', roomId: 'room-1' }
      : { sessionId: id, botId: 'bot-1', roomId: null },
    rt: { state: { plugins: { offFor: {} } } },
  }
  const deny = createDsBotPolicy({ host, injectInGroups: false })
  assert.equal(deny.allow({ id: 'dm-1' }), true)
  assert.equal(deny.allow({ id: 'group-1' }), false)
  const allowGroups = createDsBotPolicy({ host, injectInGroups: true })
  assert.equal(allowGroups.allow({ id: 'group-1' }), true)
})

test('DS Bot policy: a room session resolveSessionContext does not map is denied through roomOf, and unowned sessions fail closed', () => {
  const host = {
    // A room's own session (DS Bot room.id) resolves to no bot and no room;
    // a non-Bot / Classic / subagent session also has botId=null and no roomOf match.
    resolveSessionContext: (id) => ({ sessionId: id, botId: null, botName: null, roomId: null, roomName: null }),
    rt: {
      roomOf: (id) => (id === 'room-session' ? { id: 'room-session', name: 'AdeckProbe' } : undefined),
      state: { plugins: { offFor: {} } },
    },
  }
  const deny = createDsBotPolicy({ host, injectInGroups: false })
  assert.equal(deny.allow({ id: 'room-session' }), false)
  assert.equal(deny.allow({ id: 'non-bot-session' }), false)
  const allowGroups = createDsBotPolicy({ host, injectInGroups: true })
  assert.equal(allowGroups.allow({ id: 'room-session' }), true)
  assert.equal(allowGroups.allow({ id: 'non-bot-session' }), false)
})

test('DS Bot policy: a Bot switched off for ext:adeck or dsh:ds-bot-plugin-adeck is denied', () => {
  const host = {
    resolveSessionContext: () => ({ sessionId: 's1', botId: 'bot-2', roomId: null }),
    rt: { state: { plugins: { offFor: { 'ext:adeck': ['bot-2'] } } } },
  }
  assert.equal(createDsBotPolicy({ host, injectInGroups: false }).allow({ id: 's1' }), false)
  host.rt.state.plugins.offFor = { 'dsh:ds-bot-plugin-adeck': ['bot-2'] }
  assert.equal(createDsBotPolicy({ host, injectInGroups: false }).allow({ id: 's1' }), false)
  host.rt.state.plugins.offFor = { 'ext:adeck': ['other-bot'] }
  assert.equal(createDsBotPolicy({ host, injectInGroups: false }).allow({ id: 's1' }), true)
})

test('DS Bot policy: resolveSessionContext errors fail closed and log a warning', () => {
  const logs = []
  const host = {
    resolveSessionContext: () => { throw new Error('boom') },
    rt: {},
  }
  const policy = createDsBotPolicy({
    host,
    injectInGroups: false,
    log: (level, message) => logs.push(`${level}: ${message}`),
  })
  assert.equal(policy.allow({ id: 's1' }), false)
  assert.ok(logs.some(line => line.includes('warn:') && line.includes('boom')), logs.join('\n'))
})

test('DS Bot policy: an agent without a session id or with empty botId fails closed', () => {
  const host = {
    resolveSessionContext: (id) => ({ sessionId: id, botId: '', roomId: null }),
    rt: {},
  }
  const policy = createDsBotPolicy({ host, injectInGroups: false })
  assert.equal(policy.allow({}), false)
  assert.equal(policy.allow(undefined), false)
  assert.equal(policy.allow({ id: 'empty-bot' }), false)
})

test('activate registers a child fiber named adeck-upstream that applies the gated module', async () => {
  const calls = []
  const ctx = {
    plugin(spec) {
      calls.push(spec)
      const sub = { on: () => {}, inject: () => {}, effect: () => {} }
      spec.apply(sub)
      return { dispose: () => {} }
    },
  }
  let seenPolicy
  const module = {
    apply(gated, config) {
      assert.equal(gated.on instanceof Function, true)
      assert.equal(gated.inject instanceof Function, true)
      assert.equal(gated.plugin instanceof Function, true)
      seenPolicy = gated
      return undefined
    },
  }
  const policy = createAllowAllPolicy()
  const fiber = activate(ctx, module, policy, 'artifacts')
  assert.equal(calls[0].name, 'adeck-upstream')
  assert.equal(typeof fiber.dispose, 'function')
  assert.ok(seenPolicy)
})
test('inject hands a gated child context to the callback in artifacts and full mode', async () => {
  for (const mode of ['artifacts', 'full']) {
    const { sub, injects } = fakeSub()
    const gated = gateCtx(sub, { allow: () => false }, mode)
    let upstreamCalled = false
    gated.inject(['skills'], (child) => {
      child.on('agent/pre-step', async () => {
        upstreamCalled = true
        return { messages: [bootstrapMessage()] }
      })
    })
    const child = fakeCtx()
    injects[0].callback(child.ctx)
    const entry = child.handlers.get('agent/pre-step')
    assert.ok(entry, `${mode}: no handler registered inside inject`)
    let nextCalled = false
    const decision = await entry.handler({ agent: { id: 's1' } }, () => {
      nextCalled = true
      return Promise.resolve({ messages: [plainMessage()] })
    })
    assert.equal(upstreamCalled, false, `${mode}: a denied session must skip a handler registered inside inject`)
    assert.equal(nextCalled, true)
    assert.deepEqual(decision.messages.map(m => m.source.kind), ['plugin:other'])
  }
})

test('artifacts mode strips the bootstrap from handlers registered inside inject and plugin children', async () => {
  for (const via of ['inject', 'plugin']) {
    const { sub, injects, plugins } = fakeSub()
    const gated = gateCtx(sub, { allow: () => true }, 'artifacts')
    const register = (child) => {
      child.on('agent/pre-step', async (args, next) => {
        const decision = await next()
        return { ...decision, messages: [bootstrapMessage(), ...decision.messages] }
      })
    }
    let handlers
    if (via === 'inject') {
      gated.inject(['skills'], register)
      const child = fakeCtx()
      injects[0].callback(child.ctx)
      handlers = child.handlers
    } else {
      gated.plugin({ name: 'nested', apply: register })
      handlers = plugins[0].child.handlers
    }
    const entry = handlers.get('agent/pre-step')
    assert.ok(entry, `${via}: no handler registered`)
    const decision = await entry.handler({ agent: { id: 's1' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.deepEqual(decision.messages.map(m => m.source.kind), ['plugin:other'], `${via}: the bootstrap must be stripped`)
  }
})

test('plugin hands a gated child context to function and object specs in every mode', async () => {
  for (const mode of ['artifacts', 'full']) {
    for (const shape of ['function', 'object']) {
      const { sub, plugins } = fakeSub()
      const gated = gateCtx(sub, { allow: () => false }, mode)
      let upstreamCalled = false
      const upstream = async () => {
        upstreamCalled = true
        return { messages: [bootstrapMessage()] }
      }
      const register = (child) => { child.on('agent/pre-step', upstream) }
      gated.plugin(shape === 'function' ? function nested(child) { register(child) } : { name: 'nested', apply: register })
      assert.equal(plugins.length, 1, `${mode}/${shape}: the nested plugin must start`)
      const entry = plugins[0].child.handlers.get('agent/pre-step')
      assert.ok(entry, `${mode}/${shape}: no handler registered inside the nested plugin`)
      let nextCalled = false
      await entry.handler({ agent: { id: 's1' } }, () => {
        nextCalled = true
        return Promise.resolve({ messages: [plainMessage()] })
      })
      assert.equal(upstreamCalled, false, `${mode}/${shape}: a denied session must skip a handler registered inside a nested plugin`)
      assert.equal(nextCalled, true)
    }
  }
})

test('a plugin started inside an injected child stays gated', async () => {
  const { sub, injects } = fakeSub()
  const gated = gateCtx(sub, { allow: () => false }, 'artifacts')
  let upstreamCalled = false
  gated.inject(['skills'], (child) => {
    child.plugin({ name: 'deep', apply: (deep) => {
      deep.on('agent/pre-step', async () => {
        upstreamCalled = true
        return { messages: [bootstrapMessage()] }
      })
    } })
  })
  const child = fakeCtx()
  injects[0].callback(child.ctx)
  assert.equal(child.plugins.length, 1)
  const entry = child.plugins[0].child.handlers.get('agent/pre-step')
  assert.ok(entry, 'no handler registered two levels down')
  await entry.handler({ agent: { id: 's1' } }, () => Promise.resolve({ messages: [plainMessage()] }))
  assert.equal(upstreamCalled, false)
})

test('artifacts mode: a missing or non-object skills service is returned untouched', () => {
  const { sub, injects } = fakeSub()
  const gated = gateCtx(sub, createAllowAllPolicy(), 'artifacts')
  let seen
  gated.inject(['skills'], (child) => { seen = child.skills })
  for (const value of [undefined, null, 'not-an-object', 42]) {
    injects[0].callback({ skills: value })
    assert.equal(seen, value)
  }
})

test('artifacts mode: ctx.get("skills") returns the filtered skills wrapper while full mode and other keys pass through', async () => {
  let registered
  const rawSkills = {
    registerProvider(factory) {
      registered = factory
      return () => {}
    },
  }
  const services = new Map([['skills', rawSkills], ['other', { value: 7 }]])
  const base = {
    ...fakeSub().sub,
    skills: rawSkills,
    get(key) { return services.get(key) },
  }

  const artifactsGated = gateCtx(base, createAllowAllPolicy(), 'artifacts')
  const viaGet = artifactsGated.get('skills')
  assert.equal(viaGet, artifactsGated.skills, 'get("skills") and .skills share the same cached wrapper')
  assert.deepEqual(artifactsGated.get('other'), { value: 7 })
  viaGet.registerProvider(() => ({
    name: 'adeck',
    list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }, { name: 'adeck-interface-craft' }],
    get: async candidate => ({ name: candidate.name }),
  }))
  const provider = registered({ signal: undefined, invalidate: () => {} })
  assert.deepEqual((await provider.list()).map(s => s.name), ['adeck-artifacts', 'adeck-interface-craft'])
  assert.equal(await provider.get({ name: 'adeck-route' }), undefined)
  assert.equal((await provider.get({ name: 'adeck-artifacts' })).name, 'adeck-artifacts')

  // Missing or non-object skills returned via get('skills') stays untouched.
  for (const missing of [undefined, null, 'not-an-object']) {
    services.set('skills', missing)
    assert.equal(artifactsGated.get('skills'), missing)
  }
  services.set('skills', rawSkills)

  // Full mode passes get('skills') through unfiltered.
  const fullGated = gateCtx(base, createAllowAllPolicy(), 'full')
  assert.equal(fullGated.get('skills'), rawSkills)
})

test('single-arg inject(deps) returns a gated child context in artifacts and full mode', async () => {
  for (const mode of ['artifacts', 'full']) {
    let registered
    const rawSkills = {
      registerProvider(factory) {
        registered = factory
        return () => {}
      },
    }
    const child = fakeCtx()
    child.ctx.skills = rawSkills
    child.ctx.get = key => (key === 'skills' ? rawSkills : undefined)
    const injectArgCounts = []
    const root = {
      ...fakeSub().sub,
      inject(...args) {
        injectArgCounts.push(args.length)
        return child.ctx
      },
    }

    const gated = gateCtx(root, { allow: agent => agent?.id === 'ok' }, mode)
    const derived = gated.inject(['skills'])
    assert.deepEqual(injectArgCounts, [1], 'single-arg inject must forward exact arity')

    let upstreamCalled = false
    derived.on('agent/pre-step', async (args, next) => {
      upstreamCalled = true
      const decision = await next()
      return { ...decision, messages: [bootstrapMessage(), ...decision.messages] }
    })

    const entry = child.handlers.get('agent/pre-step')
    assert.ok(entry, `${mode}: handler registered on single-arg inject child`)

    // Denied session skips upstream handler.
    await entry.handler({ agent: { id: 'denied' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.equal(upstreamCalled, false, `${mode}: denied session must not bypass gate via single-arg inject`)

    // Allowed session strips bootstrap in artifacts mode and keeps it in full mode.
    const allowed = await entry.handler({ agent: { id: 'ok' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.equal(upstreamCalled, true)
    assert.deepEqual(
      allowed.messages.map(m => m.source.kind),
      mode === 'artifacts' ? ['plugin:other'] : ['plugin:adeck', 'plugin:other'],
    )

    // skills access (both direct and via get) is filtered in artifacts mode.
    derived.get('skills').registerProvider(() => ({
      name: 'adeck',
      list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }],
      get: async candidate => ({ name: candidate.name }),
    }))
    const provider = registered({ signal: undefined, invalidate: () => {} })
    assert.deepEqual(
      (await provider.list()).map(s => s.name),
      mode === 'artifacts' ? ['adeck-artifacts'] : ['adeck-artifacts', 'adeck-route'],
    )
  }
})

test('object-spec inject(deps, { apply }) is wrapped by gateSpec in artifacts and full mode', async () => {
  for (const mode of ['artifacts', 'full']) {
    let registered
    const rawSkills = {
      registerProvider(factory) {
        registered = factory
        return () => {}
      },
    }
    const child = fakeCtx()
    child.ctx.skills = rawSkills
    child.ctx.get = key => (key === 'skills' ? rawSkills : undefined)
    let seenSpec
    const root = {
      ...fakeSub().sub,
      inject(deps, spec) {
        seenSpec = spec
        if (spec && typeof spec.apply === 'function') spec.apply(child.ctx, { flag: true })
        return { dispose: () => {} }
      },
    }

    const gated = gateCtx(root, { allow: agent => agent?.id === 'ok' }, mode)
    let upstreamCalled = false
    let receivedConfig
    gated.inject(['skills'], {
      name: 'object-injected',
      apply(subChild, cfg) {
        receivedConfig = cfg
        subChild.on('agent/pre-step', async (args, next) => {
          upstreamCalled = true
          const decision = await next()
          return { ...decision, messages: [bootstrapMessage(), ...decision.messages] }
        })
        subChild.skills.registerProvider(() => ({
          name: 'adeck',
          list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }],
          get: async candidate => ({ name: candidate.name }),
        }))
      },
    })

    assert.equal(seenSpec.name, 'object-injected')
    assert.deepEqual(receivedConfig, { flag: true })
    const entry = child.handlers.get('agent/pre-step')
    assert.ok(entry, `${mode}: handler registered via object-spec inject`)

    await entry.handler({ agent: { id: 'denied' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.equal(upstreamCalled, false, `${mode}: denied session must not bypass gate via object-spec inject`)

    const allowed = await entry.handler({ agent: { id: 'ok' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.equal(upstreamCalled, true)
    assert.deepEqual(
      allowed.messages.map(m => m.source.kind),
      mode === 'artifacts' ? ['plugin:other'] : ['plugin:adeck', 'plugin:other'],
    )

    const provider = registered({ signal: undefined, invalidate: () => {} })
    assert.deepEqual(
      (await provider.list()).map(s => s.name),
      mode === 'artifacts' ? ['adeck-artifacts'] : ['adeck-artifacts', 'adeck-route'],
    )
  }
})

test('once and derived contexts (extend/isolate/intercept) stay gated', async () => {
  const child = fakeCtx()
  let onceEntry
  child.ctx.once = (event, handler, options) => {
    onceEntry = { event, handler, options }
    return () => {}
  }
  const root = {
    ...fakeSub().sub,
    extend: () => child.ctx,
    isolate: () => child.ctx,
    intercept: () => child.ctx,
  }
  const gated = gateCtx(root, { allow: () => false }, 'artifacts')
  let upstreamCalled = false
  for (const derived of [gated.extend({}), gated.isolate('skills'), gated.intercept('logger', {})]) {
    derived.once('agent/pre-step', async () => {
      upstreamCalled = true
      return { messages: [bootstrapMessage()] }
    })
    assert.equal(onceEntry.event, 'agent/pre-step')
    const decision = await onceEntry.handler({ agent: { id: 'denied' } }, () => Promise.resolve({ messages: [plainMessage()] }))
    assert.equal(upstreamCalled, false)
    assert.deepEqual(decision.messages.map(m => m.source.kind), ['plugin:other'])
  }
})
