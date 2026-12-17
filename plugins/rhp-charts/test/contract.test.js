import assert from 'node:assert/strict'
import test from 'node:test'
import { createChartKit, defineChart, mountChart } from '../ui/kit.js'

// What a side app gets from ctx.get('rhpCharts'): the kit, built with the host's React.
const React = {
  createElement: () => null,
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: () => ({ current: null }),
  useState: () => [null, () => {}],
}

function fakeRuntime() {
  const renders = []
  const updates = []
  let disposed = 0
  return {
    renders,
    updates,
    get disposed() { return disposed },
    createStore: (value) => [value, (next) => updates.push(next)],
    reconcile: (value) => value,
    unwrap: (value) => ({ ...value }),
    render: (fn, element) => {
      renders.push({ element, result: fn() })
      return () => { disposed += 1 }
    },
  }
}

test('the kit exposes what the README shows another side app using', () => {
  const kit = createChartKit(React)
  assert.deepEqual(Object.keys(kit).sort(), ['ChartHost', 'defineChart', 'loadRhp', 'mountChart', 'readChartTheme', 'watchTheme'])
  assert.equal(typeof kit.ChartHost, 'function')
})

test('a chart from defineChart gets the runtime and its props, and is built once', () => {
  const runtime = fakeRuntime()
  const element = { id: 'box' }
  let built = 0
  const chart = defineChart((rhp) => {
    built += 1
    assert.equal(rhp, runtime, 'the factory gets the runtime the kit loaded')
    return (props, rhpAgain) => ({ props, rhp: rhpAgain })
  })

  const mounted = mountChart(runtime, chart, element, { rows: [{ name: 'a', value: 1 }] })
  assert.equal(built, 1)
  assert.equal(runtime.renders.length, 1)
  assert.equal(runtime.renders[0].element, element)
  assert.deepEqual(runtime.renders[0].result.props.rows, [{ name: 'a', value: 1 }])
  assert.equal(runtime.renders[0].result.rhp, runtime, 'the chart function gets the runtime as its second argument')

  mounted.set({ rows: [{ name: 'b', value: 2 }] })
  assert.equal(runtime.updates.length, 1)
  assert.deepEqual(runtime.updates[0].rows, [{ name: 'b', value: 2 }])

  mounted.dispose()
  assert.equal(runtime.disposed, 1)

  mountChart(runtime, chart, element, {})
  assert.equal(built, 1, 'the chart is built once per runtime')
})

test('a chart written as a plain function of props gets the props and the runtime', () => {
  const runtime = fakeRuntime()
  mountChart(runtime, (props, rhp) => ({ props, rhp }), {}, { label: 'Usage' })
  assert.equal(runtime.renders[0].result.props.label, 'Usage')
  assert.equal(runtime.renders[0].result.rhp, runtime)
})

test('a chart is a function of props or one from defineChart, and nothing else', () => {
  assert.throws(() => mountChart(fakeRuntime(), { rows: [] }, {}), TypeError)
  assert.throws(() => mountChart(fakeRuntime(), null, {}), TypeError)
})
