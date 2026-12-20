import assert from 'node:assert/strict'
import { cp, mkdtemp, mkdir, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import {
  contractCheck,
  createRunner,
  createUpstream,
  defaultCacheDir,
  gitEnv,
  latestTag,
  latestVersion,
  MAX_CHECK_INTERVAL_HOURS,
  pickLatestTag,
  REPO,
} from '../lib/upstream.js'

async function makeTemp(prefix) {
  return realpath(await mkdtemp(join(tmpdir(), prefix)))
}

async function cleanTemp(dir) {
  await rm(dir, { recursive: true, force: true }).catch(() => {})
}

async function makeFixtureUpstream(root, { version = '1.160.0', name = 'dsh-plugin-adeck', skills = 2, skillNames } = {}) {
  const names = skillNames ?? Array.from({ length: skills }, (_, i) => (i === 0 ? 'artifacts' : `skill-${i}`))
  await mkdir(join(root, '.dsh'), { recursive: true })
  await writeFile(join(root, '.dsh', 'package.json'), JSON.stringify({ name, version }))
  // Mirrors upstream: the module resolves `skills/` from its own location.
  await writeFile(join(root, '.dsh', 'index.mjs'), [
    'import { existsSync, readdirSync } from "node:fs"',
    'import { dirname, join, resolve } from "node:path"',
    'import { fileURLToPath } from "node:url"',
    'const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")',
    'const skillsRoot = resolve(repoRoot, "skills")',
    `const expected = ${names.length}`,
    'export function apply() {}',
    'export function createRyugiSkillProvider(rootDir = skillsRoot) {',
    '  return { name: "adeck", list: async () => {',
    '    if (expected <= 0) return []',
    '    let entries = []',
    '    try { entries = readdirSync(rootDir) } catch { return [] }',
    '    return entries',
    '      .filter((name) => existsSync(join(rootDir, name, "SKILL.md")))',
    '      .map((name) => ({ name: `adeck-${name}`, path: join(rootDir, name, "SKILL.md") }))',
    '  } }',
    '}',
    'export function getBootstrapContent() {',
    '  try { return join(skillsRoot, "route", "SKILL.md") } catch { return null }',
    '}',
    '',
  ].join('\n'))
  for (const skillName of names) {
    await mkdir(join(root, 'skills', skillName), { recursive: true })
    await writeFile(join(root, 'skills', skillName, 'SKILL.md'), '---\nname: skill\n---\nbody\n')
  }
}

function fakeRun(handlers) {
  const calls = []
  const run = async (command, args, options) => {
    calls.push({ command, args, options })
    for (const handler of handlers) {
      const result = await handler(command, args, options)
      if (result) return result
    }
    throw new Error(`unexpected run: ${command} ${args.join(' ')}`)
  }
  return { run, calls }
}

test('pickLatestTag picks the numerically highest stable vX.Y.Z', () => {
  const out = [
    'aaaa\trefs/tags/v1.9.9',
    'bbbb\trefs/tags/v1.10.0',
    'cccc\trefs/tags/v1.10.0-rc.1',
    'dddd\trefs/tags/v2.0.0-beta.1',
    'eeee\trefs/tags/v1.10.01',
    '',
  ].join('\n')
  assert.equal(pickLatestTag(out), 'v1.10.0')
})

test('pickLatestTag returns null without a stable tag', () => {
  assert.equal(pickLatestTag('aaaa\trefs/tags/v1.0.0-rc.1\n'), null)
  assert.equal(pickLatestTag(''), null)
})

test('latestTag runs git ls-remote and ignores non-tag output', async () => {
  const { run, calls } = fakeRun([
    (command, args) => command === 'git' && args[0] === 'ls-remote' ? { code: 0, stdout: 'abcdef\trefs/tags/v1.160.0\n', stderr: '' } : null,
  ])
  assert.equal(await latestTag(run), 'v1.160.0')
  assert.equal(await latestVersion(run), '1.160.0')
  assert.equal(calls[0].args[0], 'ls-remote')
  assert.equal(calls[0].args[1], '--tags')
  assert.equal(calls[0].args[2], '--refs')
})

test('latestTag throws on a failed ls-remote', async () => {
  const { run } = fakeRun([
    () => ({ code: 128, stdout: '', stderr: 'fatal: unable to access the repository' }),
  ])
  await assert.rejects(() => latestTag(run), /git ls-remote failed/)
})

test('gitEnv removes GIT_CONFIG_* and disables terminal prompts', () => {
  const env = {
    PATH: '/usr/bin',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: 'X-Secret: 1',
    GIT_CONFIG_PARAMETERS: "'foo'='bar'",
    GIT_TERMINAL_PROMPT: '1',
  }
  const out = gitEnv(env)
  assert.deepEqual(Object.keys(out).sort(), ['GIT_TERMINAL_PROMPT', 'PATH'])
  assert.equal(out.GIT_TERMINAL_PROMPT, '0')
  assert.equal(env.GIT_CONFIG_COUNT, '1')
})

test('defaultCacheDir honours XDG_CACHE_HOME', () => {
  assert.equal(defaultCacheDir({ XDG_CACHE_HOME: '/tmp/xdg' }), join('/tmp/xdg', 'ds-bot-plugin-adeck'))
})

test('contractCheck accepts a valid fixture, rejects missing skills, wrong name, wrong version', async () => {
  const root = await makeTemp('adeck-contract-')
  try {
    const ok = join(root, 'ok')
    await makeFixtureUpstream(ok)
    assert.equal((await contractCheck(ok, '1.160.0')).ok, true)

    const noSkills = join(root, 'no-skills')
    await makeFixtureUpstream(noSkills, { skills: 0 })
    assert.match((await contractCheck(noSkills, '1.160.0')).reason, /no skills/)

    const wrongName = join(root, 'wrong-name')
    await makeFixtureUpstream(wrongName, { name: 'something-else' })
    assert.match((await contractCheck(wrongName, '1.160.0')).reason, /unexpected package name/)

    const wrongVersion = join(root, 'wrong-version')
    await makeFixtureUpstream(wrongVersion, { version: '9.9.9' })
    assert.match((await contractCheck(wrongVersion, '1.160.0')).reason, /unexpected version/)

    const missingArtifacts = join(root, 'missing-artifacts')
    await makeFixtureUpstream(missingArtifacts, { skillNames: ['route', 'verifying'] })
    assert.match((await contractCheck(missingArtifacts, '1.160.0')).reason, /no expected artifacts skills/)
  } finally {
    await cleanTemp(root)
  }
})

function fixtureFetcher(fixtures) {
  return async (command, args) => {
    if (command === 'git' && args[0] === 'clone') {
      // `git clone ... REPO <tmp>`: populate the target directory from a fixture.
      const target = args[args.length - 1]
      const version = args[args.indexOf('--branch') + 1].replace(/^v/, '')
      const source = fixtures[version]
      if (!source) return { code: 128, stdout: '', stderr: `unknown fixture ${version}` }
      await cp(source, target, { recursive: true })
      await mkdir(join(target, '.git'), { recursive: true })
      await writeFile(join(target, '.git', 'HEAD'), 'ref: refs/heads/main\n')
      return { code: 0, stdout: '', stderr: '' }
    }
    if (command === 'git' && args[0] === '-C' && args[2] === 'sparse-checkout') {
      return { code: 0, stdout: '', stderr: '' }
    }
    if (command === 'git' && args[0] === 'ls-remote') {
      return { code: 0, stdout: Object.keys(fixtures).map(v => `abcdef\trefs/tags/v${v}\n`).join(''), stderr: '' }
    }
    return null
  }
}

test('ensureVersion clones, strips .git, writes .ok and reuses the cache', async () => {
  const root = await makeTemp('adeck-ensure-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'))
    const fixtures = { '1.160.0': join(fixturesRoot, '1.160.0') }
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir, run: fixtureFetcher(fixtures) })

    const first = await upstream.ensureVersion('1.160.0')
    assert.equal(first.ok, true)
    assert.equal(first.skills, 2)
    assert.equal(await readFile(join(upstream.versionDir('1.160.0'), '.ok'), 'utf8'), '1.160.0\n')
    await assert.rejects(() => readFile(join(upstream.versionDir('1.160.0'), '.git', 'HEAD'), 'utf8'), /ENOENT/)

    let clones = 0
    const countingRun = async (command, args, options) => {
      if (command === 'git' && args[0] === 'clone') clones += 1
      return fixtureFetcher(fixtures)(command, args, options)
    }
    const cached = createUpstream({ cacheDir, run: countingRun })
    const second = await cached.ensureVersion('1.160.0')
    assert.equal(second.ok, true)
    assert.equal(clones, 0)
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion removes the temp directory on a failed contract check', async () => {
  const root = await makeTemp('adeck-ensure-fail-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.161.0'), { version: '1.161.0', skills: 0 })
    const fixtures = { '1.161.0': join(fixturesRoot, '1.161.0') }
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir, run: fixtureFetcher(fixtures) })
    const result = await upstream.ensureVersion('1.161.0')
    assert.equal(result.ok, false)
    assert.match(result.reason, /no skills/)
    const { readdir } = await import('node:fs/promises')
    assert.deepEqual(await readdir(cacheDir), [])
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion returns a module whose default skills root is the final directory', async () => {
  const root = await makeTemp('adeck-ensure-final-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0', skills: 3 })
    const fixtures = { '1.160.0': join(fixturesRoot, '1.160.0') }
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir, run: fixtureFetcher(fixtures) })
    const result = await upstream.ensureVersion('1.160.0')
    assert.equal(result.ok, true)
    assert.equal(result.dir, upstream.versionDir('1.160.0'))
    // The module upstream's `apply` would call must list its skills from the
    // final cache directory (the temp path no longer exists after the rename).
    const listed = await result.module.createRyugiSkillProvider().list()
    assert.deepEqual(listed.map(s => s.name).sort(), ['adeck-artifacts', 'adeck-skill-1', 'adeck-skill-2'])
    assert.ok(listed.every(s => s.path.startsWith(upstream.versionDir('1.160.0'))))
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion and start remove stale tmp-* directories but keep fresh ones and unrelated entries', async () => {
  const root = await makeTemp('adeck-ensure-tmp-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0' })
    const fixtures = { '1.160.0': join(fixturesRoot, '1.160.0') }
    const cacheDir = join(root, 'cache')
    await mkdir(join(cacheDir, 'tmp-crashed'), { recursive: true })
    await writeFile(join(cacheDir, 'tmp-crashed', 'junk.txt'), 'x')
    await writeFile(join(cacheDir, 'tmp-file'), 'file, not a directory')
    await mkdir(join(cacheDir, 'other'), { recursive: true })
    // A fetch that is still running, in another runner or another process.
    await mkdir(join(cacheDir, 'tmp-active'), { recursive: true })
    const stale = new Date(Date.now() - 10 * 60 * 1000)
    await utimes(join(cacheDir, 'tmp-crashed'), stale, stale)
    const upstream = createUpstream({ cacheDir, run: fixtureFetcher(fixtures) })
    await upstream.ensureVersion('1.160.0')
    const { readdirSync } = await import('node:fs')
    const left = readdirSync(cacheDir).sort()
    assert.deepEqual(left, ['other', 'tmp-active', 'tmp-file', 'versions'])
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion keeps a version another runner cached while it was cloning', async () => {
  const root = await makeTemp('adeck-ensure-race-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0' })
    const source = join(fixturesRoot, '1.160.0')
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher({ '1.160.0': source })
    const upstream = createUpstream({ cacheDir, run: fetch })
    const racing = createUpstream({
      cacheDir,
      run: async (command, args, options) => {
        if (command === 'git' && args[0] === 'clone') {
          // Another runner finishes the same version while this clone runs.
          const dir = upstream.versionDir('1.160.0')
          await cp(source, dir, { recursive: true })
          await writeFile(join(dir, '.ok'), '1.160.0\n')
          await writeFile(join(dir, 'from-the-other-runner.txt'), 'keep me')
        }
        return fetch(command, args, options)
      },
    })
    const result = await racing.ensureVersion('1.160.0')
    assert.equal(result.ok, true)
    assert.equal(result.dir, upstream.versionDir('1.160.0'))
    const kept = await readFile(join(upstream.versionDir('1.160.0'), 'from-the-other-runner.txt'), 'utf8')
    assert.equal(kept, 'keep me')
    const { readdirSync } = await import('node:fs')
    assert.deepEqual(readdirSync(cacheDir).filter(name => name.startsWith('tmp-')), [])
  } finally {
    await cleanTemp(root)
  }
})

