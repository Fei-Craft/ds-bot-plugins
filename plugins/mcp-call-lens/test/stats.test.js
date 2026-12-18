import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  barDomain, barRows, findAlerts, latencyDomain, latencySeries, normalizeEntry, percentile,
  selectEntries, summarize, THRESHOLDS, WINDOWS,
} from '../ui/lib/stats.js'

const NOW = 1_767_225_600_000

const entry = (over = {}) => ({
  id: 1, server: 'playwright', tool: 'browser_navigate', startedAt: NOW - 1000, durationMs: 120,
  status: 'ok', argKeys: ['url'], argBytes: 40, resultBytes: 200, ...over,
})

test('normalizeEntry keeps a well-formed entry and drops what is not one', () => {
  assert.deepEqual(normalizeEntry(entry({ nested: true, sessionId: 's1', botId: 'b1', blobBytes: 12, blobItems: 1 })), {
    id: 1, server: 'playwright', tool: 'browser_navigate', startedAt: NOW - 1000, durationMs: 120,
    status: 'ok', argKeys: ['url'], argBytes: 40, resultBytes: 200, sessionId: 's1', botId: 'b1',
    blobBytes: 12, blobItems: 1, nested: true,
  })
  for (const bad of [null, 'x', [], {}, { id: 1.5, server: 's', tool: 't', startedAt: 1, status: 'ok' },
    { id: 1, server: '', tool: 't', startedAt: 1, status: 'ok' },
    { id: 1, server: 's', tool: '', startedAt: 1, status: 'ok' },
    { id: 1, server: 's', tool: 't', startedAt: 'soon', status: 'ok' },
    { id: 1, server: 's', tool: 't', startedAt: 1, status: 'pending' }]) {
    assert.equal(normalizeEntry(bad), null)
  }
})

test('normalizeEntry repairs odd fields instead of trusting them', () => {
  const fixed = normalizeEntry({
    id: 2, server: 's'.repeat(200), tool: 't'.repeat(500), startedAt: 5, durationMs: -40, status: 'failed',
    argKeys: ['ok', 7, null], argBytes: -1, resultBytes: Number.NaN, errorName: 42, errorCode: 'ETIMEDOUT',
  })
  assert.equal(fixed.server.length, 64)
  assert.equal(fixed.tool.length, 200)
  assert.equal(fixed.durationMs, 0)
  assert.deepEqual(fixed.argKeys, ['ok'])
  assert.equal('argBytes' in fixed, false)
  assert.equal('resultBytes' in fixed, false)
  assert.equal('errorName' in fixed, false)
  assert.equal(fixed.errorCode, 'ETIMEDOUT')
})

test('percentile is nearest rank, and 0 for nothing', () => {
  assert.equal(percentile([], 95), 0)
  assert.equal(percentile([10], 50), 10)
  assert.equal(percentile([10], 95), 10)
  assert.equal(percentile([10, 20, 30, 40], 50), 20)
  assert.equal(percentile([10, 20, 30, 40], 95), 40)
  assert.equal(percentile([10, 20, 30, 40, 50], 20), 10)
})

test('selectEntries applies the window, the server, failures only and the search', () => {
  const entries = [
    entry({ id: 1, startedAt: NOW - 1_000, tool: 'browser_navigate' }),
    entry({ id: 2, startedAt: NOW - 10 * 60_000, server: 'github', tool: 'list_issues', status: 'tool-error' }),
    entry({ id: 3, startedAt: NOW - 3 * 3_600_000, server: 'github', tool: 'create_issue' }),
  ]
  const ids = options => selectEntries(entries, { now: NOW, ...options }).map(item => item.id)
  assert.deepEqual(ids({}), [1, 2, 3])
  assert.deepEqual(ids({ windowMs: WINDOWS[0].ms }), [1])
  assert.deepEqual(ids({ windowMs: WINDOWS[1].ms }), [1, 2])
  assert.deepEqual(ids({ server: 'github' }), [2, 3])
  assert.deepEqual(ids({ errorsOnly: true }), [2])
  assert.deepEqual(ids({ query: 'ISSUE' }), [2, 3])
  assert.deepEqual(ids({ query: '  ' }), [1, 2, 3])
  assert.deepEqual(ids({ windowMs: 500 }), [])
})

test('summarize totals the calls and ranks servers and tools by calls', () => {
  const entries = [
    entry({ id: 1, durationMs: 100, resultBytes: 10 }),
    entry({ id: 2, durationMs: 300, resultBytes: 20, status: 'tool-error' }),
    entry({ id: 3, server: 'github', tool: 'list_issues', durationMs: 900, resultBytes: 30, argBytes: 5 }),
    entry({ id: 4, server: 'github', tool: 'list_issues', durationMs: 500, argBytes: 5 }),
  ]
  const totals = summarize(entries)
  assert.equal(totals.calls, 4)
  assert.equal(totals.errors, 1)
  assert.equal(totals.errorRate, 0.25)
  assert.equal(totals.p50, 300)
  assert.equal(totals.p95, 900)
  assert.equal(totals.max, 900)
  assert.equal(totals.avg, 450)
  assert.equal(totals.resultBytes, 260)
  assert.equal(totals.argBytes, 90)
  // Equal call counts rank by name.
  assert.deepEqual(totals.servers.map(row => [row.server, row.calls, row.errors, row.p95]), [['github', 2, 0, 900], ['playwright', 2, 1, 300]])
  assert.deepEqual(totals.tools.map(row => row.tool), ['list_issues', 'browser_navigate'])
  assert.equal(totals.tools[0].p50, 500)
  assert.equal(totals.tools[1].p50, 100)
  assert.deepEqual(summarize([]).servers, [])
  assert.equal(summarize([]).errorRate, 0)
})

