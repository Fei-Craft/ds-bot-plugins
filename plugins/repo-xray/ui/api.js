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

// The first analysis of a repository walks its whole history, so the wait can be long.
export function createApi({ fetchImpl, timeoutMs = 300_000 } = {}) {
  const request = fetchImpl ?? ((...args) => globalThis.fetch(...args))

  async function call(endpoint, payload) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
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
      if (error?.name === 'AbortError') throw failure(`The request timed out after ${Math.round(timeoutMs / 1000)}s`, 'timeout')
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    call,
    repos: sessionId => call(ENDPOINTS.repos, { sessionId }),
    report: (sessionId, tag) => call(ENDPOINTS.report, { sessionId, tag }),
    map: (sessionId, tag, view = {}) => call(ENDPOINTS.map, { sessionId, tag, ...view }),
    file: (sessionId, tag, path) => call(ENDPOINTS.file, { sessionId, tag, path }),
    person: (sessionId, tag, name) => call(ENDPOINTS.person, { sessionId, tag, name }),
    search: (sessionId, tag, q, limit) => call(ENDPOINTS.search, { sessionId, tag, q, ...(limit === undefined ? {} : { limit }) }),
    tech: (sessionId, tag) => call(ENDPOINTS.tech, { sessionId, tag }),
  }
}
