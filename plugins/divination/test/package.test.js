import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

test('the package is a DSH bundle that publishes one sidebar UI entry', () => {
  assert.equal(pkg.name, 'ds-bot-plugin-divination')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, 'index.js')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsBot.ui.entry, './ui/index.js')
  assert.ok(readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8').includes('ds-bot-plugin-divination'))
  assert.ok(pkg.files.includes('ui'))
})

test('nothing under ui/ imports a Node builtin', () => {
  for (const path of filesUnder(join(ROOT, 'ui'))) {
    const source = readFileSync(path, 'utf8')
    assert.doesNotMatch(source, /from ['"]node:/, path)
    assert.doesNotMatch(source, /require\(/, path)
  }
})

test('the upstream MIT notice ships with the plugin', () => {
  const license = readFileSync(join(ROOT, 'licenses', 'chinese-divination-LICENSE.txt'), 'utf8')
  assert.match(license, /MIT License/)
  assert.match(license, /Copyright \(c\) 2026 weekbin/)
  const notice = readFileSync(join(ROOT, 'NOTICE.md'), 'utf8')
  assert.match(notice, /weekbin/)
  assert.match(notice, /MIT/)
  assert.match(notice, /MiniMax-Code-MiniApps/)
})
