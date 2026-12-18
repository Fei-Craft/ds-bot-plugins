import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createCharts } from '../ui/charts.js'

// The kit's runtime, reduced to what the charts use: a component is a record of its props,
// a slat is its function, a memo is an accessor of its value, and h returns a function to call.
function fakeRhp() {
  return {
    Bar: 'Bar',
    Chart: 'Chart',
    Line: 'Line',
    Plot: 'Plot',
    createComponent: (component, props) => ({ component, props }),
    createMemo: (fn) => { const value = fn(); return () => value },
    h: (tag, props, ...children) => () => ({ tag, props, children }),
    nice: (min, max) => ({ min, max, ticks: [min, max] }),
    slat: (layout, render) => render,
  }
}

const defined = []
const kit = { defineChart: factory => { defined.push(factory); return { factory } } }
const charts = createCharts(kit)

test('both charts are defined through the kit, so the panel never imports a runtime', () => {
  assert.deepEqual(Object.keys(charts).sort(), ['activityLine', 'monthlyBars'])
  assert.equal(defined.length, 2)
  for (const chart of Object.values(charts)) assert.equal(typeof chart.factory, 'function')
})

test('the monthly columns read their rows and scale from zero to the busiest month', () => {
  const rhp = fakeRhp()
  const chart = charts.monthlyBars.factory(rhp)({ rows: [{ m: '2026-01', n: 3 }, { m: '2026-02', n: 9 }], label: 'Commits per month' })
  assert.equal(chart.component, rhp.Chart)
  assert.equal(chart.props.orientation, 'vertical')
  assert.equal(chart.props.height, 132)
  assert.deepEqual(chart.props.scale, [0, 9])
  assert.equal(chart.props.label, 'Commits per month')
  const plot = chart.props.children
  assert.equal(plot.component, rhp.Plot)
  assert.deepEqual(plot.props.rows, [{ m: '2026-01', n: 3 }, { m: '2026-02', n: 9 }])
  const column = plot.props.children({ m: '2026-02', n: 9 })
  assert.equal(column.tag, 'div')
  assert.equal(column.children[0].component, rhp.Bar)
  assert.equal(column.children[0].props.to, 9)
  assert.deepEqual(charts.monthlyBars.factory(rhp)({}).props.scale, [0, 1], 'no rows still gives a scale')
})

test('the activity line is one row that carries the points', () => {
  const rhp = fakeRhp()
  const points = [[0, 1], [1, 0], [2, 4]]
  const chart = charts.activityLine.factory(rhp)({ points })
  assert.equal(chart.component, rhp.Chart)
  assert.equal(chart.props.height, 72)
  assert.deepEqual(chart.props.scale, [0, 2])
  assert.equal(chart.props.ticks, false)
  const plot = chart.props.children
  assert.equal(plot.component, rhp.Plot)
  assert.deepEqual(plot.props.rows, [{ points }])
  const row = plot.props.children({ points })
  assert.equal(row.children[0].component, rhp.Line)
  assert.equal(row.children[0].props.points, points)
  assert.equal(row.children[0].props.fill, true)
  assert.deepEqual(charts.activityLine.factory(rhp)({}).props.scale, [0, 1], 'no points still gives a scale')
})
