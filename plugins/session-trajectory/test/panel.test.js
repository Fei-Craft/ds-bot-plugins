// The side app's contract with the host, exercised without a browser: a stub
// context and a minimal hook runtime stand in for the desktop renderer, and a
// fake api/bot route answers from a small journal.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createApi } from '../ui/api.js'
import { apply } from '../ui/index.js'
import { LANG_KEY } from '../ui/lib/i18n.js'
import { createPane, fetchStepEvents, MAX_PAGES, PAGE_SIZE } from '../ui/pane.js'
import { buildJournal, createHost, T0 } from './fixtures.js'

/** Just enough React for synchronous render passes with re-renders. */
function createReact() {
  const instances = new Map()
  let current = null
  const pendingEffects = []
  const Fragment = Symbol('Fragment')

  const createElement = (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false),
  })

  const slot = () => {
    const index = current.cursor
    current.cursor += 1
    return index
  }

  const sameDeps = (previous, deps) => previous !== undefined && deps !== undefined
    && previous.deps !== undefined && previous.deps.length === deps.length
    && previous.deps.every((value, index) => Object.is(value, deps[index]))

  const useState = (init) => {
    const instance = current
    const index = slot()
    if (instance.hooks[index] === undefined) {
      instance.hooks[index] = { value: typeof init === 'function' ? init() : init }
    }
    const entry = instance.hooks[index]
    const set = (next) => {
      entry.value = typeof next === 'function' ? next(entry.value) : next
      instance.dirty = true
    }
    return [entry.value, set]
  }

  const useRef = (init) => {
    const index = slot()
    if (current.hooks[index] === undefined) current.hooks[index] = { current: init }
    return current.hooks[index]
  }

  const useMemo = (fn, deps) => {
    const index = slot()
    const previous = current.hooks[index]
    if (sameDeps(previous, deps)) return previous.value
    const value = fn()
    current.hooks[index] = { value, deps }
    return value
  }

  const useCallback = (fn, deps) => useMemo(() => fn, deps)

  const useEffect = (fn, deps) => {
    const instance = current
    const index = slot()
    const previous = instance.hooks[index]
    if (sameDeps(previous, deps)) return
    if (previous && typeof previous.cleanup === 'function') previous.cleanup()
    const entry = { deps, cleanup: undefined }
    instance.hooks[index] = entry
    pendingEffects.push(() => {
      const cleanup = fn()
      entry.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    })
  }

  const walk = (node, path) => {
    if (typeof node === 'string' || typeof node === 'number') return node
    if (!node || typeof node !== 'object') return null
    if (typeof node.type === 'function') {
      const key = path + '/' + (node.type.name || 'anon')
      let instance = instances.get(key)
      if (!instance) {
        instance = { hooks: [], cursor: 0, dirty: false }
        instances.set(key, instance)
      }
      const previous = current
      current = instance
      instance.cursor = 0
      instance.dirty = false
      const rendered = node.type(node.props)
      current = previous
      return walk(rendered, key)
    }
    return { ...node, children: node.children.map((child, index) => walk(child, path + '/' + index)) }
  }

  const renderOnce = (element) => {
    const tree = walk(element, 'root')
    while (pendingEffects.length > 0) pendingEffects.shift()()
    return tree
  }

  const render = (element) => {
    let tree = renderOnce(element)
    for (let pass = 0; pass < 8; pass += 1) {
      if (![...instances.values()].some(instance => instance.dirty)) break
      tree = renderOnce(element)
    }
    return tree
  }

  const unmount = () => {
    for (const instance of instances.values()) {
      for (const entry of instance.hooks) {
        if (entry && typeof entry.cleanup === 'function') entry.cleanup()
      }
    }
    instances.clear()
  }

  return { createElement, Fragment, useState, useRef, useMemo, useCallback, useEffect, render, unmount }
}

const textOf = (node) => {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return node.children.map(textOf).join(' ')
}

const findAll = (node, predicate, found = []) => {
  if (!node || typeof node !== 'object') return found
  if (predicate(node)) found.push(node)
  for (const child of node.children) findAll(child, predicate, found)
  return found
}

