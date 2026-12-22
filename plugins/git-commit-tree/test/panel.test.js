// The side app's contract with the host, exercised without a browser: a stub
// context and a minimal hook runtime stand in for the desktop renderer, and a fake
// api/bot route stands in for the host's read-only git endpoints.

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

import { apply } from '../ui/index.js'

/** Just enough React for synchronous render passes with re-renders. */
function createReact() {
  const instances = new Map()
  let current = null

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
    const prev = current.hooks[index]
    if (prev && deps && prev.deps && prev.deps.length === deps.length && prev.deps.every((d, i) => d === deps[i])) {
      return prev.value
    }
    const value = fn()
    current.hooks[index] = { value, deps }
    return value
  }

  const useEffect = (fn, deps) => {
    const index = slot()
    const prev = current.hooks[index]
    const same = prev && deps && prev.deps && prev.deps.length === deps.length && prev.deps.every((d, i) => d === deps[i])
    if (same) return
    if (prev && typeof prev.cleanup === 'function') prev.cleanup()
    const cleanup = fn()
    current.hooks[index] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
  }

  // Memoised like the real hook: a callback whose deps did not change keeps its
  // identity, otherwise every effect that depends on it would re-run each render.
  const useCallback = (fn, deps) => {
    const index = slot()
    const prev = current.hooks[index]
    if (prev && deps && prev.deps && prev.deps.length === deps.length && prev.deps.every((d, i) => d === deps[i])) {
      return prev.value
    }
    current.hooks[index] = { value: fn, deps }
    return fn
  }

  const walk = (node, path) => {
    if (typeof node === 'string' || typeof node === 'number') return node
    if (!node || typeof node !== 'object') return null
    if (typeof node.type === 'function') {
      const key = `${path}/${node.type.name || 'anon'}`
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
    return { ...node, children: node.children.map((child, index) => walk(child, `${path}/${index}`)) }
  }

  const render = (element) => {
    let tree = walk(element, 'root')
    for (let pass = 0; pass < 5; pass += 1) {
      if (![...instances.values()].some(instance => instance.dirty)) break
      tree = walk(element, 'root')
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

  return { createElement, useState, useRef, useMemo, useEffect, useCallback, render, unmount }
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

const byClass = name => node => node.props?.className === name
const hasClass = name => node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name)

const flush = async () => {
  for (let round = 0; round < 4; round += 1) await new Promise(resolve => setTimeout(resolve, 0))
}

// Each pass renders, lets the host answers land, and renders again: the repo read
// has to finish before the log read starts, and the log read before the rows draw.
const settle = async (pane) => {
  for (let round = 0; round < 3; round += 1) {
    pane.rerender()
    await flush()
  }
  return pane.rerender()
}

// The same, for a pane that stays mounted while its props change, as the sidebar
// does when the user moves to another Session.
const settleWith = async (pane, props) => {
  for (let round = 0; round < 3; round += 1) {
    pane.rerenderWith(props)
    await flush()
  }
  return pane.rerenderWith(props)
}

const REPO = {
  root: 'C:/work/repo',
  head: { sha: 'c1', short: 'c1', branch: 'main' },
  counts: { commits: 12, branches: 2, remotes: 1, tags: 1, changed: 1 },
  branches: [
    { name: 'main', upstream: 'origin/main', current: true },
    { name: 'feat/x', upstream: '', current: false },
  ],
  remotes: [{ name: 'origin/main', short: 'c1' }],
  tags: ['v1.0'],
  status: { clean: false, entries: [{ code: ' M', path: 'src/a.js' }] },
}

const COMMITS = [
  {
    sha: 'c1', short: 'c1', parents: ['c0'], authorName: 'Ann', authorEmail: 'ann@example.com',
    date: '2026-12-18T10:00:00+08:00', subject: 'feat: first',
    refs: { head: true, branches: ['main'], remotes: [], tags: ['v1.0'] },
  },
  {
    sha: 'c0', short: 'c0', parents: [], authorName: 'Bo', authorEmail: 'bo@example.com',
    date: '2026-12-17T09:00:00+08:00', subject: 'chore: root',
    refs: { head: false, branches: [], remotes: [], tags: [] },
  },
]

const DETAIL = {
  sha: 'c1', short: 'c1', parents: ['c0'],
  authorName: 'Ann', authorEmail: 'ann@example.com', authorDate: '2026-12-18T10:00:00+08:00',
  committerName: 'Ann', committerEmail: 'ann@example.com', committerDate: '2026-12-18T10:05:00+08:00',
  subject: 'feat: first', body: 'A longer body.',
  files: [
    { path: 'src/a.js', added: 3, deleted: 1, binary: false },
    { path: 'docs/logo.png', added: null, deleted: null, binary: true },
  ],
  stats: { files: 2, insertions: 3, deletions: 1 },
  branches: ['main'], tags: ['v1.0'],
}

// A second repository, for the Session that replaces the first one.
const REPO_B = { ...REPO, root: 'C:/work/other', head: { sha: 'd1', short: 'd1', branch: 'trunk' } }

const COMMITS_B = [
  {
    sha: 'd1', short: 'd1', parents: [], authorName: 'Cy', authorEmail: 'cy@example.com',
    date: '2026-12-16T09:00:00+08:00', subject: 'chore: other repository',
    refs: { head: true, branches: ['trunk'], remotes: [], tags: [] },
  },
]

const DETAIL_B = { ...DETAIL, sha: 'd1', short: 'd1', parents: [], subject: 'chore: other repository', body: 'Another body.' }

// The next page: its first row repeats a commit already on screen, and the rows after it
// are older than anything loaded, so their parents lie outside the window.
const EXTRA = {
  sha: 'c2', short: 'c2', parents: ['c9'], authorName: 'Ann', authorEmail: 'ann@example.com',
  date: '2026-12-16T09:00:00+08:00', subject: 'chore: older work',
  refs: { head: false, branches: [], remotes: [], tags: [] },
}

let storage
let originals

before(() => {
  storage = new Map()
  globalThis.localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)) },
  }
  originals = {
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    fetch: globalThis.fetch,
  }
})

