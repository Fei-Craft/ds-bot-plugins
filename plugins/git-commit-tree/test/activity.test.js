// Commit activity bucketing and the props handed to the chart.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { activityDomain, activityProps, bucketByDay } from '../ui/lib/activity.js'

const NOW = new Date(2026, 11, 18, 12, 0, 0).getTime()

const iso = (year, month, day, hour = 10) => new Date(year, month, day, hour).toISOString()

test('every day of the window is present, oldest first, with zero for quiet days', () => {
  const buckets = bucketByDay([
    { date: iso(2026, 11, 18) },
    { date: iso(2026, 11, 18, 18) },
    { date: iso(2026, 11, 16) },
  ], { days: 3, now: NOW })
  assert.deepEqual(buckets.map(bucket => bucket.day), ['2026-12-16', '2026-12-17', '2026-12-18'])
  assert.deepEqual(buckets.map(bucket => bucket.value), [1, 0, 2])
})

test('commits are counted on the day of the reader time zone', () => {
  const buckets = bucketByDay([
    { date: iso(2026, 11, 18, 0) },
    { date: iso(2026, 11, 18, 23) },
    { date: iso(2026, 11, 17, 23) },
  ], { days: 2, now: NOW })
  assert.deepEqual(buckets.map(bucket => bucket.value), [1, 2])
})

test('an unreadable date and an empty list are harmless', () => {
  assert.deepEqual(bucketByDay([{ date: 'not a date' }, {}], { days: 2, now: NOW }).map(bucket => bucket.value), [0, 0])
  assert.equal(bucketByDay([], { days: 5, now: NOW }).length, 5)
  assert.equal(bucketByDay(null, { days: 5, now: NOW }).length, 5)
})

test('the window is clamped to a sane size', () => {
  assert.equal(bucketByDay([], { days: 0, now: NOW }).length, 1)
  assert.equal(bucketByDay([], { days: 900, now: NOW }).length, 60)
})

test('the x domain covers every finite point and never collapses', () => {
  assert.deepEqual(activityDomain([[0, 1], [3, 2]]), [0, 3])
  assert.deepEqual(activityDomain([]), [0, 1])
  assert.deepEqual(activityDomain([[Number.NaN, 1]]), [0, 1])
})

test('the chart props carry one row of points and the newest value', () => {
  const props = activityProps([{ day: '2026-12-17', value: 1 }, { day: '2026-12-18', value: 4 }])
  assert.equal(props.rows.length, 1)
  assert.deepEqual(props.rows[0].points, [[0, 1], [1, 4]])
  assert.equal(props.rows[0].last, 4)
  assert.equal(activityProps([]).rows[0].last, 0)
})
