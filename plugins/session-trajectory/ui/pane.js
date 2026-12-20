// The panel itself: a sidebar view over one DS Bot Classic session's model
// steps. It uses only the hooks the host hands a UI plugin (ctx.get('react')).
//
// Where each part of the view comes from:
//
// | Part                       | Host endpoint             |
// | -------------------------- | ------------------------- |
// | Session picker             | engine-classic-sessions   |
// | Step index, recorded prompt| session-trace             |
// | Timing, tokens, tool calls | session-page (the journal)|

import { writeClipboard } from './lib/clipboard.js'
import {
  DASH, formatAgo, formatBytes, formatClock, formatDuration, formatInt, formatTokens,
  highlightParts, prettyJson, stringify, truncateText,
} from './lib/format.js'
import { createT, LANGS, readLang, writeLang } from './lib/i18n.js'
import {
  eventMatches, normalizeRecords, stepKey, stepMetrics, stepRanges, summarizeEvent, toolCallsOf, usageTotal,
} from './lib/journal.js'
import { messageMatches, normalizeBlock, normalizePrompt, pairToolCalls } from './lib/prompt.js'
import { buildStepReport } from './lib/report.js'

export const PAGE_SIZE = 200
export const MAX_PAGES = 8
export const RECENT_STEPS = 12
export const EVENTS_CACHE = 6
export const PROMPT_CACHE = 8

const PREVIEW_CHARS = 600
const JSON_LIMIT = 20_000
const STALE_MS = 20_000
const ROLES = ['system', 'developer', 'user', 'assistant', 'tool']
const TABS = [['prompt', 'tabPrompt'], ['tools', 'tabTools'], ['events', 'tabEvents']]

const describeError = error => ({
  code: typeof error?.code === 'string' ? error.code : '',
  message: String(error?.message ?? error ?? 'Something went wrong'),
})

function errorText(failure, t) {
  if (failure === null) return ''
  if (failure.code === 'bot/not-found') return t('errNotFound')
  if (failure.code === 'bot/limit') return t('errLimit')
  if (failure.code === 'timeout') return t('errTimeout')
  return failure.message
}

function jsonOf(entry, event) {
  if (entry.json === null) {
    const pretty = prettyJson(event, JSON_LIMIT)
    entry.json = pretty.text
    entry.truncated = pretty.truncated
  }
  return entry.json
}

function searchTextOf(entry, event) {
  if (entry.text === null) {
    try {
      entry.text = JSON.stringify(event.data ?? null).toLowerCase()
    } catch {
      entry.text = ''
    }
  }
  return entry.text
}

// A recorded prompt can be a quarter of a megabyte, so only a few are kept.
function rememberPrompt(cache, key, entry) {
  cache.set(key, entry)
  if (cache.size > PROMPT_CACHE) cache.delete(cache.keys().next().value)
}

function toolsLabel(count, t) {
  return t(count === 1 ? 'chipToolOne' : 'chipTools', { count })
}

function labelled(t, prefix, value) {
  const label = t(prefix + value)
  return label.startsWith(prefix) ? String(value) : label
}

function toolMatches(tool, needle) {
  const query = needle.trim().toLowerCase()
  if (query === '') return true
  if (tool.name.toLowerCase().includes(query)) return true
  if (tool.arguments.toLowerCase().includes(query)) return true
  if (tool.error !== null && (tool.error.name + tool.error.code + tool.error.reason).toLowerCase().includes(query)) return true
  const content = Array.isArray(tool.result?.content) ? tool.result.content : []
  for (const block of content) {
    if (typeof block?.text === 'string' && block.text.toLowerCase().includes(query)) return true
  }
  return false
}

function sessionLabel(session, lang, at, t) {
  const title = typeof session.title === 'string' && session.title !== '' ? session.title : session.id
  const parts = [title]
  if (session.updatedAt > 0) parts.push(formatAgo(session.updatedAt, at, lang))
  if (session.running === true) parts.push(t('running'))
  if (session.blank === true) parts.push(t('blank'))
  return parts.join(' · ')
}

/**
 * Read one step's journal events. The host pages a journal backwards by
 * message: `beforeSeq` is an exclusive upper bound and `throughSeq` pins the
 * snapshot the first page reported, so the pages stay contiguous.
 */
export async function fetchStepEvents(call, sessionId, range, signal) {
  let events = []
  let beforeSeq = range.endSeq === null ? undefined : range.endSeq
  let throughSeq
  let complete = false
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const payload = { sessionId, maxMessages: PAGE_SIZE }
    if (beforeSeq !== undefined) payload.beforeSeq = beforeSeq
    if (throughSeq !== undefined) payload.throughSeq = throughSeq
    const value = await call('session-page', payload, signal)
    if (page === 0 && Number.isSafeInteger(value?.cursor)) throughSeq = value.cursor
    const batch = normalizeRecords(value?.records)
    if (batch.length === 0) {
      complete = value?.hasMore !== true
      break
    }
    events = batch.concat(events)
    const oldest = batch[0].seq
    if (oldest <= range.startSeq || value?.hasMore !== true) {
      complete = true
      break
    }
    if (beforeSeq !== undefined && oldest >= beforeSeq) break
    beforeSeq = oldest
  }
  const scoped = events.filter(event => event.seq >= range.startSeq
    && (range.endSeq === null || event.seq < range.endSeq))
  return { events: scoped, complete }
}

