// Bitwarden / Vaultwarden external secret provider (`bw://<item>/<field>`).
// The driver owns the only copy of the CLI session: an existing BW_SESSION from the
// host environment, or a session key produced by an in-memory unlock. The master
// password is handed to the unlock child through its private environment and is
// never written anywhere, put in argv, or kept after the call.
import { spawn } from 'node:child_process'
import { findExecutable, launchOf } from './bitwarden-cli.js'

export const BITWARDEN_KIND = 'bitwarden'
export const BITWARDEN_LABEL = 'Bitwarden'
export const BITWARDEN_REFERENCE_PREFIX = 'bw://'
export const BITWARDEN_REFERENCE_HINT = 'bw://item-id/password'
export const BITWARDEN_CONFIG_FIELDS = Object.freeze([
  {
    key: 'backend',
    label: 'Backend',
    type: 'enum',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'bw', label: 'bw CLI' },
      { value: 'rbw', label: 'rbw CLI' },
    ],
    default: 'auto',
  },
  {
    key: 'serverUrl',
    label: 'Server URL',
    type: 'https-url',
    placeholder: 'https://vault.example.com',
    hint: 'Optional. Must match the server the CLI is logged in to.',
  },
])
export const BITWARDEN_TIMEOUT_MS = 30_000
const KILL_GRACE_MS = 500
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const MAX_REFERENCE_LENGTH = 512
const MAX_MASTER_PASSWORD_LENGTH = 4096
const MASTER_PASSWORD_ENV = 'DS_BOT_BW_MASTER_PASSWORD'

const PASSWORD_FIELD = 'password'
const BUILTIN_FIELDS = new Set([PASSWORD_FIELD, 'username', 'notes', 'uri', 'totp'])

const SHELL_META = '!&()*;<>?[]^`{|}~$\'"#'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function hasControlChars(value) {
  for (const ch of value) {
    const code = ch.codePointAt(0)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function hasShellMeta(value) {
  for (const ch of value) {
    if (SHELL_META.includes(ch)) return true
  }
  return false
}

function decodeSegment(raw) {
  if (typeof raw !== 'string' || raw === '') return null
  let decoded
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (decoded === '' || decoded === '.' || decoded === '..' || decoded.includes('..')) return null
  if (decoded.includes('/') || decoded.includes('\\')) return null
  if (hasControlChars(decoded)) return null
  if (decoded.startsWith('-')) return null
  if (hasShellMeta(decoded)) return null
  // A decoded percent can only be a literal or a double-encoded escape; neither is a name.
  if (decoded.includes('%')) return null
  try {
    // Only the canonical spelling (the exact output of encodeURIComponent) is accepted.
    if (encodeURIComponent(decoded) !== raw) return null
  } catch {
    return null
  }
  return decoded
}

/**
 * Parse a `bw://<item>/<field>` or `bw://<item>/field/<name>` reference.
 * Returns null for every non-canonical or unsafe spelling.
 */
export function parseBitwardenReference(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_REFERENCE_LENGTH) return null
  if (!value.startsWith('bw://')) return null
  const parts = value.slice(5).split('/')
  if (parts.length === 2) {
    const item = decodeSegment(parts[0])
    const field = decodeSegment(parts[1])
    if (item === null || field === null || !BUILTIN_FIELDS.has(field)) return null
    return { item, field, custom: false }
  }
  if (parts.length === 3 && parts[1] === 'field') {
    const item = decodeSegment(parts[0])
    const field = decodeSegment(parts[2])
    if (item === null || field === null) return null
    return { item, field, custom: true }
  }
  return null
}

export function isBitwardenReference(value) {
  return parseBitwardenReference(value) !== null
}

export function normalizeBitwardenServerUrl(raw) {
  if (typeof raw !== 'string') throw new Error('Bitwarden server URL must be a string.')
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 2048 || hasControlChars(trimmed) || /\s/.test(trimmed)) {
    throw new Error('Invalid Bitwarden server URL.')
  }
  let url
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error('Invalid Bitwarden server URL.')
  }
  if (url.protocol !== 'https:') throw new Error('Bitwarden server URL must use https.')
  if (url.username !== '' || url['password'] !== '') throw new Error('Bitwarden server URL cannot contain credentials.')
  if (url.search !== '' || url.hash !== '') throw new Error('Bitwarden server URL cannot contain a query or fragment.')
  if (url.hostname === '') throw new Error('Invalid Bitwarden server URL.')
  const pathname = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')
  return `${url.origin}${pathname}`
}

