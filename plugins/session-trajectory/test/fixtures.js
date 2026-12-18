// A small Classic session journal in DSH's event shape, plus host routes that
// answer session-trace and session-page from it the way the host does: steps
// from step/start events, the prompt from the surface messages up to a step's
// first assistant settlement, and journal pages cut by DSH's message-aligned
// backwards pagination.

const MESSAGE_TYPES = new Set(['user/message', 'assistant/message', 'system/message', 'developer/message', 'tool/result'])
const SURFACE = new Set(['user/message', 'assistant/message', 'system/message', 'developer/message', 'tool/result'])

export const T0 = 1_700_000_000_000

const message = (id, role, content, source) => ({ id, role, content, source })

export function buildJournal({ open = false } = {}) {
  const events = []
  let time = T0
  const add = (type, data, gap = 10, extra = {}) => {
    time += gap
    const event = { type, seq: events.length, time, data, ...extra }
    events.push(event)
    return event
  }
  const system = message('sys-1', 'system', [{ type: 'text', text: 'You are a careful assistant.' }], { kind: 'system-prompt' })
  const user = message('user-1', 'user', [
    { type: 'text', text: 'Read a.txt and tell me what it says. ' + 'The file lists every step of the build. '.repeat(40) },
    { type: 'image', attachment: { attachmentId: 'sha256:abc', name: 'shot.png', mediaType: 'image/png', width: 800, height: 600, bytes: 2048 } },
  ], { kind: 'user' })

  add('turn/start', { turn: 1 })
  const first = add('step/start', { turn: 1, step: 1 })
  add('system/message', { turn: 1, step: 1, message: system }, 10, { surfaceOp: 'append' })
  add('user/message', user, 10, { surfaceOp: 'append' })
  add('request/header', { header: { config: { provider: 'mock', model: 'one', reasoningEffort: 'high' }, tools: [{ name: 'read_file', description: 'Read a file', parameters: {} }] }, reason: 'initial' })
  add('llm/retry-started', { turn: 1, step: 1 }, 20)
  add('assistant/attempt', {
    turn: 1,
    step: 1,
    stream: [{ type: 'chunk', time: time + 30, chunk: { type: 'usage', usage: { inputTokens: 60, outputTokens: 0, totalTokens: 60 } } }],
  }, 50)
  add('llm/retry-started', { turn: 1, step: 1 }, 5)
  const streamStart = time + 300
  add('assistant/message', {
    turn: 1,
    step: 1,
    message: message('assistant-1', 'assistant', [
      { type: 'reasoning', text: 'The reader wants a.txt.' },
      { type: 'text', text: 'I will read it.' },
      { type: 'tool-call', id: 'call-1', name: 'read_file', arguments: '{"path":"a.txt"}' },
    ], { kind: 'model', provider: 'mock', model: 'one' }),
    stream: [
      { type: 'reasoning-chunks', time0: streamStart, index: 0, dt: [100, 100], texts: ['The ', 'reader ', 'wants a.txt.'] },
      { type: 'text-chunks', time0: streamStart + 250, index: 1, dt: [50], texts: ['I will ', 'read it.'] },
      { type: 'chunk', time: streamStart + 320, chunk: { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } } },
      { type: 'chunk', time: streamStart + 330, chunk: { type: 'finish', reason: { kind: 'tool-calls' } } },
    ],
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 900, totalTokens: 1020 },
  }, 700, { surfaceOp: 'append' })
  add('tool/call', { turn: 1, step: 1, callId: 'call-1', name: 'read_file', arguments: '{"path":"a.txt"}' }, 5)
  add('tool/result', {
    turn: 1,
    step: 1,
    message: message('tool-1', 'tool', [{ type: 'text', text: 'hello from a.txt' }], { kind: 'tool', callId: 'call-1' }),
  }, 120, { surfaceOp: 'append' })
  add('step/end', { turn: 1, step: 1 }, 5)
  add('turn/end', { turn: 1, reason: { kind: 'completed' } })

  add('turn/start', { turn: 2 })
  const second = add('step/start', { turn: 2, step: 1 })
  add('request/header', { header: { config: { provider: 'mock', model: 'two' } }, reason: 'change' })
  add('assistant/message', {
    turn: 2,
    step: 1,
    message: message('assistant-2', 'assistant', [{ type: 'text', text: 'a.txt says hello.' }], { kind: 'model', provider: 'mock', model: 'two' }),
    stream: [{ type: 'text-chunks', time0: time + 100, index: 0, dt: [], texts: ['a.txt says hello.'] }],
    usage: { inputTokens: 40, outputTokens: 8 },
  }, 200, { surfaceOp: 'append' })
  add('tool/call', { turn: 2, step: 1, callId: 'call-2', name: 'write_file', arguments: '{"path":"b.txt"}' }, 5)
  add('tool/result', {
    turn: 2,
    step: 1,
    message: { ...message('tool-2', 'tool', [{ type: 'text', text: 'permission denied' }], { kind: 'tool', callId: 'call-2' }), toolCallId: 'call-2', isError: true },
    error: { name: 'ToolError', code: 'EACCES', reason: 'b.txt is read-only' },
  }, 80, { surfaceOp: 'append' })
  add('step/end', { turn: 2, step: 1 }, 5)
  if (open) add('step/start', { turn: 3, step: 1 })

  return { events, first: first.seq, second: second.seq, cursor: events.at(-1).seq }
}

