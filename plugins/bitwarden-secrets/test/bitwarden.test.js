import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import * as bitwardenPlugin from '../index.js'
import { apply, createBitwardenPluginDescriptor } from '../index.js'
import { findExecutable, launchOf } from '../bitwarden-cli.js'
import { createBitwardenDriver, isBitwardenReference, parseBitwardenReference, validateBitwardenConfig } from '../bitwarden.js'

const fresh = () => `bwval-${Math.random().toString(36).slice(2)}-${Date.now()}`

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

function writeFakeCli(dir, kind) {
  const statePath = join(dir, `${kind}-state.json`)
  const logPath = join(dir, `${kind}-calls.jsonl`)
  const finishedPath = join(dir, `${kind}-finished.jsonl`)
  const jsPath = join(dir, `fake-${kind}.mjs`)
  if (existsSync(logPath)) rmSync(logPath, { force: true })
  if (existsSync(finishedPath)) rmSync(finishedPath, { force: true })
  writeFileSync(statePath, JSON.stringify({
    status: 'unlocked',
    email: 'user@example.com',
    serverUrl: 'https://vault.example.com',
    sessionKey: 'fake-session-key',
    masterPassword: 'fake-master-pass',
    items: [],
    totp: {},
    hangMs: 0,
    hangMsFor: {},
  }))
  writeFileSync(jsPath, `
import { appendFileSync, readFileSync } from 'node:fs'

const state = JSON.parse(readFileSync(${JSON.stringify(statePath)}, 'utf8'))
const args = process.argv.slice(2)
const cmd = args[0]
appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ args, masterEnv: process.env.DS_BOT_BW_MASTER_PASSWORD === state.masterPassword, hasMasterEnv: process.env.DS_BOT_BW_MASTER_PASSWORD !== undefined, hasSession: process.env.BW_SESSION !== undefined && process.env.BW_SESSION !== '', noInteraction: process.env.BW_NOINTERACTION, proxyKeys: Object.keys(process.env).filter(key => key.toLowerCase() === 'https_proxy').sort() }) + '\\n')
if (state.hangMs > 0) await new Promise(resolve => setTimeout(resolve, state.hangMs))
const hang = state.hangMsFor?.[cmd] ?? 0
if (hang > 0) await new Promise(resolve => setTimeout(resolve, hang))
// Reaching this line means the call survived its hang: a killed child never gets here.
appendFileSync(${JSON.stringify(finishedPath)}, JSON.stringify({ args }) + String.fromCharCode(10))

if (args.includes('--version')) { process.stdout.write('2026.1.0\\n'); process.exit(0) }
const isRbw = ${kind === 'rbw'}
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const session = flag('--session') ?? process.env.BW_SESSION ?? ''
const unlocked = isRbw ? state.status === 'unlocked' : (state.status === 'unlocked' || (state.status === 'locked' && session === state.sessionKey))

// Real rbw has no status subcommand: unlocked answers with its exit code,
// config show prints the account and server, list --raw prints summaries
// only, get <id> --raw prints the decrypted entry with login fields under
// data, and code <id> prints the current TOTP code.
if (isRbw) {
  if (cmd === 'unlocked') process.exit(state.status === 'unlocked' ? 0 : 1)
  if (cmd === 'config' && args[1] === 'show') {
    process.stdout.write(JSON.stringify({ email: state.email ?? '', base_url: state.serverUrl }))
    process.exit(0)
  }
  if (cmd === 'list') {
    if (!unlocked) { process.stderr.write('locked'); process.exit(1) }
    process.stdout.write(JSON.stringify(state.items.map(item => ({ id: item.id, type: 'login', folder: null, name: item.name, user: item.data?.username ?? item.user ?? null }))))
    process.exit(0)
  }
  if (cmd === 'get') {
    if (!unlocked || !args.includes('--raw')) process.exit(1)
    const item = state.items.find(entry => entry.id === args[1])
    if (item === undefined) process.exit(1)
    process.stdout.write(JSON.stringify(item))
    process.exit(0)
  }
  if (cmd === 'code') {
    if (!unlocked) process.exit(1)
    const value = state.totp[args[1]]
    if (value === undefined) process.exit(1)
    process.stdout.write(String(value))
    process.exit(0)
  }
  process.stderr.write('unknown ' + args.join(' '))
  process.exit(2)
}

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
  const finished = () => {
    if (!existsSync(finishedPath)) return []
    return readFileSync(finishedPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  }
  const setState = patch => {
    const cur = JSON.parse(readFileSync(statePath, 'utf8'))
    writeFileSync(statePath, JSON.stringify({ ...cur, ...patch }))
  }
  return { bin: process.execPath, binArgs: [jsPath], statePath, logPath, calls, finished, setState }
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

// The shape a decrypted `rbw get <id> --raw` entry really has: login fields,
// notes, uris and custom fields live under `data`.
function rbwItems() {
  const secret = fresh()
  return {
    secret,
    items: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'My Vault Item',
        data: {
          username: 'alice@example.com',
          'password': secret,
          notes: 'multi\nline note',
          totp: 'SEED_MUST_NOT_LEAK',
          uris: ['https://vault.example.com/login'],
          fields: [{ name: 'custom field', value: 'custom-value' }],
        },
      },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Duplicate', data: { username: 'one' } },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Duplicate', data: { username: 'two' } },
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
  rbw.setState({ items: rbwItems().items })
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

test('rbw reads summaries, decrypts each matched entry once and never returns a TOTP seed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-rbw-real-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rbw = writeFakeCli(dir, 'rbw')
  const { secret, items, totp } = rbwItems()
  rbw.setState({ status: 'unlocked', items, totp })
  const driver = createBitwardenDriver({ rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' } })
  const refs = [
    'bw://My%20Vault%20Item/password',
    'bw://My%20Vault%20Item/username',
    'bw://My%20Vault%20Item/notes',
    'bw://My%20Vault%20Item/uri',
    'bw://My%20Vault%20Item/field/custom%20field',
    'bw://My%20Vault%20Item/totp',
    'bw://11111111-1111-4111-8111-111111111111/totp',
  ]
  const out = await driver.readBatch({ backend: 'rbw' }, refs)
  assert.equal(out.get(refs[0]).value, secret)
  assert.equal(out.get(refs[1]).value, 'alice@example.com')
  assert.equal(out.get(refs[2]).value, 'multi\nline note')
  assert.equal(out.get(refs[3]).value, 'https://vault.example.com/login')
  assert.equal(out.get(refs[4]).value, 'custom-value')
  assert.equal(out.get(refs[5]).value, '123456')
  assert.equal(out.get(refs[6]).value, '123456')
  const calls = rbw.calls()
  assert.equal(calls.filter(call => call.args[0] === 'list').length, 1)
  assert.equal(calls.filter(call => call.args[0] === 'get' && call.args.includes('--raw')).length, 1, 'one decrypt per matched entry')
  assert.equal(calls.filter(call => call.args[0] === 'code').length, 2)
  assert.equal(calls.some(call => call.args[0] === 'status'), false, 'rbw has no status subcommand')
  assert.equal(calls.some(call => call.args.includes('--field')), false, 'rbw get must not mix --raw with --field')
  assert.equal(JSON.stringify([...out.values()]).includes('SEED_MUST_NOT_LEAK'), false)
  driver.dispose()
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

test('Bitwarden plugin does not export an illegal Cordis optional inject map', () => {
  assert.equal(Object.hasOwn(bitwardenPlugin, 'inject'), false)
  assert.equal(Object.hasOwn(bitwardenPlugin, 'name'), true)
  assert.equal(typeof bitwardenPlugin.apply, 'function')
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

  const noDisposer = descriptor.mount({ registerSecretProvider() {} })
  assert.equal(typeof noDisposer.dispose, 'function')
  assert.doesNotThrow(() => noDisposer.dispose())

  assert.throws(() => descriptor.mount({}), /does not support secret provider plugins/)
})

test('Bitwarden session generation discards late unlock, status and readBatch results', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-generation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked', hangMsFor: { unlock: 300 } })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  const unlocking = driver.unlock({ backend: 'bw' }, 'fake-master-pass')
  // A session change now kills the in-flight unlock at once, so the rejection is
  // observed before lock() runs instead of becoming an unhandled rejection.
  unlocking.catch(() => {})
  await waitFor(() => fake.calls().some(call => call.args[0] === 'unlock'))
  const locked = await driver.lock({ backend: 'bw' })
  assert.equal(locked.state, 'locked')
  await assert.rejects(() => unlocking, error => error.code === 'BITWARDEN_SESSION_CHANGED')
  assert.equal((await driver.status({ backend: 'bw' })).state, 'locked')
  driver.dispose()

  const fakeDispose = writeFakeCli(dir, 'bw')
  fakeDispose.setState({ status: 'locked', hangMsFor: { unlock: 250 } })
  const disposedDriver = createBitwardenDriver({ bwBin: fakeDispose.bin, bwBinArgs: fakeDispose.binArgs, env: { BW_SESSION: '' } })
  const lateUnlock = disposedDriver.unlock({ backend: 'bw' }, 'fake-master-pass')
  lateUnlock.catch(() => {})
  await waitFor(() => fakeDispose.calls().some(call => call.args[0] === 'unlock'))
  disposedDriver.dispose()
  await assert.rejects(() => lateUnlock, error => error.code === 'BITWARDEN_DRIVER_DISPOSED')
  assert.equal((await disposedDriver.status({ backend: 'bw' })).state, 'unavailable')

  const fakeStatus = writeFakeCli(dir, 'bw')
  const { items, totp } = bwItems()
  fakeStatus.setState({ status: 'unlocked', items, totp, hangMsFor: { status: 250 } })
  const statusDriver = createBitwardenDriver({ bwBin: fakeStatus.bin, bwBinArgs: fakeStatus.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const statusPromise = statusDriver.status({ backend: 'bw' })
  await waitFor(() => fakeStatus.calls().some(call => call.args[0] === 'status'))
  statusDriver.clearSession()
  const stale = await statusPromise
  assert.equal(stale.state, 'locked')
  assert.equal(stale.code, 'BITWARDEN_SESSION_CHANGED')

  statusDriver.reset()
  fakeStatus.setState({ hangMsFor: { list: 250 } })
  const reading = statusDriver.readBatch({ backend: 'bw' }, ['bw://My%20Vault%20Item/username'])
  reading.catch(() => {})
  await waitFor(() => fakeStatus.calls().some(call => call.args[0] === 'list'))
  statusDriver.clearSession()
  await assert.rejects(() => reading, error => error.code === 'BITWARDEN_SESSION_CHANGED')
  statusDriver.dispose()
})

test('Bitwarden auto backend probe aborted does not cache a backend choice', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-abort-probe-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked', hangMsFor: { '--version': 300 } })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  const controller = new AbortController()
  const first = driver.status({ backend: 'auto' }, { signal: controller.signal })
  await waitFor(() => fake.calls().some(call => call.args.includes('--version')))
  controller.abort()
  const aborted = await first
  assert.equal(aborted.state, 'error')
  assert.equal(aborted.code, 'ABORT_ERR')
  const versionsBefore = fake.calls().filter(call => call.args.includes('--version')).length
  fake.setState({ hangMsFor: {}, status: 'locked' })
  const second = await driver.status({ backend: 'auto' })
  assert.equal(second.backend, 'bw')
  assert.equal(second.state, 'locked')
  const versionsAfter = fake.calls().filter(call => call.args.includes('--version')).length
  assert.equal(versionsAfter > versionsBefore, true, 'an aborted probe must not cache bw')
  driver.dispose()
})

test('Bitwarden bw TOTP ignores numeric login.totp seeds and computes codes via CLI', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-totp-seed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  const id = '11111111-1111-4111-8111-111111111111'
  fake.setState({
    status: 'unlocked',
    items: [{ id, name: 'Seed Item', login: { username: 'u', totp: '12345678' } }],
    totp: { [id]: '654321' },
  })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const out = await driver.readBatch({ backend: 'bw' }, ['bw://Seed%20Item/totp'])
  assert.equal(out.get('bw://Seed%20Item/totp').value, '654321')
  assert.equal(fake.calls().some(call => call.args[0] === 'get' && call.args[1] === 'totp'), true)
  driver.dispose()
})

test('Bitwarden totpFor validates code format and propagates abort', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-totp-abort-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({
    status: 'unlocked',
    items: [
      { id: 'id-invalid', name: 'Invalid', login: {} },
      { id: 'id-slow', name: 'Slow', login: {} },
    ],
    totp: { 'id-invalid': 'not-a-code', 'id-slow': '654321' },
  })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const invalid = await driver.readBatch({ backend: 'bw' }, ['bw://Invalid/totp'])
  assert.equal(invalid.get('bw://Invalid/totp').ok, false)
  assert.equal(invalid.get('bw://Invalid/totp').error.code, 'BITWARDEN_INVALID_TOTP')

  fake.setState({ hangMsFor: { get: 300 } })
  const controller = new AbortController()
  const reading = driver.readBatch({ backend: 'bw' }, ['bw://Slow/totp'], controller.signal)
  await waitFor(() => fake.calls().some(call => call.args[0] === 'get' && call.args[2] === 'id-slow'))
  controller.abort()
  await assert.rejects(() => reading, error => error.code === 'ABORT_ERR')
  driver.dispose()
})

test('Bitwarden UUID references match item ids case-insensitively while names stay exact', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-uuid-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  const id = 'ABCDEF12-3456-4789-8ABC-DEF012345678'
  fake.setState({
    status: 'unlocked',
    items: [{ id, name: 'Exact Name', login: { username: 'uuid-user' } }],
  })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const lowerRef = `bw://${id.toLowerCase()}/username`
  const out = await driver.readBatch({ backend: 'bw' }, [lowerRef, 'bw://exact%20name/username', 'bw://Exact%20Name/username'])
  assert.equal(out.get(lowerRef).value, 'uuid-user')
  assert.equal(out.get('bw://exact%20name/username').error.code, 'BITWARDEN_ITEM_NOT_FOUND')
  assert.equal(out.get('bw://Exact%20Name/username').value, 'uuid-user')
  driver.dispose()
})