const find = (node, predicate) => findAll(node, predicate)[0]

const hasClass = name => node => typeof node.props?.className === 'string'
  && node.props.className.split(' ').includes(name)

const settle = async () => {
  for (let round = 0; round < 3; round += 1) {
    for (let tick = 0; tick < 40; tick += 1) await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

// Effects start requests that settle later; a few render-and-settle passes let every
// chain finish, as React would re-render after each state change.
const show = async (react, element) => {
  let tree = null
  for (let pass = 0; pass < 4; pass += 1) {
    tree = react.render(element)
    await settle()
  }
  return react.render(element)
}

function setup({ journal = buildJournal(), hostSessionId = 'classic-a', storage } = {}) {
  const host = createHost(journal)
  const react = createReact()
  const store = storage ?? { getItem: () => 'en', setItem() {} }
  const Pane = createPane(react, { call: host.call, now: () => T0 + 60_000, storage: store })
  const element = react.createElement(Pane, { sessionId: hostSessionId, visible: true, active: true })
  return { host, react, store, Pane, element, journal }
}

test('apply registers one sidebar tab and mounts its styles', () => {
  const react = createReact()
  const slots = []
  const styles = []
  const ctx = {
    get: name => (name === 'react' ? react : undefined),
    style: css => styles.push(css),
    slot: (spec, component) => { slots.push({ spec, component }); return () => {} },
  }
  const dispose = apply(ctx)
  assert.equal(typeof dispose, 'function')
  assert.equal(slots.length, 1)
  assert.equal(slots[0].spec.name, 'sidebar.right.pane.tab')
  assert.equal(slots[0].spec.id, 'session-trajectory')
  assert.equal(slots[0].spec.meta.label, '会话轨迹')
  assert.equal(slots[0].spec.meta.teamOnly, false)
  assert.deepEqual(slots[0].spec.meta.width, { min: 320, initial: 400, max: 560 })
  assert.equal(typeof slots[0].component, 'function')
  assert.equal(styles.length, 1)
  assert.match(styles[0], /\.st-root/)
  const icon = slots[0].spec.meta.icon({})
  assert.equal(icon.type, 'svg')
  assert.throws(() => apply({ get: () => undefined, style() {}, slot() {} }), /react service/)
})

test('the pane lists the session steps and opens the latest one', async () => {
  const { host, react, element } = setup()
  try {
    let tree = react.render(element)
    assert.match(textOf(tree), /Loading/)
    tree = await show(react, element)
    const text = textOf(tree)
    assert.match(text, /Session trajectory/)
    assert.match(text, /Turn 2 · Step 1/)
    assert.match(text, /Turn 1 · Step 1/)
    assert.match(text, /1\.1k tok/)
    assert.match(text, /48 tok/)
    assert.match(text, /Duration/)
    assert.match(text, /The reader wants a\.txt\./)
    assert.match(text, /hello from a\.txt/)
    assert.equal(findAll(tree, node => node.props?.role === 'tab').length, 3)
    const latest = findAll(tree, hasClass('st-step'))[0]
    assert.equal(latest.props['aria-current'], 'true')
    assert.match(textOf(latest), /Turn 2 · Step 1/)
    assert.deepEqual(host.asked.map(entry => entry.endpoint).filter((value, index, list) => list.indexOf(value) === index),
      ['engine-classic-sessions', 'session-trace', 'session-page'])
    const first = host.asked.find(entry => entry.endpoint === 'session-trace')
    assert.deepEqual(first.payload, { sessionId: 'classic-a' })
  } finally {
    react.unmount()
  }
})

test('opening an older step reads its prompt and its own events', async () => {
  const { host, react, element, journal } = setup()
  try {
    let tree = await show(react, element)
    const older = findAll(tree, hasClass('st-step')).find(node => textOf(node).includes('Turn 1'))
    older.props.onClick()
    tree = await show(react, element)
    assert.ok(host.asked.some(entry => entry.endpoint === 'session-trace'
      && entry.payload.turn === 1 && entry.payload.step === 1))
    assert.ok(host.asked.some(entry => entry.endpoint === 'session-page' && entry.payload.beforeSeq === journal.second))
    const text = textOf(tree)
    assert.match(text, /Read a\.txt and tell me what it says\./)
    assert.match(text, /1,080 \(160 uncached in · 900 cache read · 20 out\)/)
    assert.match(text, /mock\/one/)
    assert.match(text, /completed/)
    assert.match(text, /Failed attempts/)
    assert.equal(findAll(tree, hasClass('st-step'))[1].props['aria-current'], 'true')
  } finally {
    react.unmount()
  }
})

test('the tools and events tabs show the step journal', async () => {
  const { react, element } = setup()
  try {
    let tree = await show(react, element)
    const older = findAll(tree, hasClass('st-step')).find(node => textOf(node).includes('Turn 1'))
    older.props.onClick()
    tree = await show(react, element)

    const tab = name => findAll(tree, node => node.props?.role === 'tab').find(node => textOf(node).startsWith(name))
    tab('Tools').props.onClick()
    tree = await show(react, element)
    const tools = textOf(tree)
    assert.match(tools, /read_file/)
    assert.match(tools, /done/)
    assert.match(tools, /120 ms/)
    assert.match(tools, /hello from a\.txt/)
    assert.equal(find(tree, node => node.props?.role === 'tabpanel').props['aria-labelledby'].endsWith('-tab-tools'), true)

    tab('Events').props.onClick()
    tree = await show(react, element)
    const events = textOf(tree)
    assert.match(events, /assistant\/message/)
    assert.match(events, /tool\/call/)
    assert.match(events, /step\/start/)
    assert.equal(findAll(tree, hasClass('st-event')).length, 13)
  } finally {
    react.unmount()
  }
})

test('search filters the step and marks the matches', async () => {
  const { react, element } = setup()
  try {
    let tree = await show(react, element)
    findAll(tree, hasClass('st-step')).find(node => textOf(node).includes('Turn 1')).props.onClick()
    tree = await show(react, element)
    assert.match(textOf(tree), /2 of 2 shown/)
    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: 'careful' } })
    tree = await show(react, element)
    assert.match(textOf(tree), /1 of 2 shown/)
    assert.equal(findAll(tree, hasClass('st-hit')).length, 1)
    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: 'nothing here' } })
    tree = await show(react, element)
    assert.match(textOf(tree), /Nothing matches the search\./)

    const user = findAll(tree, node => node.props?.['aria-pressed'] === false && textOf(node).startsWith('User'))
    assert.equal(user.length, 1)

    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: 'every step of the build' } })
    tree = await show(react, element)
    const body = find(tree, hasClass('st-message')).children[1]
    const shown = textOf(body)
    assert.match(shown, /every step of the build/)
    assert.ok(shown.length < 900, 'the preview stays short under a search: ' + shown.length)
    assert.equal(findAll(body, node => textOf(node).startsWith('Show all')).length, 1)
    find(body, node => textOf(node).startsWith('Show all')).props.onClick()
    tree = await show(react, element)
    const whole = textOf(find(tree, hasClass('st-message')).children[1])
    assert.ok(whole.length > 1400, 'Show all reveals the whole message: ' + whole.length)
    assert.equal(findAll(tree, hasClass('st-message'))[0].children[1].children.filter(node => textOf(node).startsWith('Show all')).length, 0)
  } finally {
    react.unmount()
  }
})

