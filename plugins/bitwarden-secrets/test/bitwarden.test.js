import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply, createBitwardenPluginDescriptor } from '../index.js'
import { createBitwardenDriver, isBitwardenReference, parseBitwardenReference, validateBitwardenConfig } from '../bitwarden.js'

const fresh = () => `bwval-${Math.random().toString(36).slice(2)}-${Date.now()}`

function writeFakeCli(dir, kind) {
  const statePath = join(dir, `${kind}-state.json`)
  const logPath = join(dir, `${kind}-calls.jsonl`)
  const jsPath = join(dir, `fake-${kind}.mjs`)
  writeFileSync(statePath, JSON.stringify({
    status: 'unlocked',
    serverUrl: 'https://vault.example.com',
    sessionKey: 'fake-session-key',
    masterPassword: 'fake-master-pass',
    items: [],
    totp: {},
    hangMs: 0,
  }))
  writeFileSync(jsPath, `
import { appendFileSync, readFileSync } from 'node:fs'

const state = JSON.parse(readFileSync(${JSON.stringify(statePath)}, 'utf8'))
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ args, masterEnv: process.env.DS_BOT_BW_MASTER_PASSWORD === state.masterPassword }) + '\\n')
if (state.hangMs > 0) await new Promise(resolve => setTimeout(resolve, state.hangMs))

if (args.includes('--version')) { process.stdout.write('2026.1.0\\n'); process.exit(0) }
const cmd = args[0]
const isRbw = ${kind === 'rbw'}
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const session = flag('--session') ?? process.env.BW_SESSION ?? ''
const unlocked = isRbw ? state.status === 'unlocked' : (state.status === 'unlocked' || (state.status === 'locked' && session === state.sessionKey))

if (cmd === 'status') {
  if (state.badStatus) { process.stdout.write('not json at all'); process.exit(0) }
  let status = state.status
  if (!isRbw) {
    if (state.status === 'unlocked' && session !== state.sessionKey) status = 'locked'
    if (state.status === 'locked' && session === state.sessionKey) status = 'unlocked'
  }
  process.stdout.write(JSON.stringify({ status, serverUrl: state.serverUrl }))
  process.exit(0)
}
if (cmd === 'list') {
  if (!unlocked) { process.stderr.write('locked'); process.exit(1) }
  process.stdout.write(JSON.stringify(state.items))
  process.exit(0)
}
if (cmd === 'get') {
  if (!unlocked) process.exit(1)
  const id = args[1] === 'totp' ? args[2] : args[1]
  const field = args[1] === 'totp' ? 'totp' : flag('--field')
  if (field !== 'totp') process.exit(1)
  const value = state.totp[id]
  if (value === undefined) process.exit(1)
  process.stdout.write(String(value)); process.exit(0)
}
if (cmd === 'unlock') {
  const name = flag('--passwordenv')
  const supplied = name ? process.env[name] : undefined
  if (supplied === state.masterPassword) { process.stdout.write(state.sessionKey); process.exit(0) }
  process.stderr.write('bad master'); process.exit(1)
}
process.stderr.write('unknown ' + args.join(' ')); process.exit(2)
`)
  const scriptPath = join(dir, process.platform === 'win32' ? `fake-${kind}.cmd` : `fake-${kind}`)
  if (process.platform === 'win32') writeFileSync(scriptPath, `@echo off\r\n"${process.execPath}" "${jsPath}" %*\r\n`)
  else writeFileSync(scriptPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`)
  const calls = () => {
    if (!existsSync(logPath)) return []
    return readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  }
  const setState = patch => {
    const cur = JSON.parse(readFileSync(statePath, 'utf8'))
    writeFileSync(statePath, JSON.stringify({ ...cur, ...patch }))
  }
  return { bin: process.execPath, binArgs: [jsPath], statePath, logPath, calls, setState }
}

function bwItems() {
  const secret = fresh()
  return {
    secret,
    items: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'My Vault Item',
        notes: 'multi\nline note',
        login: {
          username: 'alice@example.com',
          'password': secret,
          totp: 'SEED_MUST_NOT_LEAK',
          uris: [{ uri: 'https://vault.example.com/login' }],
        },
        fields: [{ name: 'custom field', value: 'custom-value' }, { name: 'empty', value: '' }],
      },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Duplicate', login: { username: 'one' } },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Duplicate', login: { username: 'two' } },
    ],
    totp: { '11111111-1111-4111-8111-111111111111': '123456' },
  }
}

test('Bitwarden references accept canonical names/UUIDs and reject unsafe or ambiguous spellings', () => {
  for (const good of [
    'bw://item/password',
    'bw://item/username',
    'bw://item/notes',
    'bw://item/uri',
    'bw://item/totp',
    'bw://item/field/custom%20field',
    'bw://My%20Vault%20Item/username',
    'bw://%E6%B5%8B%E8%AF%95%E6%9D%A1%E7%9B%AE/username',
    'bw://123e4567-e89b-12d3-a456-426614174000/username',
    'bw://My.Item_1/username',
  ]) assert.equal(isBitwardenReference(good), true, good)
  for (const bad of [
    '', 'bw://', 'bw://item', 'bw://item/', 'bw:///username',
    'op://vault/item/field', 'bw://../username', 'bw://item%2Fname/username',
    'bw://item%0A/username', 'bw://item%00/username', 'bw://item;rm/username',
    'bw://item%24whoami/username', 'bw://-item/username', 'bw://item%2520name/username',
    'bw://item/field/', 'bw://item/field/a/b', 'bw://item/username/extra',
    'bw://item/field/..', 'bw://' + 'a'.repeat(507) + '/username',
  ]) assert.equal(isBitwardenReference(bad), false, bad)
  assert.deepEqual(parseBitwardenReference('bw://My%20Item/field/Account%20ID'), { item: 'My Item', field: 'Account ID', custom: true })
})

test('Bitwarden config validation accepts only auto/bw/rbw and a normalized https server URL', () => {
  assert.deepEqual(validateBitwardenConfig(undefined), { backend: 'auto' })
  assert.deepEqual(validateBitwardenConfig({ backend: 'bw' }), { backend: 'bw' })
  assert.deepEqual(validateBitwardenConfig({ backend: 'rbw', serverUrl: 'https://Vault.Example.com:443/base/' }), { backend: 'rbw', serverUrl: 'https://vault.example.com/base' })
  assert.throws(() => validateBitwardenConfig({ backend: 'nope' }))
  for (const url of ['http://vault.example.com', 'https://user:pw@vault.example.com', 'https://vault.example.com/?q=1', 'https://vault.example.com/#f', 'not a url']) {
    assert.throws(() => validateBitwardenConfig({ serverUrl: url }), url)
  }
})

test('Bitwarden driver reads all built-in and custom fields in one list call, and never returns the TOTP seed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-read-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  const { secret, items, totp } = bwItems()
  fake.setState({ items, totp })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  assert.equal((await driver.status({ backend: 'bw' })).state, 'ready')

  const refs = [
    'bw://My%20Vault%20Item/password',
    'bw://My%20Vault%20Item/username',
    'bw://My%20Vault%20Item/notes',
    'bw://My%20Vault%20Item/uri',
    'bw://My%20Vault%20Item/field/custom%20field',
    'bw://11111111-1111-4111-8111-111111111111/totp',
  ]
  const out = await driver.readBatch({ backend: 'bw' }, refs)
  assert.equal(out.get(refs[0]).value, secret)
  assert.equal(out.get(refs[1]).value, 'alice@example.com')
  assert.equal(out.get(refs[2]).value, 'multi\nline note')
  assert.equal(out.get(refs[3]).value, 'https://vault.example.com/login')
  assert.equal(out.get(refs[4]).value, 'custom-value')
  assert.equal(out.get(refs[5]).value, '123456')
  for (const value of out.values()) assert.notEqual(JSON.stringify(value), 'SEED_MUST_NOT_LEAK')
  const listCalls = fake.calls().filter(call => call.args[0] === 'list')
  assert.equal(listCalls.length, 1, 'whole batch uses one list items call')
  assert.equal(listCalls[0].args.includes('--session'), false)
  assert.equal(fake.calls().some(call => call.args.includes('fake-session-key')), false, 'session key must never be in argv')
})

test('Bitwarden driver fails explicitly for missing, ambiguous and missing fields', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-errors-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  const { items, totp } = bwItems()
  fake.setState({ items, totp })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const out = await driver.readBatch({ backend: 'bw' }, [
    'bw://no%20such%20item/username',
    'bw://Duplicate/username',
    'bw://My%20Vault%20Item/field/missing',
  ])
  assert.equal(out.get('bw://no%20such%20item/username').error.code, 'BITWARDEN_ITEM_NOT_FOUND')
  assert.equal(out.get('bw://Duplicate/username').error.code, 'BITWARDEN_ITEM_AMBIGUOUS')
  assert.equal(out.get('bw://My%20Vault%20Item/field/missing').error.code, 'BITWARDEN_FIELD_MISSING')
})

test('Bitwarden driver maps the six states and never silently falls back from a chosen backend', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-state-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  const missing = join(dir, 'no-such-bw-binary')
  const locked = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  fake.setState({ status: 'locked' })
  assert.equal((await locked.status({ backend: 'bw' })).state, 'locked')
  fake.setState({ status: 'unauthenticated' })
  assert.equal((await locked.status({ backend: 'bw' })).state, 'unauthenticated')
  fake.setState({ status: 'unlocked' })
  assert.equal((await locked.status({ backend: 'bw' })).state, 'locked', 'an unlocked CLI without a session is still locked')
  const withSession = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  assert.equal((await withSession.status({ backend: 'bw' })).state, 'ready')
  assert.equal((await withSession.status({ backend: 'bw', serverUrl: 'https://other.example.com' })).state, 'server-mismatch')
  const unmatched = createBitwardenDriver({ bwBin: missing })
  assert.equal((await unmatched.status({ backend: 'bw' })).state, 'unavailable')
  fake.setState({ badStatus: true })
  assert.equal((await withSession.status({ backend: 'bw' })).state, 'error')

  // auto picks bw first; a locked bw never causes an rbw attempt
  fake.setState({ status: 'locked', badStatus: false })
  const auto = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  const s1 = await auto.status({ backend: 'auto' })
  assert.equal(s1.backend, 'bw')
  assert.equal(s1.state, 'locked')
  assert.equal(fake.calls().filter(c => c.args[0] === '--version').length >= 1, true)
})

test('auto falls back to rbw only when bw is unavailable, and a chosen backend is not switched later', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-auto-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rbw = writeFakeCli(dir, 'rbw')
  rbw.setState({ status: 'unlocked' })
  const missing = join(dir, 'missing-bw')
  const auto = createBitwardenDriver({ bwBin: missing, rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' } })
  const first = await auto.status({ backend: 'auto' })
  assert.equal(first.backend, 'rbw')
  assert.equal(first.state, 'ready')
  rbw.setState({ items: bwItems().items })
  const viaRbw = await auto.readBatch({ backend: 'auto' }, ['bw://My%20Vault%20Item/username'])
  assert.equal(viaRbw.get('bw://My%20Vault%20Item/username').value, 'alice@example.com')
  rbw.setState({ status: 'locked' })
  const second = await auto.status({ backend: 'auto' })
  assert.equal(second.backend, 'rbw')
  assert.equal(second.state, 'locked')
  const detached = await auto.lock({ backend: 'auto' })
  assert.equal(detached.state, 'locked')
  assert.equal(rbw.calls().some(c => c.args[0] === 'lock'), false, 'ds bot lock must never lock the external rbw daemon')

  const bw = writeFakeCli(dir, 'bw')
  bw.setState({ status: 'locked' })
  const before = rbw.calls().length
  const both = createBitwardenDriver({ bwBin: bw.bin, bwBinArgs: bw.binArgs, rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' } })
  const chosen = await both.status({ backend: 'auto' })
  assert.equal(chosen.backend, 'bw')
  assert.equal(chosen.state, 'locked')
  assert.equal(rbw.calls().length, before, 'locked bw must not fall back to rbw')
})

test('Bitwarden unlock uses only the private env, keeps the session in memory, and lock clears it', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-unlock-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked' })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  assert.equal((await driver.status({ backend: 'bw' })).state, 'locked')
  const unlocked = await driver.unlock({ backend: 'bw' }, 'fake-master-pass')
  assert.equal(unlocked.state, 'ready')
  const unlockCall = fake.calls().find(c => c.args[0] === 'unlock')
  assert.ok(unlockCall)
  assert.equal(unlockCall.masterEnv, true)
  assert.equal(unlockCall.args.includes('fake-master-pass'), false, 'master password must never be in argv')
  assert.equal(JSON.stringify(fake.calls()).includes('fake-master-pass'), false)
  assert.equal(fake.calls().some(call => call.args.includes('fake-session-key')), false, 'session key must never be in argv')
  const locked = await driver.lock({ backend: 'bw' })
  assert.equal(locked.state, 'locked')
  await assert.rejects(() => driver.unlock({ backend: 'bw' }, 'wrong'), err => err.code === 'BITWARDEN_UNLOCK_FAILED')
  driver.dispose()
  assert.equal((await driver.status({ backend: 'bw' })).state, 'unavailable')
})

test('Bitwarden unlock refuses a server mismatch before sending the master password', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-unlock-mismatch-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked', serverUrl: 'https://vault.example.com' })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  const view = await driver.unlock({ backend: 'bw', serverUrl: 'https://other.example.com' }, 'fake-master-pass')
  assert.equal(view.state, 'server-mismatch')
  assert.equal(fake.calls().some(call => call.args[0] === 'unlock'), false, 'master must not be sent to a mismatched server')
  assert.equal(JSON.stringify(fake.calls()).includes('fake-master-pass'), false)
})

test('rbw raw flat item fields work and a numeric totp code is used directly', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-rbw-flat-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rbw = writeFakeCli(dir, 'rbw')
  rbw.setState({
    status: 'unlocked',
    items: [
      {
        id: 'rbw-flat-1',
        name: 'Flat Item',
        username: 'bob',
        'password': 'flat-secret',
        notes: 'flat notes',
        uris: ['https://vault.example.com/flat'],
        totp: 'SEED_MUST_NOT_LEAK',
        fields: [{ name: 'custom field', value: 'flat-custom' }],
      },
      {
        id: 'rbw-flat-code',
        name: 'Code Item',
        username: 'carol',
        'password': 'code-secret',
        uris: [{ uri: 'https://vault.example.com/code' }],
        totp: '654321',
        fields: [],
      },
    ],
    totp: { 'rbw-flat-1': '999999' },
  })
  const driver = createBitwardenDriver({ rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' } })
  const refs = [
    'bw://Flat%20Item/password',
    'bw://Flat%20Item/username',
    'bw://Flat%20Item/notes',
    'bw://Flat%20Item/uri',
    'bw://Flat%20Item/field/custom%20field',
    'bw://Flat%20Item/totp',
    'bw://Code%20Item/totp',
  ]
  const out = await driver.readBatch({ backend: 'rbw' }, refs)
  assert.equal(out.get(refs[0]).value, 'flat-secret')
  assert.equal(out.get(refs[1]).value, 'bob')
  assert.equal(out.get(refs[2]).value, 'flat notes')
  assert.equal(out.get(refs[3]).value, 'https://vault.example.com/flat')
  assert.equal(out.get(refs[4]).value, 'flat-custom')
  assert.equal(out.get(refs[5]).value, '999999')
  assert.equal(out.get(refs[6]).value, '654321')
  assert.equal(JSON.stringify([...out.values()]).includes('SEED_MUST_NOT_LEAK'), false)
})

test('Bitwarden plugin metadata declares the bitwarden secret provider contract', () => {
  const driver = createBitwardenDriver()
  assert.equal(driver.kind, 'bitwarden')
  assert.equal(driver.label, 'Bitwarden')
  assert.equal(driver.referencePrefix, 'bw://')
  assert.equal(driver.referenceHint.startsWith('bw://'), true)
  const backend = driver.configFields.find(field => field.key === 'backend')
  assert.equal(backend.type, 'enum')
  assert.deepEqual(backend.options.map(option => option.value), ['auto', 'bw', 'rbw'])
  const serverUrl = driver.configFields.find(field => field.key === 'serverUrl')
  assert.equal(serverUrl.type, 'https-url')
  assert.equal(driver.isTransientReference('bw://Item/totp'), true)
  assert.equal(driver.isTransientReference('bw://Item/username'), false)
})

test('Bitwarden plugin apply registers the native descriptor and its effect unregisters it', () => {
  const calls = []
  const services = { registerPlugin(spec) { calls.push(spec); return () => { calls.push('unregistered') } } }
  let ctxService = services
  const effects = []
  let serviceListener
  const ctx = {
    get: name => name === 'dsBotPlugins' ? ctxService : undefined,
    on: (name, listener) => { if (name === 'internal/service') serviceListener = listener; return () => {} },
    effect: execute => { const dispose = execute(); if (typeof dispose === 'function') effects.push(dispose) },
  }
  apply(ctx)
  assert.equal(calls.length, 1)
  const spec = calls[0]
  assert.equal(spec.id, 'ext:bitwarden-secrets')
  assert.equal(spec.name, 'Bitwarden Secrets')
  assert.equal(spec.packageName, 'ds-bot-bitwarden-secrets')
  assert.equal(spec.supportsPerBot, false)
  assert.equal(spec.category, 'tools')
  assert.equal(typeof spec.mount, 'function')
  effects[0]()
  assert.equal(calls.at(-1), 'unregistered')

  // The optional service may appear after apply() on a real Cordis host.
  ctxService = undefined
  const late = []
  const lateCtx = { ...ctx, get: name => name === 'dsBotPlugins' ? ctxService : undefined }
  apply(lateCtx)
  assert.equal(late.length, 0)
  ctxService = { registerPlugin(spec) { late.push(spec); return () => {} } }
  serviceListener('dsBotPlugins')
  assert.equal(late.length, 1)
})

test('Bitwarden plugin mount checks host support, creates a fresh driver, and exposes its dispose', () => {
  const descriptor = createBitwardenPluginDescriptor()
  assert.equal(descriptor.id, 'ext:bitwarden-secrets')
  assert.equal(descriptor.packageName, 'ds-bot-bitwarden-secrets')
  assert.equal(descriptor.supportsPerBot, false)

  const seen = []
  const makeHost = () => ({ registerSecretProvider(driver) { seen.push(driver); return () => { seen.push('disposed') } } })
  const first = descriptor.mount(makeHost())
  assert.equal(seen.length, 1)
  assert.equal(seen[0].kind, 'bitwarden')
  assert.equal(typeof first.dispose, 'function')
  first.dispose()
  assert.equal(seen.at(-1), 'disposed')

  const second = descriptor.mount(makeHost())
  assert.equal(seen.filter(value => value !== 'disposed').length, 2)
  assert.notEqual(seen[0], seen[2], 'each mount creates a fresh driver')
  assert.equal(typeof second.dispose, 'function')

  assert.throws(() => descriptor.mount({}), /does not support secret provider plugins/)
})
