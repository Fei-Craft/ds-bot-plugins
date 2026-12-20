// Upstream Artideck fetch, cache and activation runner.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ARTIFACTS_SKILLS } from './gate.js'

export const REPO = 'https://github.com/Innei/artideck.git'
const TAG_RE = /^refs\/tags\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const DEFAULT_TIMEOUT_MS = 120_000
// A fetch cannot outlive its own git timeout, so a `tmp-*` directory older
// than this belongs to a fetch that died; anything newer may still be in use
// by another runner or another process sharing this cache directory.
const LEFTOVER_TMP_MAX_AGE_MS = DEFAULT_TIMEOUT_MS * 2
const DEFAULT_CHECK_HOURS = 24
export const MAX_INTERVAL_MS = 2_147_483_647
export const MAX_CHECK_INTERVAL_HOURS = Math.floor(MAX_INTERVAL_MS / 3_600_000)
const GIT_CONFIG_RE = /^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS)$/
const RENAME_COLLISION_CODES = new Set(['ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES', 'EISDIR', 'ENOTDIR'])

let reloadGeneration = 0

export function defaultCacheDir(env = process.env) {
  const base = env.XDG_CACHE_HOME || join(homedir(), '.cache')
  return join(base, 'ds-bot-plugin-adeck')
}

/**
 * A copy of `env` with the GIT_CONFIG_* variables removed and terminal prompts
 * disabled. DSH's credential scrubbing can leave a `GIT_CONFIG_COUNT` without
 * its matching KEY/VALUE entries, which makes git exit fatally.
 */
export function gitEnv(env = {}) {
  const out = {}
  for (const [key, value] of Object.entries(env)) {
    if (GIT_CONFIG_RE.test(key)) continue
    out[key] = value
  }
  out.GIT_TERMINAL_PROMPT = '0'
  return out
}

function runGit(run, args, options = {}) {
  return run('git', args, {
    timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    signal: options.signal,
    env: gitEnv(options.env ?? process.env),
    windowsHide: true,
  })
}

function execFileRun(command, args, options) {
  return new Promise((resolve) => {
    execFile(command, args, { ...options, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout ?? '', stderr: stderr ?? '', error })
    })
  })
}

/** Run git through `execFile` (no shell); injectable for tests. */
export const execRun = execFileRun

/**
 * Parse `git ls-remote --tags --refs` output and return the highest stable
 * `vX.Y.Z` tag, or null when none exists.
 */
export function pickLatestTag(stdout) {
  let best
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const match = line.trim().match(/^[0-9a-f]+\s+(.+)$/i)
    if (!match) continue
    const ref = match[1].trim()
    const tag = ref.match(TAG_RE)
    if (!tag) continue
    const version = tag.slice(1).map(Number)
    if (!best || compareVersions(version, best.version) > 0) best = { version, tag: `v${version.join('.')}` }
  }
  return best ? best.tag : null
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

function parseSemver(version) {
  const match = String(version ?? '').match(SEMVER_RE)
  if (!match) throw new Error(`invalid Artideck version "${version}"`)
  return match.slice(1).map(Number)
}

/** List upstream tags and return the latest stable `vX.Y.Z`. */
export async function latestTag(run, options = {}) {
  const result = await runGit(run, ['ls-remote', '--tags', '--refs', '--', REPO], options)
  if (result.code !== 0) throw new Error(`git ls-remote failed: ${tail(result.stderr || result.error)}`)
  const tag = pickLatestTag(result.stdout)
  if (!tag) throw new Error('no stable vX.Y.Z tag found upstream')
  return tag
}

/** Latest stable version without the `v` prefix. */
export async function latestVersion(run, options = {}) {
  const tag = await latestTag(run, options)
  return tag.slice(1)
}

function tail(text) {
  const trimmed = String(text ?? '').trim()
  return trimmed.length > 400 ? `...${trimmed.slice(-400)}` : trimmed
}

/** Delete a directory tree only when it is a directory we created; never follow symlinks. */
async function removeTree(dir) {
  await rm(dir, { recursive: true, force: true })
}

/**
 * Load the upstream module at `dir/.dsh/index.mjs` and verify the expected
 * contract: package name/version and the functions the compat layer relies on.
 * The provider is created without a root so it resolves skills exactly like
 * upstream's own `apply` does (from the module's `import.meta.url`).
 */
