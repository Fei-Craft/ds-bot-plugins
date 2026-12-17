// Saved readings live in the renderer's localStorage. A UI plugin cannot run a backend,
// and nothing here needs one: the reading is computed in the page and kept as JSON.

const KEY = 'ds-bot-plugin-divination:readings'
const MAX_ENTRIES = 30
const MAX_NOTE = 2000

function storage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function readEntries(store) {
  if (!store) return []
  try {
    const parsed = JSON.parse(store.getItem(KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry) => entry
      && typeof entry.id === 'string'
      && entry.reading
      && typeof entry.reading === 'object')
  } catch {
    return []
  }
}

/** @returns {{ id: string, note: string, reading: any }[]} newest first */
export function listReadings() {
  return readEntries(storage())
}

export function findReading(id) {
  return readEntries(storage()).find((entry) => entry.id === id) ?? null
}

/**
 * @param {any} reading
 * @param {string} note
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function saveReading(reading, note) {
  const store = storage()
  if (!store) return { ok: false, error: '这个环境不让页面存数据，卦历用不了。' }
  const entries = readEntries(store)
  if (entries.some((entry) => entry.id === reading.id)) return { ok: false, error: '这一卦已经在卦历里了。' }
  const next = [{
    id: reading.id,
    note: typeof note === 'string' ? note.trim().slice(0, MAX_NOTE) : '',
    reading,
  }, ...entries].slice(0, MAX_ENTRIES)
  try {
    store.setItem(KEY, JSON.stringify(next))
  } catch {
    return { ok: false, error: '存不进去：浏览器存储已满或被禁用。' }
  }
  return { ok: true }
}

export function removeReading(id) {
  const store = storage()
  if (!store) return false
  const entries = readEntries(store)
  const next = entries.filter((entry) => entry.id !== id)
  if (next.length === entries.length) return false
  try {
    store.setItem(KEY, JSON.stringify(next))
  } catch {
    return false
  }
  return true
}

export { MAX_ENTRIES, MAX_NOTE }