after(() => {
  globalThis.setInterval = originals.setInterval
  globalThis.clearInterval = originals.clearInterval
  globalThis.fetch = originals.fetch
  delete globalThis.localStorage
})

function mount(props, answers = {}) {
  const calls = []
  // The panel talks to the host through its real api/bot helper, so the fake
  // host is a fetch that answers the channel envelope.
  globalThis.fetch = async (route, init) => {
    const { endpoint, payload } = JSON.parse(init.body)
    calls.push({ endpoint, payload })
    const answer = answers[endpoint]
    if (answer instanceof Error) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: false, error: { message: answer.message, code: answer.code ?? 'bot/refused' } }),
      }
    }
    const value = typeof answer === 'function' ? await answer(payload) : answer
    return { ok: true, status: 200, json: async () => ({ ok: true, value }) }
  }
  const React = createReact()
  const styles = []
  const registered = []
  const services = new Map([['react', React]])
  apply({
    get: name => services.get(name),
    has: name => services.has(name),
    style: css => { styles.push(css) },
    slots: {
      inject: (name, factory) => { registered.push({ name, entry: factory() }); return () => {} },
      register: (spec, component) => { registered.push({ spec, component }); return () => {} },
    },
  })
  const slot = registered.find(entry => entry.spec)
  assert.ok(slot, 'exactly one sidebar tab is registered')
  const element = next => React.createElement(slot.component, next ?? props)
  return {
    calls,
    spec: slot.spec,
    styles,
    tree: React.render(element()),
    rerender: () => React.render(element()),
    rerenderWith: next => React.render(element(next)),
    unmount: React.unmount,
  }
}const answers = () => ({
  'git-repo': REPO,
  'git-log': payload => ({
    root: REPO.root,
    ref: payload.ref,
    limit: payload.limit,
    offset: payload.offset,
    hasMore: false,
    commits: COMMITS,
  }),
  'git-commit': DETAIL,
})