function runnerHarness(options = {}) {
  const activations = []
  const disposed = []
  const logs = []
  let state = {}
  const runner = createRunner({
    policy: { allow: () => true },
    version: options.version ?? 'latest',
    checkIntervalHours: options.checkIntervalHours ?? 24,
    cacheDir: options.cacheDir,
    run: options.run,
    log: (level, message) => logs.push(`${level}: ${message}`),
    activate: (module, policy) => {
      const entry = { module, policy, disposed: false }
      activations.push(entry)
      return { dispose: () => { entry.disposed = true; disposed.push(entry); return Promise.resolve() } }
    },
    onState: next => { state = next },
  })
  return { runner, activations, disposed, logs, getState: () => state }
}

async function fixtureSet(root, specs) {
  const map = {}
  for (const [version, options] of Object.entries(specs)) {
    const dir = join(root, 'fixtures', version)
    await makeFixtureUpstream(dir, { version, ...options })
    map[version] = dir
  }
  return map
}

test('runner: fresh fetch activates the latest version and records state', async () => {
  const root = await makeTemp('adeck-runner-fresh-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const { runner, activations, getState } = runnerHarness({
      cacheDir: join(root, 'cache'),
      run: fixtureFetcher(fixtures),
    })
    await runner.start()
    await waitFor(() => activations.length === 1)
    assert.equal(runner.liveVersion, '1.160.0')
    assert.equal(typeof activations[0].module.apply, 'function')
    await waitFor(() => getState().current === '1.160.0')
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail('timed out waiting for condition')
}

