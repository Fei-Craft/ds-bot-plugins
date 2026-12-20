import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PIN_SCRIPT = join(HERE, 'pin.mjs')

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** Run the copy of `pin.mjs` inside `root`, so the script resolves that repository. */
function runPin(root, args = []) {
  const script = join(root, 'scripts', 'pin.mjs')
  try {
    return { code: 0, out: execFileSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

/**
 * A throwaway repository with `scripts/pin.mjs`, one plugin directory and a
 * manifest pinned to `sha`.
 */
async function makeRepo() {
  const root = await mkdtemp(join(tmpdir(), 'pin-test-'))
  await mkdir(join(root, 'scripts'), { recursive: true })
  await mkdir(join(root, 'manifests'), { recursive: true })
  await mkdir(join(root, 'plugins', 'demo'), { recursive: true })
  await cp(PIN_SCRIPT, join(root, 'scripts', 'pin.mjs'))
  git(root, ['init', '--quiet'])
  git(root, ['config', 'user.email', 'pin@example.com'])
  git(root, ['config', 'user.name', 'pin test'])
  return root
}

async function commit(root, file, content, message) {
  await writeFile(join(root, file), content)
  git(root, ['add', '-A'])
  git(root, ['commit', '--quiet', '-m', message])
  return git(root, ['rev-parse', 'HEAD'])
}

async function writeManifest(root, sha, spec = `github:Fei-Craft/ds-bot-plugins#${sha}&path:plugins/demo`) {
  await writeFile(
    join(root, 'manifests', 'demo.json'),
    `${JSON.stringify({
      id: 'dsh:demo',
      name: 'Demo',
      description: 'demo',
      category: 'dev',
      kind: 'dsh',
      install: {
        packageName: 'demo',
        spec,
      },
    }, null, 2)}\n`,
  )
}

test('pin: a commit that is an ancestor of HEAD and current for the path passes', async () => {
  const root = await makeRepo()
  try {
    const sha = await commit(root, 'plugins/demo/index.js', 'export const name = "demo"\n', 'feat: demo')
    await commit(root, 'README.md', 'readme\n', 'docs: readme')
    await writeManifest(root, sha)
    const result = runPin(root)
    assert.equal(result.code, 0, result.out)
    assert.match(result.out, /is current for plugins\/demo/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('pin: a rewritten commit that is still in the object database fails', async () => {
  const root = await makeRepo()
  try {
    const rewritten = await commit(root, 'plugins/demo/index.js', 'export const name = "demo"\n', 'feat: demo')
    // An amend replaces HEAD and leaves the old commit reachable only through
    // the object database, with no file difference under the plugin path.
    await writeFile(join(root, 'plugins/demo/index.js'), 'export const name = "demo"\n')
    git(root, ['add', '-A'])
    git(root, ['commit', '--quiet', '--amend', '-m', 'feat: demo (amended)'])
    const head = git(root, ['rev-parse', 'HEAD'])
    assert.notEqual(head, rewritten)
    assert.equal(git(root, ['cat-file', '-e', `${rewritten}^{commit}`]), '', 'the old commit must still exist locally')
    await writeManifest(root, rewritten)
    const result = runPin(root)
    assert.equal(result.code, 1, result.out)
    assert.match(result.out, /is not an ancestor of HEAD/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('pin: a commit that changed the plugin path since the pin fails', async () => {
  const root = await makeRepo()
  try {
    const sha = await commit(root, 'plugins/demo/index.js', 'export const name = "demo"\n', 'feat: demo')
    await commit(root, 'plugins/demo/index.js', 'export const name = "demo2"\n', 'fix: demo')
    await writeManifest(root, sha)
    const result = runPin(root)
    assert.equal(result.code, 1, result.out)
    assert.match(result.out, /changed since/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('pin: supports git+https:// specs (with or without .git) and leading slash subpaths', async () => {
  const root = await makeRepo()
  try {
    const sha1 = await commit(root, 'plugins/demo/index.js', 'export const name = "demo"\n', 'feat: demo')
    await commit(root, 'README.md', 'readme\n', 'docs: readme')

    const specs = [
      `github:Fei-Craft/ds-bot-plugins#${sha1}&path:/plugins/demo`,
      `git+https://github.com/Fei-Craft/ds-bot-plugins#${sha1}&path:plugins/demo`,
      `git+https://github.com/Fei-Craft/ds-bot-plugins.git#${sha1}&path:/plugins/demo`,
    ]
    for (const spec of specs) {
      await writeManifest(root, sha1, spec)
      const ok = runPin(root)
      assert.equal(ok.code, 0, `${spec}: ${ok.out}`)
      assert.match(ok.out, /is current for plugins\/demo/)
    }

    // After modifying plugins/demo, stale git+https:// spec with leading `/` fails check and updates cleanly with --write.
    const sha2 = await commit(root, 'plugins/demo/index.js', 'export const name = "demo2"\n', 'fix: demo')
    await writeManifest(root, sha1, `git+https://github.com/Fei-Craft/ds-bot-plugins.git#${sha1}&path:/plugins/demo`)
    const stale = runPin(root)
    assert.equal(stale.code, 1, stale.out)
    assert.match(stale.out, /changed since/)

    const written = runPin(root, ['--write'])
    assert.equal(written.code, 0, written.out)
    const updated = JSON.parse(await readFile(join(root, 'manifests', 'demo.json'), 'utf8'))
    assert.equal(updated.install.spec, `git+https://github.com/Fei-Craft/ds-bot-plugins.git#${sha2}&path:/plugins/demo`)
    const rechecked = runPin(root)
    assert.equal(rechecked.code, 0, rechecked.out)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
