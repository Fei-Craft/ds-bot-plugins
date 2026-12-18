// Pure aggregation over the host's MCP call entries. Nothing here touches the host, the
// DOM or React, so every rule below is covered by node:test.
import { formatBytes, formatMs } from './format.js'

export const WINDOWS = Object.freeze([
  { id: '5m', label: '5 min', ms: 5 * 60_000 },
  { id: '1h', label: '1 hour', ms: 60 * 60_000 },
  { id: '24h', label: '24 hours', ms: 24 * 60 * 60_000 },
  { id: 'all', label: 'All', ms: Number.POSITIVE_INFINITY },
])

// The alert thresholds follow mcp-lens's defaults: 2 s and 10 s latency, two repeated
// errors, 4 KB of inline base64. Its payload thresholds count o200k tokens; the host log
// carries bytes only, so 2,000 and 8,000 tokens become 8 KB and 32 KB at four bytes per
// token. That conversion is a rule of thumb, not a tokenizer.
export const THRESHOLDS = Object.freeze({
  latencyWarningMs: 2_000,
  latencyCriticalMs: 10_000,
  responseWarningBytes: 8 * 1024,
  responseCriticalBytes: 32 * 1024,
  blobWarningBytes: 4 * 1024,
  repeatedErrorsWarning: 2,
  repeatedErrorsCritical: 4,
})

export const METRICS = Object.freeze([
  { id: 'calls', label: 'Calls' },
  { id: 'errors', label: 'Errors' },
  { id: 'p95', label: 'p95 latency' },
  { id: 'resultBytes', label: 'Returned bytes' },
])

const STATUSES = new Set(['ok', 'tool-error', 'failed'])
const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 }
const MAX_ALERTS = 20

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const text = (value, max) => (typeof value === 'string' && value !== '' ? value.slice(0, max) : undefined)

/** One host entry as the panel uses it, or null when it is not an entry at all. */
export function normalizeEntry(raw) {
  if (!isRecord(raw) || !Number.isInteger(raw.id)) return null
  if (typeof raw.server !== 'string' || raw.server === '' || !Number.isFinite(raw.startedAt)) return null
  const tool = text(raw.tool, 200)
  if (tool === undefined || !STATUSES.has(raw.status)) return null
  const entry = {
    id: raw.id,
    server: raw.server.slice(0, 64),
    tool,
    startedAt: raw.startedAt,
    durationMs: Math.max(0, num(raw.durationMs)),
    status: raw.status,
    argKeys: Array.isArray(raw.argKeys) ? raw.argKeys.filter(key => typeof key === 'string').slice(0, 24) : [],
  }
  for (const key of ['sessionId', 'botId', 'errorName', 'errorCode']) {
    const value = text(raw[key], 128)
    if (value !== undefined) entry[key] = value
  }
  for (const key of ['argBytes', 'resultBytes', 'blobBytes', 'blobItems']) {
    if (Number.isFinite(raw[key]) && raw[key] >= 0) entry[key] = raw[key]
  }
  if (raw.nested === true) entry.nested = true
  return entry
}

/** Nearest-rank percentile of an ascending array; 0 for an empty one. */
export function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

/** The entries a view shows: a time window, one server, failures only, a name search. */
export function selectEntries(entries, { now = Date.now(), windowMs = Number.POSITIVE_INFINITY, server = null, errorsOnly = false, query = '' } = {}) {
  const from = Number.isFinite(windowMs) ? now - windowMs : Number.NEGATIVE_INFINITY
  const needle = String(query ?? '').trim().toLowerCase()
  return entries.filter(entry => entry.startedAt >= from
    && (server === null || entry.server === server)
    && (!errorsOnly || entry.status !== 'ok')
    && (needle === '' || entry.tool.toLowerCase().includes(needle) || entry.server.toLowerCase().includes(needle)))
}

function emptyGroup(seed) {
  return { ...seed, calls: 0, errors: 0, argBytes: 0, resultBytes: 0, blobBytes: 0, lastAt: 0, durations: [] }
}

