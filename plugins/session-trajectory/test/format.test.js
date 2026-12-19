import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  formatAgo, formatBytes, formatClock, formatDuration, formatInt, formatTokens, highlightParts, prettyJson,
  prettyJsonText, safeText, truncateText,
} from '../ui/lib/format.js'

test('formatInt groups thousands without locale data', () => {
  assert.equal(formatInt(1234567), '1,234,567')
  assert.equal(formatInt(-1200), '-1,200')
  assert.equal(formatInt(999), '999')
  assert.equal(formatInt(null), '\u2014')
  assert.equal(formatInt(Number.NaN), '\u2014')
})

test('formatDuration switches unit at a second and at a minute, in both languages', () => {
  assert.equal(formatDuration(250), '250 ms')
  assert.equal(formatDuration(1500), '1.5 s')
  assert.equal(formatDuration(2000), '2 s')
  assert.equal(formatDuration(125_000), '2 min 5 s')
  assert.equal(formatDuration(125_000, 'zh'), '2 分 5 秒')
  assert.equal(formatDuration(3_725_000), '1 h 2 min')
  assert.equal(formatDuration(3_725_000, 'zh'), '1 小时 2 分')
  assert.equal(formatDuration(undefined), '\u2014')
})

test('formatBytes and formatTokens stay compact', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2 KB')
  assert.equal(formatBytes(1_572_864), '1.5 MB')
  assert.equal(formatBytes('x'), '\u2014')
  assert.equal(formatTokens(950), '950')
  assert.equal(formatTokens(1200), '1.2k')
  assert.equal(formatTokens(34_500), '34.5k')
  assert.equal(formatTokens(250_000), '250k')
  assert.equal(formatTokens(1_200_000), '1.2M')
  assert.equal(formatTokens(null), '\u2014')
})

test('formatClock and formatAgo name a moment', () => {
  const at = new Date(2026, 11, 18, 9, 5, 7).getTime()
  assert.equal(formatClock(at), '2026-12-18 09:05:07')
  assert.equal(formatClock(0), '\u2014')
  assert.equal(formatAgo(at, at + 30_000), 'just now')
  assert.equal(formatAgo(at, at + 30_000, 'zh'), '刚刚')
  assert.equal(formatAgo(at, at + 600_000), '10 min ago')
  assert.equal(formatAgo(at, at + 7_200_000, 'zh'), '2 小时前')
  assert.equal(formatAgo(at, at + 30 * 3_600_000), 'yesterday')
  assert.equal(formatAgo(at, at + 3 * 86_400_000, 'zh'), '3 天前')
  assert.equal(formatAgo(at, at + 30 * 86_400_000), '2026-12-18')
  assert.equal(formatAgo(-1, at), '\u2014')
})

test('text helpers never throw on odd values', () => {
  assert.equal(truncateText('  a\n b  ', 10), 'a b')
  assert.equal(truncateText('abcdef', 3), 'ab\u2026')
  assert.equal(truncateText(null, 3), '')
  assert.equal(safeText(undefined), '')
  assert.equal(safeText(4), '4')
  assert.equal(safeText({ a: 1 }), '{\n  "a": 1\n}')
  const cyclic = {}
  cyclic.self = cyclic
  assert.equal(safeText(cyclic), '[object Object]')
  assert.equal(prettyJsonText('{"a":1}'), '{\n  "a": 1\n}')
  assert.equal(prettyJsonText('nope'), 'nope')
  assert.deepEqual(prettyJson({ a: 1 }, 100), { text: '{\n  "a": 1\n}', truncated: false })
  assert.deepEqual(prettyJson({ a: 'xxxxxxxxxx' }, 8), { text: '{\n  "a":', truncated: true })
})

test('highlightParts marks every match without losing text, and stops at the cap', () => {
  assert.deepEqual(highlightParts('Read a.txt', ''), [{ text: 'Read a.txt', hit: false }])
  assert.deepEqual(highlightParts('Read a.txt, read b.txt', 'READ'), [
    { text: 'Read', hit: true },
    { text: ' a.txt, ', hit: false },
    { text: 'read', hit: true },
    { text: ' b.txt', hit: false },
  ])
  const many = highlightParts('aaaaaaaaaa', 'a', 3)
  assert.equal(many.filter(part => part.hit).length, 3)
  assert.equal(many.map(part => part.text).join(''), 'aaaaaaaaaa')
  assert.deepEqual(highlightParts(null, 'x'), [{ text: '', hit: false }])
})
