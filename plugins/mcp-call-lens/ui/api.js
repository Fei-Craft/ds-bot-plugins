// The host's own request route. Document-relative, like the host's client, so a window
// mounted under a base path keeps working. Nothing here reaches outside the origin.

export const ROUTE = 'api/bot'
export const ENDPOINT = 'mcp-calls'

const failure = (message, code) => Object.assign(new Error(message), { code })

export function createApi({ fetchImpl, timeoutMs = 20_000 } = {}) {
  const request = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  return async function call(endpoint, payload) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await request(ROUTE, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint, payload: payload ?? null }),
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
}