export function validateBitwardenConfig(config) {
  if (config === undefined || config === null) return { backend: 'auto' }
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Bitwarden configuration must be an object.')
  }
  const backend = config.backend === undefined || config.backend === null ? 'auto' : config.backend
  if (backend !== 'auto' && backend !== 'bw' && backend !== 'rbw') {
    throw new Error('Bitwarden backend must be auto, bw, or rbw.')
  }
  if (config.serverUrl === undefined || config.serverUrl === null || config.serverUrl === '') return { backend }
  return { backend, serverUrl: normalizeBitwardenServerUrl(config.serverUrl) }
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false, stdio: 'ignore', windowsHide: true })
      killer.unref?.()
    } catch {}
    try { child.kill() } catch {}
    return
  }
  try { child.kill('SIGTERM') } catch {}
  const force = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try { child.kill('SIGKILL') } catch {}
    }
  }, KILL_GRACE_MS)
  force.unref?.()
}

// Windows environment names are case-insensitive, so every read, write and delete
// of a child environment entry has to match the name case-insensitively.
function envKeysOf(env, name) {
  const upper = name.toUpperCase()
  return Object.keys(env).filter(key => key.toUpperCase() === upper)
}

function readEnv(env, name) {
  let found
  for (const key of envKeysOf(env, name)) found = env[key]
  return found
}

function deleteEnv(env, name) {
  for (const key of envKeysOf(env, name)) delete env[key]
}

function writeEnv(env, name, value) {
  deleteEnv(env, name)
  env[name] = value
}

function cliError(message, code, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra })
}

function runBitwardenCli(bin, args, { timeoutMs, signals = [], env }) {
  return new Promise((resolve, reject) => {
    const live = signals.filter(signal => signal !== undefined && signal !== null)
    if (live.some(signal => signal.aborted)) {
      reject(cliError('Bitwarden CLI call was aborted.', 'ABORT_ERR'))
      return
    }
    if (timeoutMs <= 0) {
      reject(cliError('Bitwarden CLI timed out.', 'BITWARDEN_CLI_TIMEOUT'))
      return
    }
    let settled = false
    let timedOut = false
    let aborted = false
    let overflowed = false
    let stdoutBytes = 0
    const stdoutChunks = []
    let launch
    try {
      // Every platform resolves through PATH and the POSIX fallbacks, so a bare
      // `bw` finds a Homebrew or ~/bin install even when the host PATH is thin.
      const resolvedBin = findExecutable(bin, { env }) ?? bin
      launch = launchOf(resolvedBin, args, { env })
    } catch (error) {
      reject(cliError('Bitwarden CLI could not start.', error?.code ?? 'BITWARDEN_CLI_SPAWN_ERROR'))
      return
    }
    const child = spawn(launch.file, launch.args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      ...launch.options,
      env,
    })
    const cleanup = () => {
      clearTimeout(timer)
      for (const signal of live) signal.removeEventListener?.('abort', onAbort)
    }
    const finish = (error, value) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve(value)
    }
    const onAbort = () => {
      aborted = true
      killProcessTree(child)
    }
    for (const signal of live) signal.addEventListener?.('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child)
    }, timeoutMs)
    timer.unref?.()
    child.stdout.on('data', (chunk) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        overflowed = true
        killProcessTree(child)
        return
      }
      stdoutChunks.push(chunk)
    })
    child.stderr.on('data', () => {}) // Never read or echo CLI stderr: it may carry account data.
    child.on('error', (error) => {
      if (error?.code === 'ENOENT') {
        finish(cliError('Bitwarden CLI was not found in PATH.', 'BITWARDEN_CLI_NOT_FOUND'))
        return
      }
      finish(cliError('Bitwarden CLI could not start.', error?.code ?? 'BITWARDEN_CLI_SPAWN_ERROR'))
    })
    child.on('close', (code) => {
      if (aborted) return finish(cliError('Bitwarden CLI call was aborted.', 'ABORT_ERR'))
      if (timedOut) return finish(cliError('Bitwarden CLI timed out.', 'BITWARDEN_CLI_TIMEOUT'))
      if (overflowed) return finish(cliError('Bitwarden CLI output exceeded the size limit.', 'BITWARDEN_CLI_OUTPUT_LIMIT'))
      if (code !== 0) return finish(cliError('Bitwarden CLI failed.', 'BITWARDEN_CLI_FAILED', { exitCode: code }))
      finish(null, Buffer.concat(stdoutChunks).toString('utf8'))
    })
  })
}

