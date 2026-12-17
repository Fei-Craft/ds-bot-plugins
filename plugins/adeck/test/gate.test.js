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

function fakeSub() {
  const handlers = new Map()
  const injects = []
  const effects = []
  const sub = {
    on(event, handler, options) {
      handlers.set(event, { handler, options })
      return () => handlers.delete(event)
    },
    inject(deps, callback) {
      injects.push({ deps, callback })
      return { deps }
    },
    effect(fn) {
      effects.push(fn)
      return () => {}
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    custom: 'passthrough',
  }
  return { sub, handlers, injects, effects }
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
  gated.inject(['skills'], () => {})
  assert.equal(injects[0].deps[0], 'skills')
  assert.equal(gated.inject, sub.inject)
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

test('DS Bot policy: a room session resolveSessionContext does not map is denied through roomOf', () => {
  const host = {
    // A room's own session (DS Bot room.id) resolves to no bot and no room.
    resolveSessionContext: (id) => ({ sessionId: id, botId: null, botName: null, roomId: null, roomName: null }),
    rt: {
      roomOf: (id) => (id === 'room-session' ? { id: 'room-session', name: 'AdeckProbe' } : undefined),
      state: { plugins: { offFor: {} } },
    },
  }
  const deny = createDsBotPolicy({ host, injectInGroups: false })
  assert.equal(deny.allow({ id: 'room-session' }), false)
  assert.equal(deny.allow({ id: 'plain-session' }), true)
  const allowGroups = createDsBotPolicy({ host, injectInGroups: true })
  assert.equal(allowGroups.allow({ id: 'room-session' }), true)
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

test('DS Bot policy: resolveSessionContext errors allow, matching upstream defaults', () => {
  const host = {
    resolveSessionContext: () => { throw new Error('boom') },
    rt: {},
  }
  assert.equal(createDsBotPolicy({ host, injectInGroups: false }).allow({ id: 's1' }), true)
})

test('DS Bot policy: an agent without a session id is allowed', () => {
  const host = { resolveSessionContext: () => { throw new Error('should not be called') }, rt: {} }
  assert.equal(createDsBotPolicy({ host, injectInGroups: false }).allow({}), true)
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
      assert.equal(gated.plugin === undefined, true)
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