test('Bitwarden CLI lookup and launch respect injected env and only unwrap Node shims', () => {
  const env = { Path: '  "C:\\Tools" ; C:\\Other  ', PATHEXT: '.CMD;.EXE', ComSpec: 'C:\\Windows\\System32\\cmd.exe' }
  const seen = []
  const found = findExecutable('bw', {
    platform: 'win32',
    env,
    isFile: path => { seen.push(path); return path === 'C:\\Tools\\bw.cmd' },
  })
  assert.equal(found, 'C:\\Tools\\bw.cmd')
  assert.equal(seen.includes('C:\\Tools\\bw.cmd'), true)

  const shimPath = 'C:\\Tools\\bw.cmd'
  const shim = '@echo off\r\nSET "_prog=node"\r\n"%_prog%"  "%~dp0\\cli.js" %*\r\n'
  const findCalls = []
  const launch = launchOf(shimPath, ['status'], {
    platform: 'win32',
    env,
    readFile: () => shim,
    exists: path => path === 'C:\\Tools\\cli.js',
    find: (name, options) => { findCalls.push([name, options?.env]); return 'C:\\Node\\node.exe' },
  })
  assert.equal(launch.file, 'C:\\Node\\node.exe')
  assert.deepEqual(launch.args, ['C:\\Tools\\cli.js', 'status'])
  assert.deepEqual(findCalls, [['node', env]])

  const customPath = 'C:\\Tools\\custom.cmd'
  const custom = '@echo off\r\n"C:\\Program Files\\MyTool.exe" "C:\\Some Dir\\arg.txt" %*\r\n'
  const fallback = launchOf(customPath, ['status'], {
    platform: 'win32',
    env,
    readFile: () => custom,
    exists: path => path === customPath,
    find: () => 'C:\\Node\\node.exe',
  })
  assert.equal(fallback.file, env.ComSpec)
  assert.deepEqual(fallback.args.slice(0, 3), ['/d', '/s', '/c'])
  assert.match(fallback.args[3], /custom\.cmd/)

  assert.throws(() => launchOf('C:\\Missing\\bw.cmd', [], {
    platform: 'win32',
    env,
    readFile: () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }) },
    exists: () => false,
  }), error => error.code === 'BITWARDEN_CLI_NOT_FOUND')
})