test('a step whose prompt is not recorded yet says so', async () => {
  const { react, element } = setup({ journal: buildJournal({ open: true }) })
  try {
    let tree = await show(react, element)
    const text = textOf(tree)
    assert.match(text, /Turn 3 · Step 1/)
    assert.match(text, /in flight/)
    assert.match(text, /prompt has not been recorded yet/)
  } finally {
    react.unmount()
  }
})

test('a session the host refuses is explained, and nothing is paged', async () => {
  const { host, react, element } = setup({ hostSessionId: 'bot-chat' })
  try {
    let tree = await show(react, element)
    assert.match(textOf(tree), /available only for DS Bot Classic sessions/)
    assert.match(textOf(tree), /Classic A/)
    assert.equal(host.asked.some(entry => entry.endpoint === 'session-page'), false)
  } finally {
    react.unmount()
  }
})

test('a host without the session list still shows the session it was given', async () => {
  const journal = buildJournal()
  const asked = []
  const call = async (endpoint, payload = {}) => {
    asked.push(endpoint)
    if (endpoint === 'engine-classic-sessions') throw Object.assign(new Error('Unknown endpoint'), { code: 'bot/invalid' })
    return createHost(journal).call(endpoint, payload)
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0, storage: { getItem: () => 'en', setItem() {} } })
  const element = react.createElement(Pane, { sessionId: 'classic-a', visible: true })
  try {
    let tree = await show(react, element)
    assert.match(textOf(tree), /Turn 2 · Step 1/)
    assert.equal(find(tree, node => node.props?.className === 'st-select'), undefined)
  } finally {
    react.unmount()
  }
})

