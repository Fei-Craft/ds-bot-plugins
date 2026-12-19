import assert from 'node:assert/strict'
import test from 'node:test'

import { castFromParams } from '../ui/engine/cast-params.mjs'
import { buildReading } from '../ui/engine/divination.mjs'
import { apply } from '../ui/index.js'
import { AlmanacPanel } from '../ui/almanac-panel.js'
import { HistoryPanel } from '../ui/history-panel.js'
import { LibraryPanel } from '../ui/library-panel.js'
import { ReadingView } from '../ui/reading-view.js'

const NOW = new Date(2026, 11, 18, 10, 30, 0)

/** The hooks the host provides, reduced to what a single render pass needs. */
function fakeReact() {
  const createElement = (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== true),
  })
  return {
    createElement,
    Fragment: 'fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: (initial) => ({ current: initial }),
  }
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node.type === 'function') return textOf(node.type(node.props))
  return textOf(node.children)
}

function mount() {
  const slots = []
  const styles = []
  const ctx = {
    get: (name) => (name === 'react' ? fakeReact() : undefined),
    style: (css) => { styles.push(css) },
    slot: (spec, component) => { slots.push({ spec, component }) },
  }
  apply(ctx)
  return { slots, styles }
}

test('apply registers one sidebar tab and mounts a sanitizable stylesheet', () => {
  const { slots, styles } = mount()
  assert.equal(slots.length, 1)
  assert.equal(styles.length, 1)
  const [{ spec, component }] = slots
  assert.equal(spec.name, 'sidebar.right.pane.tab')
  assert.equal(spec.id, 'divination')
  assert.equal(spec.meta.label, '灵签易占')
  assert.equal(typeof spec.meta.icon, 'function')
  assert.ok(spec.meta.width.min >= 240)
  assert.equal(typeof component, 'function')
  assert.match(styles[0], /\.dvg/)
  assert.doesNotMatch(styles[0], /url\(/)
  assert.doesNotMatch(styles[0], /@import/)
})

test('the sidebar renders its four tabs and the cast form', () => {
  const { slots } = mount()
  const text = textOf(slots[0].component({}))
  for (const label of ['起卦', '卦库', '历法', '卦历', '所问何事', '时间起卦', '每日一卦', '数字起卦', '铜钱摇卦']) {
    assert.ok(text.includes(label), `missing ${label}`)
  }
})

test('a reading renders its verdict, both hexagrams and the disclaimer', () => {
  mount()
  const reading = buildReading(castFromParams({ method: 'coins', sums: [6, 7, 8, 9, 7, 8] }, NOW), {
    question: '这笔钱该不该投',
    now: NOW,
  })
  const text = textOf(ReadingView({ reading, onSaved: () => {} }))
  for (const label of ['这笔钱该不该投', '泽水困', '本卦', '变卦', '宜', '忌', '起卦依据', '参详之卦', '存入卦历', '仅供娱乐']) {
    assert.ok(text.includes(label), `missing ${label}`)
  }
})

test('the library, almanac and history panels render without a backend', () => {
  mount()
  const library = textOf(LibraryPanel({ onCast: () => {} }))
  assert.ok(library.includes('乾为天'))
  assert.ok(library.includes('卦辞：'))
  assert.ok(library.includes('以此卦起一卦'))

  const almanac = textOf(AlmanacPanel({}))
  assert.ok(almanac.includes('2026-12-18') || /\d{4}-\d{2}-\d{2}/.test(almanac))
  assert.ok(almanac.includes('十二时辰'))
  assert.ok(almanac.includes('年柱'))

  const history = textOf(HistoryPanel({ version: 0, onOpen: () => {}, onChanged: () => {} }))
  assert.ok(history.includes('还没有存过卦'))
})