function addTo(group, entry) {
  group.calls += 1
  if (entry.status !== 'ok') group.errors += 1
  group.argBytes += entry.argBytes ?? 0
  group.resultBytes += entry.resultBytes ?? 0
  group.blobBytes += entry.blobBytes ?? 0
  group.lastAt = Math.max(group.lastAt, entry.startedAt)
  group.durations.push(entry.durationMs)
}

function finish(group) {
  const durations = group.durations.sort((a, b) => a - b)
  const total = durations.reduce((sum, value) => sum + value, 0)
  const { durations: _durations, ...rest } = group
  return {
    ...rest,
    errorRate: group.calls === 0 ? 0 : group.errors / group.calls,
    p50: percentile(durations, 50),
    p95: percentile(durations, 95),
    max: durations.length === 0 ? 0 : durations[durations.length - 1],
    avg: durations.length === 0 ? 0 : total / durations.length,
  }
}

const byCalls = (a, b) => b.calls - a.calls || a.server.localeCompare(b.server) || (a.tool ?? '').localeCompare(b.tool ?? '')

/** Totals, per-server and per-tool figures for a set of entries. */
export function summarize(entries) {
  const all = emptyGroup({})
  const servers = new Map()
  const tools = new Map()
  for (const entry of entries) {
    addTo(all, entry)
    const serverKey = entry.server
    if (!servers.has(serverKey)) servers.set(serverKey, emptyGroup({ server: entry.server }))
    addTo(servers.get(serverKey), entry)
    const toolKey = `${entry.server}\u0000${entry.tool}`
    if (!tools.has(toolKey)) tools.set(toolKey, emptyGroup({ server: entry.server, tool: entry.tool }))
    addTo(tools.get(toolKey), entry)
  }
  const totals = finish(all)
  return {
    ...totals,
    servers: [...servers.values()].map(finish).sort(byCalls),
    tools: [...tools.values()].map(finish).sort(byCalls),
  }
}

/** One row per server for the ranked bar chart. */
export function barRows(servers, metric) {
  return servers.map(server => ({ name: server.server, value: num(server[metric]) }))
}

/** The value domain of ranked bars: the finite values, always containing 0, or [0, 1] with none. */
export function barDomain(rows) {
  let lo = 0
  let hi = 0
  let seen = false
  for (const row of rows ?? []) {
    const value = row?.value
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    seen = true
    if (value < lo) lo = value
    if (value > hi) hi = value
  }
  return seen ? [lo, hi] : [0, 1]
}

/** One latency line per server: the calls in time order, and the line's p95 as its last value. */
export function latencySeries(entries, { servers = 6, points = 240 } = {}) {
  const byServer = new Map()
  for (const entry of entries) {
    if (!byServer.has(entry.server)) byServer.set(entry.server, [])
    byServer.get(entry.server).push(entry)
  }
  return [...byServer.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, servers)
    .map(([name, list]) => {
      const ordered = [...list].sort((a, b) => a.startedAt - b.startedAt || a.id - b.id).slice(-points)
      const durations = ordered.map(entry => entry.durationMs).sort((a, b) => a - b)
      return {
        name,
        points: ordered.map(entry => [entry.startedAt, entry.durationMs]),
        last: percentile(durations, 95),
      }
    })
}

/** The x domain of latency lines: every finite x of every point, or [0, 1] with none. */
export function latencyDomain(rows) {
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (const row of rows ?? []) {
    for (const point of row?.points ?? []) {
      const x = point?.[0]
      if (typeof x !== 'number' || !Number.isFinite(x)) continue
      if (x < lo) lo = x
      if (x > hi) hi = x
    }
  }
  return lo <= hi ? [lo, hi] : [0, 1]
}

function alert(id, code, severity, tool, title, detail, hint, at) {
  return { id, code, severity, server: tool.server, tool: tool.tool, title, detail, hint, at }
}