test('a hidden pane renders nothing and asks the host for nothing', async () => {
  const { host, react, Pane } = setup()
  try {
    const hidden = react.createElement(Pane, { sessionId: 'classic-a', visible: false, active: false })
    assert.equal(react.render(hidden), null)
    await settle()
    assert.deepEqual(host.asked, [])
  } finally {
    react.unmount()
  }
})

test('the language switch changes the panel and is remembered', async () => {
  const written = []
  const { react, element } = setup({ storage: { getItem: () => 'en', setItem: (key, value) => written.push([key, value]) } })
  try {
    let tree = await show(react, element)
    findAll(tree, node => textOf(node) === '中')[0].props.onClick()
    tree = await show(react, element)
    assert.match(textOf(tree), /会话轨迹/)
    assert.match(textOf(tree), /第 2 轮 · 第 1 步/)
    assert.deepEqual(written, [[LANG_KEY, 'zh']])
  } finally {
    react.unmount()
  }
})

test('copy puts the JSON on the clipboard and says so', async () => {
  const copied = []
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: { writeText: async (text) => { copied.push(text) } },
    configurable: true,
  })
  const { react, element } = setup()
  try {
    let tree = await show(react, element)
    findAll(tree, node => textOf(node) === 'Copy JSON')[0].props.onClick()
    tree = await show(react, element)
    assert.equal(copied.length, 1)
    assert.match(copied[0], /"role": "system"/)
    assert.match(textOf(tree), /Copied/)
  } finally {
    react.unmount()
    delete globalThis.navigator.clipboard
  }
})

test('older steps are paged with the cursor the host returned', async () => {
  const journal = buildJournal()
  const host = createHost(journal)
  const asked = []
  const call = async (endpoint, payload = {}, signal) => {
    asked.push({ endpoint, payload })
    if (endpoint === 'session-trace' && payload.beforeSeq === undefined && asked.filter(entry => entry.endpoint === 'session-trace').length === 1) {
      const value = await host.call(endpoint, payload, signal)
      return { ...value, nextBeforeSeq: journal.second }
    }
    return host.call(endpoint, payload, signal)
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0, storage: { getItem: () => 'en', setItem() {} } })
  const element = react.createElement(Pane, { sessionId: 'classic-a', visible: true })
  try {
    let tree = await show(react, element)
    const older = findAll(tree, node => textOf(node) === 'Older steps')[0]
    older.props.onClick()
    tree = await show(react, element)
    assert.ok(asked.some(entry => entry.endpoint === 'session-trace' && entry.payload.beforeSeq === journal.second))
    assert.equal(findAll(tree, hasClass('st-step')).length, 1)
    assert.match(textOf(tree), /Turn 1 · Step 1/)
    assert.equal(findAll(tree, node => textOf(node) === 'Newest steps').length, 1)
    const pagedFrom = asked.findIndex(entry => entry.endpoint === 'session-trace' && entry.payload.beforeSeq === journal.second)
    const pages = asked.slice(pagedFrom).filter(entry => entry.endpoint === 'session-page')
    assert.ok(pages.length > 0)
    assert.ok(pages.every(entry => entry.payload.beforeSeq === journal.second),
      'the newest step of an older page ends where the page was cut: ' + JSON.stringify(pages.map(entry => entry.payload)))
  } finally {
    react.unmount()
  }
})