test('barRows and barDomain turn servers into a chart the runtime can scale', () => {
  const servers = summarize([entry({ id: 1, resultBytes: 2048 }), entry({ id: 2, server: 'github', durationMs: 4000, status: 'failed' })]).servers
  // Equal call counts rank by name: github first.
  assert.deepEqual(barRows(servers, 'calls'), [{ name: 'github', value: 1 }, { name: 'playwright', value: 1 }])
  assert.deepEqual(barRows(servers, 'errors').map(row => row.value), [1, 0])
  assert.deepEqual(barRows(servers, 'p95').map(row => row.value), [4000, 120])
  assert.deepEqual(barRows(servers, 'resultBytes').map(row => row.value), [200, 2048])
  assert.deepEqual(barRows(servers, 'nope').map(row => row.value), [0, 0])
  assert.deepEqual(barDomain([{ value: 5 }, { value: -2 }, { value: Number.NaN }, { value: 'x' }, {}]), [-2, 5])
  assert.deepEqual(barDomain([]), [0, 1])
})

test('latencySeries draws the busiest servers, oldest point first, with the p95 as its last value', () => {
  const entries = [
    entry({ id: 1, startedAt: 3, durationMs: 30 }),
    entry({ id: 2, startedAt: 1, durationMs: 10 }),
    entry({ id: 3, startedAt: 2, durationMs: 20 }),
    entry({ id: 4, server: 'github', startedAt: 4, durationMs: 40 }),
  ]
  const rows = latencySeries(entries)
  assert.deepEqual(rows.map(row => row.name), ['playwright', 'github'])
  assert.deepEqual(rows[0].points, [[1, 10], [2, 20], [3, 30]])
  assert.equal(rows[0].last, 30)
  assert.deepEqual(latencySeries(entries, { servers: 1 }).map(row => row.name), ['playwright'])
  assert.deepEqual(latencySeries(entries, { points: 2 })[0].points, [[2, 20], [3, 30]])
  assert.deepEqual(latencyDomain(rows), [1, 4])
  assert.deepEqual(latencyDomain([]), [0, 1])
  assert.deepEqual(latencySeries([]), [])
})

test('findAlerts raises the four mcp-lens alerts, worst first, each naming its tool', () => {
  const entries = [
    entry({ id: 1, tool: 'slow', durationMs: 12_000 }),
    entry({ id: 2, tool: 'slow', durationMs: 2_500 }),
    entry({ id: 3, tool: 'flaky', status: 'tool-error' }),
    entry({ id: 4, tool: 'flaky', status: 'failed' }),
    entry({ id: 5, tool: 'flaky', status: 'tool-error' }),
    entry({ id: 6, tool: 'flaky', status: 'tool-error' }),
    entry({ id: 7, tool: 'dump', resultBytes: 40 * 1024 }),
    entry({ id: 8, tool: 'shot', resultBytes: 900, blobItems: 2, blobBytes: 6_000 }),
    entry({ id: 9, tool: 'fine', durationMs: 50, resultBytes: 100 }),
  ]
  const alerts = findAlerts(entries)
  const byCode = code => alerts.filter(item => item.code === code)
  assert.deepEqual(alerts.map(item => item.severity).slice(0, 2), ['critical', 'critical'])
  assert.equal(byCode('REPEATED_ERRORS').length, 1)
  assert.equal(byCode('REPEATED_ERRORS')[0].severity, 'critical')
  assert.match(byCode('REPEATED_ERRORS')[0].title, /flaky failed 4 of 4 calls/)
  assert.equal(byCode('HIGH_LATENCY').length, 1)
  assert.equal(byCode('HIGH_LATENCY')[0].severity, 'critical')
  assert.match(byCode('HIGH_LATENCY')[0].title, /2 of 2 calls over 2 s, worst 12 s/)
  assert.equal(byCode('RESPONSE_PAYLOAD_BLOAT').length, 1)
  assert.equal(byCode('RESPONSE_PAYLOAD_BLOAT')[0].severity, 'critical')
  assert.match(byCode('RESPONSE_PAYLOAD_BLOAT')[0].detail, /about 10,240 tokens/)
  assert.equal(byCode('BASE64_BLOB_IN_CONTEXT').length, 1)
  assert.equal(byCode('BASE64_BLOB_IN_CONTEXT')[0].severity, 'warning')
  for (const item of alerts) {
    assert.ok(item.server && item.tool && item.hint, item.code)
  }
  assert.deepEqual(findAlerts([entry({ id: 1 })]), [])
})

test('findAlerts honours other thresholds and keeps the list bounded', () => {
  const entries = Array.from({ length: 40 }, (_, index) => entry({ id: index + 1, tool: `tool-${index}`, durationMs: 2_500 }))
  assert.equal(findAlerts(entries).length, 20)
  assert.deepEqual(findAlerts(entries, { ...THRESHOLDS, latencyWarningMs: 5_000 }), [])
  assert.equal(findAlerts([entry({ id: 1, tool: 'x', blobItems: 1, blobBytes: 10 })]).length, 1)
  assert.equal(findAlerts([entry({ id: 1, tool: 'x', blobItems: 1, blobBytes: 10 })])[0].severity, 'info')
})
