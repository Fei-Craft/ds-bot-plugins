import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const PLUGIN = dirname(dirname(fileURLToPath(import.meta.url)))
const REPO = dirname(dirname(PLUGIN))
const read = path => readFileSync(join(PLUGIN, path), 'utf8')
const pkg = JSON.parse(read('package.json'))
const manifest = JSON.parse(readFileSync(join(REPO, 'manifests', 'dsh-mcp-call-lens.json'), 'utf8'))

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

test('the package is a UI-only DSH plugin whose entry files exist', () => {
  assert.equal(pkg.name, 'ds-bot-plugin-mcp-call-lens')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsBot.ui.entry, './ui/index.js')
  for (const path of ['index.js', 'cordis.patch.yml', 'ui/index.js', 'README.md', 'NOTICE.md', 'licenses/mcp-lens-MIT.txt']) {
    assert.equal(existsSync(join(PLUGIN, path)), true, path)
  }
  for (const path of pkg.files) assert.equal(existsSync(join(PLUGIN, path)), true, path)
})

test('the manifest lists this package and pins a commit of this repository', () => {
  assert.equal(manifest.id, 'dsh:ds-bot-plugin-mcp-call-lens')
  assert.equal(manifest.kind, 'dsh')
  assert.equal(manifest.install.packageName, pkg.name)
  assert.match(manifest.install.spec, /^github:Fei-Craft\/ds-bot-plugins#[0-9a-f]{40}&path:plugins\/mcp-call-lens$/)
  assert.notEqual(manifest.install.spec.includes('#0000000000'), true, 'the spec still carries its placeholder commit')
  assert.equal(manifest.version, pkg.version)
})

test('the upstream licence and its notice ship with the plugin', () => {
  const licence = read('licenses/mcp-lens-MIT.txt')
  assert.match(licence, /^MIT License/)
  assert.match(licence, /Copyright \(c\) 2026 Isaque Gozzi Duarte/)
  assert.match(licence, /THE SOFTWARE IS PROVIDED "AS IS"/)
  const notice = read('NOTICE.md')
  assert.match(notice, /github\.com\/isaquegozzi\/mcp-lens/)
  assert.match(notice, /Isaque Gozzi Duarte/)
  assert.match(notice, /MIT/)
})

test('the panel code stays inside the renderer: no outside URL, no run-time compilation, one host route', () => {
  const sources = walk(join(PLUGIN, 'ui')).filter(path => path.endsWith('.js'))
  assert.ok(sources.length >= 6)
  for (const path of sources) {
    const code = readFileSync(path, 'utf8')
    const name = path.slice(PLUGIN.length + 1).replace(/\\/g, '/')
    assert.equal(/https?:\/\//.test(code), false, `${name} names an outside URL`)
    assert.equal(/\beval\s*\(|new Function\b/.test(code), false, `${name} compiles code at run time`)
    assert.equal(/\bfetch\s*\(/.test(code), name === 'ui/api.js', `${name} calls fetch`)
    assert.equal(/import\s*\(\s*['"]https?:/.test(code), false, name)
  }
  assert.match(read('ui/api.js'), /ROUTE = 'api\/bot'/)
  assert.match(read('ui/api.js'), /ENDPOINT = 'mcp-calls'/)
})

test('the README states the host endpoint and the recording trade-off', () => {
  const readme = read('README.md')
  assert.match(readme, /mcp-calls/)
  assert.match(readme, /Not recorded/)
  assert.match(readme, /Argument values/)
  assert.match(readme, /rhpCharts/)
  assert.match(readme, /cannot see/i)
})
