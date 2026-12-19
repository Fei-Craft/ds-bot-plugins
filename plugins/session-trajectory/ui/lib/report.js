// A step as Markdown, for pasting into a chat. The shape follows the handoff
// text of mmc-trajectory by avatasia (MIT, see ../../NOTICE.md): locator,
// figures, then the raw JSON capped at a fixed length.

import { formatBytes, formatClock, formatDuration, formatInt, prettyJson, truncateText } from './format.js'
import { usageTotal } from './journal.js'
import { byteLength } from './prompt.js'

export const REPORT_RAW_LIMIT = 8000

const TEXT = {
  en: {
    title: 'Session trajectory report',
    ask: 'Please analyse this model step: what it did, whether anything looks wrong, and what could be improved.',
    locator: 'Locator',
    session: 'Session',
    step: 'Step',
    window: 'Events',
    figures: 'Figures',
    started: 'Started',
    duration: 'Duration',
    modelTime: 'Model time',
    firstToken: 'First token',
    thinking: 'Thinking',
    tokens: 'Tokens',
    toolCalls: 'Tool calls',
    attempts: 'Failed attempts',
    finish: 'Turn ended',
    model: 'Model',
    tools: 'Tool calls',
    prompt: 'Recorded prompt',
    messages: 'messages',
    raw: 'Raw prompt JSON',
    truncated: 'truncated to {limit} characters',
    failed: 'failed',
    pending: 'no result recorded',
  },
  zh: {
    title: '会话轨迹报告',
    ask: '请分析这一步模型调用：它在做什么、有没有问题、是否需要改进。',
    locator: '定位',
    session: '会话',
    step: '步骤',
    window: '事件',
    figures: '指标',
    started: '开始时间',
    duration: '耗时',
    modelTime: '模型耗时',
    firstToken: '首字延迟',
    thinking: '思考',
    tokens: 'Token',
    toolCalls: '工具调用',
    attempts: '失败尝试',
    finish: '轮次结束',
    model: '模型',
    tools: '工具调用',
    prompt: '录制的提示词',
    messages: '条消息',
    raw: '提示词原文 JSON',
    truncated: '已截断到 {limit} 字符',
    failed: '失败',
    pending: '尚无结果',
  },
}

const DASH = '\u2014'

/**
 * @param {{ sessionId: string, range: object, metrics?: object | null, tools?: object[], prompt?: object | null, lang?: string }} input
 * @returns {string} Markdown
 */
export function buildStepReport({ sessionId, range, metrics = null, tools = [], prompt = null, lang = 'en' }) {
  const t = TEXT[lang === 'zh' ? 'zh' : 'en']
  const lines = [t.ask, '', `# ${t.title}`, '', `## ${t.locator}`, '']
  lines.push(`- ${t.session}: ${sessionId}`)
  lines.push(`- ${t.step}: turn ${range.turn} · step ${range.step}`)
  lines.push(`- ${t.window}: seq ${range.startSeq}–${range.endSeq === null ? DASH : range.endSeq - 1}`)

  if (metrics !== null) {
    lines.push('', `## ${t.figures}`, '')
    lines.push(`- ${t.started}: ${formatClock(metrics.startedAt)}`)
    lines.push(`- ${t.duration}: ${formatDuration(metrics.durationMs, lang)}`)
    lines.push(`- ${t.modelTime}: ${formatDuration(metrics.modelMs, lang)}`)
    lines.push(`- ${t.firstToken}: ${formatDuration(metrics.firstTokenMs, lang)}`)
    lines.push(`- ${t.thinking}: ${formatDuration(metrics.reasoningMs, lang)}`)
    const usage = metrics.usage
    const total = usageTotal(usage)
    if (total !== null) {
      const parts = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens', 'reasoningTokens']
        .map(field => `${field} ${Number.isFinite(usage?.[field]) ? formatInt(usage[field]) : DASH}`)
      lines.push(`- ${t.tokens}: ${formatInt(total)} (${parts.join(' / ')})`)
    } else {
      lines.push(`- ${t.tokens}: ${DASH}`)
    }
    const failed = metrics.failedTools > 0 ? ` (${metrics.failedTools} ${t.failed})` : ''
    lines.push(`- ${t.toolCalls}: ${metrics.toolCalls}${failed}`)
    lines.push(`- ${t.attempts}: ${metrics.attempts}`)
    lines.push(`- ${t.finish}: ${metrics.finishReason ?? DASH}`)
    const model = metrics.provider ? `${metrics.provider}/${metrics.model ?? DASH}` : metrics.model ?? DASH
    lines.push(`- ${t.model}: ${model}`)
  }

  if (tools.length > 0) {
    lines.push('', `## ${t.tools}`, '')
    for (const tool of tools) {
      const state = !tool.hasResult ? t.pending : tool.isError ? t.failed : ''
      const time = tool.durationMs === null ? '' : ` · ${formatDuration(tool.durationMs, lang)}`
      const tail = state === '' ? '' : ` · ${state}`
      lines.push(`- \`${tool.name || tool.callId}\`${time}${tail} — ${truncateText(tool.arguments, 120)}`)
    }
  }

  if (prompt !== null) {
    const messages = Array.isArray(prompt.messages) ? prompt.messages.length : 0
    lines.push('', `## ${t.prompt}`, '', `- ${messages} ${t.messages} · ${formatBytes(byteLength(prompt))}`)
    const raw = prettyJson(prompt, REPORT_RAW_LIMIT)
    const cap = raw.truncated ? ` (${t.truncated.replace('{limit}', String(REPORT_RAW_LIMIT))})` : ''
    lines.push('', `## ${t.raw}${cap}`, '', '```json', raw.text, '```')
  }
  return lines.join('\n')
}
