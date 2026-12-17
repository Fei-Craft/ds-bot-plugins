import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  botsByRef, failedRoute, familyOf, filterRows, formatContext, formatTokens, groupByFamily,
  hourKeyOf, normalizeRoute, planModels, sameModels, stableStringify, summarizeUsage,
} from '../ui/lib/model.js'

const provider = (over = {}) => ({ id: 'openrouter', name: 'OpenRouter', key: { configured: true, writable: true }, ...over })

const detail = (models, over = {}) => ({
  id: 'openrouter',
  name: 'OpenRouter',
  revision: 7,
  writable: true,
  fields: ['baseURL', 'models', 'modelOverrides', 'retryPolicy'],
  models: { user: null, overrides: null, inherited: [], installed: [], served: [], maxModels: 50, ...models },
  ...over,
})

test('familyOf takes what stands before the first slash', () => {
  assert.equal(familyOf('anthropic/claude-3'), 'anthropic')
  // A leading slash after the marker leaves nothing before it, as upstream treats it.
  assert.equal(familyOf('~/vendor/model'), 'other')
  assert.equal(familyOf('gpt-5'), 'other')
})

test('formatContext and formatTokens only render real numbers', () => {
  assert.equal(formatContext(1_000_000), '1M')
  assert.equal(formatContext(128_000), '128k')
  assert.equal(formatContext(0), '')
  assert.equal(formatContext(undefined), '')
  assert.equal(formatTokens(0), '0')
  assert.equal(formatTokens(1_500), '1.5k')
  assert.equal(formatTokens(2_500_000), '2.5M')
})

test('hourKeyOf matches the host hour bucket', () => {
  assert.equal(hourKeyOf(Date.parse('2026-12-18T03:15:00Z'), 'UTC'), '2026-12-18 03')
  assert.equal(hourKeyOf(Date.parse('2026-12-18T03:59:59Z'), 'UTC'), '2026-12-18 03')
})

test('a catalog route without a stored list serves everything it lists', () => {
  const route = normalizeRoute(provider(), detail({
    served: [{ id: 'a/one', ref: 'openrouter/a/one', name: 'One' }, { id: 'b/two', ref: 'openrouter/b/two', name: 'Two' }],
    installed: [{ id: 'a/one' }, { id: 'b/two' }],
  }))
  assert.equal(route.editable, true)
  assert.equal(route.explicit, null)
  assert.deepEqual(route.rows.map(row => [row.id, row.enabled, row.family]), [['a/one', true, 'a'], ['b/two', true, 'b']])
})

test('a stored list decides what is enabled and keeps each stored entry', () => {
  const stored = { id: 'a/one', name: 'One', contextWindow: 200_000, compat: { maxTokensField: 'max_tokens' } }
  const route = normalizeRoute(provider(), detail({
    user: [stored, 'b/two'],
    served: [{ id: 'a/one', ref: 'openrouter/a/one', name: 'One' }],
    installed: [{ id: 'a/one', contextWindow: 100_000 }, { id: 'c/three', name: 'Three', input: ['text', 'image'] }],
  }))
  assert.deepEqual(route.rows.map(row => [row.id, row.enabled]), [['a/one', true], ['b/two', true], ['c/three', false]])
  assert.equal(route.rows[0].contextWindow, 200_000)
  assert.equal(route.rows[2].acceptsImages, true)
  assert.deepEqual(route.explicit, [stored, { id: 'b/two' }])
  assert.deepEqual(route.catalog, ['a/one', 'c/three'])
})

test('a route that keeps per-model overrides stays read-only', () => {
  const route = normalizeRoute(provider(), detail({ overrides: { 'a/one': { maxTokens: 4096 } }, served: [{ id: 'a/one' }] }))
  assert.equal(route.editable, false)
  assert.equal(route.reason, 'overrides')
})

