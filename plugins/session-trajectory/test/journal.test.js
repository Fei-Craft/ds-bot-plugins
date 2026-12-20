import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  eventMatches, mergeUsage, normalizeRecords, stepMetrics, stepRanges, streamTiming, summarizeEvent,
  toolCallsOf, turnRollups, usageChunk, usageTotal,
} from '../ui/lib/journal.js'
import { buildJournal, T0 } from './fixtures.js'

const ranges = (journal) => stepRanges([
  { turn: 1, step: 1, startSeq: journal.first, requestThroughSeq: journal.first + 5 },
  { turn: 2, step: 1, startSeq: journal.second, requestThroughSeq: journal.second + 2 },
])

test('normalizeRecords keeps valid events once, in sequence order', () => {
  const events = normalizeRecords([
    { event: { seq: 3, type: 'step/end', time: 1, data: {} } },
    { seq: 1, type: 'step/start', time: 1, data: {} },
    { event: { seq: 3, type: 'step/end', time: 1, data: {} } },
    { event: { seq: -1, type: 'x' } },
    { event: { seq: 2, type: 5 } },
    null,
    'nonsense',
  ])
  assert.deepEqual(events.map(event => event.seq), [1, 3])
})

test('stepRanges ends each step where the next one starts and leaves the newest open', () => {
  const journal = buildJournal()
  const list = ranges(journal)
  assert.deepEqual(list.map(range => [range.key, range.startSeq, range.endSeq]), [
    ['1:1', journal.first, journal.second],
    ['2:1', journal.second, null],
  ])
  assert.equal(list[0].requestThroughSeq, journal.first + 5)
  assert.deepEqual(stepRanges([{ turn: 1, step: 1, startSeq: 'x' }, null, undefined]), [])
})

test('stepMetrics reads duration, model, usage, attempts and the turn outcome of a step', () => {
  const journal = buildJournal()
  const [first] = ranges(journal)
  const metrics = stepMetrics(journal.events, first)
  const started = journal.events.find(event => event.type === 'step/start')
  const ended = journal.events.find(event => event.type === 'step/end')
  assert.equal(metrics.startedAt, started.time)
  assert.equal(metrics.endedAt, ended.time)
  assert.equal(metrics.durationMs, ended.time - started.time)
  assert.equal(metrics.closed, true)
  assert.equal(metrics.provider, 'mock')
  assert.equal(metrics.model, 'one')
  assert.deepEqual(metrics.usage, { inputTokens: 160, outputTokens: 20, cacheReadTokens: 900, totalTokens: 1080 })
  assert.equal(metrics.attempts, 1)
  assert.equal(metrics.finishReason, 'completed')
  assert.equal(metrics.toolCalls, 1)
  assert.equal(metrics.failedTools, 0)
  assert.equal(metrics.pendingTools, 0)
  assert.equal(metrics.interrupted, false)
  assert.equal(metrics.complete, true)
  const answered = journal.events.find(event => event.type === 'assistant/message')
  assert.equal(metrics.firstTokenMs, answered.data.stream[0].time0 - started.time)
  assert.equal(metrics.reasoningMs, 200)
  assert.equal(metrics.textMs, 50)
  assert.equal(metrics.modelMs, 330)
})

test('stepMetrics counts a failed tool, a pending tool and an unclosed step', () => {
  const journal = buildJournal()
  const second = ranges(journal)[1]
  const metrics = stepMetrics(journal.events, second)
  assert.equal(metrics.toolCalls, 1)
  assert.equal(metrics.failedTools, 1)
  assert.equal(metrics.finishReason, null)
  assert.equal(metrics.closed, true)
  const open = stepMetrics(journal.events.slice(0, journal.second), second)
  assert.equal(open.closed, false)
  assert.equal(open.toolCalls, 0)

  const pending = stepMetrics([
    { seq: 0, time: 1, type: 'step/start', data: { turn: 1, step: 1 } },
    { seq: 1, time: 2, type: 'tool/call', data: { turn: 1, step: 1, callId: 'c', name: 'x', arguments: '{}' } },
  ], { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: null })
  assert.equal(pending.pendingTools, 1)
  assert.equal(pending.durationMs, 1)
  assert.equal(pending.complete, true)

  const empty = stepMetrics([{ seq: 0, time: 1, type: 'step/start', data: { turn: 1, step: 1 } }],
    { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: null })
  assert.equal(empty.endedAt, null)
  assert.equal(empty.durationMs, null)
})

