import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  baseName, clamp01, count, dateLabel, dirName, monthLabel, monthShort, percent, plural, shortSha, textOf,
} from '../ui/lib/format.js'

test('count and percent only render real numbers', () => {
  assert.equal(count(1234), '1,234')
  assert.equal(count(12.6), '13')
  assert.equal(count(undefined), '0')
  assert.equal(count(Number.NaN), '0')
  assert.equal(percent(0.1234), '12%')
  assert.equal(percent(0.1234, 1), '12.3%')
  assert.equal(percent(null), '–')
  assert.equal(clamp01(1.7), 1)
  assert.equal(clamp01(-1), 0)
  assert.equal(clamp01('x'), 0)
})

test('dates arrive as calendar strings or epoch seconds', () => {
  assert.equal(dateLabel('2026-12-18'), '2026-12-18')
  assert.equal(dateLabel('2026-12-18 10:00'), '2026-12-18')
  assert.equal(dateLabel(1_767_225_600), '2026-01-01')
  assert.equal(dateLabel(0), '')
  assert.equal(dateLabel(null), '')
  assert.equal(dateLabel('soon'), '')
})

test('a month key reads as a month', () => {
  assert.equal(monthLabel('2026-01'), 'Jan 2026')
  assert.equal(monthShort('2026-12'), 'Dec ’26')
  assert.equal(monthLabel('nope'), 'nope')
  assert.equal(monthShort(''), '')
})

test('paths, names and messages', () => {
  assert.equal(baseName('src/host/store.js'), 'store.js')
  assert.equal(baseName('README.md'), 'README.md')
  assert.equal(dirName('src/host/store.js'), 'src/host')
  assert.equal(dirName('README.md'), '')
  assert.equal(shortSha('abcdef1234567'), 'abcdef1')
  assert.equal(plural(1, 'commit'), '1 commit')
  assert.equal(plural(2, 'commit'), '2 commits')
  assert.equal(textOf(new Error('boom')), 'boom')
  assert.equal(textOf('plain'), 'plain')
})