test('Bitwarden driver resolves the CLI through the merged injected env on Windows', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-env-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  writeFileSync(join(dir, 'bw.cmd'), `@echo off\r\n"${process.execPath}" "${fake.binArgs[0]}" %*\r\n`)
  fake.setState({ status: 'locked' })
  const driver = createBitwardenDriver({ bwBin: 'bw', env: { PATH: dir, BW_SESSION: '' } })
  const view = await driver.status({ backend: 'bw' })
  assert.equal(view.state, 'locked')
  assert.equal(fake.calls().some(call => call.args[0] === 'status'), true)
  driver.dispose()

  const missingDriver = createBitwardenDriver({ bwBin: join(dir, 'missing.cmd'), env: { BW_SESSION: '' } })
  const missing = await missingDriver.status({ backend: 'bw' })
  assert.equal(missing.state, 'unavailable')
  assert.equal(missing.code, 'BITWARDEN_CLI_NOT_FOUND')
  missingDriver.dispose()
})

test('findExecutable probes POSIX candidates by execute bit and expands the home directory', () => {
  const probed = []
  const shadow = join('/shadow', 'bw')
  const real = join('/real', 'bw')
  const found = findExecutable('bw', {
    platform: 'linux',
    env: { PATH: '/shadow:/real' },
    isExecutable: path => { probed.push(path); return path === real },
  })
  assert.equal(found, real)
  assert.equal(probed.includes(shadow), true, 'a non-executable file must not stop the search')

  const home = join(homedir(), 'bin', 'bw')
  assert.equal(findExecutable('~/bin/bw', { platform: 'linux', env: {}, isExecutable: path => path === home }), home)
})

