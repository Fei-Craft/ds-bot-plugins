// Pure readers over a DS Bot Classic session's journal events, as the host's
// `session-page` route returns them: one event is { seq, time, type, data }.
//
// The host's `session-trace` route answers which model steps exist and what
// prompt each one recorded. It carries no usage and no timing, because those
// live on the events themselves; the functions here read them from the events
// of one step.

import { isCount, prettyJsonText, safeText, truncateText } from './format.js'

const str = value => (typeof value === 'string' && value !== '' ? value : null)

export const stepKey = step => `${step.turn}:${step.step}`

/** Journal records (or bare events) as one ascending list without duplicates. */
export function normalizeRecords(records) {
  const bySeq = new Map()
  for (const record of Array.isArray(records) ? records : []) {
    const event = record?.event ?? record
    if (!event || typeof event !== 'object') continue
    if (typeof event.type !== 'string') continue
    if (!Number.isSafeInteger(event.seq) || event.seq < 0) continue
    bySeq.set(event.seq, event)
  }
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
}

/**
 * Each step's event window. A step's events run from its `step/start` up to
 * the next step's start; `endSeq` is null for the newest step, whose window
 * ends at the journal's end.
 */
export function stepRanges(steps) {
  const list = (Array.isArray(steps) ? steps : []).filter(step => step
    && Number.isSafeInteger(step.turn) && Number.isSafeInteger(step.step)
    && Number.isSafeInteger(step.startSeq) && step.startSeq >= 0)
  const sorted = [...list].sort((a, b) => a.startSeq - b.startSeq)
  return sorted.map((step, index) => ({
    key: stepKey(step),
    turn: step.turn,
    step: step.step,
    startSeq: step.startSeq,
    endSeq: index + 1 < sorted.length ? sorted[index + 1].startSeq : null,
    requestThroughSeq: Number.isSafeInteger(step.requestThroughSeq) ? step.requestThroughSeq : null,
  }))
}

function isTokenChunk(chunk) {
  if (!chunk || typeof chunk !== 'object') return false
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') return chunk.text !== ''
  if (chunk.type === 'tool-call-delta') return chunk.argumentsDelta !== '' || chunk.name !== undefined
  return false
}

function runTimes(record) {
  const members = record.type === 'tool-call-chunks' ? record.args : record.texts
  if (!Array.isArray(members) || members.length === 0) return null
  if (!isCount(record.time0)) return null
  const gaps = Array.isArray(record.dt) ? record.dt : []
  let end = record.time0
  for (const gap of gaps) if (isCount(gap)) end += gap
  let first = null
  if (record.type === 'tool-call-chunks' && record.name !== undefined) first = record.time0
  else {
    let at = record.time0
    for (const [index, member] of members.entries()) {
      if (index > 0 && isCount(gaps[index - 1])) at += gaps[index - 1]
      if (member !== '') { first = at; break }
    }
  }
  return { start: record.time0, end, first }
}

/**
 * Timing of one model stream (the compact records an assistant event embeds):
 * when its first and last token arrived, and how long its reasoning and its
 * text ran. Null when the stream carries no timed record.
 */
export function streamTiming(stream) {
  if (!Array.isArray(stream) || stream.length === 0) return null
  let first = null
  let last = null
  let reasoningStart = null
  let reasoningEnd = null
  let textStart = null
  let textEnd = null
  for (const record of stream) {
    if (!record || typeof record !== 'object') continue
    if (record.type === 'chunk') {
      if (!isCount(record.time)) continue
      if (isTokenChunk(record.chunk) && (first === null || record.time < first)) first = record.time
      if (last === null || record.time > last) last = record.time
      continue
    }
    const times = runTimes(record)
    if (times === null) continue
    if (times.first !== null && (first === null || times.first < first)) first = times.first
    if (last === null || times.end > last) last = times.end
    if (record.type === 'reasoning-chunks') {
      if (reasoningStart === null || times.start < reasoningStart) reasoningStart = times.start
      if (reasoningEnd === null || times.end > reasoningEnd) reasoningEnd = times.end
    }
    if (record.type === 'text-chunks') {
      if (textStart === null || times.start < textStart) textStart = times.start
      if (textEnd === null || times.end > textEnd) textEnd = times.end
    }
  }
  if (first === null || last === null) return null
  return {
    firstTokenAt: first,
    lastTokenAt: last,
    reasoningMs: reasoningStart === null ? null : reasoningEnd - reasoningStart,
    textMs: textStart === null ? null : textEnd - textStart,
  }
}

const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens']

/** The token accounting a model stream reported, from its last usage chunk. */
export function usageChunk(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record?.type === 'chunk' && record.chunk?.type === 'usage') return record.chunk.usage
  }
  return undefined
}

/** Add one call's token accounting to a running sum; absent fields stay absent. */
export function mergeUsage(total, usage) {
  if (!usage || typeof usage !== 'object') return total
  let sum = total
  for (const field of USAGE_FIELDS) {
    if (!isCount(usage[field])) continue
    sum ??= {}
    sum[field] = (sum[field] ?? 0) + usage[field]
  }
  return sum
}