test('apply registers one sidebar tab with a label, an icon and a width range', () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const { spec, styles } = pane
  assert.equal(spec.name, 'sidebar.right.pane.tab')
  assert.equal(spec.meta.label, 'Git 提交树')
  assert.equal(spec.meta.teamOnly, false)
  assert.ok(spec.meta.width.min >= 240, 'the host ignores a minimum below 240')
  assert.ok(spec.meta.width.initial >= spec.meta.width.min)
  assert.ok(spec.meta.width.max >= spec.meta.width.initial)
  assert.equal(spec.meta.icon({ size: 16 }).type, 'svg')
  assert.equal(styles.length, 1)
  assert.ok(styles[0].includes('.gct-root'), 'the panel styles are mounted once')
  pane.unmount()
})

test('the pane reads the repository, then the first page of commits', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const tree = await settle(pane)

  assert.deepEqual(pane.calls.map(entry => entry.endpoint), ['git-repo', 'git-log'])
  assert.equal(pane.calls[0].payload.sessionId, 's1')
  assert.equal(pane.calls[1].payload.ref, 'all')
  assert.equal(pane.calls[1].payload.limit, 200)
  assert.equal(pane.calls[1].payload.offset, 0)

  assert.ok(findAll(tree, byClass('gct-root'))[0], 'the pane has a root')
  assert.equal(textOf(findAll(tree, byClass('gct-root-line'))[0]), REPO.root)
  assert.equal(findAll(tree, byClass('gct-stat')).length, 4)
  assert.ok(textOf(findAll(tree, byClass('gct-stats'))[0]).includes('12'))

  const rows = findAll(tree, node => node.props?.role === 'option')
  assert.equal(rows.length, 2)
  assert.ok(textOf(rows[0]).includes('feat: first'))
  assert.ok(findAll(tree, hasClass('gct-path')).length > 0, 'the lane canvas has paths')
  assert.equal(findAll(tree, hasClass('gct-dot')).length, 2, 'one dot per commit')
  assert.ok(textOf(tree).includes('选择一条提交查看详情'), 'no commit is selected yet')
  pane.unmount()
})

test('selecting a row loads the commit detail and shows its files', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const settled = await settle(pane)
  findAll(settled, node => node.props?.role === 'option')[0].props.onClick({})
  const tree = await settle(pane)

  const commitCall = pane.calls.find(entry => entry.endpoint === 'git-commit')
  assert.ok(commitCall, 'the host is asked for the commit')
  assert.equal(commitCall.payload.sha, 'c1')
  assert.ok(textOf(tree).includes('A longer body.'))
  assert.equal(findAll(tree, byClass('gct-files-path')).length, 2)
  assert.ok(textOf(findAll(tree, byClass('gct-detail'))[0]).includes('二进制'))
  pane.unmount()
})

test('applying a search and an author filter re-reads the log', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const settled = await settle(pane)
  const inputs = findAll(settled, byClass('gct-input'))
  inputs[0].props.onChange({ target: { value: 'fix' } })
  inputs[1].props.onChange({ target: { value: 'Ann' } })
  findAll(pane.rerender(), byClass('gct-filters'))[0].props.onSubmit({ preventDefault() {} })
  await settle(pane)

  const logCalls = pane.calls.filter(entry => entry.endpoint === 'git-log')
  assert.equal(logCalls.length, 2)
  assert.equal(logCalls[1].payload.q, 'fix')
  assert.equal(logCalls[1].payload.author, 'Ann')
  pane.unmount()
})

test('a repository the host refuses shows the reason and a retry', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': Object.assign(new Error('Not a Git repository'), { code: 'bot/not-found' }),
  })
  const tree = await settle(pane)
  assert.equal(findAll(tree, byClass('gct-root'))[0].props['data-state'], 'error')
  assert.ok(textOf(tree).includes('Not a Git repository'))
  assert.equal(findAll(tree, byClass('gct-rows')).length, 0, 'no list is drawn without a repository')
  pane.unmount()
})