export async function contractCheck(dir, version, { generation = reloadGeneration } = {}) {
  const pkgPath = join(dir, '.dsh', 'package.json')
  let pkg
  try {
    pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
  } catch (error) {
    return { ok: false, reason: `missing or unreadable .dsh/package.json: ${error.message}` }
  }
  if (pkg.name !== 'dsh-plugin-adeck') return { ok: false, reason: `unexpected package name ${JSON.stringify(pkg.name)}` }
  if (pkg.version !== version) return { ok: false, reason: `unexpected version ${JSON.stringify(pkg.version)} (wanted ${version})` }

  const entryPath = join(dir, '.dsh', 'index.mjs')
  let entryStat
  try {
    entryStat = await stat(entryPath)
  } catch (error) {
    return { ok: false, reason: `missing or unreadable .dsh/index.mjs: ${error.message}` }
  }
  // Include file identity and reload generation in the query string so healthy
  // unchanged files reuse Node's ESM cache while a replaced directory bypasses
  // any poisoned module namespace or evaluation error cached at the same path.
  const cacheTag = `${entryStat.ino}-${entryStat.mtimeMs}-${entryStat.size}-${generation}`

  let module
  try {
    module = await import(`${pathToFileURL(entryPath).href}?v=${encodeURIComponent(version)}&s=${encodeURIComponent(cacheTag)}`)
  } catch (error) {
    return { ok: false, reason: `failed to import .dsh/index.mjs: ${error.message}` }
  }
  for (const fn of ['apply', 'createRyugiSkillProvider', 'getBootstrapContent']) {
    if (typeof module[fn] !== 'function') return { ok: false, reason: `.dsh/index.mjs does not export ${fn}()` }
  }
  let skills
  try {
    const provider = module.createRyugiSkillProvider()
    skills = await provider.list()
  } catch (error) {
    return { ok: false, reason: `skills provider failed: ${error.message}` }
  }
  if (!Array.isArray(skills) || skills.length === 0) return { ok: false, reason: 'no skills found under skills/' }
  if (!skills.some(skill => ARTIFACTS_SKILLS.has(skill?.name))) {
    return {
      ok: false,
      reason: `no expected artifacts skills found under skills/ (wanted one of ${[...ARTIFACTS_SKILLS].join(', ')})`,
    }
  }
  let bootstrap
  try {
    bootstrap = module.getBootstrapContent('check')
  } catch (error) {
    return { ok: false, reason: `getBootstrapContent failed: ${error.message}` }
  }
  if (!bootstrap) return { ok: false, reason: 'getBootstrapContent() returned null' }
  return { ok: true, dir, module, skills: skills.length }
}

async function readState(file) {
  try {
    const state = JSON.parse(await readFile(file, 'utf8'))
    return state && typeof state === 'object' ? state : {}
  } catch {
    return {}
  }
}

