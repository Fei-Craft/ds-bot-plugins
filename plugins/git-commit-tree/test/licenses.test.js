// The Apache-2.0 text that ships with this package has to be the official one: an
// installed plugin receives these two files instead of a copy of the repository's
// LICENSE, and the terms have to match it word for word.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const LICENSE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'licenses')
const SHIPPED = {
  'git-tree-LICENSE.txt': readFileSync(join(LICENSE_DIR, 'git-tree-LICENSE.txt'), 'utf8'),
  'ZCode-LICENSE.txt': readFileSync(join(LICENSE_DIR, 'ZCode-LICENSE.txt'), 'utf8'),
}

// Wording only the official text carries; each one is a place a rewrite changed a
// defined term or the scope of the contribution grant.
const CANONICAL = [
  'to the Licensor or its representatives',
  'for the purpose of discussing and improving the Work, but',
  'except as required for reasonable and customary use in',
  'APPENDIX: How to apply the Apache License to your work.',
]

const REWRITTEN = [
  'to the Licensed or its representatives',
  'tracking or otherwise improving the Work',
]

test('both shipped licences carry the official Apache-2.0 terms', () => {
  for (const [name, text] of Object.entries(SHIPPED)) {
    for (const phrase of CANONICAL) assert.ok(text.includes(phrase), `${name} is missing: ${phrase}`)
  }
})

test('neither shipped licence redefines a term', () => {
  for (const [name, text] of Object.entries(SHIPPED)) {
    for (const phrase of REWRITTEN) assert.ok(!text.includes(phrase), `${name} still carries: ${phrase}`)
  }
})

test('the adapted material stays attributed', () => {
  assert.ok(SHIPPED['ZCode-LICENSE.txt'].includes('zai-org/ZCode'), 'the ZCode source is named')
  assert.ok(SHIPPED['git-tree-LICENSE.txt'].includes('Microbiosis'), 'the git-tree author is named')
})
