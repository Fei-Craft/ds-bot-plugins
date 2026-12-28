import assert from 'node:assert/strict'
import test from 'node:test'
import { changedProps, chartThemeFrom, copy, loadRhp } from '../ui/kit.js'
import { barsAt, sparksAt } from '../ui/sample-data.js'

test('copy keeps the app\'s own objects out of a chart', () => {
  const rows = [{ name: 'a', points: [[0, 1], [1, 2]] }]
  const copied = copy(rows)
  assert.deepEqual(copied, rows)
  assert.notEqual(copied, rows)
  assert.notEqual(copied[0], rows[0])
  assert.notEqual(copied[0].points, rows[0].points)
  const date = new Date(0)
  assert.equal(copy({ at: date }).at, date, 'anything that is not plain data is passed as it is')
})

test('copy keeps a __proto__ key from changing what the copy inherits from', () => {
  const parsed = JSON.parse('{"__proto__":{"polluted":true},"rows":[1]}')
  const copied = copy(parsed)
  assert.equal(Object.getPrototypeOf(copied), Object.prototype)
  assert.ok(Object.prototype.hasOwnProperty.call(copied, '__proto__'))
  assert.deepEqual(copied.__proto__, { polluted: true })
  assert.equal({}.polluted, undefined, 'nothing may reach Object.prototype')
})

test('copy keeps a null prototype', () => {
  const source = Object.assign(Object.create(null), { a: 1, nested: { b: 2 } })
  const copied = copy(source)
  assert.equal(Object.getPrototypeOf(copied), null)
  assert.equal(copied.a, 1)
  assert.notEqual(copied.nested, source.nested)
})

test('loadRhp tries again after a failed load', async () => {
  let calls = 0
  const failing = () => { calls += 1; return Promise.reject(new Error('offline')) }
  await assert.rejects(loadRhp(failing), /offline/)
  await assert.rejects(loadRhp(failing), /offline/)
  assert.equal(calls, 2, 'a failed load is not kept')
  assert.deepEqual(await loadRhp(() => Promise.resolve({ ready: true })), { ready: true })
})

test('changedProps hands a drawn chart only what is a new value', () => {
  const rows = [{ name: 'a', value: 1 }]
  const changed = changedProps({ rows, label: 'old' }, { rows, label: 'new' })
  assert.deepEqual(Object.keys(changed), ['label'])
  assert.equal(changed.label, 'new')
  assert.deepEqual(changedProps({ rows }, { rows }), {})
  assert.deepEqual(changedProps(undefined, { rows }), { rows })
})

test('chartThemeFrom maps DS Bot tokens to an rhp theme and skips what is unset', () => {
  const tokens = {
    '--bt-ink': '#141414',
    '--bt-ink-2': 'rgba(20,20,20,.6)',
    '--bt-line-2': 'rgba(20,20,20,.15)',
    '--bt-card': '#ffffff',
    '--bt-green': '#00c972',
    '--bt-danger': '#e02135',
    '--bt-font': 'system-ui',
    '--bt-accent': '#4d6bfe',
    '--bt-star': '#ff9800',
  }
  const theme = chartThemeFrom((token) => tokens[token] ?? '')
  assert.equal(theme.ink, '#141414')
  assert.equal(theme.muted, 'rgba(20,20,20,.6)')
  assert.equal(theme.grid, 'rgba(20,20,20,.15)')
  assert.equal(theme.surface, '#ffffff')
  assert.equal(theme.positive, '#00c972')
  assert.equal(theme.negative, '#e02135')
  assert.equal(theme.font, 'system-ui')
  assert.deepEqual(theme.series, ['#4d6bfe', '#00c972', '#ff9800', '#e02135'])
  assert.deepEqual(chartThemeFrom(() => ''), {})
})

test('the sample data is deterministic and shaped for the charts', () => {
  assert.deepEqual(barsAt(3), barsAt(3))
  assert.notDeepEqual(barsAt(3), barsAt(4))
  for (const row of barsAt(0)) {
    assert.equal(typeof row.name, 'string')
    assert.ok(Number.isFinite(row.value) && row.value > 0)
  }
  for (const row of sparksAt(0)) {
    assert.ok(row.points.length > 1)
    assert.equal(row.last, row.points[row.points.length - 1][1])
  }
})