test('a failed older page is reported next to the button', async () => {
  const journal = buildJournal()
  const host = createHost(journal)
  let traces = 0
  const call = async (endpoint, payload = {}, signal) => {
    if (endpoint === 'session-trace' && payload.beforeSeq !== undefined) {
      traces += 1
      throw Object.assign(new Error('The Classic session journal could not be read'), { code: 'bot/unavailable' })
    }
    const value = await host.call(endpoint, payload, signal)
    if (endpoint === 'session-trace' && traces === 0) {
      traces += 1
      return { ...value, nextBeforeSeq: journal.second }
    }
    return value
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0, storage: { getItem: () => 'en', setItem() {} } })
  const element = react.createElement(Pane, { sessionId: 'classic-a', visible: true })
  try {
    let tree = await show(react, element)
    findAll(tree, node => textOf(node) === 'Older steps')[0].props.onClick()
    tree = await show(react, element)
    const alert = find(tree, node => node.props?.role === 'alert')
    assert.match(textOf(alert), /journal could not be read/)
    assert.equal(findAll(tree, hasClass('st-step')).length, 2, 'the list stays on the page it had')
    assert.equal(findAll(tree, node => textOf(node) === 'Older steps').length, 1)
  } finally {
    react.unmount()
  }
})

test('the pane re-reads only a stale session when it becomes visible again', async () => {
  const journal = buildJournal()
  const host = createHost(journal)
  let clock = T0 + 60_000
  const react = createReact()
  const Pane = createPane(react, { call: host.call, now: () => clock, storage: { getItem: () => 'en', setItem() {} } })
  const shown = react.createElement(Pane, { sessionId: 'classic-a', visible: true, active: true })
  const hidden = react.createElement(Pane, { sessionId: 'classic-a', visible: false, active: false })
  const reads = () => host.asked.filter(entry => entry.endpoint === 'session-trace').length
  try {
    await show(react, shown)
    assert.equal(reads(), 1)
    await show(react, hidden)
    await show(react, shown)
    assert.equal(reads(), 1, 'a fresh session is not read again')
    clock += 30_000
    await show(react, hidden)
    await show(react, shown)
    assert.equal(reads(), 2, 'a stale session is read again')
    const before = host.asked.length
    findAll(react.render(shown), node => textOf(node) === 'Refresh')[0].props.onClick()
    await show(react, shown)
    assert.equal(reads(), 3, 'Refresh always reads')
    assert.ok(host.asked.length > before)
  } finally {
    react.unmount()
  }
})