test('the driver resolves a bare CLI name through the POSIX fallbacks and the home directory', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-posix-'))
  const previousHome = process.env.HOME
  t.after(() => {
    if (previousHome === undefined) delete process.env.HOME
    else process.env.HOME = previousHome
    rmSync(dir, { recursive: true, force: true })
  })
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked' })
  const home = join(dir, 'home')
  const binDir = join(home, 'bin')
  mkdirSync(binDir, { recursive: true })
  const launcher = join(binDir, 'bw')
  writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${fake.binArgs[0]}" "$@"\n`)
  chmodSync(launcher, 0o755)
  // A same-named file without the execute bit earlier in PATH must not shadow it.
  const shadow = join(dir, 'shadow')
  mkdirSync(shadow)
  writeFileSync(join(shadow, 'bw'), 'not a program\n', { mode: 0o644 })
  process.env.HOME = home

  // A thin PATH, as when a desktop app starts without a login shell.
  const bare = createBitwardenDriver({ bwBin: 'bw', env: { PATH: shadow, BW_SESSION: '' } })
  assert.equal((await bare.status({ backend: 'bw' })).state, 'locked')
  assert.equal(fake.calls().some(call => call.args[0] === 'status'), true)
  bare.dispose()

  const tilde = createBitwardenDriver({ bwBin: '~/bin/bw', env: { PATH: shadow, BW_SESSION: '' } })
  assert.equal((await tilde.status({ backend: 'bw' })).state, 'locked')
  tilde.dispose()
})

