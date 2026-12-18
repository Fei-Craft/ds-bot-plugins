import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createLogStore } from '../ui/lib/store.js'

const raw = (id, over = {}) => ({
  id, server: 'playwright', tool: 'browser_navigate', startedAt: id * 1000, durationMs: 10, status: 'ok', argKeys: [], ...over,
})
const answer = (entries, over = {}) => {
  const started = entries.filter(Boolean).map(entry => entry.startedAt)
  return {
    capacity: 5,
    recorded: entries.length === 0 ? 0 : Math.max(...entries.filter(Boolean).map(entry => entry.id)),
    dropped: 0,
    matched: entries.length,
    oldestAt: started.length === 0 ? null : Math.min(...started),
    newestAt: started.length === 0 ? null : Math.max(...started),
    entries,
    ...over,
  }
}

test('the first read asks for everything, the next one only for what is new', () => {
  const store = createLogStore()
  assert.deepEqual(store.request(), { limit: 2000 })
  store.merge(answer([raw(1), raw(2)]))
  assert.deepEqual(store.request(), { since: 2000, limit: 500 })
  store.merge(answer([raw(3)]))
  assert.deepEqual(store.request(), { since: 3000, limit: 500 })
})

test('entries come back newest first, and a re-read of one entry changes nothing', () => {
  const store = createLogStore()
  const snapshot = store.merge(answer([raw(1), raw(3), raw(2)]))
  assert.deepEqual(snapshot.entries.map(entry => entry.id), [3, 2, 1])
  assert.equal(snapshot.status, 'ready')
  assert.deepEqual(store.merge(answer([raw(3)], { recorded: 3 })).entries.map(entry => entry.id), [3, 2, 1])
})

test('entries the host has dropped leave the panel too', () => {
  const store = createLogStore()
  store.merge(answer([raw(1), raw(2), raw(3)]))
  // The host holds the newest five of six: ids 2 to 6. The page carries only id 6.
  const snapshot = store.merge(answer([raw(6)], { recorded: 6, dropped: 3 }))
  assert.deepEqual(snapshot.entries.map(entry => entry.id), [6, 3, 2])
  assert.equal(snapshot.meta.dropped, 3)

  const small = createLogStore()
  small.merge(answer([raw(1), raw(2), raw(3)], { capacity: 3 }))
  assert.deepEqual(small.merge(answer([raw(4)], { capacity: 3, recorded: 4, dropped: 1 })).entries.map(entry => entry.id), [4, 3, 2])
})

test('a call that started earlier and finished later leaves a hole, and a hole asks for a full read', () => {
  const store = createLogStore()
  store.merge(answer([raw(1, { startedAt: 1002 })], { newestAt: 1002 }))
  // The host now holds id 2, which started at 1000 and finished after the last poll, and
  // id 3, which started at 9100. The page carries only id 3: id 2 is older than the cursor.
  const page = store.merge(answer([raw(3, { startedAt: 9100 })], { recorded: 3, matched: 1, oldestAt: 1000, newestAt: 9100 }))
  assert.deepEqual(page.entries.map(entry => entry.id), [3, 1])
  assert.equal(store.needsFull(), true)
  assert.deepEqual(store.request(), { limit: 2000 })

  const full = store.merge(answer([raw(1, { startedAt: 1002 }), raw(2, { startedAt: 1000 }), raw(3, { startedAt: 9100 })], { recorded: 3, matched: 3, oldestAt: 1000, newestAt: 9100 }))
  assert.equal(store.needsFull(), false)
  assert.deepEqual(full.entries.map(entry => entry.id), [3, 1, 2])
  assert.deepEqual(store.request(), { since: 9100, limit: 500 })
})

test('a page whose newest start is older than one the panel holds does not move the cursor back', () => {
  const store = createLogStore()
  store.merge(answer([raw(1, { startedAt: 5000 })], { newestAt: 5000 }))
  const snapshot = store.merge(answer([raw(2, { startedAt: 4000 }), raw(1, { startedAt: 5000 })], { recorded: 2, matched: 2, newestAt: 4000 }))
  assert.equal(snapshot.meta.newestAt, 5000)
  assert.deepEqual(store.request(), { since: 5000, limit: 500 })
})

test('a truncated page asks for a full read next time', () => {
  const store = createLogStore()
  store.merge(answer([raw(1)]))
  store.merge(answer([raw(2)], { recorded: 2, matched: 9 }))
  assert.deepEqual(store.request(), { limit: 2000 })
})

test('a restarted host replaces what the panel holds', () => {
  const store = createLogStore()
  store.merge(answer([raw(7), raw(8)]))
  const snapshot = store.merge(answer([raw(1)], { recorded: 1 }))
  assert.deepEqual(snapshot.entries.map(entry => entry.id), [1])
  const other = createLogStore()
  other.merge(answer([raw(1)], { dropped: 4 }))
  assert.deepEqual(other.merge(answer([raw(1)], { dropped: 0, capacity: 9 })).entries.map(entry => entry.id), [1])
})

test('an unreadable answer throws, and a failure keeps what the panel has', () => {
  const store = createLogStore()
  store.merge(answer([raw(1)]))
  for (const bad of [null, 'x', {}, { entries: 'no' }]) assert.throws(() => store.merge(bad), TypeError)
  const failed = store.fail(Object.assign(new Error('Unknown endpoint mcp-calls'), { code: 'bot/not-found' }))
  assert.equal(failed.status, 'unsupported')
  assert.deepEqual(failed.entries.map(entry => entry.id), [1])
  assert.equal(store.fail(new Error('boom')).status, 'error')
  assert.equal(store.fail(new Error('boom')).error, 'boom')
  assert.equal(store.fail({}).error, 'The host did not answer')
  assert.equal(store.snapshot.status, 'error')
})

test('an entry the panel cannot read is skipped, not fatal', () => {
  const store = createLogStore()
  const snapshot = store.merge(answer([raw(1), { id: 2, server: 's' }, null, raw(3)]))
  assert.deepEqual(snapshot.entries.map(entry => entry.id), [3, 1])
})