test('runner: pinned version skips ls-remote and activates that version', async () => {
  const root = await makeTemp('adeck-runner-pinned-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const calls = []
    const fetch = fixtureFetcher(fixtures)
    const { runner, activations } = runnerHarness({
      version: '1.160.0',
      cacheDir: join(root, 'cache'),
      run: async (command, args, options) => { calls.push(args[0]); return fetch(command, args, options) },
    })
    await runner.start()
    assert.equal(activations.length, 1)
    assert.equal(runner.liveVersion, '1.160.0')
    assert.equal(calls.includes('ls-remote'), false)
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('runner: ls-remote failure with a cached current still activates the cached version', async () => {
  const root = await makeTemp('adeck-runner-offline-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: Date.now() })

    const { runner, activations } = runnerHarness({
      cacheDir,
      run: async (command, args, options) => {
        if (command === 'git' && args[0] === 'ls-remote') return { code: 128, stdout: '', stderr: 'fatal: could not resolve host' }
        return fetch(command, args, options)
      },
    })
    await runner.start()
    assert.equal(activations.length, 1)
    assert.equal(runner.liveVersion, '1.160.0')
    await waitFor(() => runner.isLive)
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('runner: a newer version that fails the contract keeps the current version', async () => {
  const root = await makeTemp('adeck-runner-fail-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {}, '1.161.0': { skills: 0 } })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: 0 })

    const { runner, activations, logs } = runnerHarness({ cacheDir, run: fetch })
    await runner.start()
    await runner.checkForUpdate()
    assert.equal(runner.liveVersion, '1.160.0')
    assert.equal(activations.length, 1)
    assert.equal(activations[0].disposed, false)
    assert.ok(logs.some(line => line.includes('failed to fetch')), logs.join('\n'))
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('runner: a newer version that passes swaps live and disposes the old fiber', async () => {
  const root = await makeTemp('adeck-runner-swap-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {}, '1.161.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: 0 })

    const { runner, activations } = runnerHarness({ cacheDir, run: fetch })
    await runner.start()
    assert.equal(activations.length, 1)
    await runner.checkForUpdate()
    assert.equal(runner.liveVersion, '1.161.0')
    assert.equal(activations.length, 2)
    assert.equal(activations[0].disposed, true)
    assert.equal(activations[1].disposed, false)
    const state = await runner.upstream.readState()
    assert.equal(state.current, '1.161.0')
    assert.equal(state.previousVersion, '1.160.0')
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})
test('runner: swap awaits the old fiber dispose before mounting the new one', async () => {
  const root = await makeTemp('adeck-runner-swap-order-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {}, '1.161.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: Date.now() })

    const events = []
    let releaseDispose
    const disposeGate = new Promise(resolve => { releaseDispose = resolve })
    const fibers = []
    const runner = createRunner({
      policy: { allow: () => true },
      checkIntervalHours: 24,
      cacheDir,
      run: fetch,
      activate: () => {
        const entry = { disposed: false }
        fibers.push(entry)
        events.push('activate')
        return {
          dispose: async () => {
            events.push('dispose-start')
            await disposeGate
            entry.disposed = true
            events.push('dispose-end')
          },
        }
      },
    })
    await runner.start()
    assert.equal(fibers.length, 1)
    const updating = runner.checkForUpdate()
    await waitFor(() => events.includes('dispose-start'))
    // While the old fiber is still tearing down the new one must not be mounted.
    assert.equal(fibers.length, 1)
    assert.equal(runner.liveVersion, null)
    assert.equal(runner.isLive, false)
    releaseDispose()
    await updating
    assert.equal(fibers.length, 2)
    assert.equal(fibers[0].disposed, true)
    assert.equal(fibers[1].disposed, false)
    assert.equal(runner.liveVersion, '1.161.0')
    assert.deepEqual(events, ['activate', 'dispose-start', 'dispose-end', 'activate'])
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('runner: stop during the swap dispose window never mounts or records the new version', async () => {
  const root = await makeTemp('adeck-runner-swap-stop-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {}, '1.161.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: Date.now() })

    let releaseDispose
    const disposeGate = new Promise(resolve => { releaseDispose = resolve })
    let disposes = 0
    let activates = 0
    const runner = createRunner({
      policy: { allow: () => true },
      checkIntervalHours: 24,
      cacheDir,
      run: fetch,
      activate: () => {
        activates += 1
        return {
          dispose: async () => {
            disposes += 1
            await disposeGate
          },
        }
      },
    })
    await runner.start()
    assert.equal(activates, 1)
    const updating = runner.checkForUpdate()
    await waitFor(() => disposes === 1)
    let stopResolved = false
    const stopping = Promise.resolve(runner.stop()).then(() => { stopResolved = true })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(stopResolved, false, 'stop() must wait for an in-flight swap() previous.dispose() to finish')
    releaseDispose()
    await stopping
    assert.equal(stopResolved, true)
    await updating
    assert.equal(activates, 1)
    assert.equal(runner.liveVersion, null)
    assert.equal(runner.isLive, false)
    const state = await runner.upstream.readState()
    assert.equal(state.current, '1.160.0')
  } finally {
    await cleanTemp(root)
  }
})

test('runner: a stale state.current does not block healing a runner with no live version', async () => {
  const root = await makeTemp('adeck-runner-heal-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    // State claims 1.160.0 is current, but the cache directory is missing.
    await setup.saveState({ current: '1.160.0', lastCheck: 0 })

    let failRemote = true
    const run = async (command, args, options) => {
      if (command === 'git' && args[0] === 'ls-remote' && failRemote) {
        return { code: 128, stdout: '', stderr: 'fatal: could not resolve host' }
      }
      return fetch(command, args, options)
    }
    const { runner, activations } = runnerHarness({ cacheDir, run })
    await runner.start()
    await waitFor(async () => Boolean((await runner.upstream.readState()).lastFailure))
    assert.equal(runner.liveVersion, null)
    assert.equal(activations.length, 0)

    failRemote = false
    await runner.checkForUpdate()
    assert.equal(runner.liveVersion, '1.160.0')
    assert.equal(activations.length, 1)
    assert.equal(activations[0].disposed, false)
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('runner: another process advancing state.current still activates the version here', async () => {
  const root = await makeTemp('adeck-runner-other-process-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {}, '1.161.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: Date.now() })

    let clones = 0
    const countingRun = async (command, args, options) => {
      if (command === 'git' && args[0] === 'clone') clones += 1
      return fetch(command, args, options)
    }
    const { runner, activations, getState } = runnerHarness({ cacheDir, run: countingRun })
    await runner.start()
    assert.equal(runner.liveVersion, '1.160.0')
    assert.equal(activations.length, 1)

    // Another process sharing the cache already fetched and recorded 1.161.0.
    assert.equal((await setup.ensureVersion('1.161.0')).ok, true)
    await setup.saveState({ current: '1.161.0', lastCheck: Date.now() })
    clones = 0

    await runner.checkForUpdate()
    assert.equal(clones, 0, 'the version cached by the other process is reused')
    assert.equal(runner.liveVersion, '1.161.0')
    assert.equal(activations.length, 2)
    assert.equal(activations[0].disposed, true)
    assert.equal(activations[1].disposed, false)
    assert.equal((await runner.upstream.readState()).current, '1.161.0')
    assert.equal(getState().current, '1.161.0')
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

function abortingRun(fetch, match) {
  let reach
  const reached = new Promise(resolve => { reach = resolve })
  let signal
  const run = async (command, args, options) => {
    if (match(command, args)) {
      signal = options.signal
      reach()
      // Stand in for a git child process that only ends when it is aborted.
      await new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    }
    return fetch(command, args, options)
  }
  return { run, reached, signal: () => signal }
}

test('runner: stop aborts an in-flight ls-remote and never activates or records state', async () => {
  const root = await makeTemp('adeck-runner-abort-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const fetch = fixtureFetcher(fixtures)
    const { run, reached, signal } = abortingRun(fetch, (command, args) => command === 'git' && args[0] === 'ls-remote')
    const { runner, activations, getState } = runnerHarness({ cacheDir: join(root, 'cache'), run })
    const starting = runner.start()
    await reached
    await runner.stop()
    await starting
    assert.equal(signal()?.aborted, true, 'stop() must abort the git child process')
    assert.equal(activations.length, 0)
    assert.deepEqual(await runner.upstream.readState(), {})
    assert.deepEqual(getState(), {})
    assert.equal(runner.isLive, false)
  } finally {
    await cleanTemp(root)
  }
})

test('runner: stop during a pinned fetch does not activate or record state', async () => {
  const root = await makeTemp('adeck-runner-pinned-abort-')
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const fetch = fixtureFetcher(fixtures)
    const { run, reached, signal } = abortingRun(fetch, (command, args) => command === 'git' && args[0] === 'clone')
    const { runner, activations, getState } = runnerHarness({
      version: '1.160.0',
      cacheDir: join(root, 'cache'),
      run,
    })
    const starting = runner.start()
    await reached
    await runner.stop()
    await starting
    assert.equal(signal()?.aborted, true)
    assert.equal(activations.length, 0)
    assert.deepEqual(await runner.upstream.readState(), {})
    assert.deepEqual(getState(), {})
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion passes -- before REPO and tmp in git clone and resolves cacheDir', async () => {
  const root = await makeTemp('adeck-clone-args-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0' })
    const fetch = fixtureFetcher({ '1.160.0': join(fixturesRoot, '1.160.0') })
    const cloneCalls = []
    const upstream = createUpstream({
      cacheDir: join(root, 'nested', '..', 'cache'),
      run: async (command, args, options) => {
        if (command === 'git' && args[0] === 'clone') cloneCalls.push(args)
        return fetch(command, args, options)
      },
    })
    assert.equal(upstream.cacheDir, resolve(root, 'cache'))
    const result = await upstream.ensureVersion('1.160.0')
    assert.equal(result.ok, true)
    assert.equal(cloneCalls.length, 1)
    const sep = cloneCalls[0].indexOf('--')
    assert.notEqual(sep, -1, 'git clone must include -- before positional arguments')
    assert.equal(cloneCalls[0][sep + 1], REPO)
    assert.ok(cloneCalls[0][sep + 2].startsWith(upstream.cacheDir))
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion and pinned runner.start handle an unwritable cacheDir without rejecting', async () => {
  const root = await makeTemp('adeck-unwritable-')
  try {
    // Placing a regular file at cacheDir causes mkdir(cacheDir, { recursive: true }) to fail with EEXIST.
    const blockedCacheDir = join(root, 'cache-as-file')
    await writeFile(blockedCacheDir, 'not a directory')

    const upstream = createUpstream({
      cacheDir: blockedCacheDir,
      run: async () => { throw new Error('git must not run when cacheDir cannot be created') },
    })
    const ensured = await upstream.ensureVersion('1.160.0')
    assert.equal(ensured.ok, false)
    assert.match(ensured.reason, /EEXIST|ENOTDIR|file already exists/i)

    const { runner, activations, logs } = runnerHarness({
      version: '1.160.0',
      cacheDir: blockedCacheDir,
      run: async () => { throw new Error('git must not run when cacheDir cannot be created') },
    })
    await assert.doesNotReject(() => runner.start())
    assert.equal(activations.length, 0)
    assert.equal(runner.isLive, false)
    assert.ok(logs.some(line => line.includes('1.160.0 unavailable')), logs.join('\n'))
    await runner.stop()
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion handles concurrent releases without ENOTEMPTY or deleting the active cache dir', async () => {
  const root = await makeTemp('adeck-concurrent-publish-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0', skills: 3 })
    const fetch = fixtureFetcher({ '1.160.0': join(fixturesRoot, '1.160.0') })
    const cacheDir = join(root, 'cache')

    // Hold both concurrent clones at a barrier so both race into publishing at the same instant.
    let clonesArrived = 0
    let releaseClones
    const bothCloned = new Promise(resolve => { releaseClones = resolve })
    const synchronizedRun = async (command, args, options) => {
      const result = await fetch(command, args, options)
      if (command === 'git' && args[0] === 'clone') {
        clonesArrived += 1
        if (clonesArrived === 2) releaseClones()
        await bothCloned
      }
      return result
    }

    const u1 = createUpstream({ cacheDir, run: synchronizedRun })
    const u2 = createUpstream({ cacheDir, run: synchronizedRun })
    const [r1, r2] = await Promise.all([
      u1.ensureVersion('1.160.0'),
      u2.ensureVersion('1.160.0'),
    ])
    assert.equal(r1.ok, true, r1.reason)
    assert.equal(r2.ok, true, r2.reason)
    assert.equal(r1.dir, u1.versionDir('1.160.0'))
    assert.equal(r2.dir, u2.versionDir('1.160.0'))
    assert.equal(await readFile(join(u1.versionDir('1.160.0'), '.ok'), 'utf8'), '1.160.0\n')
    const listed1 = await r1.module.createRyugiSkillProvider().list()
    const listed2 = await r2.module.createRyugiSkillProvider().list()
    assert.equal(listed1.length, 3)
    assert.equal(listed2.length, 3)
    assert.ok(listed1.every(s => s.path.startsWith(u1.versionDir('1.160.0'))))
    assert.ok(listed2.every(s => s.path.startsWith(u2.versionDir('1.160.0'))))
    const { readdirSync } = await import('node:fs')
    assert.deepEqual(readdirSync(cacheDir).filter(name => name.startsWith('tmp-')), [])
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion replaces an incomplete non-empty version directory without failing on ENOTEMPTY', async () => {
  const root = await makeTemp('adeck-corrupt-dir-')
  try {
    const fixturesRoot = join(root, 'fixtures')
    await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0', skills: 2 })
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir, run: fixtureFetcher({ '1.160.0': join(fixturesRoot, '1.160.0') }) })

    // Pre-populate a non-empty version directory missing `.ok`.
    await mkdir(join(upstream.versionDir('1.160.0'), 'junk'), { recursive: true })
    await writeFile(join(upstream.versionDir('1.160.0'), 'junk', 'broken.txt'), 'corrupt')

    const result = await upstream.ensureVersion('1.160.0')
    assert.equal(result.ok, true, result.reason)
    assert.equal(result.skills, 2)
    assert.equal(await readFile(join(upstream.versionDir('1.160.0'), '.ok'), 'utf8'), '1.160.0\n')
    await assert.rejects(() => readFile(join(upstream.versionDir('1.160.0'), 'junk', 'broken.txt'), 'utf8'), /ENOENT/)
  } finally {
    await cleanTemp(root)
  }
})

test('ensureVersion recovers from a corrupted .dsh/index.mjs even after cachedVersion poisoned Node ESM cache', async () => {
  for (const [label, brokenSource] of [
    ['empty file', ''],
    ['top-level throw', 'throw new Error("corrupted bundle")\n'],
  ]) {
    const root = await makeTemp('adeck-esm-poison-')
    try {
      const fixturesRoot = join(root, 'fixtures')
      await makeFixtureUpstream(join(fixturesRoot, '1.160.0'), { version: '1.160.0', skills: 2 })
      const cacheDir = join(root, 'cache')
      const upstream = createUpstream({ cacheDir, run: fixtureFetcher({ '1.160.0': join(fixturesRoot, '1.160.0') }) })

      // Seed a cached version dir with valid `.ok` and `.dsh/package.json` but broken `.dsh/index.mjs`.
      const dir = upstream.versionDir('1.160.0')
      await mkdir(join(dir, '.dsh'), { recursive: true })
      await writeFile(join(dir, '.ok'), '1.160.0\n')
      await writeFile(join(dir, '.dsh', 'package.json'), JSON.stringify({ name: 'dsh-plugin-adeck', version: '1.160.0' }))
      await writeFile(join(dir, '.dsh', 'index.mjs'), brokenSource)

      const poisoned = await upstream.cachedVersion('1.160.0')
      assert.equal(poisoned.ok, false, `${label}: corrupted cached version must fail contractCheck`)

      // Recovery must bypass the poisoned ESM cache entry and load the newly cloned healthy bundle.
      const recovered = await upstream.ensureVersion('1.160.0')
      assert.equal(recovered.ok, true, `${label}: recovery failed: ${recovered.reason}`)
      assert.equal(recovered.skills, 2)
      const listed = await recovered.module.createRyugiSkillProvider().list()
      assert.equal(listed.length, 2)
      assert.ok(listed.every(s => s.path.startsWith(dir)))

      // Unchanged healthy file reuses the ESM cache on subsequent cachedVersion calls.
      const reused = await upstream.cachedVersion('1.160.0')
      assert.equal(reused.ok, true)
      assert.equal(reused.module, recovered.module)
    } finally {
      await cleanTemp(root)
    }
  }
})

test('cachedVersion and activateCached reject non-semver path traversal versions', async () => {
  const root = await makeTemp('adeck-cached-traversal-')
  try {
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir, run: async () => { throw new Error('unexpected git call') } })
    const escaped = join(cacheDir, 'escape')
    await makeFixtureUpstream(escaped, { version: '../escape', skills: 1 })
    await writeFile(join(escaped, '.ok'), '../escape\n')

    for (const bad of ['../escape', '', 'v1.160.0', '1.160', '1.160.0/../../x']) {
      const r1 = await upstream.cachedVersion(bad)
      assert.equal(r1.ok, false, `cachedVersion(${JSON.stringify(bad)}) must fail`)
      assert.match(r1.reason, /invalid Artideck version/)
      const r2 = await upstream.activateCached(bad)
      assert.equal(r2.ok, false, `activateCached(${JSON.stringify(bad)}) must fail`)
      assert.match(r2.reason, /invalid Artideck version/)
    }
  } finally {
    await cleanTemp(root)
  }
})

test('runner clamps checkIntervalHours above 32-bit setInterval max and does not overflow or spin', async () => {
  const root = await makeTemp('adeck-interval-clamp-')
  const warnings = []
  const onWarning = (warning) => warnings.push(warning)
  process.on('warning', onWarning)
  try {
    const fixtures = await fixtureSet(root, { '1.160.0': {} })
    const cacheDir = join(root, 'cache')
    const fetch = fixtureFetcher(fixtures)
    const setup = createUpstream({ cacheDir, run: fetch })
    assert.equal((await setup.ensureVersion('1.160.0')).ok, true)
    await setup.saveState({ current: '1.160.0', lastCheck: Date.now() })

    let lsRemoteCalls = 0
    const { runner } = runnerHarness({
      checkIntervalHours: 720,
      cacheDir,
      run: async (command, args, options) => {
        if (command === 'git' && args[0] === 'ls-remote') lsRemoteCalls += 1
        return fetch(command, args, options)
      },
    })
    assert.equal(runner.upstream.checkIntervalHours, MAX_CHECK_INTERVAL_HOURS)
    await runner.start()
    await new Promise(resolve => setTimeout(resolve, 60))
    await runner.stop()
    assert.equal(lsRemoteCalls, 0, 'clamped interval must not spin at 1ms')
    assert.equal(
      warnings.filter(w => w?.name === 'TimeoutOverflowWarning').length,
      0,
      `unexpected TimeoutOverflowWarning: ${warnings.map(w => w.message).join('; ')}`,
    )
  } finally {
    process.off('warning', onWarning)
    await cleanTemp(root)
  }
})

test('saveState writes state.json atomically and leaves no temporary files behind', async () => {
  const root = await makeTemp('adeck-atomic-state-')
  try {
    const cacheDir = join(root, 'cache')
    const upstream = createUpstream({ cacheDir })
    await upstream.saveState({ current: '1.160.0', lastCheck: 1000 })
    await Promise.all([
      upstream.saveState({ current: '1.161.0', lastCheck: 2000 }),
      upstream.saveState({ current: '1.161.0', lastCheck: 2001 }),
    ])
    const saved = await upstream.readState()
    assert.equal(saved.current, '1.161.0')
    assert.ok(saved.lastCheck === 2000 || saved.lastCheck === 2001)
    const { readdirSync } = await import('node:fs')
    const entries = readdirSync(cacheDir).sort()
    assert.deepEqual(entries, ['state.json'])
  } finally {
    await cleanTemp(root)
  }
})