test('a read aborted when the session goes away does not strand the session it returns to', async () => {
  const gates = []
  const call = (endpoint, payload = {}, signal) => new Promise((resolve, reject) => {
    gates.push({ endpoint, payload, resolve })
    signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
  })
  const step = (turn, n) => ({ turn, step: n, startSeq: turn * 10, requestThroughSeq: turn * 10 + 1 })
  const trace = { sessionId: 'x', steps: [step(1, 1), step(2, 1)], nextBeforeSeq: null, selected: step(2, 1), prompt: { header: null, system: null, messages: [], omitted: {} } }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0, storage: { getItem: () => 'en', setItem() {} } })
  const element = sessionId => react.createElement(Pane, { sessionId, visible: true, active: true })
  const reads = sessionId => gates.filter(gate => gate.endpoint === 'session-trace' && gate.payload.sessionId === sessionId && gate.payload.turn === undefined)
  try {
    react.render(element('classic-a'))
    await settle()
    assert.equal(reads('classic-a').length, 1)
    reads('classic-a')[0].resolve(trace)
    let tree = await show(react, element('classic-a'))
    assert.equal(findAll(tree, hasClass('st-step')).length, 2)

    await show(react, element('classic-b'))
    assert.equal(reads('classic-b').length, 1, 'another session is being read')
    await show(react, element(''))

    react.render(element('classic-a'))
    await settle()
    const again = reads('classic-a')
    assert.equal(again.length, 2, 'coming back to a session whose state was reset reads it again')
    again[1].resolve(trace)
    tree = await show(react, element('classic-a'))
    assert.equal(findAll(tree, hasClass('st-step')).length, 2)
    assert.doesNotMatch(textOf(tree), /Loading/)

    findAll(tree, hasClass('st-step')).find(node => textOf(node).includes('Turn 1')).props.onClick()
    tree = await show(react, element('classic-a'))
    assert.ok(gates.some(gate => gate.endpoint === 'session-trace' && gate.payload.sessionId === 'classic-a' && gate.payload.turn === 1),
      'a step of that session is read')
  } finally {
    react.unmount()
  }
})

test('a request header without a provider names the model alone', async () => {
  const journal = buildJournal()
  const host = createHost(journal)
  const call = async (endpoint, payload = {}, signal) => {
    const value = await host.call(endpoint, payload, signal)
    if (endpoint === 'session-trace' && value?.prompt?.header) value.prompt.header = { config: { model: 'two' } }
    return value
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0, storage: { getItem: () => 'en', setItem() {} } })
  const element = react.createElement(Pane, { sessionId: 'classic-a', visible: true })
  try {
    const tree = await show(react, element)
    const summary = findAll(tree, hasClass('st-card-summary')).map(textOf).find(text => text.startsWith('Request configuration'))
    assert.equal(summary, 'Request configuration · two')
  } finally {
    react.unmount()
  }
})

test('fetchStepEvents pages backwards, pins the snapshot and reports completeness', async () => {
  const event = seq => ({ seq, time: seq, type: 'step/end', data: {} })
  const calls = []
  const pages = [
    { cursor: 99, hasMore: true, records: [event(8), event(9)] },
    { cursor: 99, hasMore: true, records: [event(4), event(5)] },
    { cursor: 99, hasMore: true, records: [event(2), event(3)] },
  ]
  const call = async (endpoint, payload) => { calls.push(payload); return pages.shift() }
  const result = await fetchStepEvents(call, 's', { key: '1:1', turn: 1, step: 1, startSeq: 3, endSeq: 10 })
  assert.deepEqual(calls, [
    { sessionId: 's', maxMessages: PAGE_SIZE, beforeSeq: 10 },
    { sessionId: 's', maxMessages: PAGE_SIZE, beforeSeq: 8, throughSeq: 99 },
    { sessionId: 's', maxMessages: PAGE_SIZE, beforeSeq: 4, throughSeq: 99 },
  ])
  assert.deepEqual(result.events.map(entry => entry.seq), [3, 4, 5, 8, 9])
  assert.equal(result.complete, true)

  const newest = []
  const open = await fetchStepEvents(async (endpoint, payload) => {
    newest.push(payload)
    return { cursor: 20, hasMore: false, records: [event(19), event(20)] }
  }, 's', { key: '2:1', turn: 2, step: 1, startSeq: 19, endSeq: null })
  assert.deepEqual(newest, [{ sessionId: 's', maxMessages: PAGE_SIZE }])
  assert.deepEqual(open.events.map(entry => entry.seq), [19, 20])
  assert.equal(open.complete, true)
})

test('fetchStepEvents gives up after the page budget and says the step is partial', async () => {
  const asked = []
  const call = async (endpoint, payload) => {
    asked.push(payload)
    const oldest = (payload.beforeSeq ?? 100) - 1
    return { cursor: 99, hasMore: true, records: [{ seq: oldest, time: oldest, type: 'step/end', data: {} }] }
  }
  const result = await fetchStepEvents(call, 's', { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: 100 })
  assert.equal(asked.length, MAX_PAGES)
  assert.equal(result.complete, false)
  assert.equal(result.events.length, MAX_PAGES)
})

