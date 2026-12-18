import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = dirname(here)
const repo = dirname(dirname(plugin))
const read = (...parts) => readFileSync(join(...parts), 'utf8')

function uiFiles(dir = join(plugin, 'ui'), found = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) uiFiles(path, found)
    else if (path.endsWith('.js')) found.push(path)
  }
  return found
}

test('package.json declares a UI-only DSH bundle', () => {
  const pkg = JSON.parse(read(plugin, 'package.json'))
  assert.equal(pkg.name, 'ds-bot-plugin-session-trajectory')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.deepEqual(pkg.dsh, { bundle: { patch: './cordis.patch.yml' } })
  assert.deepEqual(pkg.dsBot, { ui: { entry: './ui/index.js', name: 'Session Trajectory' } })
  assert.deepEqual(pkg.files, ['cordis.patch.yml', 'ui', 'licenses', 'NOTICE.md', 'README.md', 'README.zh.md'])
  assert.equal(pkg.dependencies, undefined)
  assert.equal(read(plugin, 'cordis.patch.yml').trim().split('\n').at(-1), '[]')
  for (const name of pkg.files) assert.ok(existsSync(join(plugin, name)), name + ' ships')
})

test('the manifest names this package and pins a reachable commit', () => {
  const manifest = JSON.parse(read(repo, 'manifests', 'ds-bot-plugin-session-trajectory.json'))
  assert.equal(manifest.id, 'dsh:ds-bot-plugin-session-trajectory')
  assert.equal(manifest.kind, 'dsh')
  assert.equal(manifest.category, 'dev')
  assert.equal(manifest.install.packageName, 'ds-bot-plugin-session-trajectory')
  const match = /^github:Fei-Craft\/ds-bot-plugins#([0-9a-f]{40})&path:plugins\/session-trajectory$/.exec(manifest.install.spec)
  assert.ok(match, manifest.install.spec)
  execFileSync('git', ['-C', repo, 'cat-file', '-e', match[1] + '^{commit}'])
  assert.match(manifest.description, /mmc-trajectory by avatasia \(MIT\)/)
  assert.match(manifest.locales.zh.description, /mmc-trajectory（MIT）/)
})

test('the upstream MIT licence and the notice ship with the plugin', () => {
  const licence = read(plugin, 'licenses', 'mmc-trajectory-MIT.txt')
  assert.match(licence.split('\n')[0], /^MIT License$/)
  assert.match(licence, /Copyright \(c\) 2026 avatasia/)
  assert.match(licence, /The above copyright notice and this permission notice shall be included in all/)
  const notice = read(plugin, 'NOTICE.md')
  assert.match(notice, /mmc-trajectory/)
  assert.match(notice, /avatasia/)
  assert.match(notice, /MiniMax-AI\/MiniMax-Code-MiniApps\/tree\/main\/plugins\/avatasia\/mmc-trajectory/)
  assert.match(notice, /MIT/)
  assert.match(read(plugin, 'README.md'), /NOTICE\.md/)
  assert.match(read(plugin, 'README.zh.md'), /NOTICE\.md/)
})

test('the UI makes no network request and compiles nothing at run time', () => {
  const files = uiFiles()
  assert.ok(files.length >= 10)
  for (const file of files) {
    const source = read(file)
    const name = file.slice(plugin.length + 1).replaceAll('\\', '/')
    assert.doesNotMatch(source, /https?:\/\//, name + ' names an absolute URL')
    assert.doesNotMatch(source, /\beval\s*\(|new Function|Function\s*\(/, name + ' compiles code')
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML/, name + ' writes HTML')
    assert.doesNotMatch(source, /XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts/, name + ' opens another channel')
    if (name !== 'ui/api.js') assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' fetches')
  }
  const api = read(plugin, 'ui', 'api.js')
  assert.match(api, /export const ROUTE = 'api\/bot'/)
  assert.match(api, /credentials: 'same-origin'/)
  assert.doesNotMatch(api, /https?:\/\//)
})
