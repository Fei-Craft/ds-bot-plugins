import assert from 'node:assert/strict'
import { test } from 'node:test'

import { byteLength, headerSummary, messageMatches, normalizeBlock, normalizePrompt, pairToolCalls } from '../ui/lib/prompt.js'

const prompt = {
  header: {
    config: { provider: 'mock', model: 'one', reasoningEffort: 'high', temperature: 0.2, maxTokens: 4096, stop: ['END'] },
    adapterDefaults: { maxTokens: true },
    tools: [
      { name: 'read_file', description: 'Read a file', parameters: {} },
      { name: 'write_file', description: 'Write a file', parameters: {}, deferLoading: true },
    ],
  },
  system: { id: 'sys-1', role: 'system', content: [{ type: 'text', text: 'Be careful.' }], source: { kind: 'system-prompt' } },
  messages: [
    { id: 'user-1', role: 'user', content: [
      { type: 'text', text: 'Read a.txt' },
      { type: 'image', attachment: { attachmentId: 'sha256:abc', name: 'shot.png', mediaType: 'image/png', width: 8, height: 6, bytes: 12 }, offloaded: true },
    ], source: { kind: 'user' } },
    { id: 'user-2', role: 'user', content: [{ type: 'text', text: 'A notice' }], source: { kind: 'cron', form: 'notice', summary: 'Nightly run' } },
    { id: 'assistant-1', role: 'assistant', content: [
      { type: 'reasoning', text: 'thinking about a.txt' },
      { type: 'tool-call', id: 'call-1', name: 'read_file', arguments: '{"path":"a.txt"}' },
    ], source: { kind: 'model', provider: 'mock', model: 'one' } },
    { id: 'tool-1', role: 'tool', toolCallId: 'call-1', isError: true, content: [{ type: 'text', text: 'no such file' }], source: { kind: 'tool', callId: 'call-1' } },
    { id: 'dev-1', role: 'developer', content: [{ type: 'tool-addition', toolName: 'write_file' }], source: { kind: 'user' } },
  ],
  omitted: { header: false, system: false, messages: 2 },
}

test('normalizePrompt types every block and counts the prompt', () => {
  const normalized = normalizePrompt(prompt)
  assert.equal(normalized.system.id, 'sys-1')
  assert.equal(normalized.messages.length, 5)
  assert.deepEqual(normalized.counts.byRole, { user: 2, assistant: 1, tool: 1, developer: 1 })
  assert.equal(normalized.counts.toolCalls, 1)
  assert.equal(normalized.counts.toolResults, 1)
  assert.equal(normalized.counts.blocks.text, 3)
  assert.equal(normalized.counts.blocks.reasoning, 1)
  assert.equal(normalized.counts.blocks.image, 1)
  assert.equal(normalized.counts.blocks['tool-change'], 1)
  assert.equal(normalized.omitted.messages, 2)
  assert.equal(normalized.messages[0].blocks[1].kind, 'image')
  assert.deepEqual(normalized.messages[0].blocks[1].meta, { attachmentId: 'sha256:abc', name: 'shot.png', mediaType: 'image/png', bytes: 12, width: 8, height: 6, offloaded: true })
  assert.equal(normalized.messages[2].sourceLabel, 'mock/one')
  assert.equal(normalized.messages[1].sourceLabel, 'cron · notice')
  assert.equal(normalized.messages[3].isError, true)
  assert.equal(normalized.messages[2].blocks[1].text, '{\n  "path": "a.txt"\n}')
  assert.equal(normalized.messages[4].blocks[0].title, '+ write_file')
  assert.ok(normalized.counts.bytes > 0)
})

test('normalizePrompt keeps a system prompt the messages already carry out of the header slot', () => {
  const normalized = normalizePrompt({ messages: [prompt.system, ...prompt.messages], system: prompt.system })
  assert.equal(normalized.system, null)
  assert.equal(normalized.counts.byRole.system, 1)
  const byRole = normalizePrompt({ messages: [{ role: 'system', content: [] }, ...prompt.messages], system: prompt.system })
  assert.equal(byRole.system, null, 'a system message the list already carries is not shown twice')
  const empty = normalizePrompt(null)
  assert.deepEqual(empty.messages, [])
  assert.equal(empty.header, null)
  assert.equal(empty.system, null)
  assert.deepEqual(empty.omitted, { header: false, system: false, messages: 0 })
})

test('headerSummary reads the request configuration and its tools', () => {
  const header = headerSummary(prompt.header)
  assert.equal(header.provider, 'mock')
  assert.equal(header.model, 'one')
  assert.equal(header.reasoningEffort, 'high')
  assert.equal(header.temperature, 0.2)
  assert.equal(header.maxTokens, 4096)
  assert.deepEqual(header.stop, ['END'])
  assert.deepEqual(header.tools.map(tool => [tool.name, tool.deferLoading]), [['read_file', false], ['write_file', true]])
  assert.equal(headerSummary(undefined), null)
  assert.deepEqual(headerSummary({ config: null }).tools, [])
})

test('pairToolCalls links a tool result to the message that asked for it', () => {
  const pairs = pairToolCalls(normalizePrompt(prompt).messages)
  assert.deepEqual(pairs.get('call-1'), { callIndex: 2, resultIndex: 3 })
  assert.equal(pairs.size, 1)
})

test('messageMatches searches role, source and every block', () => {
  const messages = normalizePrompt(prompt).messages
  assert.equal(messageMatches(messages[0], 'READ A.TXT'), true)
  assert.equal(messageMatches(messages[0], 'shot.png'), true)
  assert.equal(messageMatches(messages[2], 'thinking about'), true)
  assert.equal(messageMatches(messages[2], 'mock/one'), true)
  assert.equal(messageMatches(messages[3], 'no such file'), true)
  assert.equal(messageMatches(messages[3], 'tool'), true)
  assert.equal(messageMatches(messages[0], 'nothing here'), false)
  assert.equal(messageMatches(messages[0], ''), true)
})

test('normalizeBlock keeps an unknown block as JSON and measures bytes', () => {
  const block = normalizeBlock({ type: 'plugin:thing', value: 1 })
  assert.equal(block.kind, 'other')
  assert.equal(block.title, 'plugin:thing')
  assert.match(block.json, /"value": 1/)
  assert.equal(normalizeBlock(null).kind, 'other')
  assert.equal(normalizeBlock({ type: 'tool-call', id: 'c', name: 'n', arguments: 'not json' }).text, 'not json')
  assert.equal(byteLength({ a: 'é' }), new TextEncoder().encode(JSON.stringify({ a: 'é' }, null, 2)).length)
})