test('a mixed-case BW_SESSION is read, passed on and cleared case-insensitively', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-case-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'unlocked' })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { bw_session: 'fake-session-key' } })
  const ready = await driver.status({ backend: 'bw' })
  assert.equal(ready.state, 'ready')
  assert.equal(fake.calls().at(-1).hasSession, true)
  const locked = await driver.lock({ backend: 'bw' })
  assert.equal(locked.state, 'locked')
  assert.equal(fake.calls().at(-1).hasSession, false, 'a mixed-case session must not survive clearSession')
  driver.dispose()
})

test('only the unlock child receives the master secret environment variable', async (t) => {
  for (const key of ['DS_BOT_BW_MASTER_PASSWORD', 'ds_bot_bw_master_password']) {
    const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-master-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const fake = writeFakeCli(dir, 'bw')
    fake.setState({ status: 'locked' })
    const driver = createBitwardenDriver({
      bwBin: fake.bin,
      bwBinArgs: fake.binArgs,
      env: { BW_SESSION: '', [key]: 'inherited-master' },
    })
    const locked = await driver.status({ backend: 'bw' })
    assert.equal(locked.state, 'locked')
    assert.equal(fake.calls().every(call => call.hasMasterEnv === false), true, `${key} must not reach a status child`)
    const unlocked = await driver.unlock({ backend: 'bw' }, 'fake-master-pass')
    assert.equal(unlocked.state, 'ready')
    const unlockCall = fake.calls().find(call => call.args[0] === 'unlock')
    assert.equal(unlockCall.hasMasterEnv, true)
    assert.equal(unlockCall.masterEnv, true)
    assert.equal(fake.calls().filter(call => call.args[0] === 'status').every(call => call.hasMasterEnv === false), true)
    driver.dispose()
  }
})

