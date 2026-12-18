import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fitTreemap, layoutTreemap } from '../ui/lib/treemap.js'

const area = rect => rect.w * rect.h
const overlaps = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-9
  && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-9
const ratio = (rect, width, height) => (rect.w * width) / (rect.h * height)

test('nothing to lay out gives nothing', () => {
  assert.deepEqual(layoutTreemap([]), [])
  assert.deepEqual(layoutTreemap([{ id: 'a', weight: 0 }, { id: 'b', weight: Number.NaN }]), [])
  assert.deepEqual(layoutTreemap([{ id: 'a', weight: 1 }], { width: 0, height: 10 }), [])
  assert.deepEqual(layoutTreemap(undefined), [])
})

test('one block fills the container', () => {
  assert.deepEqual(layoutTreemap([{ id: 'a', weight: 3 }], { width: 200, height: 100 }), [{ id: 'a', x: 0, y: 0, w: 1, h: 1 }])
})

test('every block gets a share of the container that matches its weight', () => {
  const items = [{ id: 'a', weight: 5 }, { id: 'b', weight: 3 }, { id: 'c', weight: 2 }, { id: 'd', weight: 1 }, { id: 'e', weight: 0.5 }]
  const rects = layoutTreemap(items, { width: 400, height: 300 })
  assert.deepEqual(rects.map(rect => rect.id).sort(), ['a', 'b', 'c', 'd', 'e'])
  const total = items.reduce((sum, item) => sum + item.weight, 0)
  for (const item of items) {
    const rect = rects.find(candidate => candidate.id === item.id)
    assert.ok(Math.abs(area(rect) - item.weight / total) < 1e-9, `${item.id} has the wrong area`)
    assert.ok(rect.x >= -1e-9 && rect.y >= -1e-9 && rect.x + rect.w <= 1 + 1e-9 && rect.y + rect.h <= 1 + 1e-9, `${item.id} leaves the container`)
  }
  assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - 1) < 1e-9)
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) assert.equal(overlaps(rects[i], rects[j]), false)
  }
})

test('equal blocks in a wide container stand side by side', () => {
  const rects = layoutTreemap([{ id: 'a', weight: 1 }, { id: 'b', weight: 1 }, { id: 'c', weight: 1 }], { width: 300, height: 100 })
  for (const rect of rects) {
    assert.ok(Math.abs(rect.w - 1 / 3) < 1e-9)
    assert.ok(Math.abs(rect.h - 1) < 1e-9)
  }
})

test('a block too thin to read or click is set aside and the rest laid out again', () => {
  const items = [{ id: 'big', weight: 5000 }, { id: 'mid', weight: 400 }, { id: 'tiny', weight: 1 }]
  const { rects, dropped } = fitTreemap(items, { width: 216, height: 173, min: 10 })
  assert.deepEqual(dropped, ['tiny'])
  assert.deepEqual(rects.map(rect => rect.id).sort(), ['big', 'mid'])
  for (const rect of rects) assert.ok(rect.w * 216 >= 10 && rect.h * 173 >= 10)
  assert.ok(Math.abs(rects.reduce((sum, rect) => sum + area(rect), 0) - 1) < 1e-9)
})

test('nothing is set aside while every block is large enough', () => {
  const items = [{ id: 'a', weight: 3 }, { id: 'b', weight: 2 }, { id: 'c', weight: 1 }]
  assert.deepEqual(fitTreemap(items, { width: 400, height: 300, min: 10 }), { rects: layoutTreemap(items, { width: 400, height: 300 }), dropped: [] })
  assert.deepEqual(fitTreemap([], { width: 400, height: 300 }), { rects: [], dropped: [] })
})

test('blocks that are all too small are still drawn', () => {
  const items = [{ id: 'a', weight: 1 }, { id: 'b', weight: 1 }]
  const { rects, dropped } = fitTreemap(items, { width: 12, height: 12, min: 10 })
  assert.deepEqual(dropped, [])
  assert.deepEqual(rects.map(rect => rect.id).sort(), ['a', 'b'])
})

test('the large blocks stay near square, whatever the container', () => {
  for (const [width, height] of [[216, 180], [496, 396], [100, 400]]) {
    const rects = layoutTreemap(Array.from({ length: 28 }, (_, index) => ({ id: index, weight: 30 - index })), { width, height })
    for (const rect of rects.slice(0, 10)) {
      const shape = ratio(rect, width, height)
      assert.ok(shape < 3 && shape > 1 / 3, `block ${rect.id} is ${shape.toFixed(2)} wide for its height`)
    }
  }
})