/** Billed input plus output, whichever fields the adapter reported. */
export function usageTotal(usage) {
  if (!usage || typeof usage !== 'object') return null
  if (isCount(usage.totalTokens)) return usage.totalTokens
  const parts = [usage.inputTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.outputTokens].filter(isCount)
  return parts.length === 0 ? null : parts.reduce((sum, value) => sum + value, 0)
}

function inRange(event, range) {
  if (event.seq < range.startSeq) return false
  return range.endSeq === null || event.seq < range.endSeq
}

/**
 * One step's figures: when it ran and for how long, which model answered, the
 * token accounting its assistant events carried, how many attempts failed
 * before it, and how its tool calls ended. Payloads stay out, so a list of
 * steps can hold many of these.
 */
export function stepMetrics(events, range, { complete = true } = {}) {
  const metrics = {
    key: range.key,
    turn: range.turn,
    step: range.step,
    startedAt: null,
    endedAt: null,
    durationMs: null,
    closed: false,
    provider: null,
    model: null,
    usage: null,
    attempts: 0,
    interrupted: false,
    finishReason: null,
    toolCalls: 0,
    failedTools: 0,
    pendingTools: 0,
    eventCount: 0,
    firstTokenMs: null,
    modelMs: null,
    reasoningMs: null,
    textMs: null,
    complete,
  }
  const calls = new Map()
  // One billed row per attempt, as the host's own usage fold counts them: a later sample
  // of the same attempt replaces the earlier one, and a retry begins a new attempt.
  const billed = new Map()
  let retries = 0
  let usage = null
  let timing = null
  let lastTime = null
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || !inRange(event, range)) continue
    metrics.eventCount += 1
    if (isCount(event.time) && (lastTime === null || event.time > lastTime)) lastTime = event.time
    const data = event.data ?? {}
    const mine = data.turn === range.turn && (data.step === undefined || data.step === range.step)
    switch (event.type) {
      case 'step/start':
        if (mine && isCount(event.time)) metrics.startedAt = event.time
        break
      case 'step/end':
        if (mine && isCount(event.time)) { metrics.endedAt = event.time; metrics.closed = true }
        break
      case 'request/header': {
        const config = data.header?.config
        if (config && typeof config === 'object') {
          metrics.provider = str(config.provider) ?? metrics.provider
          metrics.model = str(config.model) ?? metrics.model
        }
        break
      }
      case 'llm/retry-started':
        if (mine) retries += 1
        break
      case 'assistant/message':
      case 'assistant/attempt': {
        if (!mine) break
        if (event.type === 'assistant/attempt') {
          metrics.attempts += 1
        } else {
          const source = data.message?.source
          if (source && typeof source === 'object') {
            metrics.provider = str(source.provider) ?? metrics.provider
            metrics.model = str(source.model) ?? metrics.model
          }
          if (data.interrupted === true) metrics.interrupted = true
          timing = streamTiming(data.stream) ?? timing
        }
        const reported = (event.type === 'assistant/message' ? data.usage : undefined) ?? usageChunk(data.stream)
        if (reported !== undefined && reported !== null) billed.set(retries, reported)
        break
      }
      case 'tool/call': {
        if (!mine) break
        const callId = str(data.callId) ?? ''
        if (!calls.has(callId)) calls.set(callId, { isError: false, hasResult: false })
        break
      }
      case 'tool/result': {
        if (!mine) break
        const message = data.message ?? {}
        const callId = str(message.toolCallId) ?? str(message.source?.callId) ?? str(data.callId) ?? ''
        const call = calls.get(callId)
        if (call === undefined) break
        call.hasResult = true
        call.isError = message.isError === true
        break
      }
      case 'turn/end':
        if (data.turn === range.turn) metrics.finishReason = str(data.reason?.kind) ?? metrics.finishReason
        break
      default:
        break
    }
  }
  // totalTokens is a per-attempt figure. Adding the field across attempts would keep one
  // attempt's total and drop the others', so the step's total is what each attempt billed.
  let totalTokens = 0
  for (const row of billed.values()) {
    usage = mergeUsage(usage, row)
    const billedTotal = usageTotal(row)
    if (billedTotal !== null) totalTokens += billedTotal
  }
  if (usage !== null) usage.totalTokens = totalTokens
  metrics.usage = usage
  metrics.toolCalls = calls.size
  for (const call of calls.values()) {
    if (!call.hasResult) metrics.pendingTools += 1
    else if (call.isError) metrics.failedTools += 1
  }
  // A step without its step/end is still running, or was cut off. Its last event is only
  // a fair end once the model or a tool has done something; an empty step shows no duration.
  if (metrics.endedAt === null && (usage !== null || metrics.toolCalls > 0)) metrics.endedAt = lastTime
  if (isCount(metrics.startedAt) && isCount(metrics.endedAt) && metrics.endedAt >= metrics.startedAt) {
    metrics.durationMs = metrics.endedAt - metrics.startedAt
  }
  if (timing !== null) {
    if (isCount(metrics.startedAt) && timing.firstTokenAt >= metrics.startedAt) {
      metrics.firstTokenMs = timing.firstTokenAt - metrics.startedAt
    }
    if (timing.lastTokenAt >= timing.firstTokenAt) metrics.modelMs = timing.lastTokenAt - timing.firstTokenAt
    metrics.reasoningMs = timing.reasoningMs
    metrics.textMs = timing.textMs
  }
  return metrics
}

