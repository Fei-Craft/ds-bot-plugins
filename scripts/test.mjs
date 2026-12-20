#!/usr/bin/env node
// Cross-platform test runner: discovers all *.test.{js,mjs} files under
// `plugins/` and `scripts/` and invokes `node --test` with explicit paths.
// Passing bare directories to `node --test` fails on Node 24+, and single-quoted
// globs fail on Windows cmd.exe.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const TEST_FILE_RE = /\.test\.m?js$/
const SKIP_DIRS = new Set(['node_modules', '.git'])

function collectTests(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectTests(full, out)
    else if (entry.isFile() && TEST_FILE_RE.test(entry.name)) out.push(full)
  }
  return out
}

const files = [
  ...collectTests(join(ROOT, 'plugins')),
  ...collectTests(join(ROOT, 'scripts')),
].sort()

if (files.length === 0) {
  console.error('test: no *.test.{js,mjs} files found under plugins/ or scripts/')
  process.exit(1)
}

const extraArgs = process.argv.slice(2)
const result = spawnSync(process.execPath, ['--test', ...extraArgs, ...files], {
  cwd: ROOT,
  stdio: 'inherit',
})
if (result.error) {
  console.error(result.error)
  process.exit(1)
}
if (result.signal) {
  process.kill(process.pid, result.signal)
}
process.exit(result.status ?? 1)