test('empty host sessionId with existing Classic sessions offers a placeholder option and allows selecting the only session', async () => {
  const { host, react, element } = setup({ hostSessionId: '' })
  try {
    let tree = await show(react, element)
    const select = find(tree, hasClass('st-select'))
    assert.ok(select, 'session picker must render')
    assert.equal(select.props.value, '')
    const opts = findAll(select, node => node.type === 'option')
    assert.equal(opts.length, 2, 'must include empty placeholder plus the single Classic session')
    assert.equal(opts[0].props.value, '')
    assert.equal(opts[0].props.disabled, true)
    assert.equal(opts[1].props.value, 'classic-a')
    assert.match(textOf(tree), /Pick a Classic session above\./)
    assert.doesNotMatch(textOf(tree), /This host lists no Classic session\./)
    assert.equal(host.asked.some(entry => entry.endpoint === 'session-trace' || entry.endpoint === 'session-page'), false,
      'must not query trace or page while sessionId is empty')

    select.props.onChange({ target: { value: 'classic-a' } })
    tree = await show(react, element)
    assert.match(textOf(tree), /Turn 2 · Step 1/)
    assert.equal(find(tree, hasClass('st-select')).props.value, 'classic-a')
  } finally {
    react.unmount()
  }
})

test('switching from a loaded session to empty sessionId aborts loadOlder, resets state, and sends no empty-session requests', async () => {
  const journal = buildJournal()
  const host = createHost(journal)
  const asked = []
  let rejectOlder = null
  let olderAborted = false
  let firstTrace = true
  const call = (endpoint, payload = {}, signal) => {
    asked.push({ endpoint, payload })
    if (endpoint === 'session-trace' && payload.beforeSeq !== undefined) {
      return new Promise((_, reject) => {
        rejectOlder = reject
        signal?.addEventListener('abort', () => {
          olderAborted = true
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        })
      })
    }
    return host.call(endpoint, payload, signal).then((value) => {
      if (endpoint === 'session-trace' && firstTrace) {
        firstTrace = false
        return { ...value, nextBeforeSeq: journal.second }
      }
      return value
    })
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0 + 60_000, storage: { getItem: () => 'en', setItem() {} } })
  const element = sessionId => react.createElement(Pane, { sessionId, visible: true, active: true })
  try {
    let tree = await show(react, element('classic-a'))
    assert.equal(findAll(tree, hasClass('st-step')).length, 2)

    // Start paging older steps, then switch host sessionId to '' while paging is in flight.
    findAll(tree, node => textOf(node) === 'Older steps')[0].props.onClick()
    react.render(element('classic-a'))
    await settle()
    assert.equal(typeof rejectOlder, 'function')

    const beforeEmpty = asked.length
    tree = await show(react, element(''))

    assert.equal(olderAborted, true, 'in-flight loadOlder must be aborted when sessionId becomes empty')
    assert.equal(findAll(tree, hasClass('st-step')).length, 0, 'loaded steps must be cleared')
    assert.match(textOf(tree), /Pick a Classic session above\./)

    const emptyCalls = asked.slice(beforeEmpty).filter(entry =>
      (entry.endpoint === 'session-trace' || entry.endpoint === 'session-page') && entry.payload?.sessionId === '')
    assert.deepEqual(emptyCalls, [], 'step effects must never fire invalid empty sessionId requests')

    // Returning to classic-a must re-read cleanly without leaking any stale pageFailure.
    tree = await show(react, element('classic-a'))
    assert.equal(findAll(tree, hasClass('st-step')).length, 2)
    assert.equal(find(tree, node => node.props?.role === 'alert'), undefined, 'no stale pageFailure may leak back')
  } finally {
    react.unmount()
  }
})

