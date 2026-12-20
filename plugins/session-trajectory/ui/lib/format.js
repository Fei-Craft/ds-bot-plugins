// Value formatting shared by the panel.
//
// formatInt, trimZeros, formatDuration, formatBytes, truncateText, safeText and
// stringify are adapted from mmc-trajectory by avatasia (MIT, see
// ../../NOTICE.md): the same thresholds and trimming, with the language passed
// in instead of read from a module global.

export const DASH = '\u2014'

export const isCount = value => typeof value === 'number' && Number.isFinite(value)

const text = (value) => (typeof value === 'string' ? value : '')

/** Thousands separators without relying on ICU/locale data. */
export function formatInt(value) {
  if (!isCount(value)) return DASH
  const negative = value < 0
  const digits = String(Math.abs(Math.trunc(value)))
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (negative ? '-' : '') + grouped
}

export function trimZeros(value) {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value
}

/** Milliseconds as a readable string; a missing value is an em dash. */
export function formatDuration(ms, lang = 'en') {
  if (!isCount(ms)) return DASH
  const abs = Math.abs(ms)
  if (abs < 1000) return `${formatInt(ms)} ms`
  if (abs < 60000) return `${trimZeros((ms / 1000).toFixed(2))} s`
  const totalSeconds = Math.round(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) return lang === 'zh' ? `${minutes} 分 ${seconds} 秒` : `${minutes} min ${seconds} s`
  const hours = Math.floor(minutes / 60)
  return lang === 'zh' ? `${hours} 小时 ${minutes % 60} 分` : `${hours} h ${minutes % 60} min`
}

export function formatBytes(bytes) {
  if (!isCount(bytes)) return DASH
  if (bytes < 1024) return `${formatInt(bytes)} B`
  if (bytes < 1048576) return `${trimZeros((bytes / 1024).toFixed(1))} KB`
  return `${trimZeros((bytes / 1048576).toFixed(1))} MB`
}

/** Compact token count: 950, 1.2k, 34.5k, 1.2M. */
export function formatTokens(value) {
  if (!isCount(value)) return DASH
  const abs = Math.abs(value)
  if (abs < 1000) return formatInt(value)
  if (abs < 1_000_000) return `${trimZeros((value / 1000).toFixed(abs < 100_000 ? 1 : 0))}k`
  return `${trimZeros((value / 1_000_000).toFixed(1))}M`
}

const pad2 = value => (value < 10 ? `0${value}` : String(value))

/** Absolute local wall-clock time. */
export function formatClock(ts) {
  if (!isCount(ts) || ts <= 0) return DASH
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return DASH
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} `
    + `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

/** Human distance from now, used in the session picker. */
export function formatAgo(ts, now, lang = 'en') {
  if (!isCount(ts) || ts <= 0) return DASH
  const delta = (isCount(now) ? now : Date.now()) - ts
  const zh = lang === 'zh'
  if (delta < 60000) return zh ? '刚刚' : 'just now'
  if (delta < 3600000) return zh ? `${Math.floor(delta / 60000)} 分钟前` : `${Math.floor(delta / 60000)} min ago`
  if (delta < 86400000) return zh ? `${Math.floor(delta / 3600000)} 小时前` : `${Math.floor(delta / 3600000)} h ago`
  if (delta < 172800000) return zh ? '昨天' : 'yesterday'
  if (delta < 604800000) return zh ? `${Math.floor(delta / 86400000)} 天前` : `${Math.floor(delta / 86400000)} days ago`
  return formatClock(ts).slice(0, 10)
}

export function truncateText(value, limit) {
  const flat = text(value).replace(/\s+/g, ' ').trim()
  if (flat.length <= limit) return flat
  return `${flat.slice(0, Math.max(0, limit - 1))}\u2026`
}

export function safeText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return stringify(value)
}

export function stringify(value) {
  if (value === undefined) return ''
  try {
    const json = JSON.stringify(value, null, 2)
    return typeof json === 'string' ? json : String(value)
  } catch {
    return String(value)
  }
}

/** Pretty JSON capped at `limit` characters. */
export function prettyJson(value, limit = 20_000) {
  const full = stringify(value)
  if (full.length <= limit) return { text: full, truncated: false }
  return { text: full.slice(0, limit), truncated: true }
}

/** A JSON string as the model wrote it, indented when it parses. */
export function prettyJsonText(value) {
  if (typeof value !== 'string') return stringify(value)
  try {
    return stringify(JSON.parse(value))
  } catch {
    return value
  }
}

/**
 * Split `value` into plain and matching parts for a case-insensitive needle.
 * At most `max` matches are marked, so a needle that matches everywhere
 * cannot build an unbounded node list.
 */
export function highlightParts(value, needle, max = 40) {
  const source = text(value)
  const query = text(needle).trim()
  if (query === '' || source === '') return [{ text: source, hit: false }]
  const lower = source.toLowerCase()
  const target = query.toLowerCase()
  const parts = []
  let at = 0
  let hits = 0
  let found = lower.indexOf(target)
  while (found !== -1 && hits < max) {
    if (found > at) parts.push({ text: source.slice(at, found), hit: false })
    parts.push({ text: source.slice(found, found + target.length), hit: true })
    at = found + target.length
    hits += 1
    found = lower.indexOf(target, at)
  }
  if (at < source.length) parts.push({ text: source.slice(at), hit: false })
  return parts
}
