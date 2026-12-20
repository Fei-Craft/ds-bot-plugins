import assert from 'node:assert/strict'
import test from 'node:test'
import { createChartHost, defineChart, mountChart, sameTheme } from '../ui/kit.js'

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

/**
 * Minimal React hooks + ref harness that detaches `ref.current` whenever the rendered element
 * drops the `ref` prop (matching real React DOM reconciliation when switching to an error div).
 */
function createHarness() {
  const states = []
  const refs = []
  const effects = []
  let cursor = { state: 0, ref: 0, effect: 0 }
  let currentComponent = null
  let currentProps = null
  let lastTree = null
  let mountedRefs = new Map()
  let nextElementId = 1
  let rendering = false
  let needsRerender = false

  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      const idx = cursor.state++
      if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial
      const setState = (next) => {
        const prev = states[idx]
        const value = typeof next === 'function' ? next(prev) : next
        if (Object.is(prev, value)) return
        states[idx] = value
        if (rendering) {
          needsRerender = true
        } else {
          render(currentProps)
        }
      }
      return [states[idx], setState]
    },
    useRef(initial) {
      const idx = cursor.ref++
      if (!(idx in refs)) refs[idx] = { current: initial }
      return refs[idx]
    },
    useLayoutEffect(fn, deps) {
      const idx = cursor.effect++
      if (!effects[idx]) effects[idx] = {}
      effects[idx].nextFn = fn
      effects[idx].nextDeps = deps
    },
    useEffect(fn, deps) {
      const idx = cursor.effect++
      if (!effects[idx]) effects[idx] = {}
      effects[idx].nextFn = fn
      effects[idx].nextDeps = deps
    },
  }

  function depsChanged(prev, next) {
    if (next === undefined || prev === undefined) return true
    if (prev.length !== next.length) return true
    for (let i = 0; i < next.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true
    }
    return false
  }

  function reconcileRef(tree) {
    const ref = tree?.props?.ref
    for (const [oldRef] of mountedRefs) {
      if (oldRef !== ref) {
        oldRef.current = null
        mountedRefs.delete(oldRef)
      }
    }
    if (ref && !mountedRefs.has(ref)) {
      const element = { id: `box-${nextElementId++}` }
      ref.current = element
      mountedRefs.set(ref, element)
    }
  }

  function render(props) {
    currentProps = props
    do {
      needsRerender = false
      rendering = true
      try {
        cursor = { state: 0, ref: 0, effect: 0 }
        lastTree = currentComponent(props)
        reconcileRef(lastTree)
        for (let i = 0; i < cursor.effect; i += 1) {
          const slot = effects[i]
          if (depsChanged(slot.deps, slot.nextDeps)) {
            slot.cleanup?.()
            slot.deps = slot.nextDeps
            slot.cleanup = slot.nextFn()
          }
        }
      } finally {
        rendering = false
      }
    } while (needsRerender)
    return lastTree
  }

  function mount(Component, props) {
    currentComponent = Component
    return render(props)
  }

  function unmount() {
    for (const slot of effects) {
      slot?.cleanup?.()
    }
    for (const [oldRef] of mountedRefs) {
      oldRef.current = null
    }
    mountedRefs.clear()
  }

  return {
    React,
    mount,
    render,
    unmount,
    tree: () => lastTree,
  }
}

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
  }
}

test('sameTheme compares token values and series arrays shallowly', () => {
  const base = { ink: '#111', surface: '#fff', series: ['#1', '#2'] }
  assert.equal(sameTheme(base, { ink: '#111', surface: '#fff', series: ['#1', '#2'] }), true)
  assert.equal(sameTheme(base, { ink: '#222', surface: '#fff', series: ['#1', '#2'] }), false)
  assert.equal(sameTheme(base, { ink: '#111', surface: '#fff', series: ['#1', '#3'] }), false)
  assert.equal(sameTheme(base, { ink: '#111', surface: '#fff', series: ['#1'] }), false)
  assert.equal(sameTheme(base, { ink: '#111', surface: '#fff' }), false)
  assert.equal(sameTheme(base, null), false)
  assert.equal(sameTheme({}, {}), true)
})

test('ChartHost catches synchronous throws in chart.build/mountChart and recovers when chart changes', async () => {
  const rejections = []
  const onRejection = (reason) => rejections.push(reason)
  process.on('unhandledRejection', onRejection)

  try {
    const runtime = fakeRuntime()
    const harness = createHarness()
    const ChartHost = createChartHost(harness.React, {
      loadRhp: () => Promise.resolve(runtime),
      mountChart,
      readChartTheme: () => ({ ink: '#111', series: ['#4d6bfe'] }),
      watchTheme: () => () => {},
    })

    const brokenChart = defineChart(() => {
      throw new Error('sync build boom')
    })
    const goodChart = defineChart(() => (props) => ({ ok: true, rows: props.rows }))

    harness.mount(ChartHost, { chart: brokenChart, rows: [1] })
    await flush()

    assert.equal(rejections.length, 0, 'sync throw inside .then must be caught without unhandled rejection')
    assert.equal(harness.tree().props.className, 'rhpc-note')
    assert.match(harness.tree().children.join(''), /sync build boom/)
    assert.equal(runtime.renders.length, 0)

    // Switching to a healthy chart must clear failure, reattach the container ref, and mount.
    harness.render({ chart: goodChart, rows: [2] })
    await flush()

    assert.equal(harness.tree().props.className, undefined)
    assert.ok(harness.tree().props.ref?.current, 'container ref must be restored after failure')
    assert.equal(runtime.renders.length, 1)
    assert.deepEqual(runtime.renders[0].result, { ok: true, rows: [2] })

    harness.unmount()
    assert.equal(runtime.disposed, 1)
  } finally {
    process.off('unhandledRejection', onRejection)
  }
})

