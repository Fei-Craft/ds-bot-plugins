import assert from 'node:assert/strict'
import test from 'node:test'

import { castFromParams } from '../ui/engine/cast-params.mjs'
import { buildReading } from '../ui/engine/divination.mjs'
import { ReadingView } from '../ui/reading-view.js'
import { bindReact } from '../ui/runtime.js'
import { MAX_NOTE } from '../ui/store.js'

const NOW = new Date(2026, 11, 18, 10, 30, 0)

function reading() {
  return buildReading(castFromParams({ method: 'coins', sums: [6, 7, 8, 9, 7, 8] }, NOW), {
    question: '这笔钱该不该投',
    now: NOW,
  })
}

/** A localStorage stand-in, so the panel really saves and removes. */
function installStorage() {
  const map = new Map()
  const stub = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    clear: () => map.clear(),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: stub, configurable: true, writable: true })
  return map
}

function expand(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node === 'string' || typeof node === 'number') return node
  if (typeof node.type === 'function') return expand(node.type(node.props))
  return { ...node, children: (node.children ?? []).map(expand) }
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children ?? []).map(textOf).join('')
}

function collect(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) collect(item, out)
    return out
  }
  if (node.props) out.push(node)
  for (const child of node.children ?? []) collect(child, out)
  return out
}

/**
 * Renders one component with real hook semantics: state survives a re-render and
 * `useMemo` really memoizes on its dependency list, so a dependency that forgets the
 * store shows up as a stale value instead of being hidden by a fresh call.
 */
function createHarness(Component, props) {
  const cells = []
  let cursor = 0
  const harness = { tree: null }

  const rerender = () => {
    cursor = 0
    harness.tree = expand(Component(props))
  }

  bindReact({
    createElement: (type, elementProps, ...children) => ({
      type,
      props: elementProps ?? {},
      children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== true),
    }),
    Fragment: 'fragment',
    useState: (initial) => {
      const index = cursor++
      cells[index] ??= { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      const cell = cells[index]
      return [cell.value, (next) => {
        cell.value = typeof next === 'function' ? next(cell.value) : next
        rerender()
      }]
    },
    useMemo: (factory, deps) => {
      const index = cursor++
      const cell = cells[index]
      const stale = !cell
        || cell.kind !== 'memo'
        || !Array.isArray(deps)
        || !Array.isArray(cell.deps)
        || cell.deps.length !== deps.length
        || cell.deps.some((value, position) => !Object.is(value, deps[position]))
      if (stale) cells[index] = { kind: 'memo', deps, value: factory() }
      return cells[index].value
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (initial) => {
      const index = cursor++
      cells[index] ??= { kind: 'ref', value: { current: initial } }
      return cells[index].value
    },
  })

  rerender()
  return harness
}

function buttonLabel(harness) {
  const button = collect(harness.tree).find((node) => typeof node.props.onClick === 'function')
  return textOf(button)
}

function click(harness, label) {
  const button = collect(harness.tree).find((node) => typeof node.props.onClick === 'function' && textOf(node) === label)
  assert.ok(button, `no button labelled ${label}`)
  button.props.onClick()
}

test('saving and removing flip the button for the same reading', () => {
  installStorage()
  const harness = createHarness(ReadingView, { reading: reading(), onSaved: () => {} })
  assert.equal(buttonLabel(harness), '存入卦历')
  click(harness, '存入卦历')
  assert.equal(buttonLabel(harness), '从卦历移除')
  click(harness, '从卦历移除')
  assert.equal(buttonLabel(harness), '存入卦历')
})

test('the note field takes its limit from the store', () => {
  installStorage()
  const harness = createHarness(ReadingView, { reading: reading(), onSaved: () => {} })
  const note = collect(harness.tree).find((node) => node.props['aria-label'] === '批注')
  assert.equal(note.props.maxLength, MAX_NOTE)
})
