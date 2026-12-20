import assert from 'node:assert/strict'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { barDomain, rankedBars, sparkDomain, sparkRows } from '../ui/charts.js'

const VENDOR = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'vendor', 'rhp.js')

test('the example charts are charts another side app could define', () => {
  for (const chart of [rankedBars, sparkRows]) {
    assert.equal(typeof chart.factory, 'function')
    assert.equal(typeof chart.build, 'function')
  }
})

test('barDomain keeps the valid values when a row is missing, NaN or not a number', () => {
  assert.deepEqual(barDomain([{ value: 5 }, { value: undefined }, { value: NaN }, { value: 9 }]), [0, 9])
  assert.deepEqual(barDomain([{ value: -4 }, { value: 2 }]), [-4, 2])
  assert.deepEqual(barDomain([{ value: 'x' }, {}, null]), [0, 1])
  assert.deepEqual(barDomain([]), [0, 1])
  assert.deepEqual(barDomain(undefined), [0, 1])
})

test('sparkDomain reads every finite x and survives a row without points', () => {
  assert.deepEqual(sparkDomain([{ points: [[0, 1], [3, 2]] }, { points: undefined }, {}]), [0, 3])
  assert.deepEqual(sparkDomain([{ points: [[2, 1], [null, 2], [NaN, 3]] }]), [2, 2])
  assert.deepEqual(sparkDomain([]), [0, 1])
})

test('the domains give rhp a scale that covers the data', async () => {
  const { nice } = await import(pathToFileURL(VENDOR).href)
  const withBadRow = nice(...barDomain([{ value: 5 }, { value: undefined }, { value: 9 }]))
  assert.ok(withBadRow.max >= 9, 'one missing value must not cut the scale down to 0..1')
  assert.deepEqual([nice(...barDomain([])).min, nice(...barDomain([])).max], [0, 1])
  const spark = nice(...sparkDomain([{ points: [[0, 1], [23, 2]] }, { points: undefined }]))
  assert.ok(spark.min <= 0 && spark.max >= 23)
})
