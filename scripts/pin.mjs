#!/usr/bin/env node
// Pin the git commit a plugin manifest's install spec points at, and check
// that existing pins still describe the commit that last touched the path.
//
//   node scripts/pin.mjs           check pins (CI)
//   node scripts/pin.mjs --write   rewrite every pin to `git log -1 -- <path>`
//
// Merge requirement: PRs that change self-hosted `plugins/*` code and pin an
// in-PR commit must be merged with a regular merge commit (`--merge`, never
// squash or rebase) so pinned ancestor SHAs remain reachable on `main`.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const MANIFESTS_DIR = join(ROOT, 'manifests')
const SPEC_RE = /^(?:github:Fei-Craft\/ds-bot-plugins|git\+https:\/\/github\.com\/Fei-Craft\/ds-bot-plugins(?:\.git)?)#([0-9a-f]{40})&path:(.+)$/
const WRITE = process.argv.includes('--write')

function git(args) {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
  } catch (error) {
    return { ok: false, out: `${error.stderr ?? error.message}`.trim() }
  }
}

const head = git(['rev-parse', '--verify', 'HEAD'])
if (!head.ok) {
  console.error(`pin: not a git checkout (${head.out})`)
  process.exit(1)
}

let failed = false
for (const name of readdirSync(MANIFESTS_DIR).filter(n => n.endsWith('.json')).sort()) {
  const file = join(MANIFESTS_DIR, name)
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const spec = doc?.install?.spec
  if (typeof spec !== 'string') continue
  const match = spec.match(SPEC_RE)
  if (!match) continue
  const [, sha, rawPath] = match
  const path = rawPath.replace(/^\/+/, '')
  if (!path) {
    console.error(`${name}: empty subpath in install.spec "${spec}"`)
    failed = true
    continue
  }
  const last = git(['log', '-1', '--format=%H', '--', path])
  if (!last.ok || !last.out) {
    console.error(`${name}: cannot resolve a commit for path "${path}": ${last.out || 'no commits touch it'}`)
    failed = true
    continue
  }
  if (WRITE) {
    if (last.out === sha) continue
    doc.install.spec = spec.replace(`#${sha}&`, `#${last.out}&`)
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`)
    console.log(`${name}: pinned to ${last.out} (${path})`)
    continue
  }
  const commit = git(['cat-file', '-e', `${sha}^{commit}`])
  if (!commit.ok) {
    console.error(`${name}: pinned commit ${sha} is not in this checkout; run \`npm run pin\` to update`)
    failed = true
    continue
  }
  // The object alone proves nothing: a commit rewritten by a rebase or an
  // amend stays in the object database until it is garbage collected, and a
  // path diff against it is empty. Only an ancestor of HEAD is on this branch.
  const ancestor = git(['merge-base', '--is-ancestor', sha, 'HEAD'])
  if (!ancestor.ok) {
    console.error(`${name}: pinned commit ${sha} is not an ancestor of HEAD; run \`npm run pin\` to update`)
    failed = true
    continue
  }
  const diff = git(['diff', '--quiet', sha, 'HEAD', '--', path])
  if (!diff.ok) {
    console.error(`${name}: ${path} changed since ${sha}; run \`npm run pin\` to update the pin`)
    failed = true
    continue
  }
  console.log(`${name}: pin ${sha} is current for ${path} (HEAD ${head.out.slice(0, 12)})`)
}

if (failed) process.exit(1)
