// Pure formatting helpers for the panel. No DOM and no host calls.

export const isNum = value => typeof value === 'number' && Number.isFinite(value)

export const clamp01 = value => (isNum(value) ? Math.min(1, Math.max(0, value)) : 0)

export function count(value) {
  return isNum(value) ? Math.round(value).toLocaleString('en-US') : '0'
}

export function percent(share, digits = 0) {
  return isNum(share) ? `${(share * 100).toFixed(digits)}%` : '–'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function monthParts(key) {
  return /^(\d{4})-(\d{2})$/.exec(String(key ?? ''))
}

export function monthLabel(key) {
  const match = monthParts(key)
  return match === null ? String(key ?? '') : `${MONTHS[Number(match[2]) - 1] ?? ''} ${match[1]}`
}

export function monthShort(key) {
  const match = monthParts(key)
  return match === null ? String(key ?? '') : `${MONTHS[Number(match[2]) - 1] ?? ''} ’${match[1].slice(2)}`
}

// The host gives calendar dates as `YYYY-MM-DD` strings and instants as epoch seconds.
export function dateLabel(value) {
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : ''
  if (isNum(value) && value > 0) return new Date(value * 1000).toISOString().slice(0, 10)
  return ''
}

export const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`

export const baseName = path => String(path ?? '').slice(String(path ?? '').lastIndexOf('/') + 1)

export function dirName(path) {
  const text = String(path ?? '')
  const at = text.lastIndexOf('/')
  return at < 0 ? '' : text.slice(0, at)
}

export const shortSha = sha => String(sha ?? '').slice(0, 7)

export const textOf = error => String(error?.message ?? error ?? 'Something went wrong')