test('ChartHost catches synchronous throws in readChartTheme and watchTheme, disposing mounted charts once', async () => {
  const rejections = []
  const onRejection = (reason) => rejections.push(reason)
  process.on('unhandledRejection', onRejection)

  try {
    // 1) readChartTheme throws synchronously
    const runtime1 = fakeRuntime()
    const h1 = createHarness()
    const Host1 = createChartHost(h1.React, {
      loadRhp: () => Promise.resolve(runtime1),
      mountChart,
      readChartTheme: () => { throw new Error('theme read failed') },
      watchTheme: () => () => {},
    })
    h1.mount(Host1, { chart: () => null })
    await flush()
    assert.equal(rejections.length, 0)
    assert.equal(h1.tree().props.className, 'rhpc-note')
    assert.match(h1.tree().children.join(''), /theme read failed/)
    h1.unmount()

    // 2) watchTheme throws after mountChart already succeeded
    const runtime2 = fakeRuntime()
    const h2 = createHarness()
    const Host2 = createChartHost(h2.React, {
      loadRhp: () => Promise.resolve(runtime2),
      mountChart,
      readChartTheme: () => ({ ink: '#111' }),
      watchTheme: () => { throw new Error('observer boom') },
    })
    h2.mount(Host2, { chart: () => ({ mounted: true }) })
    await flush()
    assert.equal(rejections.length, 0)
    assert.equal(runtime2.renders.length, 1)
    assert.equal(runtime2.disposed, 1, 'mounted chart must be disposed when watchTheme throws')
    assert.equal(h2.tree().props.className, 'rhpc-note')
    assert.match(h2.tree().children.join(''), /observer boom/)

    h2.unmount()
    assert.equal(runtime2.disposed, 1, 'cleanup must not double-dispose an already torn down chart')
  } finally {
    process.off('unhandledRejection', onRejection)
  }
})

test('ChartHost recovers after loadRhp rejection and retries a chart after switching away and back', async () => {
  const runtime = fakeRuntime()
  let shouldFail = true
  const harness = createHarness()
  const ChartHost = createChartHost(harness.React, {
    loadRhp: () => (shouldFail ? Promise.reject(new Error('offline')) : Promise.resolve(runtime)),
    mountChart,
    readChartTheme: () => ({ ink: '#111' }),
    watchTheme: () => () => {},
  })

  const chartA = () => 'A'
  const chartB = () => 'B'

  harness.mount(ChartHost, { chart: chartA })
  await flush()
  assert.equal(harness.tree().props.className, 'rhpc-note')
  assert.match(harness.tree().children.join(''), /offline/)

  shouldFail = false
  harness.render({ chart: chartB })
  await flush()
  assert.equal(runtime.renders.length, 1)
  assert.equal(runtime.renders[0].result, 'B')

  // Switching back to chartA must retry instead of recalling the old failure for chartA.
  harness.render({ chart: chartA })
  await flush()
  assert.equal(runtime.renders.length, 2)
  assert.equal(runtime.renders[1].result, 'A')
  assert.equal(runtime.disposed, 1)

  harness.unmount()
  assert.equal(runtime.disposed, 2)
})

test('ChartHost skips theme updates when watchTheme fires with unchanged tokens', async () => {
  const runtime = fakeRuntime()
  let notifyTheme = null
  let currentTheme = { ink: '#111', surface: '#fff', series: ['#4d6bfe', '#00c972'] }

  const harness = createHarness()
  const ChartHost = createChartHost(harness.React, {
    loadRhp: () => Promise.resolve(runtime),
    mountChart,
    readChartTheme: () => ({ ...currentTheme, series: [...currentTheme.series] }),
    watchTheme: (listener) => {
      notifyTheme = listener
      return () => { notifyTheme = null }
    },
  })

  harness.mount(ChartHost, { chart: () => 'chart', rows: [1] })
  await flush()
  assert.equal(runtime.updates.length, 0)
  assert.equal(typeof notifyTheme, 'function')

  // Unrelated style/class mutation (e.g. sidebar resize): values identical -> no reconcile.
  notifyTheme()
  assert.equal(runtime.updates.length, 0)

  // Real theme change -> pushes new theme once.
  currentTheme = { ink: '#eee', surface: '#111', series: ['#4d6bfe', '#00c972'] }
  notifyTheme()
  assert.equal(runtime.updates.length, 1)
  assert.deepEqual(runtime.updates[0].theme, currentTheme)

  // Subsequent unrelated mutation against the new theme -> skipped again.
  notifyTheme()
  assert.equal(runtime.updates.length, 1)

  harness.unmount()
})