test('a route without a models field or a writable section stays read-only', () => {
  assert.equal(normalizeRoute(provider(), detail({}, { fields: ['retryPolicy'] })).reason, 'read-only')
  assert.equal(normalizeRoute(provider(), detail({}, { writable: false })).reason, 'read-only')
  assert.equal(normalizeRoute(provider(), detail({}, { isNew: true })).reason, 'not-set-up')
})

test('a hand-declared route and a route without a catalog stay read-only', () => {
  const declared = detail({ user: [{ id: 'a/one' }], served: [{ id: 'a/one' }] }, { declared: true })
  assert.equal(normalizeRoute(provider(), declared).reason, 'declared')
  assert.equal(normalizeRoute(provider(), detail({ served: [{ id: 'a/one' }] })).reason, 'no-catalog')
})

test('a catalog route stored as an empty list serves its catalog again', () => {
  const route = normalizeRoute(provider(), detail({
    user: [],
    served: [{ id: 'a/one', ref: 'openrouter/a/one', name: 'One' }, { id: 'b/two', ref: 'openrouter/b/two', name: 'Two' }],
    installed: [{ id: 'a/one' }, { id: 'b/two' }],
  }))
  assert.equal(route.explicit, null)
  assert.equal(route.editable, true)
  assert.deepEqual(route.rows.map(row => [row.id, row.enabled]), [['a/one', true], ['b/two', true]])
})

test('a stored list without a usable id does not lock a catalog route', () => {
  const route = normalizeRoute(provider(), detail({
    user: [{ name: 'no id' }, '   '],
    served: [{ id: 'a/one' }],
    installed: [{ id: 'a/one' }],
  }))
  assert.equal(route.explicit, null)
  assert.deepEqual(route.rows.map(row => [row.id, row.enabled]), [['a/one', true]])
})

test('a hand-declared route keeps the list it stores', () => {
  const route = normalizeRoute(provider(), detail({ user: [], served: [] }, { declared: true }))
  assert.deepEqual(route.explicit, [])
  assert.equal(route.rows.length, 0)
  assert.equal(route.reason, 'declared')
})

test('a route whose detail failed shows without models', () => {
  const route = failedRoute(provider(), new Error('boom'))
  assert.equal(route.rows.length, 0)
  assert.equal(route.editable, false)
  assert.equal(route.reason, 'detail-failed')
  assert.equal(route.error, 'boom')
})

test('filterRows applies the search and the chip', () => {
  const rows = [
    { id: 'a/one', name: 'One', enabled: true },
    { id: 'b/two', name: 'Two', enabled: false },
  ]
  assert.deepEqual(filterRows(rows, { query: 'TWO' }).map(row => row.id), ['b/two'])
  assert.deepEqual(filterRows(rows, { chip: 'on' }).map(row => row.id), ['a/one'])
  assert.deepEqual(filterRows(rows, { chip: 'off' }).map(row => row.id), ['b/two'])
  assert.equal(filterRows(rows, {}).length, 2)
})

test('groupByFamily keeps families in order', () => {
  const groups = groupByFamily([{ id: 'z/1', family: 'z' }, { id: 'plain', family: 'other' }, { id: 'a/1', family: 'a' }])
  assert.deepEqual(groups.map(group => group.family), ['a', 'other', 'z'])
})

test('planModels writes the kept entries and refuses an empty list', () => {
  const route = normalizeRoute(provider(), detail({
    user: [{ id: 'a/one', contextWindow: 200_000 }],
    installed: [{ id: 'a/one' }, { id: 'b/two', name: 'Two' }],
  }))
  const off = planModels(route, new Map([['a/one', false]]))
  assert.equal(off.ok, false)
  assert.equal(off.reason, 'empty')

  const on = planModels(route, new Map([['b/two', true]]))
  assert.equal(on.ok, true)
  assert.deepEqual(on.models, [{ id: 'a/one', contextWindow: 200_000 }, { id: 'b/two', name: 'Two' }])

  const one = planModels(route, new Map([['a/one', false], ['b/two', true]]))
  assert.deepEqual(one.models, [{ id: 'b/two', name: 'Two' }])
})