function parseJson(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function normaliseReportedServer(raw) {
  try {
    return normalizeBitwardenServerUrl(raw)
  } catch {
    return null
  }
}

function viewOf(normalized, state, extra = {}) {
  return {
    providerId: BITWARDEN_KIND,
    state,
    backend: extra.backend ?? null,
    configuredBackend: normalized.backend,
    serverUrl: extra.serverUrl ?? normalized.serverUrl ?? null,
    canUnlock: extra.canUnlock === true,
    ...(extra.code ? { code: extra.code } : {}),
  }
}

/**
 * The Bitwarden driver. Besides the secret-provider driver contract
 * (`kind/label/isReference/validateConfig/readBatch`) it exposes the session
 * lifecycle host-side callers (and PR2) reuse: `status`, `unlock`, `lock`, `dispose`.
 */
export function createBitwardenDriver({
  bwBin = () => process.env.DS_BOT_BW_BIN || 'bw',
  bwBinArgs = [],
  rbwBin = () => process.env.DS_BOT_RBW_BIN || 'rbw',
  rbwBinArgs = [],
  timeoutMs = BITWARDEN_TIMEOUT_MS,
  env,
} = {}) {
  const resolveBw = () => (typeof bwBin === 'function' ? bwBin() : bwBin)
  const resolveRbw = () => (typeof rbwBin === 'function' ? rbwBin() : rbwBin)
  const prefixBw = Array.isArray(bwBinArgs) ? bwBinArgs.map(String) : []
  const prefixRbw = Array.isArray(rbwBinArgs) ? rbwBinArgs.map(String) : []
  const baseEnv = () => {
    const extra = typeof env === 'function' ? env() : env
    // Copying the parent environment into a plain object makes lookups
    // case-sensitive, so each name is written through a case-insensitive
    // delete-first pass that keeps exactly one spelling per variable.
    const next = {}
    for (const [key, value] of Object.entries(process.env)) writeEnv(next, key, value)
    if (extra) {
      for (const [key, value] of Object.entries(extra)) writeEnv(next, key, value)
    }
    return next
  }

  let selection = null
  let memorySession = ''
  let suppressEnvSession = false
  let rbwDetached = false
  let disposed = false
  let sessionGeneration = 0
  let generationAbort = new AbortController()
  // Every session change aborts the generation that was current, which kills the
  // CLI children started under it instead of leaving them running with the
  // unlock secret in their environment.
  const advanceGeneration = () => {
    sessionGeneration += 1
    generationAbort.abort()
    generationAbort = new AbortController()
  }

  const sessionIsCurrent = generation => !disposed && generation === sessionGeneration
  const sessionChangedError = () => disposed
    ? cliError('Bitwarden driver is disposed.', 'BITWARDEN_DRIVER_DISPOSED')
    : cliError('Bitwarden session changed during the operation.', 'BITWARDEN_SESSION_CHANGED')
  const staleStatusView = (normalized, backend, generation) => {
    if (disposed) return viewOf(normalized, 'unavailable', { code: 'BITWARDEN_DRIVER_DISPOSED' })
    if (generation === sessionGeneration) return undefined
    return viewOf(normalized, 'locked', { backend: backend ?? null, canUnlock: backend === 'bw' && !disposed, code: 'BITWARDEN_SESSION_CHANGED' })
  }
  const abortError = () => cliError('Bitwarden CLI call was aborted.', 'ABORT_ERR')

  const envSession = (source = baseEnv()) => {
    if (suppressEnvSession) return ''
    const value = readEnv(source, 'BW_SESSION')
    return typeof value === 'string' ? value : ''
  }
  const sessionOf = source => (memorySession !== '' ? memorySession : envSession(source))

  const childEnv = (extra = {}) => {
    const next = baseEnv()
    const session = sessionOf(next)
    // The master secret reaches only the unlock child that asks for it by name.
    deleteEnv(next, MASTER_PASSWORD_ENV)
    for (const [key, value] of Object.entries(extra)) writeEnv(next, key, value)
    if (session !== '') writeEnv(next, 'BW_SESSION', session)
    else deleteEnv(next, 'BW_SESSION')
    return next
  }

  const runBw = (args, options = {}) => runBitwardenCli(resolveBw(), [...prefixBw, ...args], {
    timeoutMs: options.timeoutMs ?? timeoutMs,
    signals: [options.signal, generationAbort.signal],
    env: childEnv(options.extraEnv),
  })
  const runRbw = (args, options = {}) => runBitwardenCli(resolveRbw(), [...prefixRbw, ...args], {
    timeoutMs: options.timeoutMs ?? timeoutMs,
    signals: [options.signal, generationAbort.signal],
    env: childEnv(options.extraEnv),
  })

  async function versionWorks(run) {
    try {
      await run(['--version'], { timeoutMs: Math.min(timeoutMs, 5000) })
      return true
    } catch (error) {
      if (error?.code === 'ABORT_ERR') throw error
      if (error?.code === 'BITWARDEN_CLI_NOT_FOUND') return false
      // A binary that exists but cannot answer is still the chosen backend: do not
      // silently try another one because a probe failed.
      return true
    }
  }

  async function chooseBackend(normalized, signal) {
    if (signal?.aborted) throw abortError()
    if (normalized.backend === 'bw' || normalized.backend === 'rbw') return normalized.backend
    const key = JSON.stringify([normalized.backend, normalized.serverUrl ?? ''])
    if (selection !== null && selection.key === key) return selection.backend
    if (await versionWorks(args => runBw(args, { signal }))) {
      if (signal?.aborted) throw abortError()
      selection = { key, backend: 'bw' }
      return 'bw'
    }
    if (await versionWorks(args => runRbw(args, { signal }))) {
      if (signal?.aborted) throw abortError()
      selection = { key, backend: 'rbw' }
      return 'rbw'
    }
    return null
  }

  function stateFromProbe(normalized, backend, probe, rawServer) {
    const reported = rawServer === undefined || rawServer === null ? null : normaliseReportedServer(rawServer)
    const serverUrl = normalized.serverUrl ?? reported ?? null
    if (normalized.serverUrl && reported !== normalized.serverUrl) {
      return viewOf(normalized, 'server-mismatch', { backend, serverUrl, code: 'BITWARDEN_SERVER_MISMATCH' })
    }
    if (probe === 'unlocked') return viewOf(normalized, 'ready', { backend, serverUrl })
    if (probe === 'locked') return viewOf(normalized, 'locked', { backend, serverUrl, canUnlock: backend === 'bw' && !disposed })
    if (probe === 'unauthenticated') return viewOf(normalized, 'unauthenticated', { backend, serverUrl })
    return viewOf(normalized, 'error', { backend, serverUrl, code: 'BITWARDEN_INVALID_STATUS' })
  }

  async function bwStatus(normalized, signal, generation = sessionGeneration) {
    let raw
    try {
      // The session is passed only through BW_SESSION in the child environment, never argv.
      raw = await runBw(['status'], { signal })
    } catch (error) {
      const stale = staleStatusView(normalized, 'bw', generation)
      if (stale) return stale
      const unavailable = error?.code === 'BITWARDEN_CLI_NOT_FOUND'
      return viewOf(normalized, unavailable ? 'unavailable' : 'error', { backend: 'bw', code: error?.code ?? 'BITWARDEN_CLI_FAILED' })
    }
    const stale = staleStatusView(normalized, 'bw', generation)
    if (stale) return stale
    const data = parseJson(raw)
    if (data === null || typeof data !== 'object') {
      return viewOf(normalized, 'error', { backend: 'bw', code: 'BITWARDEN_INVALID_OUTPUT' })
    }
    const wanted = String(data.status ?? '').toLowerCase()
    const probe = wanted === 'unlocked' ? (sessionOf() === '' ? 'locked' : 'unlocked') : wanted
    return stateFromProbe(normalized, 'bw', probe, data.serverUrl)
  }

  async function rbwStatus(normalized, signal, generation = sessionGeneration) {
    if (rbwDetached) return viewOf(normalized, 'locked', { backend: 'rbw', code: 'BITWARDEN_RBW_DETACHED' })
    let raw
    try {
      raw = await runRbw(['status'], { signal })
    } catch (error) {
      const stale = staleStatusView(normalized, 'rbw', generation)
      if (stale) return stale
      const unavailable = error?.code === 'BITWARDEN_CLI_NOT_FOUND'
      return viewOf(normalized, unavailable ? 'unavailable' : 'error', { backend: 'rbw', code: error?.code ?? 'BITWARDEN_CLI_FAILED' })
    }
    const stale = staleStatusView(normalized, 'rbw', generation)
    if (stale) return stale
    let probe = ''
    let reported
    const data = parseJson(raw)
    if (data !== null && typeof data === 'object') {
      probe = String(data.status ?? data.state ?? '').toLowerCase()
      reported = data.serverUrl ?? data.server_url ?? data.server
    } else {
      const text = String(raw).toLowerCase()
      const url = String(raw).match(/https:\/\/[^\s"'<>]+/i)
      if (url !== null) reported = url[0].replace(/[),.;]+$/, '')
      if (text.includes('unlocked')) probe = 'unlocked'
      else if (text.includes('locked')) probe = 'locked'
      else if (text.includes('not logged in') || text.includes('unauthenticated')) probe = 'unauthenticated'
    }
    return stateFromProbe(normalized, 'rbw', probe, reported)
  }

  async function status(config, options = {}) {
    const normalized = validateBitwardenConfig(config)
    if (disposed) return viewOf(normalized, 'unavailable', { code: 'BITWARDEN_DRIVER_DISPOSED' })
    const generation = sessionGeneration
    let backend
    try {
      backend = await chooseBackend(normalized, options.signal)
    } catch (error) {
      const stale = staleStatusView(normalized, null, generation)
      if (stale) return stale
      return viewOf(normalized, 'error', { code: error?.code ?? 'BITWARDEN_CLI_FAILED' })
    }
    let stale = staleStatusView(normalized, backend, generation)
    if (stale) return stale
    if (backend === null) return viewOf(normalized, 'unavailable', { code: 'BITWARDEN_CLI_NOT_FOUND' })
    const view = backend === 'bw'
      ? await bwStatus(normalized, options.signal, generation)
      : await rbwStatus(normalized, options.signal, generation)
    stale = staleStatusView(normalized, backend, generation)
    if (stale) return stale
    return view
  }

  function parsedRelevantRefs(refs) {
    const unique = [...new Set(refs ?? [])]
    const out = []
    for (const reference of unique) {
      const parsed = parseBitwardenReference(reference)
      if (parsed === null) throw cliError('Invalid Bitwarden reference.', 'BITWARDEN_INVALID_REF')
      out.push({ reference, ...parsed })
    }
    return out
  }

  async function listItems(backend, signal) {
    const raw = backend === 'bw'
      ? await runBw(['list', 'items'], { signal })
      : await runRbw(['list', '--raw'], { signal })
    const data = parseJson(raw)
    if (Array.isArray(data)) return data
    if (data !== null && typeof data === 'object' && Array.isArray(data.items)) return data.items
    throw cliError('Bitwarden CLI returned invalid item data.', 'BITWARDEN_INVALID_OUTPUT')
  }

  function itemFields(item) {
    if (Array.isArray(item.fields)) return item.fields
    if (item.fields !== null && typeof item.fields === 'object') {
      return Object.entries(item.fields).map(([name, value]) => ({ name, value }))
    }
    return []
  }

  // `bw` nests login data under `login`; rbw's raw JSON uses flat item fields.
  // Both shapes (and both URI entry forms) resolve to the same value.
  function pick(item, parsed) {
    const missing = () => ({ ok: false, error: cliError('Bitwarden field was not found.', 'BITWARDEN_FIELD_MISSING') })
    if (parsed.custom) {
      const hits = itemFields(item).filter(entry => entry !== null && typeof entry === 'object' && entry.name === parsed.field)
      if (hits.length === 0) return missing()
      if (hits.length > 1) return { ok: false, error: cliError('Bitwarden field is ambiguous.', 'BITWARDEN_FIELD_AMBIGUOUS') }
      const value = hits[0].value
      return typeof value === 'string' ? { ok: true, value } : missing()
    }
    const login = item.login !== null && typeof item.login === 'object' ? item.login : {}
    if (parsed.field === PASSWORD_FIELD) {
      const value = typeof login[PASSWORD_FIELD] === 'string' ? login[PASSWORD_FIELD] : item[PASSWORD_FIELD]
      return typeof value === 'string' ? { ok: true, value } : missing()
    }
    if (parsed.field === 'username') {
      const value = typeof login.username === 'string' ? login.username : item.username
      return typeof value === 'string' ? { ok: true, value } : missing()
    }
    if (parsed.field === 'notes') return typeof item.notes === 'string' ? { ok: true, value: item.notes } : missing()
    if (parsed.field === 'uri') {
      const candidates = []
      if (Array.isArray(login.uris)) candidates.push(...login.uris)
      if (Array.isArray(item.uris)) candidates.push(...item.uris)
      if (typeof login.uri === 'string') candidates.push(login.uri)
      if (typeof item.uri === 'string') candidates.push(item.uri)
      for (const entry of candidates) {
        if (typeof entry === 'string' && entry !== '') return { ok: true, value: entry }
        if (entry !== null && typeof entry === 'object' && typeof entry.uri === 'string' && entry.uri !== '') {
          return { ok: true, value: entry.uri }
        }
      }
      return missing()
    }
    // A stored totp field is a seed or otpauth URL for `bw`; the current code is
    // always computed by totpFor() rather than echoed back from the item.
    return missing()
  }

  function directRbwTotp(item) {
    if (typeof item.totp !== 'string') return undefined
    const value = item.totp.trim()
    return /^\d{6,8}$/.test(value) ? { ok: true, value } : undefined
  }

  // An item id comes from the vault payload, never from the reference, so it is
  // checked before it becomes a CLI argument: an option-looking id would turn
  // `bw get totp <id>` into another command, and a non-string id breaks spawn.
  function isSafeItemId(id) {
    return typeof id === 'string' && id !== '' && !id.startsWith('-') && !hasControlChars(id)
  }

  async function totpFor(backend, item, signal) {
    if (!isSafeItemId(item?.id)) {
      return { ok: false, error: cliError('Bitwarden item id is invalid.', 'BITWARDEN_INVALID_ITEM_ID') }
    }
    try {
      const raw = backend === 'bw'
        ? await runBw(['get', 'totp', item.id], { signal })
        : await runRbw(['get', item.id, '--field', 'totp', '--raw'], { signal })
      const value = String(raw).trim()
      if (value === '') throw cliError('Bitwarden TOTP was not found.', 'BITWARDEN_FIELD_MISSING')
      if (!/^\d{6,8}$/.test(value)) throw cliError('Bitwarden TOTP is invalid.', 'BITWARDEN_INVALID_TOTP')
      return { ok: true, value }
    } catch (error) {
      if (error?.code === 'ABORT_ERR') throw error
      return { ok: false, error }
    }
  }

  async function readBatch(config, refs, signal) {
    const normalized = validateBitwardenConfig(config)
    const parsed = parsedRelevantRefs(refs)
    if (parsed.length === 0) return new Map()
    if (disposed) throw cliError('Bitwarden driver is disposed.', 'BITWARDEN_DRIVER_DISPOSED')
    const generation = sessionGeneration
    // A call aborted by a session change reports the change, not a caller abort.
    const within = async promise => {
      try {
        return await promise
      } catch (error) {
        if (!sessionIsCurrent(generation)) throw sessionChangedError()
        throw error
      }
    }
    const view = await status(normalized, { signal })
    if (!sessionIsCurrent(generation)) throw sessionChangedError()
    if (view.state !== 'ready') {
      const code = view.code ?? `BITWARDEN_${String(view.state).toUpperCase().replaceAll('-', '_')}`
      throw cliError(`Bitwarden is ${view.state}.`, code)
    }
    const backend = view.backend
    const items = await within(listItems(backend, signal))
    if (!sessionIsCurrent(generation)) throw sessionChangedError()
    const results = new Map()
    for (const entry of parsed) {
      const uuid = UUID_RE.test(entry.item)
      const wantedId = uuid ? entry.item.toLowerCase() : null
      const matches = items.filter(item => item !== null && typeof item === 'object'
        && (item.name === entry.item || (uuid
          ? typeof item.id === 'string' && item.id.toLowerCase() === wantedId
          : item.id === entry.item)))
      if (matches.length === 0) {
        results.set(entry.reference, { ok: false, error: cliError('Bitwarden item was not found.', 'BITWARDEN_ITEM_NOT_FOUND') })
        continue
      }
      if (matches.length > 1) {
        results.set(entry.reference, { ok: false, error: cliError('Bitwarden item is ambiguous.', 'BITWARDEN_ITEM_AMBIGUOUS') })
        continue
      }
      const item = matches[0]
      if (entry.field === 'totp' && !entry.custom) {
        let outcome = backend === 'rbw' ? directRbwTotp(item) : undefined
        if (outcome === undefined) {
          outcome = await within(totpFor(backend, item, signal))
          if (!sessionIsCurrent(generation)) throw sessionChangedError()
        }
        results.set(entry.reference, outcome)
      } else {
        results.set(entry.reference, pick(item, entry))
      }
    }
    return results
  }

  function clearSession() {
    advanceGeneration()
    memorySession = ''
    suppressEnvSession = true
  }

  async function unlock(config, masterPassword, options = {}) {
    const normalized = validateBitwardenConfig(config)
    if (disposed) throw cliError('Bitwarden driver is disposed.', 'BITWARDEN_DRIVER_DISPOSED')
    const generation = sessionGeneration
    const backend = await chooseBackend(normalized, options.signal)
    if (!sessionIsCurrent(generation)) throw sessionChangedError()
    if (backend !== 'bw') throw cliError('Bitwarden unlock is only available with the bw backend.', 'BITWARDEN_UNLOCK_UNSUPPORTED')
    if (typeof masterPassword !== 'string' || masterPassword === '' || masterPassword.length > MAX_MASTER_PASSWORD_LENGTH) {
      throw cliError('A Bitwarden master password is required.', 'BITWARDEN_INVALID_MASTER_PASSWORD')
    }
    // Never hand the master password to a CLI configured for another server.
    if (normalized.serverUrl !== undefined) {
      const probe = await bwStatus(normalized, options.signal, generation)
      if (!sessionIsCurrent(generation)) throw sessionChangedError()
      if (probe.state !== 'ready' && probe.state !== 'locked' && probe.state !== 'unauthenticated') return probe
    }
    let raw
    try {
      raw = await runBw(['unlock', '--raw', '--passwordenv', MASTER_PASSWORD_ENV], {
        signal: options.signal,
        extraEnv: { [MASTER_PASSWORD_ENV]: masterPassword },
      })
    } catch (error) {
      if (!sessionIsCurrent(generation)) throw sessionChangedError()
      throw cliError('Bitwarden unlock failed.', error?.code === 'ABORT_ERR' ? 'ABORT_ERR' : 'BITWARDEN_UNLOCK_FAILED')
    }
    if (!sessionIsCurrent(generation)) throw sessionChangedError()
    if (options.signal?.aborted) throw abortError()
    const session = String(raw).trim()
    if (session === '' || session.includes('\n') || session.includes('\r')) {
      throw cliError('Bitwarden unlock failed.', 'BITWARDEN_UNLOCK_FAILED')
    }
    memorySession = session
    suppressEnvSession = false
    rbwDetached = false
    return status(normalized, options)
  }

  async function lock(config) {
    const normalized = validateBitwardenConfig(config)
    clearSession()
    const backend = await chooseBackend(normalized)
    if (backend === 'rbw') rbwDetached = true
    return status(normalized)
  }

  function reset() {
    advanceGeneration()
    selection = null
    memorySession = ''
    suppressEnvSession = false
    rbwDetached = false
  }

  function dispose() {
    disposed = true
    advanceGeneration()
    memorySession = ''
    selection = null
    suppressEnvSession = false
    rbwDetached = false
  }

  return {
    kind: BITWARDEN_KIND,
    label: BITWARDEN_LABEL,
    referencePrefix: BITWARDEN_REFERENCE_PREFIX,
    referenceHint: BITWARDEN_REFERENCE_HINT,
    configFields: BITWARDEN_CONFIG_FIELDS,
    isReference: isBitwardenReference,
    validateConfig: validateBitwardenConfig,
    isTransientReference: value => {
      const parsed = parseBitwardenReference(value)
      return parsed !== null && !parsed.custom && parsed.field === 'totp'
    },
    readBatch,
    status,
    unlock,
    lock,
    clearSession,
    reset,
    dispose,
  }
}