test('totpFor refuses an unsafe item id from the vault payload', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-itemid-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({
    status: 'unlocked',
    items: [
      { id: '--clipboard', name: 'Option' },
      { id: '', name: 'Empty' },
      { id: 42, name: 'Numeric' },
      { id: 'bad\nid', name: 'Control' },
      { id: 'safe-id', name: 'Safe' },
    ],
    totp: { 'safe-id': '123456' },
  })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: 'fake-session-key' } })
  const unsafe = ['bw://Option/totp', 'bw://Empty/totp', 'bw://Numeric/totp', 'bw://Control/totp']
  const out = await driver.readBatch({ backend: 'bw' }, [...unsafe, 'bw://Safe/totp'])
  for (const reference of unsafe) {
    assert.equal(out.get(reference).ok, false, reference)
    assert.equal(out.get(reference).error.code, 'BITWARDEN_INVALID_ITEM_ID', reference)
  }
  assert.equal(out.get('bw://Safe/totp').value, '123456')
  const getCalls = fake.calls().filter(call => call.args[0] === 'get')
  assert.equal(getCalls.length, 1)
  assert.equal(getCalls[0].args.includes('--clipboard'), false, 'an option-looking id must never reach argv')
  driver.dispose()
})

test('a session change kills the CLI children still running under the old generation', async (t) => {
  const cases = [
    { name: 'clearSession', act: driver => driver.clearSession(), code: 'BITWARDEN_SESSION_CHANGED' },
    { name: 'reset', act: driver => driver.reset(), code: 'BITWARDEN_SESSION_CHANGED' },
    { name: 'dispose', act: driver => driver.dispose(), code: 'BITWARDEN_DRIVER_DISPOSED' },
  ]
  for (const { name, act, code } of cases) {
    const dir = mkdtempSync(join(tmpdir(), `dsb-bw-kill-${name}-`))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const fake = writeFakeCli(dir, 'bw')
    // The hang is far longer than the abort budget, so only a real cancellation
    // settles this call in time.
    fake.setState({ status: 'locked', hangMsFor: { unlock: 20_000 } })
    const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' }, timeoutMs: 60_000 })
    const started = Date.now()
    const unlocking = driver.unlock({ backend: 'bw' }, 'fake-master-pass').then(() => null, error => error)
    await waitFor(() => fake.calls().some(call => call.args[0] === 'unlock'), 30_000)
    act(driver)
    const error = await unlocking
    assert.equal(error?.code, code, name)
    assert.equal(Date.now() - started < 10_000, true, `${name} must abort the in-flight child instead of waiting for it`)
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal(fake.finished().length, 0, `${name} must leave no child running`)
    driver.dispose()
  }
})

