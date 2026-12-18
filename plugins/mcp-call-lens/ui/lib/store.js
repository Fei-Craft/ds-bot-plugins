// The panel's copy of the host's call log.
//
// The host keeps a bounded in-memory buffer and answers newest first. A poll asks only
// for what started since the newest entry the panel already holds, so a quiet panel
// transfers a few entries rather than the whole buffer; a full read happens on the first
// load, after the host restarts, and whenever a page came back truncated.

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

  /** Fold one host answer in and return the new snapshot. Throws on an answer it cannot read. */
  function merge(answer) {
    if (!isRecord(answer) || !Array.isArray(answer.entries)) {
      throw new TypeError('The host sent an answer this panel cannot read')
    }
    const recorded = num(answer.recorded)
    const dropped = num(answer.dropped)
    const capacity = num(answer.capacity)
    const restarted = meta !== null && (recorded < meta.recorded || dropped < meta.dropped || capacity !== meta.capacity)
    if (needFull || meta === null || restarted) entries = new Map()
    for (const raw of answer.entries) {
      const entry = normalizeEntry(raw)
      if (entry !== null) entries.set(entry.id, entry)
    }
    // The host holds the newest `capacity` entries: anything older than that is gone.
    const floor = recorded - capacity
    for (const id of [...entries.keys()]) if (id <= floor) entries.delete(id)
    needFull = num(answer.matched) > answer.entries.length
    meta = {
      capacity,
      recorded,
      dropped,
      oldestAt: Number.isFinite(answer.oldestAt) ? answer.oldestAt : null,
      newestAt: Number.isFinite(answer.newestAt) ? answer.newestAt : null,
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

  return { request, merge, fail, get snapshot() { return last } }
}
