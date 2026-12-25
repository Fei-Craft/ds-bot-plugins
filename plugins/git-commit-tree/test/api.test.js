import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi, ROUTE } from '../ui/api.js'

const jsonResponse = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
})

test('createApi posts the endpoint and payload and returns the value', async () => {
  const calls = []
  const call = createApi({
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return jsonResponse({ ok: true, value: { commits: [] } })
    },
  })
  const value = await call('git-log', { sessionId: 's1', limit: 50 })
  assert.deepEqual(value, { commits: [] })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, ROUTE)
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.credentials, 'same-origin')
  assert.deepEqual(JSON.parse(calls[0].init.body), { endpoint: 'git-log', payload: { sessionId: 's1', limit: 50 } })
})

test('createApi sends a null payload when there is none', async () => {
  let body = null
  const call = createApi({
    fetchImpl: async (_url, init) => {
      body = init.body
      return jsonResponse({ ok: true, value: null })
    },
  })
  assert.equal(await call('git-repo'), null)
  assert.deepEqual(JSON.parse(body), { endpoint: 'git-repo', payload: null })
})

test('createApi throws the host error from an ok:false envelope', async () => {
  const call = createApi({
    fetchImpl: async () => jsonResponse({ ok: false, error: { message: 'not a repo', code: 'git/not-a-repo' } }),
  })
  await assert.rejects(call('git-repo', { sessionId: 's1' }), (error) => {
    assert.equal(error.message, 'not a repo')
    assert.equal(error.code, 'git/not-a-repo')
    return true
  })
})

test('createApi rejects an answer it cannot read', async () => {
  const call = createApi({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    }),
  })
  await assert.rejects(call('git-log', null), (error) => {
    assert.equal(error.code, 'bad-response')
    return true
  })
})

test('createApi gives up after the injected timeout', async () => {
  const call = createApi({
    timeoutMs: 5,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        })
      }),
  })
  await assert.rejects(call('git-log', {}), (error) => {
    assert.equal(error.code, 'timeout')
    return true
  })
})