test('filters and the refresh interval round-trip through the namespaced storage key', async () => {
  storage.clear()
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const settled = await settle(pane)
  findAll(settled, byClass('gct-input'))[0].props.onChange({ target: { value: 'fix' } })
  findAll(pane.rerender(), byClass('gct-filters'))[0].props.onSubmit({ preventDefault() {} })
  await settle(pane)

  const saved = JSON.parse(storage.get('ds-bot-plugin-git-commit-tree:prefs'))
  assert.equal(saved.q, 'fix')
  assert.equal(saved.ref, 'all')
  assert.equal(saved.interval, 0)
  pane.unmount()
})

test('the auto refresh interval runs only while the pane is visible and active', async () => {
  const timers = []
  globalThis.setInterval = (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer }
  globalThis.clearInterval = (timer) => { if (timer) timer.cleared = true }
  storage.set('ds-bot-plugin-git-commit-tree:prefs', JSON.stringify({ ref: 'all', q: '', author: '', interval: 30 }))

  const hidden = mount({ sessionId: 's1', visible: false, active: false }, answers())
  await settle(hidden)
  assert.equal(timers.filter(timer => !timer.cleared).length, 0, 'a hidden pane schedules no interval')
  hidden.unmount()

  const shown = mount({ sessionId: 's1', visible: true, active: true }, answers())
  await settle(shown)
  const live = timers.filter(timer => !timer.cleared)
  assert.equal(live.length, 1)
  assert.equal(live[0].ms, 30000)
  shown.unmount()
  assert.equal(timers.filter(timer => !timer.cleared).length, 0, 'unmounting clears the interval')
  storage.clear()
})

test('switching the Session drops the old repository, its list and its cached detail', async () => {
  const pane = mount({ sessionId: 'a', visible: true, active: true }, {
    'git-repo': payload => (payload.sessionId === 'a' ? REPO : REPO_B),
    'git-log': payload => (payload.sessionId === 'a'
      ? { root: REPO.root, ref: 'all', limit: payload.limit, offset: 0, hasMore: false, commits: COMMITS }
      : { root: REPO_B.root, ref: 'all', limit: payload.limit, offset: 0, hasMore: false, commits: COMMITS_B }),
    'git-commit': payload => (payload.sessionId === 'a' ? DETAIL : DETAIL_B),
  })
  let tree = await settle(pane)
  findAll(tree, node => node.props?.role === 'option')[0].props.onClick({})
  tree = await settle(pane)
  assert.ok(textOf(tree).includes('A longer body.'), 'the first Session shows its own detail')

  tree = await settleWith(pane, { sessionId: 'b', visible: true, active: true })

  const logs = pane.calls.filter(entry => entry.endpoint === 'git-log')
  assert.equal(logs.length, 2, 'one page per Session, and none for the old root under the new Session')
  assert.equal(logs[1].payload.sessionId, 'b')
  assert.deepEqual(
    pane.calls.filter(entry => entry.endpoint === 'git-commit').map(entry => entry.payload.sessionId),
    ['a'],
    'the new Session is never asked for the old sha',
  )
  assert.equal(textOf(findAll(tree, byClass('gct-root-line'))[0]), REPO_B.root)
  assert.ok(textOf(tree).includes('chore: other repository'))
  assert.ok(!textOf(tree).includes('A longer body.'), "the other repository's detail is not shown")
  assert.ok(textOf(tree).includes('选择一条提交查看详情'), 'nothing stays selected across the switch')
  pane.unmount()
})

test('a pane without a session still reads the team repository', async () => {
  const pane = mount({ sessionId: null, visible: true, active: true }, answers())
  const tree = await settle(pane)

  assert.deepEqual(pane.calls.map(entry => entry.endpoint), ['git-repo', 'git-log'])
  assert.equal(findAll(tree, node => node.props?.role === 'option').length, 2)
  assert.equal(textOf(findAll(tree, byClass('gct-root-line'))[0]), REPO.root)
  pane.unmount()
})