export function createPane(React, { call, now = () => Date.now(), storage } = {}) {
  const { createElement: h, Fragment, useState, useEffect, useMemo, useCallback, useRef } = React

  const highlighted = (value, needle) => highlightParts(value, needle).map((part, index) => (part.hit
    ? h('mark', { key: index, className: 'st-hit' }, part.text)
    : h(Fragment, { key: index }, part.text)))

  // Long text is cut to a preview until the reader asks for all of it. Under a
  // search the preview is the stretch around the first match, so the match is on
  // screen without laying out a whole message that may be a hundred kilobytes.
  function Text({ value, needle, limit = PREVIEW_CHARS, t }) {
    const [open, setOpen] = useState(false)
    const text = typeof value === 'string' ? value : ''
    if (open || text.length <= limit) return h('span', { className: 'st-text' }, highlighted(text, needle))
    let start = 0
    if (needle !== '') {
      const at = text.toLowerCase().indexOf(needle.toLowerCase())
      if (at > limit / 2) start = Math.max(0, at - Math.floor(limit / 3))
    }
    const end = Math.min(text.length, start + limit)
    return h(Fragment, null,
      h('span', { className: 'st-text' },
        start > 0 ? '\u2026' : null,
        highlighted(text.slice(start, end), needle),
        end < text.length ? '\u2026' : null),
      start > 0 || end < text.length
        ? h('button', { type: 'button', className: 'st-link', onClick: () => setOpen(true) },
          t('showAll', { count: formatInt(text.length) }))
        : null)
  }

  function Json({ value, t }) {
    const pretty = prettyJson(value, JSON_LIMIT)
    return h(Fragment, null,
      h('pre', { className: 'st-pre' }, pretty.text),
      pretty.truncated ? h('p', { className: 'st-note' }, t('truncated', { limit: JSON_LIMIT })) : null)
  }

  // One raw event. Its JSON is formatted the first time it is opened and kept, so a
  // step with large events does not re-serialize them on every render.
  function EventCard({ event, cache, needle, t }) {
    const [expanded, setExpanded] = useState(false)
    const open = needle !== '' || expanded
    const entry = cache.get(event.seq)
    return h('details', {
      className: 'st-card st-event',
      open,
      onToggle: toggle => {
        if (needle === '') setExpanded(toggle.currentTarget.open)
      },
    },
    h('summary', { className: 'st-card-summary' },
      h('span', { className: 'st-event-seq' }, '#' + event.seq),
      h('span', { className: 'st-event-type' }, event.type),
      h('span', { className: 'st-size' }, formatClock(event.time)),
      h('span', { className: 'st-event-text' }, summarizeEvent(event))),
    open ? h('pre', { className: 'st-pre' }, jsonOf(entry, event)) : null,
    open && entry.truncated ? h('p', { className: 'st-note' }, t('truncated', { limit: JSON_LIMIT })) : null)
  }

  return function TrajectoryPane(props) {
    const visible = props?.visible !== false
    const hostSessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
    const [lang, setLang] = useState(() => readLang(storage))
    const t = useMemo(() => createT(lang), [lang])
    const [sessionId, setSessionId] = useState(hostSessionId)
    const [sessions, setSessions] = useState(null)
    const [phase, setPhase] = useState('idle')
    const [failure, setFailure] = useState(null)
    const [steps, setSteps] = useState([])
    const [nextBeforeSeq, setNextBeforeSeq] = useState(null)
    const [paged, setPaged] = useState(false)
    const [paging, setPaging] = useState(false)
    const [pageFailure, setPageFailure] = useState(null)
    const [selectedKey, setSelectedKey] = useState(null)
    const [prompts, setPrompts] = useState(() => new Map())
    const [promptState, setPromptState] = useState('idle')
    const [promptFailure, setPromptFailure] = useState(null)
    const [metrics, setMetrics] = useState(() => new Map())
    const [events, setEvents] = useState(null)
    const [eventsState, setEventsState] = useState('idle')
    const [eventsFailure, setEventsFailure] = useState(null)
    const [tab, setTab] = useState('prompt')
    const [query, setQuery] = useState('')
    const [role, setRole] = useState('all')
    const [note, setNote] = useState('')
    const [nonce, setNonce] = useState(0)
    const loadedAt = useRef(0)
    const promptCache = useRef(new Map())
    const eventsCache = useRef(new Map())
    const metricsCache = useRef(new Map())
    const noteTimer = useRef(null)
    const uid = useRef('st-' + Math.random().toString(36).slice(2, 8))
    const sessionRef = useRef(sessionId)
    sessionRef.current = sessionId
    const loadedSession = useRef('')
    const loadedNonce = useRef(-1)
    const listKey = useRef('')
    const listAt = useRef(0)
    const pageAbort = useRef(null)
    // The session read in flight, if any. The effects that read a step run in the same
    // commit as the read that empties the caches, so they would otherwise ask for the
    // step the reader is leaving.
    const readController = useRef(null)
    // True once a read has emptied the panel and until one finishes. A read that was
    // aborted leaves an empty panel, which the fresh-session guard must not mistake
    // for a loaded one.
    const stateReset = useRef(false)

    const selectedRange = useMemo(
      () => steps.find(step => step.key === selectedKey) ?? null,
      [steps, selectedKey],
    )
    const prompt = selectedKey === null ? null : prompts.get(selectedKey)?.prompt ?? null
    const normalized = useMemo(() => (prompt === null ? null : normalizePrompt(prompt)), [prompt])
    const selectedMetrics = selectedKey === null ? null : metrics.get(selectedKey) ?? null
    const needle = query.trim()
    const tools = useMemo(
      () => (events === null || selectedRange === null ? [] : toolCallsOf(events, selectedRange)),
      [events, selectedRange],
    )
    const pairs = useMemo(() => (normalized === null ? new Map() : pairToolCalls(normalized.messages)), [normalized])
    const messages = useMemo(() => {
      if (normalized === null) return []
      const all = normalized.system === null ? normalized.messages : [normalized.system, ...normalized.messages]
      return all.filter(message => (role === 'all' || message.role === role) && messageMatches(message, needle))
    }, [normalized, role, needle])
    const shownTools = useMemo(() => tools.filter(tool => toolMatches(tool, needle)), [tools, needle])
    const eventCache = useMemo(() => {
      const cache = new Map()
      for (const event of events ?? []) cache.set(event.seq, { json: null, truncated: false, text: null })
      return cache
    }, [events])
    const shownEvents = useMemo(() => {
      const list = events ?? []
      if (needle === '') return list
      return list.filter(event => eventMatches(event, needle, searchTextOf(eventCache.get(event.seq), event)))
    }, [events, needle, eventCache])

    useEffect(() => () => {
      if (noteTimer.current !== null) clearTimeout(noteTimer.current)
      pageAbort.current?.abort()
    }, [])

    // The host's own session changes when the reader switches chats.
    useEffect(() => { setSessionId(hostSessionId) }, [hostSessionId])

    // Reset role filter when moving to another session or step.
    useEffect(() => { setRole('all') }, [sessionId, selectedKey])

    // The Classic sessions this host owns, for the picker.
    useEffect(() => {
      if (!visible) return undefined
      const key = sessionId + ':' + nonce
      if (listKey.current === key && now() - listAt.current <= STALE_MS) return undefined
      const controller = new AbortController()
      call('engine-classic-sessions', {}, controller.signal).then((value) => {
        if (controller.signal.aborted) return
        setSessions(Array.isArray(value?.sessions) ? value.sessions : [])
        listKey.current = key
        listAt.current = now()
      }, () => {
        if (controller.signal.aborted) return
        setSessions(null)
        listKey.current = key
        listAt.current = now()
      })
      return () => controller.abort()
    }, [visible, sessionId, nonce, call, now])

    // The newest page of model steps, with the latest step's recorded prompt.
    useEffect(() => {
      if (sessionId === '') {
        pageAbort.current?.abort()
        pageAbort.current = null
        readController.current = null
        stateReset.current = true
        loadedSession.current = ''
        loadedNonce.current = -1
        loadedAt.current = 0
        promptCache.current = new Map()
        eventsCache.current = new Map()
        metricsCache.current = new Map()
        setPaging(false)
        setPageFailure(null)
        setPhase('idle')
        setFailure(null)
        setSteps([])
        setNextBeforeSeq(null)
        setPaged(false)
        setSelectedKey(null)
        setPrompts(new Map())
        setMetrics(new Map())
        setEvents(null)
        setEventsState('idle')
        setEventsFailure(null)
        setPromptState('idle')
        setPromptFailure(null)
        return undefined
      }
      if (!visible) return undefined
      // Becoming visible again re-reads only a stale session; Refresh always does.
      if (!stateReset.current && loadedSession.current === sessionId && loadedNonce.current === nonce
        && now() - loadedAt.current <= STALE_MS) return undefined
      pageAbort.current?.abort()
      pageAbort.current = null
      setPaging(false)
      const controller = new AbortController()
      readController.current = controller
      stateReset.current = true
      setPageFailure(null)
      promptCache.current = new Map()
      eventsCache.current = new Map()
      metricsCache.current = new Map()
      setPhase('loading')
      setFailure(null)
      setSteps([])
      setNextBeforeSeq(null)
      setPaged(false)
      setSelectedKey(null)
      setPrompts(new Map())
      setMetrics(new Map())
      setEvents(null)
      setEventsState('idle')
      setPromptState('idle')
      ;(async () => {
        try {
          const value = await call('session-trace', { sessionId }, controller.signal)
          if (readController.current === controller) {
            readController.current = null
            stateReset.current = false
          }
          if (controller.signal.aborted) return
          const selected = value?.selected ?? null
          const next = new Map()
          if (selected !== null) next.set(stepKey(selected), { selected, prompt: value?.prompt ?? null })
          promptCache.current = next
          setSteps(stepRanges(value?.steps))
          setNextBeforeSeq(Number.isSafeInteger(value?.nextBeforeSeq) ? value.nextBeforeSeq : null)
          setPrompts(next)
          setSelectedKey(selected === null ? null : stepKey(selected))
          setPhase('ready')
          loadedAt.current = now()
          loadedSession.current = sessionId
          loadedNonce.current = nonce
        } catch (error) {
          if (readController.current === controller) {
            readController.current = null
            stateReset.current = false
          }
          if (controller.signal.aborted) return
          setFailure(describeError(error))
          setPhase(error?.code === 'bot/refused' ? 'refused' : 'error')
          loadedAt.current = now()
          loadedSession.current = sessionId
          loadedNonce.current = nonce
        }
      })()
      return () => {
        controller.abort()
        if (readController.current === controller) readController.current = null
      }
    }, [visible, sessionId, nonce, call, now])

    // A step the reader picked whose prompt is not in hand yet.
    useEffect(() => {
      if (!visible || sessionId === '' || readController.current !== null || phase !== 'ready' || selectedKey === null) return undefined
      const cached = promptCache.current.get(selectedKey)
      if (cached !== undefined) {
        setPromptState(cached.prompt === null ? 'empty' : 'ready')
        setPromptFailure(null)
        return undefined
      }
      const step = steps.find(entry => entry.key === selectedKey)
      if (step === undefined) return undefined
      const controller = new AbortController()
      setPromptState('loading')
      setPromptFailure(null)
      call('session-trace', { sessionId, turn: step.turn, step: step.step }, controller.signal).then((value) => {
        if (controller.signal.aborted) return
        const entry = { selected: value?.selected ?? step, prompt: value?.prompt ?? null }
        rememberPrompt(promptCache.current, selectedKey, entry)
        setPrompts(new Map(promptCache.current))
        setPromptState(entry.prompt === null ? 'empty' : 'ready')
      }, (error) => {
        if (controller.signal.aborted) return
        setPromptFailure(describeError(error))
        setPromptState('error')
      })
      return () => controller.abort()
    }, [visible, phase, sessionId, selectedKey, steps, call])

    // The selected step's journal events, and the figures read from them.
    useEffect(() => {
      if (!visible || sessionId === '' || readController.current !== null || phase !== 'ready' || selectedRange === null) return undefined
      const key = selectedRange.key
      const cached = eventsCache.current.get(key)
      if (cached !== undefined) {
        setEvents(cached.events)
        setEventsState('ready')
        setEventsFailure(null)
        return undefined
      }
      const controller = new AbortController()
      setEventsState('loading')
      setEvents(null)
      setEventsFailure(null)
      fetchStepEvents(call, sessionId, selectedRange, controller.signal).then((result) => {
        if (controller.signal.aborted) return
        eventsCache.current.set(key, result)
        if (eventsCache.current.size > EVENTS_CACHE) {
          eventsCache.current.delete(eventsCache.current.keys().next().value)
        }
        metricsCache.current.set(key, stepMetrics(result.events, selectedRange, { complete: result.complete }))
        setEvents(result.events)
        setEventsState('ready')
        setMetrics(new Map(metricsCache.current))
      }, (error) => {
        if (controller.signal.aborted) return
        setEventsFailure(describeError(error))
        setEventsState('error')
      })
      return () => controller.abort()
    }, [visible, phase, sessionId, selectedRange, call])

    // Figures for the newest steps, so the list shows more than a label before
    // a step is opened. Older steps get theirs when they are opened.
    useEffect(() => {
      if (!visible || sessionId === '' || readController.current !== null || phase !== 'ready') return undefined
      const controller = new AbortController()
      const wanted = [...steps].reverse()
        .filter(step => step.key !== selectedKey && !metricsCache.current.has(step.key))
        .slice(0, RECENT_STEPS)
      ;(async () => {
        for (const range of wanted) {
          if (controller.signal.aborted) return
          if (metricsCache.current.has(range.key)) continue
          try {
            const result = await fetchStepEvents(call, sessionId, range, controller.signal)
            if (controller.signal.aborted) return
            metricsCache.current.set(range.key, stepMetrics(result.events, range, { complete: result.complete }))
            setMetrics(new Map(metricsCache.current))
          } catch { /* opening the step reports the failure */ }
        }
      })()
      return () => controller.abort()
    }, [visible, phase, sessionId, steps, selectedKey, call])

    const refresh = useCallback(() => setNonce(value => value + 1), [])

    const chooseLang = useCallback((next) => {
      setLang(next)
      writeLang(storage, next)
    }, [storage])

    const copy = useCallback((text) => {
      writeClipboard(text).then(() => setNote(t('copied')), () => setNote(t('copyFailed')))
      if (noteTimer.current !== null) clearTimeout(noteTimer.current)
      noteTimer.current = setTimeout(() => setNote(''), 2000)
    }, [t])

    const loadOlder = useCallback(async () => {
      if (sessionId === '' || !Number.isSafeInteger(nextBeforeSeq) || paging) return
      pageAbort.current?.abort()
      const controller = new AbortController()
      pageAbort.current = controller
      setPaging(true)
      setPageFailure(null)
      try {
        const value = await call('session-trace', { sessionId, beforeSeq: nextBeforeSeq }, controller.signal)
        if (controller.signal.aborted || sessionRef.current !== sessionId) return
        const selected = value?.selected ?? null
        const ranges = stepRanges(value?.steps)
        // The newest step of an older window ends where the window was cut, not at the
        // journal's end; without this its events would run into the steps that follow.
        if (ranges.length > 0) ranges[ranges.length - 1].endSeq = nextBeforeSeq
        setSteps(ranges)
        setNextBeforeSeq(Number.isSafeInteger(value?.nextBeforeSeq) ? value.nextBeforeSeq : null)
        setPaged(true)
        if (selected === null) {
          setSelectedKey(null)
        } else {
          const key = stepKey(selected)
          rememberPrompt(promptCache.current, key, { selected, prompt: value?.prompt ?? null })
          setPrompts(new Map(promptCache.current))
          setSelectedKey(key)
        }
      } catch (error) {
        if (!controller.signal.aborted && sessionRef.current === sessionId) setPageFailure(describeError(error))
      } finally {
        if (pageAbort.current === controller) {
          pageAbort.current = null
          setPaging(false)
        }
      }
    }, [call, sessionId, nextBeforeSeq, paging])

    const renderBlock = (block, index, t) => {
      switch (block.kind) {
        case 'text':
          return h('p', { key: index, className: 'st-block st-block-text' }, h(Text, { value: block.text, needle, t }))
        case 'reasoning':
          return h('div', { key: index, className: 'st-block st-block-reasoning' },
            h('div', { className: 'st-block-title' }, t('reasoning')),
            h(Text, { value: block.text, needle, t }))
        case 'tool-call':
          return h('div', { key: index, className: 'st-block st-block-tool' },
            h('div', { className: 'st-block-title' },
              t('toolCall') + ' · ' + block.name + (block.id === '' ? '' : ' · ' + block.id)),
            h('pre', { className: 'st-pre' }, h(Text, { value: block.text, needle, t })))
        case 'image':
        case 'file': {
          const meta = block.meta ?? {}
          const parts = [t(block.kind)]
          if (typeof meta.mediaType === 'string') parts.push(meta.mediaType)
          if (meta.width && meta.height) parts.push(meta.width + '×' + meta.height)
          if (Number.isFinite(meta.bytes)) parts.push(formatBytes(meta.bytes))
          if (meta.offloaded === true) parts.push(t('offloaded'))
          return h('details', { key: index, className: 'st-block' },
            h('summary', { className: 'st-block-title' }, block.title + ' · ' + parts.join(' · ')),
            h('pre', { className: 'st-pre' }, block.json))
        }
        case 'tool-change':
          return h('div', { key: index, className: 'st-block' },
            h('div', { className: 'st-block-title' }, block.title))
        default:
          return h('details', { key: index, className: 'st-block' },
            h('summary', { className: 'st-block-title' }, t('block') + ' · ' + block.title),
            h('pre', { className: 'st-pre' }, block.json))
      }
    }

    const renderMessage = (message, t) => {
      const pair = message.role === 'tool' && message.toolCallId !== '' ? pairs.get(message.toolCallId) : undefined
      return h('article', {
        key: message.id + ':' + message.index,
        className: 'st-card st-message',
        'data-role': message.role,
      },
      h('div', { className: 'st-card-head' },
        h('span', { className: 'st-role' }, labelled(t, 'role_', message.role)),
        message.index < 0 ? null : h('span', { className: 'st-badge' }, '#' + (message.index + 1)),
        message.sourceLabel === '' ? null : h('span', { className: 'st-source' }, message.sourceLabel),
        message.isError ? h('span', { className: 'st-badge', 'data-tone': 'error' }, t('failed')) : null,
        pair !== undefined && pair.callIndex !== null
          ? h('span', { className: 'st-badge' }, t('answers', { number: pair.callIndex + 1 }))
          : null,
        h('span', { className: 'st-size' }, formatBytes(message.bytes)),
        h('button', {
          type: 'button',
          className: 'st-btn st-btn-ghost',
          onClick: () => copy(stringify(message.raw)),
        }, t('copyJson'))),
      h('div', { className: 'st-blocks' }, message.blocks.map((block, index) => renderBlock(block, index, t))))
    }

    const renderPrompt = (t) => {
      if (promptState === 'loading') return h('p', { className: 'st-empty', role: 'status' }, t('loading'))
      if (promptState === 'error') return h('p', { className: 'st-empty', role: 'alert' }, errorText(promptFailure, t))
      if (normalized === null) return h('p', { className: 'st-empty' }, t('noPrompt'))
      const header = normalized.header
      const omitted = normalized.omitted
      const roleCounts = normalized.system === null
        ? normalized.counts.byRole
        : { ...normalized.counts.byRole, [normalized.system.role]: (normalized.counts.byRole[normalized.system.role] ?? 0) + 1 }
      const chips = ['all', ...ROLES.filter(name => (roleCounts[name] ?? 0) > 0)]
      return h(Fragment, null,
        omitted.header || omitted.system || omitted.messages > 0
          ? h('p', { className: 'st-note' }, t('omitted'))
          : null,
        header === null ? null : h('details', { className: 'st-card' },
          h('summary', { className: 'st-card-summary' },
            t('requestConfig') + ' · ' + (header.provider === '' ? header.model : header.provider + '/' + header.model)
            + (header.tools.length > 0 ? ' · ' + toolsLabel(header.tools.length, t) : '')),
          h('dl', { className: 'st-kv' },
            header.reasoningEffort === '' ? null : h('div', { key: 'effort' }, h('dt', null, 'reasoningEffort'), h('dd', null, header.reasoningEffort)),
            header.temperature === null ? null : h('div', { key: 'temperature' }, h('dt', null, 'temperature'), h('dd', null, String(header.temperature))),
            header.maxTokens === null ? null : h('div', { key: 'maxTokens' }, h('dt', null, 'maxTokens'), h('dd', null, formatInt(header.maxTokens))),
            header.stop.length === 0 ? null : h('div', { key: 'stop' }, h('dt', null, 'stop'), h('dd', null, header.stop.join(', ')))),
          header.tools.length === 0 ? h('p', { className: 'st-note' }, t('noTools'))
            : h('ul', { className: 'st-tools-list' }, header.tools.map(tool => h('li', { key: tool.name },
              h('span', { className: 'st-tool-name' }, tool.name),
              tool.deferLoading ? h('span', { className: 'st-badge' }, t('deferred')) : null,
              h('span', { className: 'st-tool-desc' }, truncateText(tool.description, 160))))),
          h(Json, { value: header.raw, t })),
        h('div', { className: 'st-chips' }, chips.map(name => h('button', {
          key: name,
          type: 'button',
          className: 'st-btn',
          'aria-pressed': role === name,
          onClick: () => setRole(name),
        }, (name === 'all' ? t('roleAll') : labelled(t, 'role_', name))
          + ' ' + (name === 'all' ? normalized.counts.messages + (normalized.system === null ? 0 : 1) : roleCounts[name])))),
        messages.length === 0
          ? h('p', { className: 'st-empty' }, t('noHits'))
          : h('div', { className: 'st-list' }, messages.map(message => renderMessage(message, t))))
    }

    const renderTools = (t) => {
      if (eventsState === 'loading') return h('p', { className: 'st-empty', role: 'status' }, t('readingJournal'))
      if (eventsState === 'error') return h('p', { className: 'st-empty', role: 'alert' }, errorText(eventsFailure, t))
      if (shownTools.length === 0) {
        return h('p', { className: 'st-empty' }, needle === '' ? t('noToolCalls') : t('noHits'))
      }
      return h('div', { className: 'st-list' }, shownTools.map(tool => {
        const tone = !tool.hasResult ? 'warn' : tool.isError ? 'error' : 'ok'
        const state = !tool.hasResult ? t('pending') : tool.isError ? t('failed') : t('done')
        const content = Array.isArray(tool.result?.content) ? tool.result.content : []
        return h('article', { key: tool.callId + ':' + tool.seq, className: 'st-card' },
          h('div', { className: 'st-card-head' },
            h('span', { className: 'st-role' }, tool.name === '' ? tool.callId : tool.name),
            h('span', { className: 'st-badge', 'data-tone': tone }, state),
            tool.durationMs === null ? null : h('span', { className: 'st-size' }, formatDuration(tool.durationMs, lang)),
            h('button', {
              type: 'button',
              className: 'st-btn st-btn-ghost',
              onClick: () => copy(stringify({
                callId: tool.callId,
                name: tool.name,
                arguments: tool.arguments,
                result: tool.result,
                error: tool.error,
              })),
            }, t('copyJson'))),
          h('div', { className: 'st-blocks' },
            h('div', { className: 'st-block' },
              h('div', { className: 'st-block-title' }, t('arguments')),
              h('pre', { className: 'st-pre' }, h(Text, { value: tool.arguments, needle, t }))),
            tool.error === null ? null : h('p', { className: 'st-block st-block-error' },
              [tool.error.name, tool.error.code, tool.error.reason].filter(part => part !== '').join(' · ')),
            h('div', { className: 'st-block' },
              h('div', { className: 'st-block-title' }, t('result')),
              !tool.hasResult
                ? h('p', { className: 'st-note' }, t('noResult'))
                : content.map((raw, index) => renderBlock(normalizeBlock(raw), index, t)))))
      }))
    }

    const renderEvents = (t) => {
      if (eventsState === 'loading') return h('p', { className: 'st-empty', role: 'status' }, t('readingJournal'))
      if (eventsState === 'error') return h('p', { className: 'st-empty', role: 'alert' }, errorText(eventsFailure, t))
      if (shownEvents.length === 0) {
        return h('p', { className: 'st-empty' }, needle === '' ? t('noEvents') : t('noHits'))
      }
      return h('div', { className: 'st-list' }, shownEvents.map(event => h(EventCard, {
        key: event.seq,
        event,
        cache: eventCache,
        needle,
        t,
      })))
    }

    const kpiRows = (t) => {
      const m = selectedMetrics
      if (m === null) return []
      const rows = []
      const push = (label, value) => { if (value !== DASH && value !== '') rows.push([label, value]) }
      push(t('kpiDuration'), formatDuration(m.durationMs, lang))
      const total = usageTotal(m.usage)
      if (total !== null) {
        const usage = m.usage
        const parts = []
        if (Number.isFinite(usage.inputTokens)) parts.push(formatInt(usage.inputTokens) + ' ' + t('tokInput'))
        if (Number.isFinite(usage.cacheReadTokens)) parts.push(formatInt(usage.cacheReadTokens) + ' ' + t('tokCacheRead'))
        if (Number.isFinite(usage.cacheWriteTokens)) parts.push(formatInt(usage.cacheWriteTokens) + ' ' + t('tokCacheWrite'))
        if (Number.isFinite(usage.outputTokens)) parts.push(formatInt(usage.outputTokens) + ' ' + t('tokOutput'))
        if (Number.isFinite(usage.reasoningTokens)) parts.push(formatInt(usage.reasoningTokens) + ' ' + t('tokReasoning'))
        rows.push([t('kpiTokens'), formatInt(total) + (parts.length === 0 ? '' : ' (' + parts.join(' · ') + ')')])
      }
      push(t('kpiModelTime'), formatDuration(m.modelMs, lang))
      push(t('kpiFirstToken'), formatDuration(m.firstTokenMs, lang))
      push(t('kpiThinking'), formatDuration(m.reasoningMs, lang))
      if (m.toolCalls > 0) {
        const extra = []
        if (m.failedTools > 0) extra.push(m.failedTools + ' ' + t('failed'))
        if (m.pendingTools > 0) extra.push(m.pendingTools + ' ' + t('pending'))
        rows.push([t('kpiTools'), String(m.toolCalls) + (extra.length === 0 ? '' : ' · ' + extra.join(' · '))])
      }
      if (m.attempts > 0) rows.push([t('kpiAttempts'), String(m.attempts)])
      if (m.finishReason !== null) rows.push([t('kpiFinish'), labelled(t, 'finish_', m.finishReason)])
      if (m.model !== null) rows.push([t('kpiModel'), m.provider === null ? m.model : m.provider + '/' + m.model])
      if (m.interrupted) rows.push([t('interrupted'), t('yes')])
      return rows
    }

    const renderSteps = (t) => h('section', { className: 'st-section' },
      h('div', { className: 'st-section-head' },
        h('h3', { className: 'st-section-title' }, t('steps')),
        h('span', { className: 'st-count' }, String(steps.length)),
        paged ? h('button', { type: 'button', className: 'st-btn st-btn-ghost', onClick: refresh }, t('newest')) : null,
        nextBeforeSeq === null ? null : h('button', {
          type: 'button',
          className: 'st-btn st-btn-ghost',
          disabled: paging,
          onClick: loadOlder,
        }, paging ? t('loadingOlder') : t('older'))),
      pageFailure === null ? null : h('p', { className: 'st-note', role: 'alert' }, errorText(pageFailure, t)),
      steps.length === 0
        ? h('p', { className: 'st-empty' }, t('noSteps'))
        : h('div', { className: 'st-steps' }, [...steps].reverse().map((step) => {
          const m = metrics.get(step.key)
          const chips = []
          if (m !== undefined) {
            if (m.durationMs !== null) chips.push(formatDuration(m.durationMs, lang))
            const total = usageTotal(m.usage)
            if (total !== null) chips.push(formatTokens(total) + ' tok')
            if (m.toolCalls > 0) chips.push(toolsLabel(m.toolCalls, t))
          }
          return h('button', {
            key: step.key,
            type: 'button',
            className: 'st-step',
            'aria-current': step.key === selectedKey ? 'true' : undefined,
            onClick: () => setSelectedKey(step.key),
          },
          h('span', { className: 'st-step-name' }, t('stepLabel', { turn: step.turn, step: step.step })),
          step.requestThroughSeq === null ? h('span', { className: 'st-badge', 'data-tone': 'warn' }, t('inFlight')) : null,
          h('span', { className: 'st-step-meta' }, chips.length === 0 ? DASH : chips.join(' · ')))
        })))

    const totalMessages = normalized === null ? 0 : normalized.counts.messages + (normalized.system === null ? 0 : 1)
    const shownCount = tab === 'prompt' ? messages.length : tab === 'tools' ? shownTools.length : shownEvents.length
    const totalCount = tab === 'prompt' ? totalMessages : tab === 'tools' ? tools.length : events?.length ?? 0
    const tabCounts = {
      prompt: totalMessages,
      tools: tools.length,
      events: events?.length ?? 0,
    }

    const renderDetail = (t) => {
      if (selectedRange === null) return h('p', { className: 'st-empty' }, t('noSteps'))
      const kpis = kpiRows(t)
      return h('section', { className: 'st-section st-detail' },
        h('div', { className: 'st-section-head' },
          h('h3', { className: 'st-section-title' },
            t('stepLabel', { turn: selectedRange.turn, step: selectedRange.step })),
          h('button', {
            type: 'button',
            className: 'st-btn st-btn-ghost',
            onClick: () => copy(buildStepReport({
              sessionId,
              range: selectedRange,
              metrics: selectedMetrics,
              tools,
              prompt,
              lang,
            })),
          }, t('copyReport'))),
        eventsState === 'loading' ? h('p', { className: 'st-note', role: 'status' }, t('readingJournal')) : null,
        eventsState === 'error' ? h('p', { className: 'st-note', role: 'alert' }, errorText(eventsFailure, t)) : null,
        eventsState === 'ready' && selectedMetrics !== null && selectedMetrics.complete === false
          ? h('p', { className: 'st-note' }, t('eventsIncomplete'))
          : null,
        kpis.length === 0 ? null : h('dl', { className: 'st-kpis' }, kpis.map(([label, value]) => h('div', {
          key: label,
          className: 'st-kpi',
        }, h('dt', null, label), h('dd', null, value)))),
        h('div', { className: 'st-tabs', role: 'tablist' }, TABS.map(([id, key]) => h('button', {
          key: id,
          type: 'button',
          role: 'tab',
          className: 'st-btn st-tab',
          id: uid.current + '-tab-' + id,
          'aria-selected': tab === id,
          'aria-controls': uid.current + '-panel-' + id,
          onClick: () => setTab(id),
        }, t(key) + ' ' + tabCounts[id]))),
        h('div', { className: 'st-tool' },
          h('input', {
            type: 'search',
            className: 'st-search',
            value: query,
            placeholder: t('searchPlaceholder'),
            'aria-label': t('searchPlaceholder'),
            onChange: event => setQuery(event.target.value),
          }),
          h('span', { className: 'st-count', role: 'status' }, t('shown', { count: shownCount, total: totalCount }))),
        // Keyed by step, so an expanded message or an open event does not carry into the next step.
        h('div', {
          key: selectedKey,
          className: 'st-panel',
          role: 'tabpanel',
          id: uid.current + '-panel-' + tab,
          'aria-labelledby': uid.current + '-tab-' + tab,
        }, tab === 'prompt' ? renderPrompt(t) : tab === 'tools' ? renderTools(t) : renderEvents(t)))
    }

    if (!visible) return null

    const options = sessions === null ? null : sessions.map(session => ({
      value: session.id,
      label: sessionLabel(session, lang, now(), t),
    }))
    if (options !== null && sessionId !== '' && !sessions.some(session => session.id === sessionId)) {
      options.unshift({ value: sessionId, label: t('currentSession') + ' · ' + sessionId })
    }

    let body
    if (sessionId === '') {
      body = h('p', { className: 'st-empty' }, options !== null && options.length > 0 ? t('pickSession') : t('noSessions'))
    } else if (phase === 'idle' || phase === 'loading') body = h('p', { className: 'st-empty', role: 'status' }, t('loading'))
    else if (phase === 'refused') body = h('p', { className: 'st-empty' }, t('refused'))
    else if (phase === 'error') {
      body = h('div', { className: 'st-card' },
        h('p', { className: 'st-empty', role: 'alert' }, errorText(failure, t)),
        h('button', { type: 'button', className: 'st-btn', onClick: refresh }, t('retry')))
    } else body = h(Fragment, null, renderSteps(t), renderDetail(t))

    return h('div', { className: 'st-root', lang },
      h('header', { className: 'st-head' },
        h('div', { className: 'st-head-row' },
          h('h2', { className: 'st-title' }, t('title')),
          h('div', { className: 'st-langs', role: 'group', 'aria-label': t('langLabel') },
            LANGS.map(code => h('button', {
              key: code,
              type: 'button',
              className: 'st-btn st-btn-ghost',
              'aria-pressed': lang === code,
              onClick: () => chooseLang(code),
            }, code === 'zh' ? '中' : 'EN'))),
          h('button', {
            type: 'button',
            className: 'st-btn',
            disabled: phase === 'loading',
            onClick: refresh,
          }, phase === 'loading' ? t('refreshing') : t('refresh'))),
        options === null
          ? h('p', { className: 'st-sub' }, sessionId)
          : h('select', {
            className: 'st-select',
            value: sessionId,
            'aria-label': t('session'),
            onChange: event => setSessionId(event.target.value),
          }, options.length === 0
            ? h('option', { value: '' }, t('noSessions'))
            : [
              sessionId === '' ? h('option', { key: '', value: '', disabled: true }, t('selectSession')) : null,
              ...options.map(option => h('option', { key: option.value, value: option.value }, option.label)),
            ]),
        note === '' ? null : h('p', { className: 'st-note', role: 'status' }, note)),
      body)
  }
}
