// Pure helpers for the model panel. No DOM and no host calls: every function takes an
// answer the host already gave and returns plain data, so `node --test` can exercise it.

export const HOUR_MS = 3_600_000

const idOf = item => (typeof item === 'string' ? item.trim() : typeof item?.id === 'string' ? item.id.trim() : '')

const idsOf = list => {
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const id = idOf(item)
    if (id !== '' && !out.includes(id)) out.push(id)
  }
  return out
}

const number = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

// The hour bucket the host's usage rows carry: `YYYY-MM-DD HH` in the requested zone.
// Zero-padded, so string order is time order.
export function hourKeyOf(time, timeZone) {
  const options = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }
  let format
  try { format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone }) } catch { format = new Intl.DateTimeFormat('en-CA', options) }
  const part = Object.fromEntries(format.formatToParts(new Date(time)).map(({ type, value }) => [type, value]))
  return `${part.year}-${part.month}-${part.day} ${part.hour}`
}

// The family of a model id: what stands before its first slash, as the upstream app
// groups them. An id without one belongs to `other`.
export function familyOf(id) {
  const clean = String(id ?? '').replace(/^~/, '')
  const slash = clean.indexOf('/')
  return slash > 0 ? clean.slice(0, slash) : 'other'
}

export function formatContext(value) {
  if (!Number.isInteger(value) || value <= 0) return ''
  return value >= 1_000_000 ? `${value / 1_000_000}M` : `${Math.round(value / 1000)}k`
}

export function formatTokens(value) {
  const n = number(value)
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(Math.round(n))
}

// Key order must not matter when two model lists are compared.
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

const pickMeta = (model) => {
  const out = {}
  if (typeof model?.name === 'string' && model.name.trim() !== '') out.name = model.name.trim()
  if (Number.isInteger(model?.contextWindow) && model.contextWindow > 0) out.contextWindow = model.contextWindow
  if (Number.isInteger(model?.maxTokens) && model.maxTokens > 0) out.maxTokens = model.maxTokens
  if (Array.isArray(model?.input)) out.input = model.input.filter(kind => typeof kind === 'string')
  return out
}

const byFamilyThenId = (a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)

// One provider route as the panel shows it. `provider` is the host's providers row,
// `detail` its provider-detail answer. A model is enabled when the route serves it:
// its stored list when it has one, else everything the route's catalog lists.
export function normalizeRoute(provider, detail) {
  const id = typeof provider?.id === 'string' ? provider.id : ''
  const name = (typeof provider?.name === 'string' && provider.name !== '' ? provider.name : null)
    ?? (typeof detail?.name === 'string' && detail.name !== '' ? detail.name : id)
  const models = detail?.models ?? {}
  const rawUser = Array.isArray(models.user) ? models.user : null
  const stored = new Map()
  for (const item of rawUser ?? []) {
    const modelId = idOf(item)
    // The host's own editor takes objects only, so a bare id is carried as `{ id }`.
    if (modelId !== '' && !stored.has(modelId)) stored.set(modelId, typeof item === 'string' ? { id: modelId } : { ...item, id: modelId })
  }
  // The host reads a list that holds no model on a catalog route as "serve the whole
  // catalog again", so such a route is not locked to a list here either. A hand-declared
  // route keeps what it stores.
  const explicit = rawUser !== null && (detail?.declared === true || stored.size > 0) ? rawUser : null
  const meta = new Map()
  for (const list of [models.inherited, models.installed, models.served]) {
    for (const item of Array.isArray(list) ? list : []) {
      const modelId = idOf(item)
      if (modelId !== '') meta.set(modelId, { ...(meta.get(modelId) ?? {}), ...pickMeta(item) })
    }
  }
  const served = idsOf(models.served)
  const installed = idsOf(models.installed)
  const inherited = idsOf(models.inherited)
  const enabledIds = new Set(explicit ? [...stored.keys()] : (served.length > 0 ? served : installed.length > 0 ? installed : inherited))
  const allIds = new Set([...enabledIds, ...meta.keys(), ...stored.keys()])
  const rows = [...allIds].map((modelId) => {
    const info = meta.get(modelId) ?? {}
    const entry = stored.get(modelId) ?? { id: modelId, ...info }
    const contextWindow = Number.isInteger(entry.contextWindow) && entry.contextWindow > 0 ? entry.contextWindow : info.contextWindow
    const input = Array.isArray(entry.input) ? entry.input : info.input
    return {
      id: modelId,
      name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : (info.name ?? modelId),
      family: familyOf(modelId),
      enabled: enabledIds.has(modelId),
      contextWindow: Number.isInteger(contextWindow) && contextWindow > 0 ? contextWindow : null,
      acceptsImages: Array.isArray(input) ? input.includes('image') : null,
      entry,
    }
  }).sort(byFamilyThenId)

  const fields = Array.isArray(detail?.fields) ? detail.fields : []
  // What the host can still list once a model leaves the route's list: the adapter's
  // own registry and what the route inherits.
  const catalog = [...new Set([...installed, ...inherited])]
  let reason = ''
  if (detail?.isNew === true) reason = 'not-set-up'
  else if (detail?.writable !== true || !fields.includes('models')) reason = 'read-only'
  // Saving a model list beside per-model overrides would drop the overrides, so a
  // route that keeps them stays read-only here and is edited in Settings.
  else if (models.overrides !== null && models.overrides !== undefined) reason = 'overrides'
  // A hand-declared route keeps only the models it lists: one removed here would be
  // gone from the host, with no way back from this panel.
  else if (detail?.declared === true) reason = 'declared'
  else if (catalog.length === 0) reason = 'no-catalog'

  return {
    id,
    name,
    key: provider?.key ?? null,
    error: typeof provider?.error === 'string' ? provider.error : '',
    editable: reason === '',
    reason,
    revision: detail?.revision,
    maxModels: Number.isInteger(models.maxModels) ? models.maxModels : null,
    explicit: explicit ? [...stored.values()] : null,
    catalog,
    rows,
  }
}