test('role chips translate All in Chinese, include standalone system prompt without #0, and reset when changing steps', async () => {
  const { react, element } = setup({ storage: { getItem: () => 'zh', setItem() {} } })
  try {
    let tree = await show(react, element)
    const chips = find(tree, hasClass('st-chips'))
    const chipLabels = findAll(chips, node => node.type === 'button').map(node => textOf(node).trim())
    assert.equal(chipLabels[0], '全部 4', 'roleAll key must be used instead of role_all')
    assert.ok(chipLabels.includes('系统 1'), 'standalone prompt.system must get a System filter chip')
    assert.doesNotMatch(textOf(tree), /#0/, 'standalone system prompt must not show #0')

    // Filter to System only, then switch to Turn 1: filter must reset to All.
    findAll(chips, node => node.type === 'button').find(node => textOf(node).startsWith('系统')).props.onClick()
    tree = await show(react, element)
    assert.equal(findAll(tree, hasClass('st-message')).length, 1)

    findAll(tree, hasClass('st-step')).find(node => textOf(node).includes('第 1 轮')).props.onClick()
    tree = await show(react, element)
    const afterSwitch = findAll(find(tree, hasClass('st-chips')), node => node.type === 'button')
    assert.equal(afterSwitch[0].props['aria-pressed'], true, 'role filter resets to All on step switch')
    assert.equal(findAll(tree, hasClass('st-message')).length, 2)
  } finally {
    react.unmount()
  }
})

test('long-text search hit at the tail keeps Show all and EventCard collapses after clearing search', async () => {
  const journal = buildJournal()
  // Place a unique needle at the very end of a long message so start > 0 && end === text.length.
  const tailMsg = 'a'.repeat(1200) + ' TAIL_MARKER'
  const host = createHost(journal)
  const call = async (endpoint, payload = {}, signal) => {
    const value = await host.call(endpoint, payload, signal)
    if (endpoint === 'session-trace' && value?.prompt?.messages?.length > 0) {
      return {
        ...value,
        prompt: {
          ...value.prompt,
          messages: [
            { id: 'tail-1', role: 'user', content: [{ type: 'text', text: tailMsg }], source: { kind: 'user' } },
          ],
        },
      }
    }
    return value
  }
  const react = createReact()
  const Pane = createPane(react, { call, now: () => T0 + 60_000, storage: { getItem: () => 'en', setItem() {} } })
  const element = react.createElement(Pane, { sessionId: 'classic-a', visible: true, active: true })
  try {
    let tree = await show(react, element)
    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: 'TAIL_MARKER' } })
    tree = await show(react, element)
    const msg = find(tree, hasClass('st-message'))
    const showAllBtn = find(msg, node => textOf(node).startsWith('Show all'))
    assert.ok(showAllBtn, 'Show all must remain visible when start > 0 and end === text.length')

    // Switch to Events tab while search is active, simulate native toggle firing, then clear search.
    const tab = name => findAll(tree, node => node.props?.role === 'tab').find(node => textOf(node).startsWith(name))
    tab('Events').props.onClick()
    tree = await show(react, element)
    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: 'step' } })
    tree = await show(react, element)
    const ev = find(tree, hasClass('st-event'))
    assert.equal(ev.props.open, true, 'matching event opens during search')
    ev.props.onToggle({ currentTarget: { open: true } })

    find(tree, node => node.props?.type === 'search').props.onChange({ target: { value: '' } })
    tree = await show(react, element)
    const collapsed = findAll(tree, hasClass('st-event'))
    assert.ok(collapsed.length > 0)
    assert.equal(collapsed.every(node => node.props.open === false), true,
      'clearing search must collapse events that were only opened by search')
  } finally {
    react.unmount()
  }
})

test('createApi preserves structured JSON error codes on non-2xx responses', async () => {
  const refused = createApi({
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, error: { code: 'bot/refused', message: 'Classic only' } }),
    }),
  })
  await assert.rejects(refused('session-trace', {}), error => error.code === 'bot/refused' && error.message === 'Classic only')

  const httpOnly = createApi({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => null }),
  })
  await assert.rejects(httpOnly('session-trace', {}), error => error.code === 'HTTP_503')
})