/** Alerts for one set of entries, worst first. Every alert names a server and a tool. */
export function findAlerts(entries, thresholds = THRESHOLDS) {
  const byTool = new Map()
  for (const entry of entries) {
    const key = `${entry.server}\u0000${entry.tool}`
    if (!byTool.has(key)) {
      byTool.set(key, { server: entry.server, tool: entry.tool, calls: 0, errors: 0, slow: 0, worstMs: 0, big: 0, biggestBytes: 0, blobItems: 0, blobBytes: 0, lastAt: 0 })
    }
    const tool = byTool.get(key)
    tool.calls += 1
    tool.lastAt = Math.max(tool.lastAt, entry.startedAt)
    if (entry.status !== 'ok') tool.errors += 1
    if (entry.durationMs >= thresholds.latencyWarningMs) {
      tool.slow += 1
      tool.worstMs = Math.max(tool.worstMs, entry.durationMs)
    }
    const resultBytes = entry.resultBytes ?? 0
    if (resultBytes >= thresholds.responseWarningBytes) {
      tool.big += 1
      tool.biggestBytes = Math.max(tool.biggestBytes, resultBytes)
    }
    if ((entry.blobItems ?? 0) > 0) {
      tool.blobItems += entry.blobItems
      tool.blobBytes += entry.blobBytes ?? 0
    }
  }

  const alerts = []
  for (const tool of byTool.values()) {
    const name = `${tool.server} / ${tool.tool}`
    if (tool.errors >= thresholds.repeatedErrorsWarning) {
      alerts.push(alert(`repeated-errors:${name}`, 'REPEATED_ERRORS',
        tool.errors >= thresholds.repeatedErrorsCritical ? 'critical' : 'warning', tool,
        `${name} failed ${tool.errors} of ${tool.calls} calls`,
        'Repeated failures waste the turn the model spends retrying, and the tokens it reads on the way.',
        'Check the arguments the model sends, and what the server answers when they are wrong.',
        tool.lastAt))
    }
    if (tool.slow > 0) {
      alerts.push(alert(`high-latency:${name}`, 'HIGH_LATENCY',
        tool.worstMs >= thresholds.latencyCriticalMs ? 'critical' : 'warning', tool,
        `${name} is slow: ${tool.slow} of ${tool.calls} ${tool.calls === 1 ? 'call' : 'calls'} over ${formatMs(thresholds.latencyWarningMs)}, worst ${formatMs(tool.worstMs)}`,
        'A slow tool holds the whole turn; the model waits for it before it can answer.',
        'Look at what the tool waits for upstream, cache what repeats, or ask for less per call.',
        tool.lastAt))
    }
    if (tool.big > 0) {
      const tokens = Math.round(tool.biggestBytes / 4)
      alerts.push(alert(`response-bloat:${name}`, 'RESPONSE_PAYLOAD_BLOAT',
        tool.biggestBytes >= thresholds.responseCriticalBytes ? 'critical' : 'warning', tool,
        `${name} returned up to ${formatBytes(tool.biggestBytes)} in one call`,
        `${tool.big} ${tool.big === 1 ? 'call' : 'calls'} came back over ${formatBytes(thresholds.responseWarningBytes)}; the largest is about ${tokens.toLocaleString('en-US')} tokens at four bytes per token.`,
        'Ask the server for a page, a projection or a summary so a raw dump does not crowd out the conversation.',
        tool.lastAt))
    }
    if (tool.blobItems > 0) {
      alerts.push(alert(`binary-blob:${name}`, 'BASE64_BLOB_IN_CONTEXT',
        tool.blobBytes >= thresholds.blobWarningBytes ? 'warning' : 'info', tool,
        `${name} returned inline binary data`,
        `${tool.blobItems} inline binary ${tool.blobItems === 1 ? 'item' : 'items'} (image, audio or blob), ${formatBytes(tool.blobBytes)} of base64 in all.`,
        'Return a resource URI or a small thumbnail instead of inline base64 where the server allows it.',
        tool.lastAt))
    }
  }

  return alerts
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.at - a.at || a.id.localeCompare(b.id))
    .slice(0, MAX_ALERTS)
}

