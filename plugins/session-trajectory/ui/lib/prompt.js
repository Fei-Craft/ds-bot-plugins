// Pure readers over the recorded prompt the host's `session-trace` route
// returns for one model step: { header, system, messages, omitted }.
//
// `messages` are DSH message objects in model surface order: { id, role,
// content, source }. A content block is one of text, reasoning, tool-call,
// image, file, tool-addition or tool-removal; a tool-role message carries one
// tool result.

import { prettyJsonText, safeText, stringify } from './format.js'

const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null

/** UTF-8 length of a value's JSON, for the size figures the panel shows. */
export function byteLength(value) {
  const json = stringify(value)
  return encoder === null ? json.length : encoder.encode(json).length
}

const str = value => (typeof value === 'string' ? value : '')

function attachmentMeta(attachment) {
  if (!attachment || typeof attachment !== 'object') return {}
  const meta = {}
  for (const key of ['attachmentId', 'name', 'mediaType', 'bytes', 'width', 'height']) {
    if (typeof attachment[key] === 'string' || typeof attachment[key] === 'number') meta[key] = attachment[key]
  }
  return meta
}

export function normalizeBlock(block) {
  if (!block || typeof block !== 'object') return { kind: 'other', title: 'block', text: '', json: stringify(block) }
  switch (block.type) {
    case 'text':
      return { kind: 'text', text: str(block.text) }
    case 'reasoning':
      return { kind: 'reasoning', text: str(block.text) }
    case 'tool-call':
      return {
        kind: 'tool-call',
        id: str(block.id),
        name: str(block.name),
        text: typeof block.arguments === 'string' ? prettyJsonText(block.arguments) : safeText(block.arguments),
      }
    case 'image':
    case 'file': {
      const meta = attachmentMeta(block.attachment)
      return {
        kind: block.type,
        title: str(meta.name) || (block.type === 'image' ? 'image' : 'file'),
        text: '',
        meta: { ...meta, ...(block.offloaded === true ? { offloaded: true } : {}) },
        json: stringify(block),
      }
    }
    case 'tool-addition':
      return { kind: 'tool-change', title: `+ ${str(block.toolName)}`, text: '' }
    case 'tool-removal':
      return { kind: 'tool-change', title: `- ${str(block.toolName)}`, text: '' }
    default:
      return { kind: 'other', title: str(block.type) || 'block', text: '', json: stringify(block) }
  }
}

function sourceLabel(message) {
  const source = message?.source
  if (!source || typeof source !== 'object') return ''
  if (message.role === 'assistant') return [str(source.provider), str(source.model)].filter(part => part !== '').join('/')
  if (message.role === 'tool') return str(source.callId)
  const kind = str(source.kind)
  const form = str(source.form)
  if (kind !== '' && form !== '') return `${kind} · ${form}`
  return kind || form
}

function normalizeMessage(message, index) {
  const role = str(message?.role) || 'unknown'
  const content = Array.isArray(message?.content) ? message.content : []
  return {
    id: str(message?.id) || `message-${index}`,
    index,
    role,
    sourceLabel: sourceLabel(message),
    toolCallId: str(message?.toolCallId),
    isError: message?.isError === true,
    blocks: content.map(normalizeBlock),
    bytes: byteLength(message),
    raw: message,
  }
}

const BLOCK_KINDS = ['text', 'reasoning', 'tool-call', 'image', 'file', 'tool-change', 'other']

/** The request header's own fields, with the tools it declared. */
export function headerSummary(header) {
  if (!header || typeof header !== 'object') return null
  const config = header.config && typeof header.config === 'object' ? header.config : {}
  const tools = Array.isArray(header.tools) ? header.tools : []
  return {
    provider: str(config.provider),
    model: str(config.model),
    reasoningEffort: str(config.reasoningEffort),
    temperature: typeof config.temperature === 'number' ? config.temperature : null,
    maxTokens: typeof config.maxTokens === 'number' ? config.maxTokens : null,
    stop: Array.isArray(config.stop) ? config.stop.map(str) : [],
    adapterDefaults: header.adapterDefaults && typeof header.adapterDefaults === 'object' ? header.adapterDefaults : null,
    tools: tools.map(tool => ({
      name: str(tool?.name),
      description: str(tool?.description),
      deferLoading: tool?.deferLoading === true,
    })),
    raw: header,
  }
}

/**
 * The recorded prompt as the panel reads it: messages with typed blocks, the
 * system prompt when the host kept it apart, the request header, and counts.
 */
export function normalizePrompt(prompt) {
  const list = Array.isArray(prompt?.messages) ? prompt.messages : []
  const messages = list.map((message, index) => normalizeMessage(message, index))
  const system = prompt?.system && typeof prompt.system === 'object'
    && !messages.some(message => message.id === str(prompt.system.id) || message.role === 'system')
    ? normalizeMessage(prompt.system, -1)
    : null
  const byRole = {}
  const blocks = Object.fromEntries(BLOCK_KINDS.map(kind => [kind, 0]))
  let bytes = 0
  let toolCalls = 0
  let toolResults = 0
  for (const message of messages) {
    byRole[message.role] = (byRole[message.role] ?? 0) + 1
    bytes += message.bytes
    if (message.role === 'tool') toolResults += 1
    for (const block of message.blocks) {
      blocks[block.kind] = (blocks[block.kind] ?? 0) + 1
      if (block.kind === 'tool-call') toolCalls += 1
    }
  }
  const omitted = prompt?.omitted && typeof prompt.omitted === 'object' ? prompt.omitted : {}
  return {
    header: headerSummary(prompt?.header),
    system,
    messages,
    omitted: {
      header: omitted.header === true,
      system: omitted.system === true,
      messages: Number.isSafeInteger(omitted.messages) ? omitted.messages : 0,
    },
    counts: { messages: messages.length, byRole, blocks, toolCalls, toolResults, bytes },
  }
}

/** Which recorded message asked for a tool call and which one answered it. */
export function pairToolCalls(messages) {
  const pairs = new Map()
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message.role === 'tool' && message.toolCallId !== '') {
      const pair = pairs.get(message.toolCallId) ?? { callIndex: null, resultIndex: null }
      pair.resultIndex = message.index
      pairs.set(message.toolCallId, pair)
    }
    for (const block of message.blocks) {
      if (block.kind !== 'tool-call' || block.id === '') continue
      const pair = pairs.get(block.id) ?? { callIndex: null, resultIndex: null }
      pair.callIndex = message.index
      pairs.set(block.id, pair)
    }
  }
  return pairs
}

/** Whether a message's role, source or any block contains the needle. */
export function messageMatches(message, needle) {
  const query = typeof needle === 'string' ? needle.trim().toLowerCase() : ''
  if (query === '') return true
  if (message.role.toLowerCase().includes(query)) return true
  if (message.sourceLabel.toLowerCase().includes(query)) return true
  for (const block of message.blocks) {
    if (str(block.title).toLowerCase().includes(query)) return true
    if (str(block.text).toLowerCase().includes(query)) return true
    if (str(block.json).toLowerCase().includes(query)) return true
  }
  return false
}