function messagePreview(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  for (const block of content) {
    if (block?.type === 'text' || block?.type === 'reasoning') {
      const value = truncateText(block.text, 80)
      if (value !== '') return value
    }
  }
  return ''
}

/**
 * The step's tool calls with their arguments and results, read from the same
 * events `stepMetrics` counts. A call whose result has not been recorded yet
 * keeps `hasResult: false`.
 */
export function toolCallsOf(events, range) {
  const calls = new Map()
  const order = []
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || !inRange(event, range)) continue
    const data = event.data ?? {}
    if (data.turn !== range.turn || (data.step !== undefined && data.step !== range.step)) continue
    if (event.type === 'tool/call') {
      const callId = str(data.callId) ?? ''
      const call = {
        callId,
        name: str(data.name) ?? '',
        arguments: typeof data.arguments === 'string' ? prettyJsonText(data.arguments) : safeText(data.arguments),
        calledAt: isCount(event.time) ? event.time : null,
        resultAt: null,
        durationMs: null,
        hasResult: false,
        isError: false,
        error: null,
        result: null,
        seq: event.seq,
      }
      if (!calls.has(callId)) order.push(callId)
      calls.set(callId, call)
    } else if (event.type === 'tool/result') {
      const message = data.message ?? {}
      const callId = str(message.toolCallId) ?? str(message.source?.callId) ?? str(data.callId) ?? ''
      const call = calls.get(callId)
      if (call === undefined) continue
      call.hasResult = true
      call.isError = message.isError === true
      call.result = message
      if (isCount(event.time)) call.resultAt = event.time
      if (isCount(call.calledAt) && isCount(event.time) && event.time >= call.calledAt) {
        call.durationMs = event.time - call.calledAt
      }
      const error = data.error
      if (error && typeof error === 'object') {
        call.error = { name: str(error.name) ?? '', code: str(error.code) ?? '', reason: str(error.reason) ?? '' }
      }
    }
  }
  return order.map(callId => calls.get(callId))
}

/** One line about an event, for the events list. */
export function summarizeEvent(event) {
  const data = event?.data ?? {}
  switch (event?.type) {
    case 'turn/start':
    case 'turn/end':
      return `turn ${data.turn ?? '?'}${data.reason?.kind ? ` · ${data.reason.kind}` : ''}`
    case 'step/start':
    case 'step/end':
      return `turn ${data.turn ?? '?'} · step ${data.step ?? '?'}`
    case 'user/message':
      return messagePreview(data)
    case 'system/message':
    case 'developer/message':
      return messagePreview(data.message)
    case 'assistant/message':
    case 'assistant/attempt': {
      const usage = data.usage
      const tokens = usage && isCount(usage.outputTokens) ? ` · ${usage.outputTokens} out` : ''
      return `${messagePreview(data.message)}${tokens}`.trim()
    }
    case 'tool/call':
      return `${data.name ?? ''} ${truncateText(data.arguments, 60)}`.trim()
    case 'tool/result':
      return `${data.message?.isError === true ? 'error · ' : ''}${messagePreview(data.message)}`.trim()
    case 'request/header':
      return `${data.header?.config?.provider ?? ''}/${data.header?.config?.model ?? ''}`
    default:
      return ''
  }
}

/**
 * Whether an event's type, summary or payload contains the needle. `text` is the
 * payload's lower-cased JSON when the caller already holds it.
 */
export function eventMatches(event, needle, text) {
  const query = typeof needle === 'string' ? needle.trim().toLowerCase() : ''
  if (query === '') return true
  if (typeof event?.type === 'string' && event.type.toLowerCase().includes(query)) return true
  if (summarizeEvent(event).toLowerCase().includes(query)) return true
  if (typeof text === 'string') return text.includes(query)
  try {
    return JSON.stringify(event?.data ?? null).toLowerCase().includes(query)
  } catch {
    return false
  }
}

/**
 * Per-turn sums over the steps whose figures are known. A turn with no known
 * step is left out, so a caller can tell "not read yet" from "nothing".
 */
export function turnRollups(ranges, metricsByKey) {
  const byTurn = new Map()
  for (const range of Array.isArray(ranges) ? ranges : []) {
    const metrics = metricsByKey?.get?.(range.key)
    if (!metrics) continue
    let rollup = byTurn.get(range.turn)
    if (rollup === undefined) {
      rollup = { turn: range.turn, steps: 0, durationMs: 0, toolCalls: 0, failedTools: 0, usage: null, known: 0 }
      byTurn.set(range.turn, rollup)
    }
    rollup.steps += 1
    rollup.known += 1
    if (isCount(metrics.durationMs)) rollup.durationMs += metrics.durationMs
    rollup.toolCalls += metrics.toolCalls
    rollup.failedTools += metrics.failedTools
    rollup.usage = mergeUsage(rollup.usage, metrics.usage)
  }
  return byTurn
}
