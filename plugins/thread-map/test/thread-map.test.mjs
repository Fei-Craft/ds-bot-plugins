import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply as applyHost, createRouteHandler, THREAD_MAP_ROUTE } from '../index.js'
import { createThreadMapService, chatMapFile } from '../src/host.js'
import { streamLlmFallback } from '../src/utils.js'
import { apply as applyUi } from '../ui/index.js'
import {
  applyBranchCollapse,
  buildHeuristicMap,
  computeFlowGraph,
  fingerprintHash,
  lineageOf,
  mergeTodos,
  parseAiChatMap,
} from '../ui/shared.js'

test('shared graph, summary cleaner, code-fence handling, and closing courtesy filter hold all regressions', () => {
  const turns = [
    { turn: 1, partIndex: 0, sessionId: 'b1', prompt: '这次发布失败的原因是什么？', response: '这次发布失败的原因是签名证书已过期。' },
    { turn: 2, partIndex: 0, sessionId: 'b1', prompt: '顺便看下脚本报错', response: '```bash\nnpm run build\n```\n实际原因是缓存路径权限不足。' },
    { turn: 3, partIndex: 0, sessionId: 'b1', prompt: '还有其他限制吗？', response: '还有什么需要我做的吗？' },
    { turn: 4, partIndex: 0, sessionId: 'b1', prompt: '回到发布流程', response: '证书已过期。' },
  ]
  const map = buildHeuristicMap({ scopeId: 'b1', scopeKind: 'bot', range: 'current', turns })
  assert.equal(map.nodes.length, 4)
  // Non-restatement answer preserved
  assert.match(map.nodes[0].summary, /签名证书已过期/)
  // Code fence stripped so summary picks conclusion after fence
  assert.match(map.nodes[1].summary, /缓存路径权限不足/)
  assert.doesNotMatch(map.nodes[1].summary, /```/)
  // Pure closing courtesy stripped
  assert.equal(map.nodes[2].summary, '')
  // Short substantive answer preserved
  assert.match(map.nodes[3].summary, /证书已过期/)

  const parsed = parseAiChatMap(JSON.stringify({
    origin: { title: '发布排查', summary: '定位证书问题', turn: 1 },
    branches: [
      { id: 'main', label: '主线', status: 'active' },
      { id: 'b1', label: '脚本报错', status: 'merged', forkFromNodeId: 'n1', mergeIntoNodeId: 'n4' },
    ],
    nodes: [
      { id: 'n1', title: '发布失败原因', summary: '证书过期', kind: 'origin', status: 'done', branchId: 'main', parentId: null, turn: 1, partIndex: 0 },
      { id: 'n2', title: '脚本报错', summary: '权限不足', kind: 'branch', status: 'done', branchId: 'b1', parentId: 'n1', turn: 2, partIndex: 0 },
      { id: 'n3', title: '其他限制', summary: '', kind: 'branch', status: 'done', branchId: 'b1', parentId: 'n2', turn: 3, partIndex: 0 },
      { id: 'n4', title: '回到发布', summary: '更新证书', kind: 'merge', status: 'active', branchId: 'main', parentId: 'n1', mergeFromBranchId: 'b1', mergeFromNodeId: 'n3', turn: 4, partIndex: 0 },
    ],
    todos: [{ text: '续签生产证书', done: false, nodeId: 'n4', turn: 4 }],
  }), { scopeId: 'b1', scopeKind: 'bot', range: 'current', turns })

  assert.ok(parsed)
  assert.equal(parsed.nodes[3].kind, 'merge')
  const collapsed = applyBranchCollapse(parsed.nodes, new Set(['b1']))
  assert.equal(collapsed.visibleNodes.length, 3)
  assert.equal(collapsed.hiddenCountByHead.get('n2'), 1)

  const graph = computeFlowGraph(parsed.nodes, { n1: 20, n2: 68, n3: 116, n4: 164 })
  assert.equal(graph.points.length, 4)
  assert.ok(graph.edges.some(e => e.kind === 'fork'))
  assert.ok(graph.edges.some(e => e.kind === 'merge'))
  const lin = lineageOf(parsed.nodes, graph.edges, 'n4')
  assert.ok(lin.nodeIds.has('n1') && lin.nodeIds.has('n3') && lin.nodeIds.has('n4'))
})

test('host plugin registers via ctx.dsBotPlugins + connection.fetch, enforces route guards, stores 0600 in pluginDataDir, and disposes cleanly', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-plugin-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    let registeredPlugin = null
    let registeredRoute = null
    let routeDisposed = false
    let deleteHookRemoved = false
    const deleteHooks = []
    const roomTodos = [{ id: 'rt-1', text: 'Verify staging deploy', done: false }]

    const fakeToken = ['sk', '1234567890abcdef1234567890'].join('-')
    const eventsBySession = {
      b1: [
        { seq: 1, type: 'turn/start', data: { turn: 17 }, time: 1000 },
        { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: `Check token ${fakeToken}` }] }, time: 1001 },
        { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'TODO: Rotate the staging token' }] }, time: 1002 },
        { seq: 4, type: 'turn/end', data: { turn: 17 }, time: 1003 },
      ],
    }

    let readOnlyReason
    const rt = {
      home,
      readOnly: () => readOnlyReason,
      load: async () => {},
      botOf: id => (id === 'b1' ? { id: 'b1', name: 'Chief', sessionId: 'b1', parts: ['b1'] } : undefined),
      roomOf: id => (id === 'r1' ? { id: 'r1', name: 'Launch', sessionId: 'r1', todos: roomTodos } : undefined),
      partsOf: id => (id === 'b1' ? [{ sessionId: 'b1' }] : []),
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map([['r1', 'r1']]),
      pastOwners: new Map(),
      displayItems: (sid, events, _session, seedTurn) => {
        let curTurn = seedTurn
        const items = []
        for (const ev of events) {
          if (ev.type === 'turn/start') curTurn = ev.data?.turn
          else if (ev.type === 'user/message') items.push({ kind: 'user', seq: ev.seq, turn: curTurn, text: ev.data.content[0].text, time: ev.time })
          else if (ev.type === 'assistant/message') items.push({ kind: 'bot', seq: ev.seq, turn: curTurn, text: ev.data.content[0].text, time: ev.time })
        }
        return items
      },
      teamWriteLease: () => 'lease-1',
      assertTeamWriteLease: () => {},
      onBotDelete: (fn) => {
        deleteHooks.push(fn)
        return () => { deleteHookRemoved = true }
      },
      setRoomTodoDone: async (_roomId, _id, _done) => {
        throw new Error('simulated state.json write failure')
      },
      removeRoomTodo: async (_roomId, _id) => {
        throw new Error('simulated remove failure')
      },
    }

    const ctx = {
      sessionController: {
        page: async ({ address, beforeSeq }) => {
          const all = eventsBySession[address?.sessionId] ?? []
          if (beforeSeq === undefined) {
            return { records: all.slice(1).map(event => ({ event })), hasMore: true }
          }
          // Force >MAX_PAGES_PER_PART (14) backward pages so findSeedTurn triggers
          if (beforeSeq > 2) {
            return { records: [{ event: { seq: beforeSeq - 1, type: 'tool/result', data: {}, time: 1000 } }], hasMore: true }
          }
          return { records: all.slice(0, 1).map(event => ({ event })), hasMore: false }
        },
      },
      connection: {
        fetch: {
          register: (spec) => {
            registeredRoute = spec
            return () => { routeDisposed = true }
          },
        },
      },
      dsBotPlugins: {
        registerPlugin: (spec) => {
          registeredPlugin = spec
          return () => {}
        },
      },
      effect: () => {},
    }

    applyHost(ctx)
    assert.ok(registeredPlugin, 'plugin registers with dsBotPlugins')
    assert.equal(registeredPlugin.id, 'ext:thread-map')

    const disposers = []
    registeredPlugin.mount({
      ctx,
      rt,
      pluginDataDir: () => pluginDataDir,
      onDispose: fn => disposers.push(fn),
    })

    assert.equal(registeredRoute.path, THREAD_MAP_ROUTE)
    assert.deepEqual(registeredRoute.methods, ['POST'])

    const callRoute = async (body, method = 'POST') => {
      const req = new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      })
      const res = await registeredRoute.fetch(req)
      return { status: res.status, json: await res.json() }
    }

    // Method & action & payload guards
    assert.equal((await callRoute({}, 'GET')).status, 405)
    assert.equal((await callRoute({ action: 'evil' })).status, 400)
    assert.equal((await callRoute('x'.repeat(70 * 1024))).status, 400)

    // Read exercises real turn 17 recovery (never fake T1) and secret masking
    const readRes = await callRoute({ action: 'read', payload: { sessionId: 'b1', range: 'current' } })
    assert.equal(readRes.status, 200)
    assert.equal(readRes.json.ok, true)
    const map = readRes.json.value.map
    assert.equal(map.nodes.length, 1)
    assert.equal(map.nodes[0].turn, 17)
    assert.equal(JSON.stringify(map).includes(fakeToken), false)

    // Add + remove to-do persists 0600 inside pluginDataDir with hash-only tombstone (no plaintext retained)
    const secretText = 'Delete secret prod-key-987654321'
    const addRes = await callRoute({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: secretText } })
    assert.equal(addRes.status, 200)
    const added = addRes.json.value.todos.find(item => item.text === secretText)
    assert.ok(added)

    const remRes = await callRoute({ action: 'todo', payload: { sessionId: 'b1', action: 'remove', id: added.id, text: added.text, source: added.source } })
    assert.equal(remRes.status, 200)
    assert.equal(remRes.json.value.todos.some(item => item.text === secretText), false)

    const filePath = join(pluginDataDir, chatMapFile('b1'))
    const info = await stat(filePath)
    if (process.platform !== 'win32') assert.equal(info.mode & 0o777, 0o600)
    const rawDisk = await readFile(filePath, 'utf8')
    assert.doesNotMatch(rawDisk, /prod-key-987654321/, 'tombstone must not persist deleted plaintext')

    // Read-only mode blocks mutations with 403 while reads remain allowed
    readOnlyReason = 'locked by another window'
    assert.equal((await callRoute({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'blocked' } })).status, 403)
    assert.equal((await callRoute({ action: 'read', payload: { sessionId: 'b1' } })).status, 200)
    readOnlyReason = undefined

    // Room todo failure must propagate (not swallowed)
    const roomRead = await callRoute({ action: 'read', payload: { sessionId: 'r1' } })
    assert.equal(roomRead.status, 200)
    const roomTodo = roomRead.json.value.map.todos.find(item => item.syncedRoomTodoId === 'rt-1')
    assert.ok(roomTodo, 'room todo should be surfaced on group read')
    const failRoom = await callRoute({
      action: 'todo',
      payload: { sessionId: 'r1', action: 'toggle', id: roomTodo.id, source: 'room', syncedRoomTodoId: 'rt-1' },
    })
    assert.equal(failRoom.status, 500)
    assert.equal(failRoom.json.ok, false)

    // Clean teardown disposes route and onBotDelete hook
    for (const fn of disposers) await fn()
    assert.equal(routeDisposed, true)
    assert.equal(deleteHookRemoved, true)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('hash-only tombstones suppress rediscovered heuristic to-dos without storing plaintext', () => {
  const hash = fingerprintHash('Check prod certificate')
  const { visible, stored } = mergeTodos(
    [{ id: 'tm-1', fpHash: hash, dismissed: true, updatedAt: 100 }],
    [{ text: 'Check prod certificate', source: 'heuristic' }],
    { now: 200 },
  )
  assert.equal(visible.length, 0)
  assert.equal(stored[0].text, undefined)
  assert.equal(stored[0].fpHash, hash)
})

test('UI plugin registers ONLY into sidebar.right.pane.tab with teamOnly, localized label, and safe CSS', () => {
  const styles = []
  const slots = []
  let activeLang = 'zh'
  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: Symbol('Fragment'),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useRef: init => ({ current: init }),
  }
  const mockLocale = {
    getLocale: () => ({ active: activeLang }),
    subscribe: () => () => {},
  }
  applyUi({
    get: name => (name === 'react' ? mockReact : name === 'locale' ? mockLocale : undefined),
    style: css => styles.push(css),
    slot: (spec, component) => slots.push({ spec, component }),
  })

  assert.equal(styles.length, 1)
  assert.doesNotMatch(styles[0], /url\(|@import/i, 'CSS must contain no remote fetches')
  assert.match(styles[0], /--bt-main/, 'CSS uses DS Bot native --bt-* tokens')

  assert.equal(slots.length, 1)
  assert.equal(slots[0].spec.name, 'sidebar.right.pane.tab')
  assert.equal(slots[0].spec.id, 'thread-map')
  assert.equal(slots[0].spec.meta.teamOnly, true)
  assert.equal(slots[0].spec.meta.label(), '对话脉络')
  activeLang = 'en'
  assert.equal(slots[0].spec.meta.label(), 'Thread map')

  // Render empty non-team fallback cleanly without crashing
  const emptyTree = slots[0].component({
    sessionId: 'classic-1',
    team: { useRoster: sel => sel({ byId: {}, roomsById: {} }) },
    actions: {},
    visible: true,
    active: true,
  })
  assert.equal(emptyTree.props.className, 'dsb-tmap')
})

test('streamLlmFallback exposes blocks() and maps abort/timeout errors to aborted finish', async () => {
  const okRes = await streamLlmFallback({
    llm: {
      async *stream() {
        yield { type: 'text-delta', delta: '{"ok":' }
        yield { type: 'text', text: 'true}' }
        yield { type: 'finish', finish: { kind: 'stop' } }
      },
    },
  }, {})
  assert.equal(typeof okRes.blocks, 'function')
  assert.deepEqual(okRes.blocks(), [{ type: 'text', text: '{"ok":true}' }])
  assert.equal(okRes.finish.kind, 'stop')

  const abortedRes = await streamLlmFallback({
    llm: {
      async *stream() {
        const err = new Error('Timed out')
        err.name = 'TimeoutError'
        throw err
      },
    },
  }, {})
  assert.equal(typeof abortedRes.blocks, 'function')
  assert.deepEqual(abortedRes.blocks(), [])
  assert.equal(abortedRes.finish.kind, 'aborted')

  // Stream that finishes normally after signal is already aborted must not accept partial output
  const ac = new AbortController()
  const postAbortRes = await streamLlmFallback({
    llm: {
      async *stream() {
        yield { type: 'text-delta', delta: '{"partial":' }
        ac.abort()
      },
    },
  }, { signal: ac.signal })
  assert.deepEqual(postAbortRes.blocks(), [])
  assert.equal(postAbortRes.finish.kind, 'aborted')
})

test('mergeTodos reconciles authoritative room done state and clears removed syncedRoomTodoId', () => {
  const { visible } = mergeTodos(
    [
      { id: 'u1', text: 'Shared item', done: false, source: 'user', syncedRoomTodoId: 'rt-1' },
      { id: 'u2', text: 'Deleted on room', done: false, source: 'user', syncedRoomTodoId: 'rt-gone' },
    ],
    [],
    { roomTodos: [{ id: 'rt-1', text: 'Shared item', done: true }], now: 300 },
  )
  const u1 = visible.find(item => item.id === 'u1')
  const u2 = visible.find(item => item.id === 'u2')
  assert.equal(u1?.done, true)
  assert.equal(u1?.syncedRoomTodoId, 'rt-1')
  assert.equal(u2?.syncedRoomTodoId, null)
})

test('legacy chat-map migration, onRoomDelete cleanup, post-load readOnly guard, streaming 64 KiB cap, and heuristic tombstone persistence', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-mig-'))
  try {
    const legacyDir = join(home, 'chat-map')
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    await mkdir(legacyDir, { recursive: true })
    await writeFile(join(legacyDir, chatMapFile('r1')), JSON.stringify({
      version: 1,
      maps: {},
      todos: [{ id: 'u1', text: 'Migrated manual todo', done: false, source: 'user', createdAt: 1, updatedAt: 1 }],
    }), 'utf8')

    let roomAlive = true
    let roomDeleteHook = null
    let roomDeleteDisposed = false
    let readOnlyAfterLoad = false
    let readOnlyNow = undefined

    const rt = {
      home,
      readOnly: () => readOnlyNow,
      load: async () => { if (readOnlyAfterLoad) readOnlyNow = 'locked after load' },
      botOf: id => (id === 'b1' ? { id: 'b1', name: 'Chief', sessionId: 'b1', parts: ['b1'] } : undefined),
      roomOf: id => (id === 'r1' && roomAlive ? { id: 'r1', name: 'Launch', sessionId: 'r1', todos: [] } : undefined),
      partsOf: id => (id === 'b1' ? [{ sessionId: 'b1' }] : []),
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map([['r1', 'r1']]),
      pastOwners: new Map(),
      onRoomDelete: (fn) => {
        roomDeleteHook = fn
        return () => { roomDeleteDisposed = true }
      },
    }
    const service = createThreadMapService({ ctx: {}, rt, dataDir: pluginDataDir })
    const handler = createRouteHandler({ service, rt })

    // 1. Legacy manual to-do is migrated on read
    const readRes = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read', payload: { sessionId: 'r1' } }),
    }))
    assert.equal(readRes.status, 200)
    const readJson = await readRes.json()
    assert.ok(readJson.value.map.todos.some(item => item.text === 'Migrated manual todo'))

    // 1b. Unchecking an unpersisted completed heuristic todo after a manual todo exists flips to done:false on first toggle
    const uncheckRes = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'todo',
        payload: {
          sessionId: 'r1',
          action: 'toggle',
          id: 'h-done-1',
          text: 'Completed heuristic checklist item',
          done: false,
          source: 'heuristic',
        },
      }),
    }))
    assert.equal(uncheckRes.status, 200)
    const uncheckJson = await uncheckRes.json()
    const unchecked = uncheckJson.value.todos.find(item => item.id === 'h-done-1')
    assert.equal(unchecked?.done, false)

    // 2. Removing a heuristic todo persists a hash-only tombstone without plaintext
    const secretTodo = 'Rotate heuristic secret-998877'
    const remRes = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'todo', payload: { sessionId: 'r1', action: 'remove', id: 'h-1', text: secretTodo, source: 'heuristic' } }),
    }))
    assert.equal(remRes.status, 200)
    const savedRaw = await readFile(join(pluginDataDir, chatMapFile('r1')), 'utf8')
    assert.doesNotMatch(savedRaw, /secret-998877/)
    assert.match(savedRaw, /"fpHash":/)

    // 3. Post-load readOnly transition blocks write actions with 403
    readOnlyAfterLoad = true
    const roRes = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'todo', payload: { sessionId: 'r1', action: 'add', text: 'blocked' } }),
    }))
    assert.equal(roRes.status, 403)
    readOnlyAfterLoad = false
    readOnlyNow = undefined

    // 4. Streaming body cap aborts oversized chunked stream without buffering whole payload
    let chunksPulled = 0
    const stream = new ReadableStream({
      pull(controller) {
        chunksPulled += 1
        controller.enqueue(new Uint8Array(20 * 1024).fill(97))
        if (chunksPulled >= 20) controller.close()
      },
    })
    const bigReq = new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    })
    const bigRes = await handler(bigReq)
    assert.equal(bigRes.status, 400)
    assert.ok(chunksPulled <= 5, `expected early stream abort, pulled ${chunksPulled} chunks`)

    // 5. onRoomDelete removes both pluginDataDir file and legacy file
    assert.equal(typeof roomDeleteHook, 'function')
    roomAlive = false
    await roomDeleteHook('r1')
    await assert.rejects(() => stat(join(pluginDataDir, chatMapFile('r1'))), { code: 'ENOENT' })
    await assert.rejects(() => stat(join(legacyDir, chatMapFile('r1'))), { code: 'ENOENT' })

    await service.dispose()
    assert.equal(roomDeleteDisposed, true)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('mergeTodos emits unique ids for edited room-synced items, clears dangling sync for all sources, and preserves AI source across live sync', () => {
  // Edited user item diverged from the shared room text: must not emit a duplicate record with the same id.
  const edited = mergeTodos(
    [{ id: 'u_edit', text: 'Updated task', done: false, source: 'user', syncedRoomTodoId: 'r1', nodeId: 'n1', createdAt: 10, updatedAt: 20 }],
    [{ text: 'Updated task', done: false, source: 'ai', nodeId: 'n1' }, { text: 'Old task', done: false, source: 'room' }],
    { roomTodos: [{ id: 'r1', text: 'Old task', done: false }], now: 30 },
  )
  assert.equal(edited.visible.length, 1)
  assert.equal(edited.visible[0].id, 'u_edit')
  assert.equal(edited.visible[0].text, 'Updated task')
  assert.equal(edited.visible[0].syncedRoomTodoId, 'r1')
  assert.equal(edited.visible[0].source, 'user')

  // External removal of a synced room todo must clear dangling syncedRoomTodoId for AI/heuristic items too.
  const dangling = mergeTodos(
    [{ id: 'ai_1', text: 'AI shared task', done: false, source: 'ai', syncedRoomTodoId: 'rt-gone', nodeId: 'n2' }],
    [{ text: 'AI shared task', done: false, source: 'ai', syncedRoomTodoId: 'rt-gone', nodeId: 'n2' }],
    { roomTodos: [], now: 40 },
  )
  assert.equal(dangling.visible.length, 1)
  assert.equal(dangling.visible[0].id, 'ai_1')
  assert.equal(dangling.visible[0].source, 'ai')
  assert.equal(dangling.visible[0].syncedRoomTodoId, null)

  // Live room sync keeps source ai + node anchor while taking authoritative room done state.
  const liveSynced = mergeTodos(
    [{ id: 'ai_2', text: 'AI linked task', done: false, source: 'ai', syncedRoomTodoId: 'rt-1', nodeId: 'n3' }],
    [{ text: 'AI linked task', done: false, source: 'ai', nodeId: 'n3' }],
    { roomTodos: [{ id: 'rt-1', text: 'AI linked task', done: true }], now: 50 },
  )
  assert.equal(liveSynced.visible.length, 1)
  assert.equal(liveSynced.visible[0].id, 'ai_2')
  assert.equal(liveSynced.visible[0].source, 'ai')
  assert.equal(liveSynced.visible[0].nodeId, 'n3')
  assert.equal(liveSynced.visible[0].done, true)
  assert.equal(liveSynced.visible[0].syncedRoomTodoId, 'rt-1')
})

test('parseAiChatMap keeps origin partIndex/role across duplicate turn numbers in multiple parts', () => {
  const turns = [
    { turn: 1, partIndex: 0, sessionId: 'p0', isCurrentPart: false, prompt: '', response: 'Earlier bot reply', role: 'response', messageId: 'm0', snippet: 'Earlier bot reply' },
    { turn: 1, partIndex: 1, sessionId: 'p1', isCurrentPart: true, prompt: 'Now question', response: 'Now answer', role: 'prompt', messageId: 'm1', snippet: 'Now question' },
  ]
  const parsed = parseAiChatMap(JSON.stringify({
    origin: { title: 'Origin', summary: 'origin sum', turn: 1 },
    branches: [{ id: 'main', label: 'Main', status: 'active' }],
    nodes: [
      { id: 'n1', title: 'Early', summary: 'early', kind: 'origin', status: 'done', branchId: 'main', parentId: null, turn: 1, partIndex: 0 },
      { id: 'n2', title: 'Now', summary: 'now', kind: 'step', status: 'active', branchId: 'main', parentId: 'n1', turn: 1, partIndex: 1 },
    ],
    todos: [],
  }), { scopeId: 'b1', scopeKind: 'bot', sessionId: 'p1', range: 'all', turns })
  assert.ok(parsed)
  assert.equal(parsed.origin.partIndex, 0)
  assert.equal(parsed.origin.sessionId, 'p0')
  assert.equal(parsed.origin.role, 'response')
})

test('group todo mutations reconcile live room state, reject room edits, avoid duplicate ids, keep duplicate-add state, and clear-done respects reopened room tasks', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-room-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    const roomTodos = [{ id: 'rt-1', text: 'Ship release', done: false }]
    const room = { id: 'r1', name: 'Launch', sessionId: 'r1', todos: roomTodos }
    let roomTodoSeq = 1
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: () => undefined,
      roomOf: id => (id === 'r1' ? room : undefined),
      partsOf: () => [{ sessionId: 'r1' }],
      roomOwners: new Map([['r1', 'r1']]),
      chatOwners: new Map(),
      pastOwners: new Map(),
      setRoomTodoDone: async (_roomId, id, done) => {
        const item = roomTodos.find(todo => todo.id === id)
        if (!item) throw Object.assign(new Error('That to-do is no longer on the list.'), { code: 'bot/not-found' })
        item.done = done
      },
      addRoomTodo: async (_roomId, text) => {
        roomTodoSeq += 1
        const item = { id: `rt-new-${roomTodoSeq}`, text, done: false, createdAt: Date.now() }
        roomTodos.push(item)
        return item
      },
      removeRoomTodo: async (_roomId, id) => {
        const idx = roomTodos.findIndex(todo => todo.id === id)
        if (idx < 0) throw Object.assign(new Error('That to-do is no longer on the list.'), { code: 'bot/not-found' })
        roomTodos.splice(idx, 1)
      },
    }
    const service = createThreadMapService({
      ctx: { sessionController: { page: async () => ({ records: [], hasMore: false }) } },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    // 1. Room-sourced to-do edits are rejected instead of silently reverting.
    const read1 = await post({ action: 'read', payload: { sessionId: 'r1' } })
    assert.equal(read1.status, 200)
    const roomItem = read1.json.value.map.todos.find(item => item.syncedRoomTodoId === 'rt-1')
    assert.ok(roomItem)
    assert.equal(roomItem.source, 'room')
    const editRoom = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'edit', id: roomItem.id, text: 'Hijacked' } })
    assert.equal(editRoom.status, 400)
    assert.match(editRoom.json.error.message, /Shared group to-dos cannot be edited here/)
    assert.equal(roomTodos[0].text, 'Ship release')

    // 2. Editing a room-synced local to-do unlinks it from the room item and never duplicates ids.
    const addRes = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'add', text: 'Old task' } })
    assert.equal(addRes.status, 200)
    const added = addRes.json.value.todos.find(item => item.text === 'Old task')
    assert.ok(added)
    const syncRes = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'sync-room', id: added.id, text: added.text } })
    assert.equal(syncRes.status, 200)
    const synced = syncRes.json.value.todos.find(item => item.text === 'Old task')
    assert.equal(synced.id, added.id)
    assert.ok(synced.syncedRoomTodoId)
    assert.equal(roomTodos.find(todo => todo.id === synced.syncedRoomTodoId)?.text, 'Old task')

    const editRes = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'edit', id: added.id, text: 'Updated task' } })
    assert.equal(editRes.status, 200)
    const editTodos = editRes.json.value.todos
    assert.equal(new Set(editTodos.map(item => item.id)).size, editTodos.length, 'response must not contain duplicate ids')
    const edited = editTodos.filter(item => item.id === added.id)
    assert.equal(edited.length, 1)
    assert.equal(edited[0].text, 'Updated task')
    assert.equal(edited[0].syncedRoomTodoId, null)
    const oldRoomItem = editTodos.find(item => item.syncedRoomTodoId === synced.syncedRoomTodoId)
    assert.ok(oldRoomItem)
    assert.notEqual(oldRoomItem.id, added.id)
    assert.equal(oldRoomItem.text, 'Old task')
    const disk = JSON.parse(await readFile(join(pluginDataDir, chatMapFile('r1')), 'utf8'))
    const diskIds = disk.todos.filter(item => item?.dismissed !== true).map(item => item.id)
    assert.equal(new Set(diskIds).size, diskIds.length, 'persisted store must not contain duplicate ids')

    // 3. Toggle without explicit done uses live room state, not stale local state.
    const read2 = await post({ action: 'read', payload: { sessionId: 'r1' } })
    const rt1Item = read2.json.value.map.todos.find(item => item.syncedRoomTodoId === 'rt-1')
    assert.ok(rt1Item)
    const markDone = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'toggle', id: rt1Item.id, text: rt1Item.text, source: 'room', syncedRoomTodoId: 'rt-1', done: true } })
    assert.equal(markDone.status, 200)
    assert.equal(roomTodos.find(todo => todo.id === 'rt-1').done, true)
    const doneItem = markDone.json.value.todos.find(item => item.syncedRoomTodoId === 'rt-1')
    const toggleNoDone = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'toggle', id: doneItem.id, text: doneItem.text, source: 'room', syncedRoomTodoId: 'rt-1' } })
    assert.equal(toggleNoDone.status, 200)
    assert.equal(roomTodos.find(todo => todo.id === 'rt-1').done, false)
    assert.equal(toggleNoDone.json.value.todos.find(item => item.syncedRoomTodoId === 'rt-1').done, false)

    // 4. clear-done must not delete a shared room task that was reopened externally (stale local done=true).
    const reopenAdd = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'add', text: 'Reopen task' } })
    const reopenItem = reopenAdd.json.value.todos.find(item => item.text === 'Reopen task')
    const reopenSync = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'sync-room', id: reopenItem.id, text: reopenItem.text } })
    const reopenSynced = reopenSync.json.value.todos.find(item => item.text === 'Reopen task')
    const reopenRoomTodoId = reopenSynced.syncedRoomTodoId
    assert.ok(reopenRoomTodoId)
    const reopenDone = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'toggle', id: reopenSynced.id, text: reopenSynced.text, source: reopenSynced.source, syncedRoomTodoId: reopenRoomTodoId, done: true } })
    assert.equal(reopenDone.status, 200)
    assert.equal(roomTodos.find(todo => todo.id === reopenRoomTodoId).done, true)
    roomTodos.find(todo => todo.id === reopenRoomTodoId).done = false
    const clearDone = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'clear-done' } })
    assert.equal(clearDone.status, 200)
    const reopenedAfter = clearDone.json.value.todos.find(item => item.id === reopenSynced.id)
    assert.ok(reopenedAfter, 'reopened room task must survive clear-done')
    assert.equal(reopenedAfter.done, false)
    assert.ok(roomTodos.some(todo => todo.id === reopenRoomTodoId), 'reopened room todo must not be removed')

    // 5. Adding the same text again keeps the existing item's done/sync state instead of shadowing it.
    const reopenDoneAgain = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'toggle', id: reopenSynced.id, text: reopenSynced.text, source: reopenSynced.source, syncedRoomTodoId: reopenRoomTodoId, done: true } })
    assert.equal(reopenDoneAgain.status, 200)
    const dupAdd = await post({ action: 'todo', payload: { sessionId: 'r1', action: 'add', text: 'Reopen task' } })
    assert.equal(dupAdd.status, 200)
    const dupMatches = dupAdd.json.value.todos.filter(item => item.text === 'Reopen task')
    assert.equal(dupMatches.length, 1)
    assert.equal(dupMatches[0].id, reopenSynced.id)
    assert.equal(dupMatches[0].done, true)
    assert.equal(dupMatches[0].syncedRoomTodoId, reopenRoomTodoId)

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('heuristic to-dos survive mutations, clear-done suppresses them via tombstones, and fallback events read event.data.content', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-heur-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    const events = [
      { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 },
      { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Please handle these' }] }, time: 1001 },
      { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: '- [ ] Heuristic task\n- [x] Done heuristic' }] }, time: 1002 },
      { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 },
    ]
    const bot = { id: 'b1', name: 'Chief', sessionId: 'b1', parts: ['b1'] }
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: id => (id === 'b1' ? bot : undefined),
      roomOf: () => undefined,
      partsOf: () => [{ sessionId: 'b1' }],
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map(),
      pastOwners: new Map(),
    }
    const service = createThreadMapService({
      ctx: {
        sessionController: {
          page: async ({ address, beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            const list = address?.sessionId === 'b1' ? events : []
            return { records: list.map(event => ({ event })), hasMore: false }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    // Fallback parser reads event.data.content and surfaces heuristic checklist items.
    const initial = await post({ action: 'read', payload: { sessionId: 'b1' } })
    assert.equal(initial.status, 200)
    assert.equal(initial.json.value.map.nodes.length, 1)
    const initialTodos = initial.json.value.map.todos
    assert.ok(initialTodos.some(item => item.text === 'Heuristic task' && item.done === false))
    assert.ok(initialTodos.some(item => item.text === 'Done heuristic' && item.done === true))

    // Adding a manual to-do must not wipe heuristic items from the response.
    const addRes = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'Manual task' } })
    assert.equal(addRes.status, 200)
    const addTexts = addRes.json.value.todos.map(item => item.text)
    assert.ok(addTexts.includes('Manual task'))
    assert.ok(addTexts.includes('Heuristic task'))
    assert.ok(addTexts.includes('Done heuristic'))

    // clear-done removes the completed heuristic item and tombstones it across refreshes.
    const clearRes = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'clear-done' } })
    assert.equal(clearRes.status, 200)
    const clearTexts = clearRes.json.value.todos.map(item => item.text)
    assert.ok(clearTexts.includes('Heuristic task'))
    assert.ok(clearTexts.includes('Manual task'))
    assert.equal(clearTexts.includes('Done heuristic'), false)
    const readAfter = await post({ action: 'read', payload: { sessionId: 'b1' } })
    const afterTexts = readAfter.json.value.map.todos.map(item => item.text)
    assert.ok(afterTexts.includes('Heuristic task'))
    assert.equal(afterTexts.includes('Done heuristic'), false)

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('current-range analysis preserves open AI to-dos from earlier parts and readMap drops a stale AI timeline after switching to a new part', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-parts-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    await mkdir(pluginDataDir, { recursive: true })
    await writeFile(join(pluginDataDir, chatMapFile('b1')), JSON.stringify({
      version: 1,
      maps: {},
      todos: [{
        id: 'ai_old', text: 'Old part AI task', done: false, source: 'ai', nodeId: 'n0', turn: 2,
        sessionId: 'b1a', snippet: '', createdAt: 1, updatedAt: 1,
      }],
    }), 'utf8')
    const eventsByPart = {
      b1b: [
        { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 },
        { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Current part question' }] }, time: 1001 },
        { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'Current part answer' }] }, time: 1002 },
        { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 },
      ],
      b1c: [
        { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 2000 },
        { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Newest part question' }] }, time: 2001 },
        { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'Newest part answer' }] }, time: 2002 },
        { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 2003 },
      ],
    }
    const allParts = ['b1a', 'b1b', 'b1c']
    const parts = ['b1a', 'b1b']
    let currentPart = 'b1b'
    const bot = {
      id: 'b1',
      name: 'Chief',
      get sessionId() { return currentPart },
      get parts() { return parts },
    }
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: id => (id === 'b1' || allParts.includes(id) ? bot : undefined),
      roomOf: () => undefined,
      partsOf: () => parts.map(sessionId => ({ sessionId })),
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map(),
      pastOwners: new Map(),
      defaultModel: async () => 'test/model',
      isLocalAgentRoute: () => false,
      assembleLlm: async () => ({
        finish: { kind: 'stop' },
        blocks: () => [{
          type: 'text',
          text: JSON.stringify({
            origin: { title: 'Current goal', summary: 'Current summary', turn: 1 },
            branches: [{ id: 'main', label: 'Main', status: 'active' }],
            nodes: [{
              id: 'n1', title: 'Current step', summary: 'Step summary', kind: 'origin', status: 'active',
              branchId: 'main', parentId: null, turn: 1, partIndex: 1,
            }],
            todos: [{ text: 'Current AI task', done: false, nodeId: 'n1', turn: 1 }],
          }),
        }],
      }),
    }
    const service = createThreadMapService({
      ctx: {
        sessionController: {
          page: async ({ address, beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            const list = eventsByPart[address?.sessionId] ?? []
            return { records: list.map(event => ({ event })), hasMore: false }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    const analyzeRes = await post({ action: 'analyze', payload: { sessionId: 'b1b', range: 'current' } })
    assert.equal(analyzeRes.status, 200)
    const analyzeTexts = analyzeRes.json.value.map.todos.map(item => item.text)
    assert.ok(analyzeTexts.includes('Current AI task'))
    assert.ok(analyzeTexts.includes('Old part AI task'), 'earlier-part open AI to-do must be preserved')

    const readSamePart = await post({ action: 'read', payload: { sessionId: 'b1b', range: 'current' } })
    assert.equal(readSamePart.status, 200)
    assert.equal(readSamePart.json.value.map.mode, 'ai')
    assert.ok(readSamePart.json.value.map.todos.some(item => item.text === 'Old part AI task'))

    parts.push('b1c')
    currentPart = 'b1c'
    const readNewPart = await post({ action: 'read', payload: { sessionId: 'b1c', range: 'current' } })
    assert.equal(readNewPart.status, 200)
    assert.equal(readNewPart.json.value.map.mode, 'heuristic')
    assert.equal(readNewPart.json.value.map.nodes.some(node => node.title === 'Current step'), false)
    assert.ok(readNewPart.json.value.map.nodes.length > 0)

    // P2 regression: mutateTodo on a new part must still seed heuristic to-dos when a stale prior-part AI map exists.
    eventsByPart.b1c[2] = {
      seq: 3,
      type: 'assistant/message',
      data: { content: [{ type: 'text', text: '- [ ] New part open task\n- [x] New part done task' }] },
      time: 2002,
    }
    const addOnNewPart = await post({ action: 'todo', payload: { sessionId: 'b1c', range: 'current', action: 'add', text: 'Manual on new part' } })
    assert.equal(addOnNewPart.status, 200)
    const addNewTexts = addOnNewPart.json.value.todos.map(item => item.text)
    assert.ok(addNewTexts.includes('Manual on new part'))
    assert.ok(addNewTexts.includes('New part open task'), 'new-part heuristic open to-do must survive add despite stale AI map')
    assert.ok(addNewTexts.includes('New part done task'))
    assert.ok(addNewTexts.includes('Old part AI task'), 'earlier-part open AI to-do must survive add in a new part')
    assert.ok(addNewTexts.includes('Current AI task'), 'previous-part open AI to-do must survive add in a new part')

    const clearOnNewPart = await post({ action: 'todo', payload: { sessionId: 'b1c', range: 'current', action: 'clear-done' } })
    assert.equal(clearOnNewPart.status, 200)
    assert.equal(clearOnNewPart.json.value.todos.some(item => item.text === 'New part done task'), false)
    assert.ok(clearOnNewPart.json.value.todos.some(item => item.text === 'Old part AI task'), 'earlier-part open AI to-do must survive clear-done in a new part')
    assert.ok(clearOnNewPart.json.value.todos.some(item => item.text === 'Current AI task'), 'previous-part open AI to-do must survive clear-done in a new part')
    const readNewPartAfterClear = await post({ action: 'read', payload: { sessionId: 'b1c', range: 'current' } })
    assert.equal(readNewPartAfterClear.json.value.map.todos.some(item => item.text === 'New part done task'), false, 'cleared new-part heuristic item must stay tombstoned')
    assert.ok(readNewPartAfterClear.json.value.map.todos.some(item => item.text === 'Old part AI task'))
    assert.ok(readNewPartAfterClear.json.value.map.todos.some(item => item.text === 'Current AI task'))

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('analyzeMap preserves and upgrades open heuristic to-dos re-extracted by AI after an earlier mutation', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-ai-upgrade-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    await mkdir(pluginDataDir, { recursive: true })
    const bot = { id: 'b1', name: 'Helper', sessionId: 'b1', parts: ['b1'] }
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: id => (id === 'b1' ? bot : undefined),
      roomOf: () => undefined,
      partsOf: () => [{ sessionId: 'b1' }],
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map(),
      pastOwners: new Map(),
      defaultModel: async () => 'test/model',
      isLocalAgentRoute: () => false,
      assembleLlm: async () => ({
        finish: { kind: 'stop' },
        blocks: () => [{
          type: 'text',
          text: JSON.stringify({
            origin: { title: 'Token rotation plan', summary: 'Rotate staging token', turn: 1 },
            branches: [{ id: 'main', label: 'Main', status: 'active' }],
            nodes: [{
              id: 'n1', title: 'Rotate token', summary: 'Rotate staging token', kind: 'origin', status: 'active',
              branchId: 'main', parentId: null, turn: 1, partIndex: 1,
            }],
            todos: [{ text: 'Rotate staging token', done: false, nodeId: 'n1', turn: 1 }],
          }),
        }],
      }),
    }
    const service = createThreadMapService({
      ctx: {
        sessionController: {
          page: async ({ beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            return {
              records: [
                { event: { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 } },
                { event: { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'What is next?' }] }, time: 1001 } },
                { event: { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: '- [ ] Rotate staging token' }] }, time: 1002 } },
                { event: { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 } },
              ],
              hasMore: false,
            }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    // Mutate before AI analysis so the heuristic to-do is persisted with source: 'heuristic'.
    const addRes = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'Manual note' } })
    assert.equal(addRes.status, 200)
    assert.ok(addRes.json.value.todos.some(item => item.text === 'Rotate staging token' && item.source === 'heuristic'))

    // Running AI analysis that re-extracts 'Rotate staging token' must preserve it (upgraded to 'ai'), never drop it.
    const analyzeRes = await post({ action: 'analyze', payload: { sessionId: 'b1', range: 'current' } })
    assert.equal(analyzeRes.status, 200)
    const rotated = analyzeRes.json.value.map.todos.find(item => item.text === 'Rotate staging token')
    assert.ok(rotated, 'AI-re-extracted to-do previously persisted as heuristic must not be deleted')
    assert.equal(rotated.source, 'ai')
    assert.equal(rotated.done, false)

    const readAfter = await post({ action: 'read', payload: { sessionId: 'b1', range: 'current' } })
    assert.ok(readAfter.json.value.map.todos.some(item => item.text === 'Rotate staging token' && item.source === 'ai'))

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('explicitly adding an existing heuristic suggestion promotes it to a durable manual task across AI analyses', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-promote-manual-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    await mkdir(pluginDataDir, { recursive: true })
    const bot = { id: 'b1', name: 'Helper', sessionId: 'b1', parts: ['b1'] }
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: id => (id === 'b1' ? bot : undefined),
      roomOf: () => undefined,
      partsOf: () => [{ sessionId: 'b1' }],
      chatOwners: new Map([['b1', 'b1']]),
      roomOwners: new Map(),
      pastOwners: new Map(),
      defaultModel: async () => 'test/model',
      isLocalAgentRoute: () => false,
      assembleLlm: async () => ({
        finish: { kind: 'stop' },
        blocks: () => [{
          type: 'text',
          text: JSON.stringify({
            origin: { title: 'Staging check', summary: 'Staging check', turn: 1 },
            branches: [{ id: 'main', label: 'Main', status: 'active' }],
            nodes: [{
              id: 'n1', title: 'Check staging', summary: 'Summary', kind: 'origin', status: 'active',
              branchId: 'main', parentId: null, turn: 1, partIndex: 1,
            }],
            todos: [],
          }),
        }],
      }),
    }
    const service = createThreadMapService({
      ctx: {
        sessionController: {
          page: async ({ beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            return {
              records: [
                { event: { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 } },
                { event: { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Next steps?' }] }, time: 1001 } },
                { event: { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: '- [ ] Verify staging' }] }, time: 1002 } },
                { event: { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 } },
              ],
              hasMore: false,
            }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    const initial = await post({ action: 'read', payload: { sessionId: 'b1' } })
    const suggested = initial.json.value.map.todos.find(item => item.text === 'Verify staging')
    assert.ok(suggested)
    assert.equal(suggested.source, 'heuristic')

    // User explicitly submits 'Verify staging' in the add form -> promoted to durable 'user' task without duplicating.
    const added = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'Verify staging' } })
    assert.equal(added.status, 200)
    const matches = added.json.value.todos.filter(item => item.text === 'Verify staging')
    assert.equal(matches.length, 1)
    assert.equal(matches[0].id, suggested.id)
    assert.equal(matches[0].source, 'user')

    // AI analysis covers turn 1 and omits 'Verify staging' -> promoted manual task must remain.
    const analyzed = await post({ action: 'analyze', payload: { sessionId: 'b1', range: 'current' } })
    assert.equal(analyzed.status, 200)
    const surviving = analyzed.json.value.map.todos.find(item => item.text === 'Verify staging')
    assert.ok(surviving, 'manually saved suggestion must survive an AI analysis that omits it')
    assert.equal(surviving.source, 'user')
    assert.equal(surviving.id, suggested.id)

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('createTodoNodeResolver honors explicit nodeId when multiple milestones share an anchor and recovers stale nodeIds', async () => {
  const { createTodoNodeResolver } = await import('../ui/shared.js')
  const nodes = [
    { id: 'n_outage', title: 'Investigate outage', sessionId: 's1', turn: 2, messageId: 'm2' },
    { id: 'n_rollback', title: 'Plan rollback', sessionId: 's1', turn: 2, messageId: 'm2' },
    { id: 'n_verify', title: 'Verify fix', sessionId: 's1', turn: 3, endTurn: 5, messageId: 'm3' },
  ]
  const resolve = createTodoNodeResolver(nodes)
  assert.equal(
    resolve({ id: 't1', nodeId: 'n_outage', sessionId: 's1', turn: 2, messageId: 'm2' })?.id,
    'n_outage',
  )
  assert.equal(
    resolve({ id: 't2', nodeId: 'n_rollback', sessionId: 's1', turn: 2, messageId: 'm2' })?.id,
    'n_rollback',
  )
  assert.equal(
    resolve({ id: 't3', nodeId: 'stale_id', sessionId: 's1', turn: 4 })?.id,
    'n_verify',
  )
  assert.equal(
    resolve({ id: 't4', nodeId: 'n_outage', sessionId: 's1', turn: 4 })?.id,
    'n_verify',
    'inconsistent nodeId for a different turn should fall back to matching anchor',
  )
})

test('currentPartOf prefers live bot.sessionId over archived bot.parts segments', async () => {
  const { currentPartOf } = await import('../ui/shared.js')
  assert.equal(
    currentPartOf({ id: 'b1', sessionId: 'b1_part3', parts: ['b1_part1', 'b1_part2'] }),
    'b1_part3',
  )
  assert.equal(currentPartOf({ id: 'b1', parts: ['b1_part1'] }), 'b1')
  assert.equal(currentPartOf({ parts: ['b1_part1', 'b1_part2'] }), 'b1_part2')
  assert.equal(currentPartOf(null), '')
})

test('resolveScope resolves rolled-over group sessions via canonical rt.groupOwners (string & { roomId }) and callModelOnce tolerates omitted ctx', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-group-owners-'))
  try {
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map')
    await mkdir(pluginDataDir, { recursive: true })
    const roomA = { id: 'r1', name: 'Ops Room', sessionId: 'r1_part2', todos: [{ id: 'rt1', text: 'Check alerts', done: false }] }
    const roomB = { id: 'r2', name: 'Design Room', sessionId: 'r2_part3', todos: [] }
    const eventsBySession = {
      r1_part2: [
        { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 },
        { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Let us check ops alerts' }] }, time: 1001 },
        { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: '- [ ] Verify pager policy' }] }, time: 1002 },
        { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 },
      ],
      r2_part3: [
        { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 2000 },
        { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Review sidebar copy' }] }, time: 2001 },
        { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'Looks good' }] }, time: 2002 },
        { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 2003 },
      ],
    }
    // Note: ONLY canonical rt.groupOwners is provided (no rt.roomOwners mock), testing both string and { roomId } shapes.
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: () => undefined,
      roomOf: id => (id === 'r1' ? roomA : (id === 'r2' ? roomB : undefined)),
      sessionOfRoom: room => room?.sessionId ?? room?.id,
      partsOf: (_botId, roomId) => [{ sessionId: roomId === 'r1' ? 'r1_part2' : 'r2_part3' }],
      chatOwners: new Map(),
      groupOwners: new Map([
        ['r1_part2', { roomId: 'r1' }],
        ['r2_part3', 'r2'],
      ]),
      pastOwners: new Map(),
      defaultModel: async () => 'test/model',
      isLocalAgentRoute: () => false,
      assembleLlm: async () => ({
        finish: { kind: 'stop' },
        blocks: () => [{
          type: 'text',
          text: JSON.stringify({
            origin: { title: 'Ops alerts', summary: 'Ops alerts', turn: 1 },
            branches: [{ id: 'main', label: 'Main', status: 'active' }],
            nodes: [{
              id: 'n1', title: 'Check alerts', summary: 'Verify pager', kind: 'origin', status: 'active',
              branchId: 'main', parentId: null, turn: 1, partIndex: 1,
            }],
            todos: [{ text: 'Verify pager policy', done: false, nodeId: 'n1', turn: 1 }],
          }),
        }],
      }),
    }
    const service = createThreadMapService({
      // Deliberately omit ctx.llm (and test ctx without llm) while providing sessionController on ctx.
      ctx: {
        sessionController: {
          page: async ({ address, beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            const list = eventsBySession[address?.sessionId] ?? []
            return { records: list.map(event => ({ event })), hasMore: false }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    const readA = await post({ action: 'read', payload: { sessionId: 'r1_part2' } })
    assert.equal(readA.status, 200)
    assert.equal(readA.json.value.map.scopeKind, 'room')
    assert.equal(readA.json.value.map.scopeId, 'r1')
    assert.ok(readA.json.value.map.todos.some(item => item.text === 'Check alerts' && item.source === 'room'))
    assert.ok(readA.json.value.map.todos.some(item => item.text === 'Verify pager policy'), 'r1_part2 transcript events must be loaded via partsOf(undefined, roomId)')

    const readB = await post({ action: 'read', payload: { sessionId: 'r2_part3' } })
    assert.equal(readB.status, 200)
    assert.equal(readB.json.value.map.scopeKind, 'room')
    assert.equal(readB.json.value.map.scopeId, 'r2')

    const analyzeA = await post({ action: 'analyze', payload: { sessionId: 'r1_part2', range: 'current' } })
    assert.equal(analyzeA.status, 200)
    assert.equal(analyzeA.json.value.map.mode, 'ai')

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('deleting a promoted user to-do writes a hash-only tombstone that prevents rediscovery until re-added, and inject uses Cordis array contract with late connection retry', async () => {
  const { inject, apply } = await import('../index.js')
  assert.deepEqual(inject, {
    required: ['dsBotPlugins', 'connection'],
    optional: ['sessionController', 'llm'],
  })

  // Late `connection` service arrival via `internal/service` still mounts the route.
  const home = await mkdtemp(join(tmpdir(), 'dsb-tmap-late-conn-'))
  try {
    const listeners = []
    let registeredRoute = null
    let mountedHost = null
    let disposed = false
    const ctx = {
      dsBotPlugins: {
        registerPlugin(def) {
          mountedHost = def
          return () => {}
        },
      },
      on(event, fn) {
        listeners.push({ event, fn })
        return () => {}
      },
      effect() {},
    }
    apply(ctx)
    assert.ok(mountedHost)
    let onDisposeFn = null
    mountedHost.mount({
      ctx,
      rt: { home, warn: () => {} },
      pluginDataDir: () => join(home, 'plugin-data', 'ext_thread-map'),
      onDispose: fn => { onDisposeFn = fn },
    })
    assert.equal(registeredRoute, null)
    ctx.connection = {
      fetch: {
        register(spec) {
          registeredRoute = spec
          return () => { disposed = true }
        },
      },
    }
    for (const l of listeners) if (l.event === 'internal/service') l.fn('connection')
    assert.equal(registeredRoute?.path, THREAD_MAP_ROUTE)
    await onDisposeFn?.()
    assert.equal(disposed, true)

    // Deleting a promoted user to-do must write a hash-only tombstone and prevent rediscovery.
    const pluginDataDir = join(home, 'plugin-data', 'ext_thread-map-tomb')
    await mkdir(pluginDataDir, { recursive: true })
    const bot = { id: 'b1', name: 'Helper', sessionId: 'b1', parts: ['b1'] }
    const rt = {
      home,
      readOnly: () => undefined,
      load: async () => {},
      botOf: id => (id === 'b1' ? bot : undefined),
      roomOf: () => undefined,
      partsOf: () => [{ sessionId: 'b1' }],
      chatOwners: new Map([['b1', 'b1']]),
      groupOwners: new Map(),
      pastOwners: new Map(),
    }
    const service = createThreadMapService({
      ctx: {
        sessionController: {
          page: async ({ beforeSeq }) => {
            if (beforeSeq !== undefined) return { records: [], hasMore: false }
            return {
              records: [
                { event: { seq: 1, type: 'turn/start', data: { turn: 1 }, time: 1000 } },
                { event: { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'Next?' }] }, time: 1001 } },
                { event: { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: '- [ ] Audit secret rotation' }] }, time: 1002 } },
                { event: { seq: 4, type: 'turn/end', data: { turn: 1 }, time: 1003 } },
              ],
              hasMore: false,
            }
          },
        },
      },
      rt,
      dataDir: pluginDataDir,
    })
    const handler = createRouteHandler({ service, rt })
    const post = async (payload) => {
      const res = await handler(new Request(`http://127.0.0.1${THREAD_MAP_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }))
      return { status: res.status, json: await res.json() }
    }

    // Promote heuristic suggestion to user task via explicit add.
    const added = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'Audit secret rotation' } })
    const item = added.json.value.todos.find(t => t.text === 'Audit secret rotation')
    assert.equal(item?.source, 'user')

    // Delete the promoted user task -> must stay deleted on next read (no resurrection!) and store zero plaintext.
    const removed = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'remove', id: item.id } })
    assert.equal(removed.status, 200)
    const afterRead = await post({ action: 'read', payload: { sessionId: 'b1' } })
    assert.equal(afterRead.json.value.map.todos.some(t => t.text === 'Audit secret rotation'), false, 'deleted promoted user task must not resurrect on next extraction')
    const rawDisk = await readFile(join(pluginDataDir, chatMapFile('b1')), 'utf8')
    assert.equal(rawDisk.includes('Audit secret rotation'), false, 'tombstone must not persist plaintext')

    // Explicit re-add clears the tombstone and restores the task.
    const reAdded = await post({ action: 'todo', payload: { sessionId: 'b1', action: 'add', text: 'Audit secret rotation' } })
    assert.equal(reAdded.status, 200)
    assert.ok(reAdded.json.value.todos.some(t => t.text === 'Audit secret rotation' && t.source === 'user'))

    await service.dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
