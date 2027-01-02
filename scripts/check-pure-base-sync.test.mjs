import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkPureBaseSync, isStrictAncestor, resolveUniqueCommit } from './check-pure-base-sync.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SCRIPT_PATH = join(__dirname, 'check-pure-base-sync.mjs')

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'dsb-pure-sync-'))
  const gitEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
  }
  const git = (args, input) => {
    const res = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], {
      cwd: dir,
      encoding: 'utf8',
      input,
      env: gitEnv,
    })
    if (res.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed (${res.status}): ${res.stderr}`)
    }
    return res.stdout.trim()
  }
  const write = (rel, content) => {
    const full = join(dir, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
  git(['init', '-b', 'main'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'Test User'])
  write('scripts/build-registry.mjs', '// registry builder v1\n')
  write('manifests/alpha.json', '{"id":"dsh:alpha"}\n')
  write('manifests/beta.json', '{"id":"dsh:beta"}\n')
  write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta"]}\n')
  write('plugins/alpha/index.js', 'export const alpha = 1\n')
  write('README.md', '# Base\n')
  git(['add', '.'])
  git(['commit', '-m', 'initial'])

  return {
    dir,
    gitDir: join(dir, '.git'),
    git,
    gitEnv,
    write,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

describe('checkPureBaseSync', () => {
  it('accepts a clean merge of newer base commits', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/other/index.js', 'export const other = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main advance'])
      const mainTip = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'clean-base-merge')
      assert.equal(result.baseTip, mainTip)
      assert.deepEqual(result.changedFiles, [])
    } finally {
      repo.cleanup()
    }
  })

  it('accepts chained pure merges across multiple main advances against the original approved SHA', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const approvedSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main1.js', 'export const d = 1\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main 1'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main2.js', 'export const d = 2\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main 2'])
      const main2 = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      // Another PR lands on main before triage runs.
      repo.git(['checkout', 'main'])
      repo.write('plugins/main3.js', 'export const d = 3\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main 3'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha: approvedSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.baseTip, main2)
    } finally {
      repo.cleanup()
    }
  })

  it('rejects an unreviewed commit followed by a pure main merge when checked against the approved SHA', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'approved work'])
      const approvedSha = repo.git(['rev-parse', 'HEAD'])

      // Unreviewed commit pushed before a pure main merge (simulates dropped intermediate synchronize run).
      repo.write('plugins/unreviewed.js', 'export const sneaky = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'unreviewed commit'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main1.js', 'export const d = 1\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main advance'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      const liveHeadSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha: approvedSha,
        afterSha: liveHeadSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'non-merge-commit')
    } finally {
      repo.cleanup()
    }
  })

  it('accepts two successive clean main syncs even when both sides reconciled an identical edit on sync 1 and main edited it again on sync 2', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/alpha/index.js', 'export const alpha = 2\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr sets alpha=2'])
      const approvedSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/alpha/index.js', 'export const alpha = 2\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main also sets alpha=2'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/alpha/index.js', 'export const alpha = 3\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main advances alpha=3'])
      const main2 = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha: approvedSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'clean-base-merge')
      assert.equal(result.baseTip, main2)
    } finally {
      repo.cleanup()
    }
  })

  it('accepts registry.json rebuild when PR only changes build-registry.mjs and main adds a manifest', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('scripts/build-registry.mjs', 'export const limit = 9\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr updates registry builder'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('manifests/gamma.json', '{"id":"dsh:gamma"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main adds gamma manifest'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:gamma"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '-m', 'Rebuild registry.json after merging main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'base-merge-with-generated-rebuild')
      assert.deepEqual(result.changedFiles, ['registry.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('accepts a registry.json-only conflict resolved by rebuilding registry.json after another plugin PR lands on main', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('manifests/pr.json', '{"id":"dsh:pr"}\n')
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:pr"]}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr adds manifest and registry entry'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('manifests/main.json', '{"id":"dsh:main"}\n')
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:main"]}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main adds another plugin manifest'])

      repo.git(['checkout', 'feat/pr'])
      const mergeAttempt = spawnSync('git', ['merge', '--no-edit', 'main'], {
        cwd: repo.dir,
        encoding: 'utf8',
        env: repo.gitEnv,
      })
      assert.equal(mergeAttempt.status, 1)
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:main","dsh:pr"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '--no-edit'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'base-merge-with-generated-rebuild')
      assert.deepEqual(result.changedFiles, ['registry.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('accepts clean merge + Rebuild registry.json when both sides touch manifests', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('manifests/pr.json', '{"id":"dsh:pr"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr adds manifest'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('manifests/main.json', '{"id":"dsh:main"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main adds another manifest'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:main","dsh:pr"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '-m', 'Rebuild registry.json after merging main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'base-merge-with-generated-rebuild')
      assert.deepEqual(result.changedFiles, ['registry.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('accepts a registry.json-only conflict resolved inside the merge commit', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["pr"]}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr registry'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["main"]}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main registry'])

      repo.git(['checkout', 'feat/pr'])
      const mergeAttempt = spawnSync('git', ['merge', '--no-edit', 'main'], {
        cwd: repo.dir,
        encoding: 'utf8',
        env: repo.gitEnv,
      })
      assert.equal(mergeAttempt.status, 1)
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["main","pr"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '--no-edit'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, true)
      assert.equal(result.reason, 'base-merge-with-generated-rebuild')
      assert.deepEqual(result.changedFiles, ['registry.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('rejects unprompted registry.json tampering when base only touched unrelated files', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('README.md', '# Updated docs\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'docs update'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-commit', '--no-ff', 'main'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["tampered"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '-m', 'Merge main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'unexpected-generated-change')
      assert.deepEqual(result.changedFiles, ['registry.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('rejects a registry.json rebuild commit after a clean main merge when the main side did not touch manifests', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('manifests/pr.json', '{"id":"dsh:pr"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr adds manifest'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('README.md', '# Updated docs\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'docs update'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      repo.write('registry.json', '{"schemaVersion":1,"plugins":["dsh:alpha","dsh:beta","dsh:pr"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '-m', 'Rebuild registry.json after merging main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'non-merge-commit')
    } finally {
      repo.cleanup()
    }
  })

  it('rejects an evil merge that sneaks a non-generated edit into the merge commit', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main/index.js', 'export const main = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main work'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-commit', '--no-ff', 'main'])
      repo.write('plugins/evil.js', '// sneaked!\n')
      repo.git(['add', 'plugins/evil.js'])
      repo.git(['commit', '-m', 'Merge main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'non-base-changes')
      assert.deepEqual(result.changedFiles, ['plugins/evil.js'])
    } finally {
      repo.cleanup()
    }
  })

  it('rejects a merge that required manual source conflict resolution', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('manifests/alpha.json', '{"id":"dsh:alpha","name":"PR"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr edit'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('manifests/alpha.json', '{"id":"dsh:alpha","name":"Main"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main edit'])

      repo.git(['checkout', 'feat/pr'])
      const mergeAttempt = spawnSync('git', ['merge', '--no-edit', 'main'], {
        cwd: repo.dir,
        encoding: 'utf8',
        env: repo.gitEnv,
      })
      assert.equal(mergeAttempt.status, 1)
      repo.write('manifests/alpha.json', '{"id":"dsh:alpha","name":"PR+Main"}\n')
      repo.git(['add', 'manifests/alpha.json'])
      repo.git(['commit', '--no-edit'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'source-merge-conflict')
      assert.deepEqual(result.conflicts, ['manifests/alpha.json'])
    } finally {
      repo.cleanup()
    }
  })

  it('rejects a standalone edit to registry.json when base did not advance', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.write('registry.json', '{"schemaVersion":1,"plugins":["tampered"]}\n')
      repo.git(['add', 'registry.json'])
      repo.git(['commit', '-m', 'touch registry.json'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'non-merge-commit')
    } finally {
      repo.cleanup()
    }
  })

  it('rejects force-pushes / rebases and unsafe flag-like baseRef values', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main/index.js', 'export const main = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main work'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['rebase', 'main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const rebaseRes = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(rebaseRes.pure, false)
      assert.equal(rebaseRes.reason, 'before-not-ancestor')

      const badRefRes = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: '--all',
      })
      assert.equal(badRefRes.pure, false)
      assert.equal(badRefRes.reason, 'invalid-base-ref')
    } finally {
      repo.cleanup()
    }
  })

  it('rejects merging an unrelated non-base branch alongside main', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'side/unreviewed'])
      repo.write('plugins/side.js', 'export const side = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'side work'])

      repo.git(['checkout', 'main'])
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main/index.js', 'export const main = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main work'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      repo.git(['merge', '--no-edit', 'side/unreviewed'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      const result = checkPureBaseSync({
        gitDir: repo.gitDir,
        beforeSha,
        afterSha,
        baseRef: 'refs/heads/main',
      })
      assert.equal(result.pure, false)
      assert.equal(result.reason, 'non-base-merge')
    } finally {
      repo.cleanup()
    }
  })

  it('rejects deleting or replacing registry.json with a symlink or executable bit even when rebuild is expected', () => {
    const repo = makeRepo()
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('manifests/pr.json', '{"id":"dsh:pr"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr adds manifest'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('manifests/main.json', '{"id":"dsh:main"}\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main adds manifest'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])

      // Case 1: delete registry.json
      const mergeSha = repo.git(['rev-parse', 'HEAD'])
      rmSync(join(repo.dir, 'registry.json'))
      repo.git(['add', '-A'])
      repo.git(['commit', '-m', 'delete registry.json'])
      const deletedSha = repo.git(['rev-parse', 'HEAD'])
      const r1 = checkPureBaseSync({ gitDir: repo.gitDir, beforeSha, afterSha: deletedSha, baseRef: 'refs/heads/main' })
      assert.equal(r1.pure, false)
      assert.equal(r1.reason, 'invalid-generated-blob')

      // Case 2: replace with symlink directly after merge (120000 via git plumbing so it works on all OSes)
      repo.git(['reset', '--hard', mergeSha])
      const targetBlob = repo.git(['hash-object', '-w', '--stdin'], 'index.js')
      repo.git(['update-index', '--add', '--cacheinfo', `120000,${targetBlob},registry.json`])
      repo.git(['commit', '-m', 'symlink registry.json'])
      const symlinkSha = repo.git(['rev-parse', 'HEAD'])
      const r2 = checkPureBaseSync({ gitDir: repo.gitDir, beforeSha, afterSha: symlinkSha, baseRef: 'refs/heads/main' })
      assert.equal(r2.pure, false)
      assert.equal(r2.reason, 'invalid-generated-blob')

      // Case 3: executable file mode directly after merge (100755 instead of 100644)
      repo.git(['reset', '--hard', mergeSha])
      const scriptBlob = repo.git(['hash-object', '-w', '--stdin'], '#!/bin/sh\n')
      repo.git(['update-index', '--add', '--cacheinfo', `100755,${scriptBlob},registry.json`])
      repo.git(['commit', '-m', 'chmod registry.json'])
      const execSha = repo.git(['rev-parse', 'HEAD'])
      const r3 = checkPureBaseSync({ gitDir: repo.gitDir, beforeSha, afterSha: execSha, baseRef: 'refs/heads/main' })
      assert.equal(r3.pure, false)
      assert.equal(r3.reason, 'invalid-generated-blob')
    } finally {
      repo.cleanup()
    }
  })

  it('resolves short commit SHAs uniquely and works via CLI on bare repository objects', () => {
    const repo = makeRepo()
    const bare = mkdtempSync(join(tmpdir(), 'dsb-pure-sync-bare-'))
    try {
      repo.git(['checkout', '-b', 'feat/pr'])
      repo.write('plugins/pr/index.js', 'export const pr = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'pr work'])
      const beforeSha = repo.git(['rev-parse', 'HEAD'])

      repo.git(['checkout', 'main'])
      repo.write('plugins/main/index.js', 'export const main = true\n')
      repo.git(['add', '.'])
      repo.git(['commit', '-m', 'main work'])

      repo.git(['checkout', 'feat/pr'])
      repo.git(['merge', '--no-edit', 'main'])
      const afterSha = repo.git(['rev-parse', 'HEAD'])

      assert.equal(spawnSync('git', ['--git-dir', bare, 'init', '--bare'], { encoding: 'utf8', env: repo.gitEnv }).status, 0)
      assert.equal(
        spawnSync(
          'git',
          ['--git-dir', bare, 'fetch', '--no-tags', repo.dir, 'refs/heads/main:refs/heads/main', 'refs/heads/feat/pr:refs/pull/42/head'],
          { encoding: 'utf8', env: repo.gitEnv },
        ).status,
        0,
      )

      assert.equal(resolveUniqueCommit(bare, beforeSha.slice(0, 8)), beforeSha)
      assert.equal(resolveUniqueCommit(bare, 'deadbeef'), null)
      assert.equal(resolveUniqueCommit(bare, '--all'), null)
      assert.equal(isStrictAncestor(bare, beforeSha, afterSha), true)
      assert.equal(isStrictAncestor(bare, afterSha, afterSha), false)
      assert.equal(isStrictAncestor(bare, afterSha, beforeSha), false)

      const cli = spawnSync(
        process.execPath,
        [SCRIPT_PATH, '--git-dir', bare, '--before', beforeSha, '--after', afterSha, '--base-ref', 'refs/heads/main'],
        { encoding: 'utf8' },
      )
      assert.equal(cli.status, 0, cli.stderr)
      const parsed = JSON.parse(cli.stdout)
      assert.equal(parsed.pure, true)
      assert.equal(parsed.reason, 'clean-base-merge')
    } finally {
      repo.cleanup()
      rmSync(bare, { recursive: true, force: true })
    }
  })
})
