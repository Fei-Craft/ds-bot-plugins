// Guards for two layout and motion decisions the panel's height depends on: the
// detail has to share the leftover height with the list, and a reader who asked for
// reduced motion must not get a faster spin instead of a still one.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PANEL_CSS } from '../ui/style.js'

const rule = selector => {
  const match = PANEL_CSS.match(new RegExp(`\\${selector} \\{[^}]*\\}`))
  assert.ok(match, `${selector} has a rule`)
  return match[0]
}

test('the detail shares the leftover height with the list', () => {
  const detail = rule('.gct-detail')
  assert.ok(detail.includes('flex: 0 1 auto'), 'the detail shrinks instead of overflowing the root')
  assert.ok(detail.includes('min-height: 0'), 'no floor keeps it taller than the space left')
  assert.ok(detail.includes('overflow: auto'), 'a shrunk detail scrolls inside itself')
  const graph = rule('.gct-graph-wrap')
  assert.ok(graph.includes('flex: 1 1 auto'), 'the list takes the height the detail leaves')
})

test('reduced motion cancels the refresh spin instead of shortening it', () => {
  const block = PANEL_CSS.match(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\}/)
  assert.ok(block, 'the reduced motion block exists')
  assert.ok(block[0].includes('animation: none'), 'an infinite spin is cancelled, not sped up')
  assert.ok(!/animation-duration:\s*0\.01ms/.test(block[0]), 'a shortened infinite iteration is what turned the icon faster')
})
