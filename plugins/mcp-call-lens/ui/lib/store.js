// The panel's copy of the host's call log.
//
// The host keeps a bounded in-memory buffer and numbers its entries in the order the calls
// finish. A poll asks only for what it has not seen, so a quiet panel transfers a few
// entries rather than the whole buffer; a full read happens on the first load, after the
// host restarts, and whenever a page came back with a hole or cut short.

import { normalizeEntry } from './stats.js'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

export function createLogStore({ fullLimit = 2000, pageLimit = 500 } = {}) {
  let entries = new Map()
  let meta = null
  let needFull = true
  let last = { status: 'loading', entries: [], meta: null, error: null }

  function snapshot(status, error) {
    const sorted = [...entries.values()].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id)
    last = { status, entries: sorted, meta, error }
    return last
  }

  /** The payload for the next read. */
  function request() {
    if (needFull || meta === null || meta.newestAt === null) return { limit: fullLimit }
    return { since: meta.newestAt, limit: pageLimit }
  }

  /** Whether the next read has to be a full one. */
  function needsFull() {
    return needFull
  }

  /** Fold one host answer in and return the new snapshot. Throws on an answer it cannot read. */
  function merge(answer) {
    if (!isRecord(answer) || !Array.isArray(answer.entries)) {
      throw new TypeError('The host sent an answer this panel cannot read')
    }
    const recorded = num(answer.recorded)
    const dropped = num(answer.dropped)
    const capacity = num(answer.capacity)
    // The host holds the newest `capacity` entries: anything older than that is gone.
    const floor = recorded - capacity
    const previous = meta
    const restarted = previous !== null && (recorded < previous.recorded || dropped < previous.dropped || capacity !== previous.capacity)
    const full = needFull || previous === null || restarted
    if (full) entries = new Map()
    for (const raw of answer.entries) {
      const entry = normalizeEntry(raw)
      if (entry !== null) entries.set(entry.id, entry)
    }
    for (const id of [...entries.keys()]) if (id <= floor) entries.delete(id)

    // A call that started before the cursor and finished after the last poll is older than
    // `since`, so the page leaves its id out: a hole in the ids the host numbered since the
    // last read. A hole, or a page the host cut short, means the next read is a full one.
    let hole = false
    if (!full) {
      const from = Math.max(previous.recorded, floor)
      const fresh = new Set()
      for (const raw of answer.entries) {
        if (Number.isInteger(raw?.id) && raw.id > from && raw.id <= recorded) fresh.add(raw.id)
      }
      hole = fresh.size < Math.max(0, recorded - from)
    }
    needFull = hole || num(answer.matched) > answer.entries.length

    // The host's newest start time is that of the call that finished last, which can be
    // older than one the panel already holds. The cursor never goes back.
    let newest = Number.isFinite(answer.newestAt) ? answer.newestAt : null
    if (!restarted) {
      for (const entry of entries.values()) if (newest === null || entry.startedAt > newest) newest = entry.startedAt
    }
    meta = {
      capacity,
      recorded,
      dropped,
      oldestAt: Number.isFinite(answer.oldestAt) ? answer.oldestAt : null,
      newestAt: newest,
    }
    return snapshot('ready', null)
  }

  /** Keep what the panel has and say why the read failed. */
  function fail(error) {
    const code = typeof error?.code === 'string' ? error.code : ''
    const status = code === 'bot/not-found' ? 'unsupported' : 'error'
    const message = typeof error?.message === 'string' && error.message !== '' ? error.message : 'The host did not answer'
    return snapshot(status, message)
  }

  return { request, needsFull, merge, fail, get snapshot() { return last } }
}
