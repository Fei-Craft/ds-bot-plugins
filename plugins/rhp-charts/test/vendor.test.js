import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

const VENDOR_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'vendor')
const source = readFileSync(join(VENDOR_DIR, 'rhp.js'), 'utf8')

function exportedNames() {
  const names = new Set()
  for (const match of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()
      if (name) names.add(name)
    }
  }
  return names
}

test('the vendored runtime is one self-contained module', () => {
  assert.doesNotMatch(source, /^\s*import\s/m, 'no import may be left for the browser to resolve')
  assert.doesNotMatch(source, /\bfetch\s*\(/, 'the runtime must not reach the network')
  assert.ok(statSync(join(VENDOR_DIR, 'rhp.js')).size < 400 * 1024, 'the bundle stays small')
})

test('the vendored runtime compiles nothing at run time', () => {
  assert.doesNotMatch(source, /new Function/, "rhp's html template needs eval, which the host CSP refuses")
  assert.doesNotMatch(source, /\beval\s*\(/)
})

test('the vendored runtime exports what charts are written with', () => {
  const names = exportedNames()
  for (const name of ['Chart', 'Plot', 'Bar', 'Label', 'Line', 'slat', 'sortBy', 'nice', 'extent', 'h', 'createComponent', 'render', 'createStore', 'reconcile', 'unwrap']) {
    assert.ok(names.has(name), `missing export: ${name}`)
  }
})

test('the vendored runtime carries its provenance and licence texts', () => {
  assert.match(source, /@bezda\/rhp@2\.2\.0/, 'the banner names the rhp version')
  assert.match(source, /solid-js@1\.9\.15/, 'the banner names the solid-js version')
  for (const file of ['rhp.LICENSE.txt', 'solid-js.LICENSE.txt']) {
    const path = join(VENDOR_DIR, file)
    assert.ok(existsSync(path), `missing ${file}`)
    assert.match(readFileSync(path, 'utf8'), /MIT License/)
  }
})

test('the vendored runtime loads without a browser', async () => {
  const rhp = await import(pathToFileURL(join(VENDOR_DIR, 'rhp.js')).href)
  assert.equal(typeof rhp.slat, 'function')
  assert.equal(typeof rhp.h, 'function')
  assert.equal(typeof rhp.createComponent, 'function')
})
