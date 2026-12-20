import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { activate, createAllowAllPolicy } from '../lib/gate.js'

function findCordis() {
  const candidates = [
    process.env.DSH_NODE_MODULES,
    join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
    join(process.env.HOME ?? '', '.npm-global', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
    '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules',
  ].filter(Boolean)
  for (const base of candidates) {
    const entry = join(base, '@deepseek-ai', 'cordis', 'lib', 'index.js')
    if (existsSync(entry)) return entry
  }
  return undefined
}

const cordisEntry = findCordis()
const skip = cordisEntry === undefined
  ? 'real cordis not found (set DSH_NODE_MODULES to the dsh node_modules directory)'
  : false

test('real cordis: gated on/inject/effect dispose with the fork, and the gate filters pre-step', { skip }, async () => {
  const { Context } = await import(pathToFileURL(cordisEntry).href)
  const root = new Context()

  let registeredProvider
  let viaGetProvider
  root.provide('skills', {
    registerProvider(factory) {
      registeredProvider = factory
      return () => { registeredProvider = undefined }
    },
  })
  root.provide('other', { value: 1 })

  const events = []
  const policy = { allow: (agent) => agent?.id === 'allowed' }
  const module = {
    apply(gated) {
      const skillsViaGet = gated.get('skills')
      assert.ok(skillsViaGet)
      skillsViaGet.registerProvider(() => ({
        name: 'adeck-via-get',
        list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }],
        get: async (candidate) => ({ name: candidate.name }),
      }))
      viaGetProvider = registeredProvider
      gated.on('agent/pre-step', async (args, next) => {
        events.push(`upstream:${args.agent?.id}`)
        const decision = await next()
        return { ...decision, messages: [...decision.messages, { source: { kind: 'plugin:adeck', form: 'snapshot' } }] }
      }, { prepend: true })
      gated.inject(['skills'], (child) => {
        child.skills.registerProvider(() => ({
          name: 'adeck',
          list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }, { name: 'adeck-interface-craft' }],
          get: async (candidate) => ({ name: candidate.name }),
        }))
      })
      gated.effect(() => () => events.push('effect-dispose'))
    },
  }

  const fiber = activate(root, module, policy, 'artifacts')
  await fiber.await()
  assert.equal(fiber.state, 2)
  assert.equal(typeof registeredProvider, 'function')
  assert.equal(typeof viaGetProvider, 'function')

  const getProvider = viaGetProvider({ signal: undefined, invalidate: () => {} })
  assert.deepEqual((await getProvider.list()).map(s => s.name), ['adeck-artifacts'])
  assert.equal(await getProvider.get({ name: 'adeck-route' }), undefined)

  const provider = registeredProvider({ signal: undefined, invalidate: () => {} })
  const listed = await provider.list()
  assert.deepEqual(listed.map(s => s.name), ['adeck-artifacts', 'adeck-interface-craft'])
  assert.equal(await provider.get({ name: 'adeck-route' }), undefined)
  assert.equal((await provider.get({ name: 'adeck-artifacts' })).name, 'adeck-artifacts')

  const next = () => Promise.resolve({ kind: 'accept', messages: [] })

  const allowed = await root.waterfall('agent/pre-step', { agent: { id: 'allowed' } }, next)
  assert.deepEqual(events, ['upstream:allowed'])
  assert.equal(allowed.messages.length, 0)

  events.length = 0
  const denied = await root.waterfall('agent/pre-step', { agent: { id: 'denied' } }, next)
  assert.deepEqual(events, [])
  assert.equal(denied.messages.length, 0)

  await fiber.dispose()
  assert.equal(fiber.state, 4)
  assert.ok(events.includes('effect-dispose'), events.join(','))

  events.length = 0
  await root.waterfall('agent/pre-step', { agent: { id: 'allowed' } }, next)
  assert.deepEqual(events, [], 'the gated pre-step handler must be disposed with the fork')
})

test('real cordis: full mode keeps the bootstrap message and every skill', { skip }, async () => {
  const { Context } = await import(pathToFileURL(cordisEntry).href)
  const root = new Context()
  let providers = []
  root.provide('skills', {
    registerProvider(factory) {
      providers.push(factory)
      return () => {}
    },
  })

  const module = {
    apply(gated) {
      gated.on('agent/pre-step', async (args, next) => {
        const decision = await next()
        return { ...decision, messages: [{ source: { kind: 'plugin:adeck', form: 'snapshot' } }] }
      }, { prepend: true })
      gated.inject(['skills'], (child) => {
        child.skills.registerProvider(() => ({
          name: 'adeck',
          list: async () => [{ name: 'adeck-artifacts' }, { name: 'adeck-route' }, { name: 'adeck-interface-craft' }],
          get: async (candidate) => ({ name: candidate.name }),
        }))
      })
    },
  }

  const fiber = activate(root, module, createAllowAllPolicy(), 'full')
  await fiber.await()
  const provider = providers[0]({ signal: undefined, invalidate: () => {} })
  assert.deepEqual((await provider.list()).map(s => s.name), ['adeck-artifacts', 'adeck-route', 'adeck-interface-craft'])
  const decision = await root.waterfall('agent/pre-step', { agent: { id: 'any' } }, () => Promise.resolve({ kind: 'accept', messages: [] }))
  assert.equal(decision.messages.length, 1)
  assert.equal(decision.messages[0].source.kind, 'plugin:adeck')
  await fiber.dispose()
})