test('stepMetrics leaves a figure out when the journal does not carry it', () => {
  const metrics = stepMetrics([], { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: null }, { complete: false })
  assert.equal(metrics.durationMs, null)
  assert.equal(metrics.usage, null)
  assert.equal(metrics.modelMs, null)
  assert.equal(metrics.firstTokenMs, null)
  assert.equal(metrics.complete, false)
  assert.equal(metrics.eventCount, 0)
})

test('streamTiming reads first and last token, reasoning and text spans', () => {
  assert.equal(streamTiming([]), null)
  assert.equal(streamTiming([{ type: 'chunk', time: 5, chunk: { type: 'block-start', index: 0, blockType: 'text' } }]), null)
  const timing = streamTiming([
    { type: 'reasoning-chunks', time0: 1000, index: 0, dt: [10, 10], texts: ['', 'a', 'b'] },
    { type: 'tool-call-chunks', time0: 1030, index: 1, dt: [5], args: ['{', '}'], id: 'c', name: 'read' },
    { type: 'chunk', time: 1040, chunk: { type: 'finish', reason: { kind: 'stop' } } },
  ])
  assert.equal(timing.firstTokenAt, 1010)
  assert.equal(timing.lastTokenAt, 1040)
  assert.equal(timing.reasoningMs, 20)
  assert.equal(timing.textMs, null)
  const broken = streamTiming([{ type: 'text-chunks', time0: 'x', index: 0, dt: [], texts: ['a'] }, null, 7])
  assert.equal(broken, null)
})

test('toolCallsOf pairs a call with its result and keeps the failure', () => {
  const journal = buildJournal()
  const [first, second] = ranges(journal)
  const [call] = toolCallsOf(journal.events, first)
  assert.equal(call.callId, 'call-1')
  assert.equal(call.name, 'read_file')
  assert.equal(call.arguments, '{\n  "path": "a.txt"\n}')
  assert.equal(call.hasResult, true)
  assert.equal(call.isError, false)
  assert.equal(call.error, null)
  assert.equal(call.durationMs, 120)
  assert.equal(call.result.content[0].text, 'hello from a.txt')

  const [failed] = toolCallsOf(journal.events, second)
  assert.equal(failed.isError, true)
  assert.deepEqual(failed.error, { name: 'ToolError', code: 'EACCES', reason: 'b.txt is read-only' })
  assert.equal(failed.durationMs, 80)
})

test('stepMetrics bills one row per attempt, as the host folds usage', () => {
  const range = { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: null }
  const start = { seq: 0, time: 1, type: 'step/start', data: { turn: 1, step: 1 } }
  const attempt = (seq, usage) => ({
    seq,
    time: seq,
    type: 'assistant/attempt',
    data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: seq, chunk: { type: 'usage', usage } }] },
  })
  const message = (seq, usage, streamUsage) => ({
    seq,
    time: seq,
    type: 'assistant/message',
    data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'x' }] }, stream: [], ...(usage ? { usage } : {}), ...(streamUsage ? { stream: [{ type: 'chunk', time: seq, chunk: { type: 'usage', usage: streamUsage } }] } : {}) },
  })
  const retry = seq => ({ seq, time: seq, type: 'llm/retry-started', data: { turn: 1, step: 1 } })

  const replaced = stepMetrics([start, attempt(1, { inputTokens: 10, outputTokens: 5 }), message(2, { inputTokens: 20, outputTokens: 7 })], range)
  assert.deepEqual(replaced.usage, { inputTokens: 20, outputTokens: 7, totalTokens: 27 }, 'a later sample of the same attempt replaces the earlier one')
  assert.equal(replaced.attempts, 1)

  const retried = stepMetrics([start, retry(1), attempt(2, { inputTokens: 10, outputTokens: 5 }), retry(3), message(4, { inputTokens: 20, outputTokens: 7 })], range)
  assert.deepEqual(retried.usage, { inputTokens: 30, outputTokens: 12, totalTokens: 42 }, 'a retry begins a new billed attempt')

  const fromStream = stepMetrics([start, message(1, undefined, { inputTokens: 3, outputTokens: 4 })], range)
  assert.deepEqual(fromStream.usage, { inputTokens: 3, outputTokens: 4, totalTokens: 7 }, 'a message without usage falls back to its stream')

  const none = stepMetrics([start, { seq: 1, time: 2, type: 'assistant/attempt', data: { turn: 1, step: 1, stream: [] } }], range)
  assert.equal(none.usage, null)
  assert.equal(usageChunk([]), undefined)
  assert.equal(usageChunk([{ type: 'chunk', chunk: { type: 'finish' } }]), undefined)
})