function collectSteps(events) {
  const steps = new Map()
  for (const event of events) {
    if (event.type === 'step/start') {
      steps.set(event.data.turn + ':' + event.data.step, { ...event.data, startSeq: event.seq, requestThroughSeq: null })
    } else if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
      const step = steps.get(event.data.turn + ':' + event.data.step)
      if (step !== undefined) step.requestThroughSeq ??= event.seq - 1
    }
  }
  return [...steps.values()]
}

/** DSH's message-aligned backwards page cut (dsh-api-session-controller, src/history.ts). */
export function paginate(events, beforeSeq, maxMessages, throughSeq) {
  const end = Math.min(throughSeq + 1, beforeSeq ?? throughSeq + 1)
  let count = 0
  let cut = 0
  for (let index = end - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (!MESSAGE_TYPES.has(event.type) || event.surfaceOp !== 'append') continue
    count += 1
    let groupStart = event.seq
    for (const source of event.sourceEventSeqs ?? []) if (source < groupStart) groupStart = source
    if (count >= maxMessages) {
      cut = groupStart
      break
    }
  }
  return { events: events.slice(cut, end), hasMore: cut > 0 }
}

function promptFor(events, step) {
  if (step.requestThroughSeq === null) return null
  const messages = []
  let header = null
  for (const event of events) {
    if (event.seq > step.requestThroughSeq) break
    if (event.type === 'request/header') header = event.data.header
    if (!SURFACE.has(event.type) || event.surfaceOp !== 'append') continue
    messages.push(event.type === 'user/message' ? event.data : event.data.message)
  }
  return { header, system: null, messages, omitted: { header: false, system: false, messages: 0 } }
}

/**
 * A stand-in for the host's api/bot route over one journal. `asked` records
 * every call, so a test can assert what the panel requested.
 */
export function createHost(journal, { refuse = false } = {}) {
  const asked = []
  const call = async (endpoint, payload = {}, signal) => {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    asked.push({ endpoint, payload })
    if (endpoint === 'engine-classic-sessions') {
      return { sessions: [{ id: 'classic-a', title: 'Classic A', updatedAt: T0, running: false, blank: false }] }
    }
    if (endpoint === 'session-trace' || endpoint === 'session-page') {
      if (refuse || payload.sessionId !== 'classic-a') {
        throw Object.assign(new Error('This read is available only for DS Bot Classic sessions'), { code: 'bot/refused' })
      }
    }
    if (endpoint === 'session-trace') {
      const events = journal.events.slice(0, payload.beforeSeq ?? journal.events.length)
      const steps = collectSteps(events)
      const selected = steps.findLast(step => (payload.turn === undefined || step.turn === payload.turn)
        && (payload.step === undefined || step.step === payload.step)) ?? null
      return {
        sessionId: payload.sessionId,
        steps,
        nextBeforeSeq: null,
        selected,
        prompt: selected === null ? null : promptFor(events, selected),
      }
    }
    if (endpoint === 'session-page') {
      const throughSeq = payload.throughSeq ?? journal.cursor
      const page = paginate(journal.events, payload.beforeSeq, payload.maxMessages ?? 50, throughSeq)
      return { cursor: throughSeq, records: page.events.map(event => ({ type: 'event', event })), hasMore: page.hasMore }
    }
    throw Object.assign(new Error('Unknown endpoint ' + endpoint), { code: 'bot/invalid' })
  }
  return { call, asked }
}
