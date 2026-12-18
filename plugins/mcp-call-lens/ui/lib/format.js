// How the panel writes a number. English, like the rest of the plugin's text.

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

export function formatCount(value) {
  return Number.isFinite(value) ? integer.format(value) : '0'
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${oneDecimal.format(bytes / 1024)} KB`
  return `${oneDecimal.format(bytes / (1024 * 1024))} MB`
}

export function formatMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${oneDecimal.format(ms / 1000)} s`
}

/** A share of calls, as a percentage that never rounds a real failure rate down to 0%. */
export function formatRate(rate) {
  if (!Number.isFinite(rate) || rate <= 0) return '0%'
  const percent = rate * 100
  if (percent < 1) return '<1%'
  if (percent < 10) return `${oneDecimal.format(percent)}%`
  return `${Math.round(percent)}%`
}

export function formatClock(ms) {
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = value => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export const STATUS_LABELS = Object.freeze({
  ok: 'ok',
  'tool-error': 'failed',
  failed: 'error',
})
