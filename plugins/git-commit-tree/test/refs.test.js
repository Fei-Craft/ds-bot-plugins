import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDecoration, shortHash, formatDate, clampText, laneColorIndex } from '../ui/lib/refs.js'

const noRefs = { head: null, branches: [], remotes: [], tags: [] }

test('parseDecoration reads an empty decoration as no refs', () => {
  assert.deepEqual(parseDecoration(''), noRefs)
  assert.deepEqual(parseDecoration('   '), noRefs)
  assert.deepEqual(parseDecoration(undefined), noRefs)
})

test('parseDecoration reads HEAD -> main as the checked-out branch', () => {
  assert.deepEqual(parseDecoration('HEAD -> main'), { head: 'main', branches: ['main'], remotes: [], tags: [] })
})

test('parseDecoration reads origin/main as a remote', () => {
  assert.deepEqual(parseDecoration('origin/main'), { head: null, branches: [], remotes: ['origin/main'], tags: [] })
})

test('parseDecoration reads tag: v1.2 as a tag', () => {
  assert.deepEqual(parseDecoration('tag: v1.2'), { head: null, branches: [], remotes: [], tags: ['v1.2'] })
})

test('parseDecoration splits a mixed decoration', () => {
  assert.deepEqual(parseDecoration('HEAD -> main, origin/main, tag: v1.2'), {
    head: 'main',
    branches: ['main'],
    remotes: ['origin/main'],
    tags: ['v1.2'],
  })
})

test('parseDecoration reads a detached HEAD', () => {
  assert.deepEqual(parseDecoration('HEAD'), { head: 'HEAD', branches: [], remotes: [], tags: [] })
})

test('shortHash keeps the first seven characters', () => {
  assert.equal(shortHash('0123456789abcdef'), '0123456')
  assert.equal(shortHash('abc'), 'abc')
  assert.equal(shortHash(undefined), '')
})

test('formatDate writes YYYY-MM-DD HH:mm in the given zone', () => {
  assert.equal(formatDate('2026-12-18T03:04:05Z', 'UTC'), '2026-12-18 03:04')
  assert.equal(formatDate('2026-12-18T03:04:05Z', 'Asia/Shanghai'), '2026-12-18 11:04')
  assert.equal(formatDate('2026-12-18T00:04:00Z', 'UTC'), '2026-12-18 00:04')
  assert.equal(formatDate('2026-12-18T23:59:00Z', 'UTC'), '2026-12-18 23:59')
})

test('formatDate returns an empty string for an unusable date', () => {
  assert.equal(formatDate('not a date', 'UTC'), '')
  assert.equal(formatDate(undefined, 'UTC'), '')
})

test('clampText leaves short text alone and cuts long text to the limit', () => {
  assert.equal(clampText('short', 10), 'short')
  assert.equal(clampText('abcdefghij', 10), 'abcdefghij')
  assert.equal(clampText('abcdefghijk', 10), 'abcdefghi…')
  assert.equal(clampText('abcdefghijk', 10).length, 10)
  assert.equal(clampText('abc', 0), '')
  assert.equal(clampText(null, 5), '')
})

test('laneColorIndex wraps lanes onto four colours', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, -1, -4].map(laneColorIndex), [0, 1, 2, 3, 0, 1, 3, 0])
})
