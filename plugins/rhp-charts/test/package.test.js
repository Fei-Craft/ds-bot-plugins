import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = join(PLUGIN, '..', '..')
const pkg = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8'))

test('the package is a DSH bundle with a Side App entry', () => {
  assert.equal(pkg.name, 'ds-bot-plugin-rhp-charts')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(existsSync(join(PLUGIN, pkg.dsh.bundle.patch)))
  assert.equal(pkg.dsBot?.ui?.entry, './ui/index.js')
  assert.ok(existsSync(join(PLUGIN, pkg.dsBot.ui.entry)))
})

test('the package ships what the Side App serves and nothing it does not need', () => {
  for (const entry of ['ui', 'index.js', 'cordis.patch.yml', 'README.md', 'README.zh.md', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(pkg.files.includes(entry), `files must list ${entry}`)
  }
  assert.equal(pkg.dependencies, undefined, 'the runtime is vendored, so the package has no dependencies')
  assert.equal(pkg.peerDependencies, undefined, 'the host half registers nothing, so it needs no peer packages')
})

test('the registry manifest points at this plugin', () => {
  const manifest = JSON.parse(readFileSync(join(REPO, 'manifests', 'rhp-charts.json'), 'utf8'))
  assert.equal(manifest.id, 'dsh:ds-bot-plugin-rhp-charts')
  assert.equal(manifest.kind, 'dsh')
  assert.equal(manifest.install.packageName, pkg.name)
  assert.match(manifest.install.spec, /^github:Fei-Craft\/ds-bot-plugins#[0-9a-f]{40}&path:plugins\/rhp-charts$/)
  assert.ok(existsSync(join(REPO, manifest.install.spec.split('&path:')[1])))
})