test('rbw status probes unlocked and config show instead of a status subcommand', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-rbw-status-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rbw = writeFakeCli(dir, 'rbw')
  rbw.setState({ status: 'unlocked', email: 'user@example.com', serverUrl: 'https://vault.example.com' })
  const driver = createBitwardenDriver({ rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' } })
  const ready = await driver.status({ backend: 'rbw' })
  assert.equal(ready.state, 'ready')
  assert.equal(ready.serverUrl, 'https://vault.example.com')
  const calls = rbw.calls()
  assert.equal(calls.some(call => call.args[0] === 'status'), false, 'rbw has no status subcommand')
  assert.equal(calls.some(call => call.args[0] === 'unlocked'), true)
  assert.equal(calls.some(call => call.args[0] === 'config' && call.args[1] === 'show'), true)

  rbw.setState({ status: 'locked' })
  assert.equal((await driver.status({ backend: 'rbw' })).state, 'locked')

  rbw.setState({ email: '' })
  assert.equal((await driver.status({ backend: 'rbw' })).state, 'unauthenticated')

  rbw.setState({ email: 'user@example.com', serverUrl: 'https://other.example.com' })
  assert.equal((await driver.status({ backend: 'rbw', serverUrl: 'https://vault.example.com' })).state, 'server-mismatch')
  driver.dispose()
})

test('a POSIX child keeps both spellings of a case-variant variable', { skip: process.platform === 'win32' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-posix-env-'))
  const saved = { upper: process.env.HTTPS_PROXY, lower: process.env.https_proxy }
  process.env.HTTPS_PROXY = 'http://upper.proxy'
  process.env.https_proxy = 'http://lower.proxy'
  t.after(() => {
    if (saved.upper === undefined) delete process.env.HTTPS_PROXY
    else process.env.HTTPS_PROXY = saved.upper
    if (saved.lower === undefined) delete process.env.https_proxy
    else process.env.https_proxy = saved.lower
    rmSync(dir, { recursive: true, force: true })
  })
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked' })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  await driver.status({ backend: 'bw' })
  assert.deepEqual(fake.calls().at(-1).proxyKeys, ['HTTPS_PROXY', 'https_proxy'])
  driver.dispose()
})

test('every CLI child runs non-interactively', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-nointeraction-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked' })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' } })
  await driver.status({ backend: 'bw' })
  await driver.unlock({ backend: 'bw' }, 'fake-master-pass')
  assert.equal(fake.calls().length > 0, true)
  assert.equal(fake.calls().every(call => call.noInteraction === 'true'), true, 'every child must run non-interactively')
  driver.dispose()
})

test('a session change during the lock probe reports the change and keeps the new generation attached', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-lock-guard-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rbw = writeFakeCli(dir, 'rbw')
  rbw.setState({ status: 'unlocked', hangMsFor: { '--version': 20_000 } })
  const driver = createBitwardenDriver({ bwBin: join(dir, 'missing-bw'), rbwBin: rbw.bin, rbwBinArgs: rbw.binArgs, env: { BW_SESSION: '' }, timeoutMs: 60_000 })
  const locking = driver.lock({ backend: 'auto' })
  locking.catch(() => {})
  await waitFor(() => rbw.calls().some(call => call.args.includes('--version')), 30_000)
  driver.reset()
  await assert.rejects(() => locking, error => error.code === 'BITWARDEN_SESSION_CHANGED')
  rbw.setState({ hangMsFor: {} })
  const view = await driver.status({ backend: 'rbw' })
  assert.equal(view.code, undefined, 'a stale probe must not detach the new generation')
  assert.equal(view.state, 'ready')
  driver.dispose()
})

test('a session change during the unlock probe reports the change, not an abort', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-bw-unlock-guard-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = writeFakeCli(dir, 'bw')
  fake.setState({ status: 'locked', hangMsFor: { '--version': 20_000 } })
  const driver = createBitwardenDriver({ bwBin: fake.bin, bwBinArgs: fake.binArgs, env: { BW_SESSION: '' }, timeoutMs: 60_000 })
  const unlocking = driver.unlock({ backend: 'auto' }, 'fake-master-pass')
  unlocking.catch(() => {})
  await waitFor(() => fake.calls().some(call => call.args.includes('--version')), 30_000)
  driver.clearSession()
  await assert.rejects(() => unlocking, error => error.code === 'BITWARDEN_SESSION_CHANGED')
  driver.dispose()
})

test('a hot-reloaded dsBotPlugins service gets a fresh registration', () => {
  const events = []
  let service = { registerPlugin(spec) { events.push(`register:${spec.id}`); return () => events.push('unregister') } }
  let listener
  const ctx = {
    get: name => name === 'dsBotPlugins' ? service : undefined,
    on: (name, fn) => { if (name === 'internal/service') listener = fn; return () => {} },
    effect: run => { run() },
  }
  apply(ctx)
  assert.deepEqual(events, ['register:ext:bitwarden-secrets'])
  service = { registerPlugin(spec) { events.push(`re-register:${spec.id}`); return () => events.push('re-unregister') } }
  listener('dsBotPlugins')
  assert.deepEqual(events, ['register:ext:bitwarden-secrets', 'unregister', 're-register:ext:bitwarden-secrets'])
  listener('dsBotPlugins')
  assert.equal(events.length, 3, 'the same instance must not register twice')
})