// A route whose detail could not be read still shows, without models.
export function failedRoute(provider, message) {
  const id = typeof provider?.id === 'string' ? provider.id : ''
  return {
    id,
    name: typeof provider?.name === 'string' && provider.name !== '' ? provider.name : id,
    key: provider?.key ?? null,
    error: typeof message === 'string' ? message : (message?.message ?? 'The route could not be read'),
    editable: false,
    reason: 'detail-failed',
    revision: undefined,
    maxModels: null,
    explicit: null,
    catalog: [],
    rows: [],
  }
}

export function filterRows(rows, { query = '', chip = 'all' } = {}) {
  const q = String(query ?? '').trim().toLowerCase()
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    if (chip === 'on' && !row.enabled) return false
    if (chip === 'off' && row.enabled) return false
    if (q === '') return true
    return row.id.toLowerCase().includes(q) || String(row.name ?? '').toLowerCase().includes(q)
  })
}

export function groupByFamily(rows) {
  const groups = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const family = row.family ?? familyOf(row.id)
    if (!groups.has(family)) groups.set(family, [])
    groups.get(family).push(row)
  }
  return [...groups.keys()].sort((a, b) => a.localeCompare(b)).map(family => ({ family, rows: groups.get(family) }))
}

// The model list a set of toggles asks for. `changes` maps a model id to the state the
// user picked. An empty list is never sent: on a catalog route the host reads it as
// "serve the whole catalog again", which is the opposite of disabling everything.
export function planModels(route, changes) {
  if (!route?.editable) return { ok: false, reason: route?.reason ?? 'read-only' }
  const picked = changes instanceof Map ? changes : new Map(Object.entries(changes ?? {}))
  const catalog = Array.isArray(route.catalog) ? route.catalog : []
  const kept = new Map()
  for (const row of route.rows ?? []) {
    const enabled = picked.has(row.id) ? picked.get(row.id) === true : row.enabled
    if (enabled) {
      kept.set(row.id, row.entry)
      continue
    }
    // A model the host would no longer list is not turned off from here.
    if (!catalog.includes(row.id)) return { ok: false, reason: 'lost', id: row.id }
  }
  // The route's own order first, so a toggle leaves the stored list as the user
  // arranged it; models newly switched on follow in the order the panel shows.
  const models = []
  for (const id of (route.explicit ?? []).map(model => model.id)) {
    const entry = kept.get(id)
    if (entry !== undefined) {
      models.push(entry)
      kept.delete(id)
    }
  }
  for (const row of route.rows ?? []) {
    const entry = kept.get(row.id)
    if (entry !== undefined) {
      models.push(entry)
      kept.delete(row.id)
    }
  }
  if (models.length === 0) return { ok: false, reason: 'empty' }
  if (Number.isInteger(route.maxModels) && models.length > route.maxModels) return { ok: false, reason: 'too-many', max: route.maxModels }
  if (new Set(models.map(model => model.id)).size !== models.length) return { ok: false, reason: 'duplicate' }
  return { ok: true, models }
}

export const sameModels = (a, b) => stableStringify(a ?? null) === stableStringify(b ?? null)

// Tokens and calls per model over the last `hours` hours, from the host's usage rows
// `[hour, owner, model, kind, input, cacheRead, cacheWrite, output, calls]`.
export function summarizeUsage(usage, { hours = 24, timeZone, now = Date.now() } = {}) {
  const models = Array.isArray(usage?.models) ? usage.models : []
  const since = hourKeyOf(now - (Math.max(1, hours) - 1) * HOUR_MS, timeZone)
  const byModel = new Map()
  for (const row of Array.isArray(usage?.rows) ? usage.rows : []) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0] < since) continue
    const model = models[row[2]]
    if (model === undefined) continue
    const bucket = byModel.get(row[2]) ?? {
      key: model.key,
      provider: model.provider,
      model: model.model,
      name: typeof model.name === 'string' && model.name !== '' ? model.name : model.model,
      providerName: typeof model.providerName === 'string' && model.providerName !== '' ? model.providerName : model.provider,
      input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0, total: 0,
    }
    bucket.input += number(row[4])
    bucket.cacheRead += number(row[5])
    bucket.cacheWrite += number(row[6])
    bucket.output += number(row[7])
    bucket.calls += number(row[8])
    bucket.total = bucket.input + bucket.cacheRead + bucket.cacheWrite + bucket.output
    byModel.set(row[2], bucket)
  }
  const list = [...byModel.values()].sort((a, b) => b.total - a.total || b.calls - a.calls || a.key.localeCompare(b.key))
  const totals = list.reduce((sum, model) => ({
    input: sum.input + model.input,
    cacheRead: sum.cacheRead + model.cacheRead,
    cacheWrite: sum.cacheWrite + model.cacheWrite,
    output: sum.output + model.output,
    calls: sum.calls + model.calls,
    total: sum.total + model.total,
  }), { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0, total: 0 })
  return { since, scanning: usage?.scanning === true, models: list, totals }
}

// Which Bots run on which model ref, by name.
export function botsByRef(state) {
  const map = new Map()
  for (const bot of Array.isArray(state?.bots) ? state.bots : []) {
    const name = typeof bot?.name === 'string' ? bot.name : ''
    for (const ref of [bot?.model, bot?.appliedModel]) {
      if (typeof ref !== 'string' || ref === '') continue
      const names = map.get(ref) ?? []
      if (name !== '' && !names.includes(name)) names.push(name)
      map.set(ref, names)
    }
  }
  return map
}
