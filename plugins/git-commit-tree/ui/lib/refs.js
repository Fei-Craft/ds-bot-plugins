const HEAD_ARROW = 'HEAD -> '
const TAG_PREFIX = 'tag: '

function entries(text) {
  return String(text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

// A short `%D` decoration cannot tell `origin/main` from a local `feature/x`, so a
// name with a slash counts as a remote. The host sends the parsed shape; this is the
// fallback for a raw decoration string.
function pushRef(refs, name) {
  if (name.includes('/')) refs.remotes.push(name)
  else refs.branches.push(name)
}

export function parseDecoration(text) {
  const refs = { head: null, branches: [], remotes: [], tags: [] }
  for (const entry of entries(text)) {
    if (entry.startsWith(HEAD_ARROW)) {
      // HEAD only ever points at a local branch, slash or not.
      const name = entry.slice(HEAD_ARROW.length)
      refs.head = name
      refs.branches.push(name)
    } else if (entry === 'HEAD') {
      refs.head = 'HEAD'
    } else if (entry.startsWith(TAG_PREFIX)) {
      refs.tags.push(entry.slice(TAG_PREFIX.length))
    } else {
      pushRef(refs, entry)
    }
  }
  return refs
}

export function shortHash(sha) {
  return String(sha ?? '').slice(0, 7)
}

function part(parts, type) {
  return parts.find((candidate) => candidate.type === type)?.value ?? ''
}

export function formatDate(iso, timeZone) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date)
  return `${part(parts, 'year')}-${part(parts, 'month')}-${part(parts, 'day')} ${part(parts, 'hour')}:${part(parts, 'minute')}`
}

export function clampText(value, limit) {
  const text = typeof value === 'string' ? value : ''
  if (!Number.isFinite(limit) || text.length <= limit) return text
  if (limit <= 0) return ''
  return text.slice(0, limit - 1) + '…'
}

export function laneColorIndex(laneIndex) {
  const lane = Number.isFinite(laneIndex) ? Math.trunc(laneIndex) : 0
  return ((lane % 4) + 4) % 4
}