async function writeState(file, state) {
  const dir = dirname(file)
  await mkdir(dir, { recursive: true })
  const tmp = join(dir, `.state.${process.pid}.${randomUUID()}.tmp`)
  try {
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`)
    try {
      await rename(tmp, file)
    } catch (error) {
      if (error?.code !== 'EPERM' && error?.code !== 'EACCES' && error?.code !== 'EEXIST') throw error
      await rm(file, { force: true }).catch(() => {})
      await rename(tmp, file)
    }
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

async function readMarker(marker) {
  try {
    return (await readFile(marker, 'utf8')).trim()
  } catch {
    return ''
  }
}

/** Remove version directories that are neither `current` nor `previous`. */
async function pruneVersions(versionsDir, keep) {
  let entries
  try {
    entries = await readdir(versionsDir)
  } catch {
    return
  }
  for (const name of entries) {
    if (!keep.includes(name)) await removeTree(join(versionsDir, name)).catch(() => {})
  }
}

export function createUpstream(options = {}) {
  const run = options.run ?? execRun
  const cacheDir = resolve(options.cacheDir ?? defaultCacheDir(options.env))
  const versionsDir = join(cacheDir, 'versions')
  const stateFile = join(cacheDir, 'state.json')
  const rawHours = options.checkIntervalHours
  const checkIntervalHours = Number.isFinite(rawHours) && rawHours > 0
    ? Math.min(rawHours, MAX_CHECK_INTERVAL_HOURS)
    : DEFAULT_CHECK_HOURS

  function versionDir(version) {
    return join(versionsDir, version)
  }

  function markerPath(version) {
    return join(versionDir(version), '.ok')
  }

  /**
   * Check a cached version directory: it must carry a matching `.ok` marker
   * and pass the contract check. Returns the check result (`{ ok, dir, module,
   * skills }` or `{ ok: false, reason }`).
   */
  async function cachedVersion(version) {
    if (typeof version !== 'string' || !SEMVER_RE.test(version)) {
      return { ok: false, reason: `invalid Artideck version "${version}"` }
    }
    const ok = await readMarker(markerPath(version))
    if (ok !== version) return { ok: false, reason: `version ${version} is not cached` }
    return contractCheck(versionDir(version), version)
  }

  /**
   * Ensure `version` (e.g. `1.160.0`) is cached and passes the contract check.
   * Returns `{ ok, dir, module, skills }` or `{ ok: false, reason }`.
   */
  async function ensureVersion(version, runOptions = {}) {
    let tmp = null
    try {
      parseSemver(version)
      const existing = await cachedVersion(version)
      if (existing.ok) return existing
      await mkdir(cacheDir, { recursive: true })
      await removeLeftoverTmp()
      tmp = join(cacheDir, `tmp-${randomUUID()}`)
      const clone = await runGit(run, [
        'clone', '--depth', '1', '--branch', `v${version}`, '--filter=blob:none', '--sparse', '--no-tags', '--', REPO, tmp,
      ], runOptions)
      if (clone.code !== 0) throw new Error(`git clone failed: ${tail(clone.stderr || clone.error)}`)
      const sparse = await runGit(run, ['-C', tmp, 'sparse-checkout', 'set', '.dsh', 'skills'], runOptions)
      if (sparse.code !== 0) throw new Error(`git sparse-checkout failed: ${tail(sparse.stderr || sparse.error)}`)
      await removeTree(join(tmp, '.git'))
      const staged = await contractCheck(tmp, version)
      if (!staged.ok) throw new Error(staged.reason)
      // Write `.ok` inside `tmp` before publishing so the version directory is
      // complete the instant `rename(tmp, dir)` makes it visible to concurrent
      // runners or processes sharing this cache.
      await writeFile(join(tmp, '.ok'), `${version}\n`)
      const dir = versionDir(version)
      await mkdir(versionsDir, { recursive: true })
      // Another runner, or another process on the same cache, may have finished
      // this version while we were cloning: never replace a good cache entry.
      const raced = await cachedVersion(version)
      if (raced.ok) {
        await removeTree(tmp).catch(() => {})
        tmp = null
        return raced
      }
      try {
        await rename(tmp, dir)
        tmp = null
        reloadGeneration += 1
      } catch (error) {
        if (!RENAME_COLLISION_CODES.has(error?.code)) throw error
        const winner = await cachedVersion(version)
        if (winner.ok) {
          await removeTree(tmp).catch(() => {})
          tmp = null
          return winner
        }
        // Existing `dir` is incomplete or corrupt: move it aside and retry once.
        const stale = join(cacheDir, `tmp-stale-${randomUUID()}`)
        try {
          await rename(dir, stale)
          await removeTree(stale).catch(() => {})
        } catch (moveError) {
          if (moveError?.code !== 'ENOENT') {
            await removeTree(dir).catch(() => {})
          }
        }
        try {
          await rename(tmp, dir)
          tmp = null
          reloadGeneration += 1
        } catch (retryError) {
          if (RENAME_COLLISION_CODES.has(retryError?.code)) {
            const retryWinner = await cachedVersion(version)
            if (retryWinner.ok) {
              await removeTree(tmp).catch(() => {})
              tmp = null
              return retryWinner
            }
          }
          throw retryError
        }
      }
      // The staged check imported the module under the temp path, and upstream
      // resolves its repo root from `import.meta.url`. The module handed to the
      // runner must be the one imported from the final directory.
      const checked = await contractCheck(dir, version)
      if (!checked.ok) {
        await removeTree(dir).catch(() => {})
        throw new Error(`final contract check failed: ${checked.reason}`)
      }
      return checked
    } catch (error) {
      if (tmp) await removeTree(tmp).catch(() => {})
      return { ok: false, reason: error?.message ?? String(error) }
    }
  }

  function activateCached(version) {
    return cachedVersion(version)
  }

  /**
   * Remove leftover `tmp-*` directories from fetches that crashed mid-clone.
   * Only directories older than `maxAgeMs` are removed: a fresh one belongs to
   * a fetch that is still running, possibly in another runner or another
   * process sharing this cache directory.
   */
  async function removeLeftoverTmp(maxAgeMs = LEFTOVER_TMP_MAX_AGE_MS) {
    let entries
    try {
      entries = await readdir(cacheDir, { withFileTypes: true })
    } catch {
      return
    }
    const cutoff = Date.now() - maxAgeMs
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('tmp-')) continue
      const dir = join(cacheDir, entry.name)
      try {
        const { mtimeMs } = await stat(dir)
        if (mtimeMs > cutoff) continue
      } catch {
        continue
      }
      await removeTree(dir).catch(() => {})
    }
  }

  async function saveState(patch) {
    const state = await readState(stateFile)
    const next = { ...state, ...patch }
    if (patch.lastFailure === undefined) delete next.lastFailure
    await writeState(stateFile, next)
    return next
  }

  async function prune(keepVersions) {
    await pruneVersions(versionsDir, keepVersions)
  }

  return {
    run,
    cacheDir,
    versionsDir,
    stateFile,
    checkIntervalHours,
    versionDir,
    cachedVersion,
    ensureVersion,
    activateCached,
    saveState,
    prune,
    removeLeftoverTmp,
    readState: () => readState(stateFile),
  }
}

/**
 * Drive activation of the upstream bundle against a sink. `activate(module, policy)`
 * returns a disposable (the fiber); `policy.allow(agent)` decides which sessions
 * the upstream pre-step handler runs for, and `setPolicy` swaps the live policy
 * without touching the activated fiber.
 */
export function createRunner({
  policy: initialPolicy,
  version = 'latest',
  checkIntervalHours,
  cacheDir,
  env,
  run,
  activate,
  log = () => {},
  onState,
}) {
  const upstream = createUpstream({ cacheDir, run, env, checkIntervalHours })
  const intervalMs = Math.max(1, Math.min(Math.round(upstream.checkIntervalHours * 3_600_000), MAX_INTERVAL_MS))
  const pinned = version !== 'latest'

  let live = null
  let liveVersion = null
  let disposed = false
  let timer = null
  let inFlight = null
  let disposing = null
  let current = initialPolicy ?? { allow: () => true }
  const policy = { allow: agent => current.allow(agent) }
  // `stop()` aborts every git child process this runner still has in flight,
  // so a runner that is replaced mid-fetch stops touching the cache.
  const controller = new AbortController()
  const signal = controller.signal

  async function recordState(patch) {
    try {
      const state = await upstream.saveState(patch)
      onState?.(state)
    } catch (error) {
      log('warn', `failed to save Artideck state: ${error.message}`)
    }
  }

  function armTimer() {
    if (disposed || pinned || timer) return
    timer = setInterval(() => { void checkForUpdate() }, intervalMs)
    timer.unref?.()
  }

  function disarmTimer() {
    if (timer) clearInterval(timer)
    timer = null
  }

  function disposeFiber(fiber, label) {
    if (!fiber || typeof fiber.dispose !== 'function') return null
    let result
    try {
      result = fiber.dispose()
    } catch (error) {
      log('warn', `${label}: ${error?.message ?? error}`)
      return null
    }
    const promise = Promise.resolve(result)
      .catch(error => log('warn', `${label}: ${error?.message ?? error}`))
      .finally(() => {
        if (disposing === promise) disposing = null
      })
    disposing = promise
    return promise
  }

  async function swap(version, module) {
    const previous = live
    // Tear the old instance down before mounting the new one: both register
    // the `adeck` skill provider and an `agent/pre-step` listener on the same
    // parent context, so overlapping them can drop the provider or run the
    // handler twice. Clear the live slot first so a half-swapped runner never
    // looks live, and abort mounting when stop() lands in the dispose window.
    live = null
    liveVersion = null
    if (disposing) await disposing
    const teardown = disposeFiber(previous, 'failed to dispose old Artideck')
    if (teardown) await teardown
    if (disposed) return false
    live = activate(module, policy)
    liveVersion = version
    return true
  }

  async function checkForUpdate() {
    if (disposed || pinned) return
    if (inFlight) return inFlight
    inFlight = (async () => {
      try {
        const latest = await latestVersion(upstream.run, { signal })
        if (disposed) return
        // Only the version this runner has live counts as up to date. Disk
        // state can lag behind (another process advanced it) or claim a
        // version whose cache is broken, and this runner still has to converge
        // its own in-memory activation to `latest`.
        if (latest === liveVersion) {
          await recordState({ lastCheck: Date.now(), current: liveVersion })
          return
        }
        log('info', `Artideck ${latest} available (current ${liveVersion ?? 'none'})`)
        const ensured = await upstream.ensureVersion(latest, { signal })
        if (disposed) return
        if (!ensured.ok) {
          log('warn', `Artideck ${latest} failed to fetch: ${ensured.reason}`)
          await recordState({ lastCheck: Date.now(), lastFailure: ensured.reason })
          return
        }
        const previousVersion = liveVersion
        const swapped = await swap(latest, ensured.module)
        if (disposed || !swapped) return
        await recordState({ current: latest, lastCheck: Date.now(), lastFailure: undefined, previousVersion })
        if (disposed) return
        await upstream.prune([latest, previousVersion].filter(Boolean))
        if (disposed) return
        log('info', `Artideck ${latest} activated (${ensured.skills} skills)`)
      } catch (error) {
        // An aborted fetch is the expected outcome of `stop()`, not a failure.
        if (disposed) return
        log('warn', `Artideck update check failed: ${error.message}`)
        await recordState({ lastCheck: Date.now(), lastFailure: error.message })
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  async function start() {
    if (live || disposed) return
    try {
      await upstream.removeLeftoverTmp()
      if (disposed) return
      if (pinned) {
        const ensured = await upstream.ensureVersion(version, { signal })
        if (disposed) return
        if (!ensured.ok) {
          log('warn', `Artideck ${version} unavailable: ${ensured.reason}`)
          await recordState({ lastFailure: ensured.reason })
          return
        }
        const swapped = await swap(version, ensured.module)
        if (disposed || !swapped) return
        await recordState({ current: version, lastCheck: Date.now(), lastFailure: undefined })
        if (disposed) return
        log('info', `Artideck ${version} activated (${ensured.skills} skills)`)
        return
      }
      const state = await upstream.readState()
      if (disposed) return
      if (typeof state.current === 'string') {
        const cached = await upstream.activateCached(state.current)
        if (disposed) return
        if (cached.ok) {
          const swapped = await swap(state.current, cached.module)
          if (disposed || !swapped) return
          log('info', `Artideck ${state.current} activated from cache (${cached.skills} skills)`)
          const stale = !state.lastCheck || Date.now() - state.lastCheck > intervalMs
          if (disposed) return
          if (stale) void checkForUpdate()
          armTimer()
          return
        }
        log('warn', `cached Artideck ${state.current} is unusable: ${cached.reason}`)
      }
      void fetchInitial()
      armTimer()
    } catch (error) {
      if (disposed) return
      log('warn', `Artideck start failed: ${error?.message ?? error}`)
      await recordState({ lastFailure: error?.message ?? String(error) })
    }
  }

  async function fetchInitial() {
    if (disposed || inFlight) return
    inFlight = (async () => {
      try {
        log('info', 'fetching the latest Artideck release...')
        const latest = await latestVersion(upstream.run, { signal })
        if (disposed) return
        const ensured = await upstream.ensureVersion(latest, { signal })
        if (disposed) return
        if (!ensured.ok) {
          log('warn', `Artideck ${latest} failed to fetch: ${ensured.reason}`)
          await recordState({ lastFailure: ensured.reason })
          return
        }
        const swapped = await swap(latest, ensured.module)
        if (disposed || !swapped) return
        await recordState({ current: latest, lastCheck: Date.now(), lastFailure: undefined })
        if (disposed) return
        log('info', `Artideck ${latest} activated (${ensured.skills} skills)`)
      } catch (error) {
        // An aborted fetch is the expected outcome of `stop()`, not a failure.
        if (disposed) return
        log('warn', `Artideck fetch failed: ${error.message}`)
        await recordState({ lastFailure: error.message })
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  return {
    upstream,
    start,
    checkForUpdate,
    stop() {
      disposed = true
      disarmTimer()
      controller.abort()
      const previous = live
      live = null
      liveVersion = null
      const pending = disposing
      if (previous && typeof previous.dispose === 'function') {
        if (!pending) {
          return disposeFiber(previous, 'failed to dispose Artideck') ?? undefined
        }
        const chained = pending
          .then(() => disposeFiber(previous, 'failed to dispose Artideck'))
          .finally(() => {
            if (disposing === chained) disposing = null
          })
        disposing = chained
        return chained
      }
      if (pending) return pending
    },
    get liveVersion() {
      return liveVersion
    },
    get isLive() {
      return Boolean(live)
    },
    setPolicy(next) {
      current = next
    },
  }
}