test('the lane canvas draws every dot on its row centre', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, answers())
  const tree = await settle(pane)

  const dots = findAll(tree, hasClass('gct-dot'))
  assert.deepEqual(dots.map(dot => dot.props.cy), [17, 51], 'one dot per row, on the row centre')
  assert.equal(findAll(tree, byClass('gct-canvas'))[0].props.height, 68, 'the canvas is exactly as tall as its rows')

  const centres = new Set(dots.map(dot => dot.props.cy))
  const paths = findAll(tree, hasClass('gct-path'))
  assert.ok(paths.length > 0, 'the lane canvas has paths')
  for (const path of paths) {
    const fromY = Number(path.props.d.split(' ')[2])
    assert.ok(centres.has(fromY), `a lane path starts at ${fromY}, which is not a row centre`)
  }
  pane.unmount()
})

test('a refresh that finds another repository leaves the reading to the list', async () => {
  let repos = 0
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': () => (repos++ === 0 ? REPO : REPO_B),
    'git-log': payload => ({
      root: REPO.root, ref: payload.ref, limit: payload.limit, offset: payload.offset, hasMore: false, commits: COMMITS,
    }),
    'git-commit': DETAIL,
  })
  let tree = await settle(pane)
  findAll(tree, node => node.props?.role === 'option')[0].props.onClick({})
  tree = await settle(pane)
  const pagesBefore = pane.calls.filter(entry => entry.endpoint === 'git-log').length

  findAll(tree, node => node.props?.['aria-label'] === '刷新')[0].props.onClick({})
  tree = await settle(pane)

  assert.equal(
    pane.calls.filter(entry => entry.endpoint === 'git-log').length,
    pagesBefore + 1,
    'the list effect reads the first page once; the refresh does not read it again',
  )
  assert.equal(
    pane.calls.filter(entry => entry.endpoint === 'git-commit').length,
    1,
    'the old sha is never asked for in the new repository',
  )
  assert.equal(textOf(findAll(tree, byClass('gct-root-line'))[0]), REPO_B.root)
  assert.ok(textOf(tree).includes('选择一条提交查看详情'), 'nothing stays selected')
  pane.unmount()
})

test('a page that repeats a sha already on screen is appended once', async () => {
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': REPO,
    'git-log': payload => (payload.offset === 0
      ? { root: REPO.root, ref: 'all', limit: payload.limit, offset: 0, hasMore: true, commits: COMMITS }
      : { root: REPO.root, ref: 'all', limit: payload.limit, offset: payload.offset, hasMore: false, commits: [COMMITS[1], EXTRA] }),
    'git-commit': DETAIL,
  })
  await settle(pane)
  const more = findAll(pane.rerender(), node => typeof node.props?.onClick === 'function' && textOf(node).includes('加载更多'))[0]
  assert.ok(more, 'the list offers another page')
  more.props.onClick({})
  const tree = await settle(pane)

  const rows = findAll(tree, node => node.props?.role === 'option')
  assert.equal(rows.length, 3, 'the repeated sha is not appended twice')
  assert.equal(new Set(rows.map(row => row.props.id)).size, rows.length, 'every row keeps its own id')
  assert.equal(findAll(tree, hasClass('gct-dot')).length, 3, 'one dot per commit')
  pane.unmount()
})

test('a page that lands after the filters changed is dropped', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': REPO,
    'git-log': (payload) => {
      if (payload.offset > 0) {
        return gate.then(() => ({
          root: REPO.root, ref: payload.ref, limit: payload.limit, offset: payload.offset, hasMore: false, commits: [EXTRA],
        }))
      }
      return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: true, commits: COMMITS }
    },
    'git-commit': DETAIL,
  })
  const settled = await settle(pane)
  findAll(settled, node => typeof node.props?.onClick === 'function' && textOf(node).includes('加载更多'))[0].props.onClick({})
  findAll(settled, byClass('gct-input'))[0].props.onChange({ target: { value: 'fix' } })
  findAll(pane.rerender(), byClass('gct-filters'))[0].props.onSubmit({ preventDefault() {} })
  release()
  const tree = await settle(pane)

  assert.equal(findAll(tree, node => node.props?.role === 'option').length, 2, 'the stale page did not join the new list')
  assert.ok(!textOf(tree).includes('chore: older work'))
  pane.unmount()
})