test('planModels keeps the order the route stored', () => {
  const route = normalizeRoute(provider(), detail({ user: [{ id: 'b/two' }, { id: 'a/one' }], installed: [{ id: 'a/one' }, { id: 'b/two' }, { id: 'c/three' }] }))
  assert.deepEqual(planModels(route, new Map([['a/one', true]])).models.map(model => model.id), ['b/two', 'a/one'])
  assert.deepEqual(planModels(route, new Map([['c/three', true]])).models.map(model => model.id), ['b/two', 'a/one', 'c/three'])
})

test('planModels leaves on a model the host could not list again', () => {
  const route = normalizeRoute(provider(), detail({ user: [{ id: 'typed/by-hand' }], installed: [{ id: 'a/one' }] }))
  assert.deepEqual(planModels(route, new Map([['typed/by-hand', false]])), { ok: false, reason: 'lost', id: 'typed/by-hand' })
  assert.deepEqual(planModels(route, new Map([['a/one', false]])).models, [{ id: 'typed/by-hand' }])
})

test('planModels refuses a route it may not edit and a list over the cap', () => {
  const readOnly = normalizeRoute(provider(), detail({ served: [{ id: 'a/one' }], installed: [{ id: 'a/one' }] }, { writable: false }))
  assert.deepEqual(planModels(readOnly, new Map()), { ok: false, reason: 'read-only' })
  const capped = normalizeRoute(provider(), detail({ user: [{ id: 'a' }, { id: 'b' }], installed: [{ id: 'a' }, { id: 'b' }], maxModels: 1 }))
  assert.equal(planModels(capped, new Map()).reason, 'too-many')
})

test('sameModels ignores key order', () => {
  assert.equal(sameModels([{ id: 'a', name: 'A' }], [{ name: 'A', id: 'a' }]), true)
  assert.equal(sameModels([{ id: 'a' }], [{ id: 'b' }]), false)
  assert.equal(sameModels(null, null), true)
  assert.equal(stableStringify({ b: 1, a: [2, { d: 4, c: 3 }] }), '{"a":[2,{"c":3,"d":4}],"b":1}')
})

test('summarizeUsage sums the window per model and leaves older rows out', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const usage = {
    models: [
      { key: 'p/one', provider: 'p', model: 'one', name: 'One', providerName: 'P' },
      { key: 'p/two', provider: 'p', model: 'two', name: 'Two' },
    ],
    rows: [
      ['2026-12-18 11', 0, 0, 0, 100, 10, 5, 20, 2],
      ['2026-12-18 11', 0, 1, 0, 1, 0, 0, 1, 1],
      ['2026-12-17 11', 0, 0, 0, 999, 0, 0, 0, 9],
    ],
    scanning: true,
  }
  const day = summarizeUsage(usage, { hours: 24, timeZone: 'UTC', now })
  assert.deepEqual(day.models.map(model => [model.key, model.total, model.calls]), [['p/one', 135, 2], ['p/two', 2, 1]])
  assert.equal(day.totals.total, 137)
  assert.equal(day.scanning, true)
  assert.equal(day.since, '2026-12-17 13')

  const week = summarizeUsage(usage, { hours: 168, timeZone: 'UTC', now })
  assert.equal(week.totals.total, 1136)
  assert.equal(week.models[0].calls, 11)
})

test('botsByRef names the Bots on a model', () => {
  const map = botsByRef({ bots: [{ name: 'Ada', model: 'p/one', appliedModel: 'p/one' }, { name: 'Bo', appliedModel: 'p/two' }, { name: 'Cy' }] })
  assert.deepEqual(map.get('p/one'), ['Ada'])
  assert.deepEqual(map.get('p/two'), ['Bo'])
  assert.equal(map.has('p/three'), false)
})
