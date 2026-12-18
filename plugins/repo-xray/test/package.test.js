import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = join(PLUGIN, '..', '..')
const pkg = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(join(REPO, 'manifests', 'ds-bot-plugin-repo-xray.json'), 'utf8'))

test('the package is a DSH bundle with a Side App entry that needs the chart kit', () => {
  assert.equal(pkg.name, 'ds-bot-plugin-repo-xray')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(existsSync(join(PLUGIN, pkg.dsh.bundle.patch)))
  assert.equal(pkg.dsBot?.ui?.entry, './ui/index.js')
  assert.ok(existsSync(join(PLUGIN, pkg.dsBot.ui.entry)))
  assert.deepEqual(pkg.dsBot.ui.inject, ['rhpCharts'])
})

test('the package ships what the Side App serves and nothing it does not need', () => {
  for (const entry of ['ui', 'index.js', 'cordis.patch.yml', 'README.md', 'NOTICE.md', 'licenses']) {
    assert.ok(pkg.files.includes(entry), `files must list ${entry}`)
    assert.ok(existsSync(join(PLUGIN, entry)), `${entry} must exist`)
  }
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.peerDependencies, undefined)
})

test('the panel ships only file types the host serves', () => {
  const served = new Set(['.js', '.mjs', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.woff', '.woff2', '.ttf'])
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
  const files = walk(join(PLUGIN, 'ui'))
  assert.ok(files.length > 0)
  for (const path of files) assert.ok(served.has(extname(path).toLowerCase()), `${path} is not a served file type`)
})

test('the registry manifest points at this plugin', () => {
  assert.equal(manifest.id, 'dsh:ds-bot-plugin-repo-xray')
  assert.equal(manifest.kind, 'dsh')
  assert.equal(manifest.install.packageName, pkg.name)
  assert.match(manifest.install.spec, /^github:Fei-Craft\/ds-bot-plugins#[0-9a-f]{40}&path:plugins\/repo-xray$/)
  assert.ok(existsSync(join(REPO, manifest.install.spec.split('&path:')[1])))
})

test('the upstream notice and its licence text ship with the plugin', () => {
  const notice = readFileSync(join(PLUGIN, 'NOTICE.md'), 'utf8')
  assert.match(notice, /repo-xray/)
  assert.match(notice, /yujiachen-y/)
  assert.match(notice, /MIT/)
  assert.match(notice, /https:\/\/github\.com\/MiniMax-AI\/MiniMax-Code-MiniApps\/tree\/main\/plugins\/yujiachen-y\/repo-xray/)
  const licence = readFileSync(join(PLUGIN, 'licenses', 'repo-xray-MIT.txt'), 'utf8').replace(/\r\n/g, '\n')
  assert.match(licence, /^MIT License\n\nCopyright \(c\) 2026 yujiachen-y\n/)
  assert.match(licence, /THE SOFTWARE IS PROVIDED "AS IS"/)
  assert.match(readFileSync(join(PLUGIN, 'README.md'), 'utf8'), /repo-xray/)
})
