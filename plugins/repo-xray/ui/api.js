// The host's own request route. Document-relative, like the host's client, so a window
// mounted under a base path keeps working. Nothing here reaches outside the origin.

export const ROUTE = 'api/bot'

export const ENDPOINTS = Object.freeze({
  repos: 'repo-analysis-repos',
  report: 'repo-analysis-report',
  map: 'repo-analysis-map',
  file: 'repo-analysis-file',
  person: 'repo-analysis-person',
  search: 'repo-analysis-search',
  tech: 'repo-analysis-tech',
})

const failure = (message, code) => Object.assign(new Error(message), { code })

// A caller that cancels gets its own code, so a cancellation is never reported as a timeout.
export const CANCELLED = 'aborted'

// The first analysis of a repository walks its whole history, so the wait can be long.
export function createApi({ fetchImpl, timeoutMs = 300_000 } = {}) {
  const request = fetchImpl ?? ((...args) => globalThis.fetch(...args))

  // `signal` is the caller's: cancelling it stops the request and its git processes on the host.
  async function call(endpoint, payload, signal) {
    if (signal?.aborted) throw failure('The request was cancelled', CANCELLED)
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
    const onCancel = () => controller.abort()
    signal?.addEventListener('abort', onCancel, { once: true })
    try {
      const response = await request(ROUTE, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint, payload }),
        signal: controller.signal,
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw failure(`HTTP ${response.status}`, `HTTP_${response.status}`)
      if (body === null || typeof body !== 'object' || typeof body.ok !== 'boolean') {
        throw failure('The host sent an answer this panel cannot read', 'bad-response')
      }
      if (!body.ok) throw failure(body.error?.message ?? 'The host refused the request', body.error?.code ?? 'bot/error')
      return body.value
    } catch (error) {
      if (error?.name !== 'AbortError') throw error
      if (timedOut) throw failure(`The request timed out after ${Math.round(timeoutMs / 1000)}s`, 'timeout')
      throw failure('The request was cancelled', CANCELLED)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onCancel)
    }
  }

  return {
    call,
    repos: (sessionId, signal) => call(ENDPOINTS.repos, { sessionId }, signal),
    report: (sessionId, tag, signal) => call(ENDPOINTS.report, { sessionId, tag }, signal),
    map: (sessionId, tag, view = {}, signal) => call(ENDPOINTS.map, { sessionId, tag, ...view }, signal),
    file: (sessionId, tag, path, signal) => call(ENDPOINTS.file, { sessionId, tag, path }, signal),
    person: (sessionId, tag, name, signal) => call(ENDPOINTS.person, { sessionId, tag, name }, signal),
    search: (sessionId, tag, q, limit, signal) => call(ENDPOINTS.search, { sessionId, tag, q, ...(limit === undefined ? {} : { limit }) }, signal),
    tech: (sessionId, tag, signal) => call(ENDPOINTS.tech, { sessionId, tag }, signal),
  }
}
