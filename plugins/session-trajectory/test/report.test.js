import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildStepReport, REPORT_RAW_LIMIT } from '../ui/lib/report.js'

const range = { key: '1:1', turn: 1, step: 1, startSeq: 4, endSeq: 12 }
const metrics = {
  startedAt: 1_700_000_000_000,
  durationMs: 1500,
  modelMs: 330,
  firstTokenMs: 300,
  reasoningMs: 200,
  usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 900, totalTokens: 1020 },
  toolCalls: 1,
  failedTools: 1,
  attempts: 1,
  finishReason: 'completed',
  provider: 'mock',
  model: 'one',
}
const tools = [{ callId: 'c', name: 'read_file', arguments: '{"path":"a.txt"}', durationMs: 120, hasResult: true, isError: true }]
const FENCE = '```'

test('buildStepReport names the step, its figures and its tools', () => {
  const report = buildStepReport({ sessionId: 'classic-a', range, metrics, tools, prompt: { messages: [{}, {}] } })
  assert.match(report, /^Please analyse this model step/)
  assert.match(report, /- Session: classic-a/)
  assert.match(report, /- Step: turn 1 · step 1/)
  assert.match(report, /- Events: seq 4–11/)
  assert.match(report, /- Duration: 1.5 s/)
  assert.match(report, /- Tokens: 1,020 \(inputTokens 100 \/ cacheReadTokens 900 \/ cacheWriteTokens — \/ outputTokens 20 \/ reasoningTokens —\)/)
  assert.match(report, /- Tool calls: 1 \(1 failed\)/)
  assert.ok(report.includes('`read_file` · 120 ms · failed'))
  assert.match(report, /## Raw prompt JSON/)
  assert.ok(report.includes('\n\n' + FENCE + 'json\n'))
})

test('buildStepReport sizes the prompt in UTF-8 bytes and survives a prompt it cannot serialize', () => {
  const prompt = { messages: [{ text: '中文' }] }
  const report = buildStepReport({ sessionId: 'classic-a', range, metrics: null, tools: [], prompt })
  const utf8 = new TextEncoder().encode(JSON.stringify(prompt, null, 2)).length
  assert.notEqual(utf8, JSON.stringify(prompt).length, 'the fixture separates bytes from code units')
  assert.ok(report.includes(`- 1 messages · ${utf8} B`), report.slice(0, 500))

  const cyclic = { messages: [] }
  cyclic.self = cyclic
  const text = buildStepReport({ sessionId: 'classic-a', range, metrics: null, tools: [], prompt: cyclic })
  assert.match(text, /## Raw prompt JSON/)
})

test('buildStepReport writes Chinese when asked and caps the raw JSON', () => {
  const big = { messages: [{ text: 'x'.repeat(REPORT_RAW_LIMIT * 2) }] }
  const report = buildStepReport({ sessionId: 'classic-a', range, metrics: null, tools: [], prompt: big, lang: 'zh' })
  assert.match(report, /^请分析这一步模型调用/)
  assert.match(report, /- 会话: classic-a/)
  assert.match(report, /已截断到 8000 字符/)
  assert.ok(report.length < REPORT_RAW_LIMIT + 2000)
  assert.doesNotMatch(report, /## 指标/)
})