test('stepMetrics totals every attempt when only some report totalTokens', () => {
  const range = { key: '1:1', turn: 1, step: 1, startSeq: 0, endSeq: null }
  const events = [
    { seq: 0, time: 1, type: 'step/start', data: { turn: 1, step: 1 } },
    { seq: 1, time: 2, type: 'llm/retry-started', data: { turn: 1, step: 1 } },
    { seq: 2, time: 3, type: 'assistant/attempt', data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: 3, chunk: { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, totalTokens: 130 } } }] } },
    { seq: 3, time: 4, type: 'llm/retry-started', data: { turn: 1, step: 1 } },
    { seq: 4, time: 5, type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'x' }] }, stream: [], usage: { inputTokens: 50, outputTokens: 5 } } },
  ]
  const metrics = stepMetrics(events, range)
  assert.deepEqual(metrics.usage, { inputTokens: 150, outputTokens: 25, totalTokens: 185 })
  assert.equal(usageTotal(metrics.usage), 185, 'the attempt without totalTokens still counts: 130 + 55')
})

test('usage helpers add only the fields the adapter reported', () => {
  assert.equal(mergeUsage(null, undefined), null)
  assert.deepEqual(mergeUsage({ inputTokens: 1 }, { inputTokens: 2, outputTokens: 3 }), { inputTokens: 3, outputTokens: 3 })
  assert.equal(usageTotal(null), null)
  assert.equal(usageTotal({ inputTokens: 1, outputTokens: 2 }), 3)
  assert.equal(usageTotal({ totalTokens: 9, inputTokens: 1 }), 9)
})

test('turnRollups sums the steps whose figures are known', () => {
  const journal = buildJournal()
  const list = ranges(journal)
  const byKey = new Map(list.map(range => [range.key, stepMetrics(journal.events, range)]))
  const rollups = turnRollups(list, byKey)
  assert.deepEqual([...rollups.keys()], [1, 2])
  assert.equal(rollups.get(1).steps, 1)
  assert.equal(rollups.get(1).usage.totalTokens, 1080)
  assert.equal(turnRollups(list, new Map()).size, 0)
})

test('summarizeEvent and eventMatches name and find an event', () => {
  const journal = buildJournal()
  const call = journal.events.find(event => event.type === 'tool/call')
  assert.match(summarizeEvent(call), /read_file/)
  const failed = journal.events.find(event => event.type === 'tool/result' && event.data.message.isError === true)
  assert.match(summarizeEvent(failed), /^error/)
  assert.equal(eventMatches(call, 'READ_FILE'), true)
  assert.equal(eventMatches(call, 'a.txt'), true)
  assert.equal(eventMatches(call, 'step/start'), false)
  assert.equal(eventMatches(call, ''), true)
  assert.equal(eventMatches(call, 'call-1', '{"callId":"call-1"}'), true)
  assert.equal(eventMatches(call, 'call-1', '{"callId":"other"}'), false)
  assert.equal(eventMatches(call, 'call-1'), true)
  assert.equal(summarizeEvent({ type: 'plugin:custom', data: {} }), '')
})