test('a load more cannot append a page while the list is read from the start', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let reads = 0
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': REPO,
    'git-log': (payload) => {
      if (payload.offset > 0) {
        return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: payload.offset, hasMore: false, commits: [EXTRA] }
      }
      reads += 1
      if (reads > 1) {
        return gate.then(() => ({
          root: REPO.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: false, commits: COMMITS,
        }))
      }
      return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: true, commits: COMMITS }
    },
    'git-commit': DETAIL,
  })
  const settled = await settle(pane)
  const more = findAll(settled, node => typeof node.props?.onClick === 'function' && textOf(node).includes('加载更多'))[0]
  assert.ok(more, 'the first page offers another page')

  findAll(settled, byClass('gct-input'))[0].props.onChange({ target: { value: 'fix' } })
  findAll(pane.rerender(), byClass('gct-filters'))[0].props.onSubmit({ preventDefault() {} })
  const reading = pane.rerender()
  assert.equal(
    findAll(reading, node => typeof node.props?.onClick === 'function' && textOf(node).includes('加载更多')).length,
    0,
    'the old window offers no next page while the list is read again',
  )
  // The button from the old window is still on a stale tree: clicking it must not
  // read a page at the offset that window had.
  more.props.onClick({})
  release()
  const tree = await settle(pane)

  assert.equal(
    pane.calls.filter(entry => entry.endpoint === 'git-log' && entry.payload.offset > 0).length,
    0,
    'no page is read at the offset of the list that was replaced',
  )
  assert.equal(findAll(tree, node => node.props?.role === 'option').length, 2, 'the first page of the new filter is what is listed')
  assert.ok(!textOf(tree).includes('chore: older work'))
  pane.unmount()
})

test('a refresh that finds another repository drops the old rows before the new page lands', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let repos = 0
  let reads = 0
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': () => (repos++ === 0 ? REPO : REPO_B),
    'git-log': (payload) => {
      reads += 1
      if (reads === 1) {
        return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: false, commits: COMMITS }
      }
      return gate.then(() => ({
        root: REPO_B.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: false, commits: COMMITS_B,
      }))
    },
    'git-commit': DETAIL,
  })
  const settled = await settle(pane)
  assert.equal(findAll(settled, node => node.props?.role === 'option').length, 2)

  findAll(settled, node => node.props?.['aria-label'] === '刷新')[0].props.onClick({})
  await flush()
  const reading = pane.rerender()
  assert.equal(
    findAll(reading, node => node.props?.role === 'option').length,
    0,
    'no row of the previous repository stays on screen under the new path',
  )
  assert.ok(textOf(reading).includes('正在读取提交历史'), 'the list says it is reading again')

  release()
  const tree = await settle(pane)
  assert.equal(findAll(tree, node => node.props?.role === 'option').length, 1)
  assert.ok(textOf(tree).includes('chore: other repository'))
  pane.unmount()
})

test('a page that lands clears the failure of the attempt before it', async () => {
  let pages = 0
  const pane = mount({ sessionId: 's1', visible: true, active: true }, {
    'git-repo': REPO,
    'git-log': (payload) => {
      if (payload.offset === 0) {
        return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: 0, hasMore: true, commits: COMMITS }
      }
      pages += 1
      if (pages === 1) throw new Error('timeout')
      return { root: REPO.root, ref: payload.ref, limit: payload.limit, offset: payload.offset, hasMore: false, commits: [EXTRA] }
    },
    'git-commit': DETAIL,
  })
  const moreOf = tree => findAll(tree, node => typeof node.props?.onClick === 'function' && textOf(node).includes('加载更多'))[0]

  let tree = await settle(pane)
  moreOf(tree).props.onClick({})
  tree = await settle(pane)
  assert.ok(textOf(tree).includes('timeout'), 'the failed page says why')

  moreOf(tree).props.onClick({})
  tree = await settle(pane)
  assert.ok(!textOf(tree).includes('timeout'), 'the page that landed cleared the failure')
  assert.ok(textOf(tree).includes('chore: older work'))
  pane.unmount()
})
