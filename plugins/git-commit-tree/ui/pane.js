// The Git Commit Tree side app pane.
//
// Adapted from git-tree by Microbiosis, Apache-2.0 (see ../NOTICE.md). What changed
// for the sidebar: React instead of direct DOM, the host's api/bot route instead of
// the original Node server, a lane layout computed in the renderer over the whole
// loaded window, host theme tokens instead of an own theme, and one column that
// fits a narrow panel.

import { activityProps, bucketByDay, createActivityChart } from './lib/activity.js'
import { buildGraph } from './lib/graph.js'
import { BranchIcon, MergeIcon, RefreshIcon, TabIcon, TagIcon } from './lib/icons.js'
import { clampText, formatDate, laneColorIndex, shortHash } from './lib/refs.js'

const PAGE_LIMIT = 200
const MAX_LIMIT = 400
const ROW_HEIGHT = 34
const LANE_GAP = 14
const LANE_PADDING = 12
const DETAIL_TTL_MS = 60_000
const DETAIL_CACHE_MAX = 64
const DETAIL_FILE_LIMIT = 50
const PREF_KEY = 'ds-bot-plugin-git-commit-tree:prefs'
const INTERVALS = [0, 5, 10, 30, 60]
const EMPTY_GRAPH = { rows: [], paths: [], laneCount: 1, width: LANE_PADDING * 2, height: 0, rowHeight: ROW_HEIGHT, laneGap: LANE_GAP }

let instanceSeq = 0

const messageOf = (error) => String(error?.message ?? error ?? 'Unknown error')

export function loadPrefs(storage = globalThis.localStorage) {
  const prefs = { ref: 'all', q: '', author: '', interval: 0 }
  try {
    const raw = JSON.parse(storage?.getItem(PREF_KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      if (typeof raw.ref === 'string' && raw.ref) prefs.ref = raw.ref
      if (typeof raw.q === 'string') prefs.q = raw.q.slice(0, 120)
      if (typeof raw.author === 'string') prefs.author = raw.author.slice(0, 120)
      if (INTERVALS.includes(raw.interval)) prefs.interval = raw.interval
    }
  } catch {
    // A blocked or corrupt store only costs the remembered filters.
  }
  return prefs
}

export function savePrefs(prefs, storage = globalThis.localStorage) {
  try {
    storage?.setItem(PREF_KEY, JSON.stringify(prefs))
  } catch {
    // Nothing to do: the panel works without persistence.
  }
}

export function readDetail(cache, key, now = Date.now()) {
  const hit = cache.get(key)
  if (!hit) return null
  if (now - hit.at >= DETAIL_TTL_MS) {
    cache.delete(key)
    return null
  }
  return hit.value
}

export function writeDetail(cache, key, value, now = Date.now()) {
  cache.set(key, { at: now, value })
  while (cache.size > DETAIL_CACHE_MAX) cache.delete(cache.keys().next().value)
}

export function createPane(React, { call, getCharts = () => null } = {}) {
  const h = React.createElement
  const { useCallback, useEffect, useMemo, useRef, useState } = React

  return function GitCommitTreePane({ sessionId, visible, active }) {
    // Resolved on every render, so a kit that registers later is picked up and one that
    // goes away is dropped.
    const charts = typeof getCharts === 'function' ? getCharts() : null
    const prefs = useRef(null)
    if (prefs.current === null) prefs.current = loadPrefs()
    const instance = useRef(null)
    if (instance.current === null) instance.current = ++instanceSeq
    const rowId = (sha) => `gct-${instance.current}-row-${sha}`

    const [interval, setIntervalSec] = useState(prefs.current.interval)
    const [ref, setRef] = useState(prefs.current.ref)
    const [draftQ, setDraftQ] = useState(prefs.current.q)
    const [draftAuthor, setDraftAuthor] = useState(prefs.current.author)
    const [applied, setApplied] = useState(() => ({
      ref: prefs.current.ref, q: prefs.current.q, author: prefs.current.author,
    }))

    const [repo, setRepo] = useState(null)
    const [root, setRoot] = useState('')
    // Which session the current root was resolved for. `undefined` until git-repo has
    // answered, then exactly the `session` value it was asked with, so an empty session
    // compares equal once it is resolved and never before.
    const [repoSession, setRepoSession] = useState(undefined)
    const [repoError, setRepoError] = useState('')
    const [repoToken, setRepoToken] = useState(0)

    const [commits, setCommits] = useState([])
    const [offset, setOffset] = useState(0)
    const [hasMore, setHasMore] = useState(false)
    const [loading, setLoading] = useState(true)
    const [loadingMore, setLoadingMore] = useState(false)
    const [listError, setListError] = useState('')
    const [listToken, setListToken] = useState(0)
    const [refreshing, setRefreshing] = useState(false)

    const [selected, setSelected] = useState('')
    const [hover, setHover] = useState('')
    const [detail, setDetail] = useState(null)
    const [detailState, setDetailState] = useState('idle')
    const [detailError, setDetailError] = useState('')
    const [detailToken, setDetailToken] = useState(0)
    const detailCache = useRef(new Map())

    const session = sessionId ?? null
    const mounted = useRef(true)
    // Bumped whenever the list is read again from the start, so a page or a refresh
    // that is still in flight cannot write into the list that replaced it.
    const epoch = useRef(0)
    const previousSession = useRef(session)

    useEffect(() => {
      mounted.current = true
      return () => { mounted.current = false }
    }, [])

    useEffect(() => {
      savePrefs({ ref: applied.ref, q: applied.q, author: applied.author, interval })
    }, [applied, interval])

    // A new Session is another repository: everything the old one left behind goes at
    // once, before the first request goes out.
    useEffect(() => {
      if (previousSession.current === session) return
      previousSession.current = session
      epoch.current += 1
      setRepo(null)
      setRepoSession(undefined)
      setRoot('')
      setCommits([])
      setOffset(0)
      setHasMore(false)
      setListError('')
      setSelected('')
      setHover('')
      setDetail(null)
      setDetailState('idle')
      setLoading(true)
      detailCache.current.clear()
    }, [session])

    useEffect(() => {
      let alive = true
      setRepoError('')
      call('git-repo', { sessionId: session, path: null })
        .then((answer) => {
          if (!alive) return
          setRepo(answer ?? null)
          setRoot(answer?.root ?? '')
          setRepoSession(session)
        })
        .catch((error) => {
          if (!alive) return
          setRepo(null)
          setRoot('')
          setRepoSession(undefined)
          setRepoError(messageOf(error))
        })
      return () => { alive = false }
    }, [call, session, repoToken])

    const fetchPage = useCallback((offset, limit) => call('git-log', {
      sessionId: session,
      path: null,
      ref: applied.ref,
      limit,
      offset,
      q: applied.q || null,
      author: applied.author || null,
    }), [call, session, applied])

    useEffect(() => {
      epoch.current += 1
      setLoadingMore(false)
      setRefreshing(false)
      // A root that belongs to another Session must not be read for this one.
      if (!root || repoSession !== session) return undefined
      let alive = true
      setLoading(true)
      setListError('')
      // A page read from the start replaces the list, so the old window's offset no
      // longer describes it: a load more that ran against it would append a page from
      // far below the new first page and skip everything in between.
      setHasMore(false)
      setOffset(0)
      fetchPage(0, PAGE_LIMIT)
        .then((answer) => {
          if (!alive) return
          const rows = answer?.commits ?? []
          setCommits(rows)
          setOffset(rows.length)
          setHasMore(answer?.hasMore === true)
          setLoading(false)
        })
        .catch((error) => {
          if (!alive) return
          setCommits([])
          setOffset(0)
          setHasMore(false)
          setListError(messageOf(error))
          setLoading(false)
        })
      return () => { alive = false }
    }, [root, repoSession, session, fetchPage, listToken])

    // A commit is only the same commit inside its own repository, so the cache key
    // carries the root: one Session's answer can never be shown for another's sha.
    const detailKey = (sha) => `${root}:${sha}`

    useEffect(() => {
      detailCache.current.clear()
    }, [root])

    useEffect(() => {
      // A sha is only meaningful in the repository it came from, and the frame right
      // after a switch still carries the old selection: never ask the new session for it.
      if (!root || repoSession !== session) return undefined
      if (!selected) {
        setDetail(null)
        setDetailState('idle')
        return undefined
      }
      const cached = readDetail(detailCache.current, detailKey(selected))
      if (cached) {
        setDetail(cached)
        setDetailState('ready')
        return undefined
      }
      let alive = true
      setDetailState('loading')
      setDetailError('')
      call('git-commit', { sessionId: session, path: null, sha: selected })
        .then((answer) => {
          if (!alive) return
          writeDetail(detailCache.current, detailKey(selected), answer)
          setDetail(answer)
          setDetailState('ready')
        })
        .catch((error) => {
          if (!alive) return
          setDetailState('error')
          setDetailError(messageOf(error))
        })
      return () => { alive = false }
    }, [call, selected, session, root, repoSession, detailToken])

    // The list this button is drawn for. A button left over from a list that has since
    // been replaced keeps the old value, so it cannot read a page at that list's offset.
    const listEpoch = epoch.current
    const loadMore = useCallback(async () => {
      // While a first page is being read there is no next page of this list yet.
      if (!root || loadingMore || loading || refreshing || !hasMore) return
      const mine = listEpoch
      // The list may have been replaced since this button was drawn. Asking for the next
      // page then would only be dropped after the answer, so it is not asked at all.
      if (epoch.current !== mine) return
      const from = offset
      setLoadingMore(true)
      try {
        const answer = await fetchPage(from, PAGE_LIMIT)
        if (!mounted.current || epoch.current !== mine) return
        const rows = answer?.commits ?? []
        // The repository keeps moving while the panel is open, so a new commit shifts
        // the window and the page can repeat a sha that is already on screen. A repeated
        // sha would duplicate a React key and a row id, and would break the lane layout.
        setCommits((prev) => {
          const seen = new Set(prev.map(commit => commit.sha))
          return [...prev, ...rows.filter(row => !seen.has(row.sha))]
        })
        setOffset(from + rows.length)
        setHasMore(answer?.hasMore === true)
        // A page that lands clears the failure of the attempt before it.
        setListError('')
      } catch (error) {
        if (mounted.current && epoch.current === mine) setListError(messageOf(error))
      } finally {
        if (mounted.current && epoch.current === mine) setLoadingMore(false)
      }
    }, [root, loadingMore, loading, refreshing, hasMore, listEpoch, fetchPage, offset])

    const refresh = useCallback(async () => {
      if (!root || refreshing || loading || loadingMore) return
      const mine = epoch.current
      setRefreshing(true)
      try {
        const repoAnswer = await call('git-repo', { sessionId: session, path: null })
        if (!mounted.current || epoch.current !== mine) return
        setRepo(repoAnswer ?? null)
        const nextRoot = repoAnswer?.root ?? ''
        if (nextRoot !== root) {
          // The working folder moved to another repository. Nothing from the old one may
          // stay on screen: the rows, the window and the selection all belong to the
          // previous repository, and a click on one of them would ask the new one for a
          // sha it does not have. The list effect reads the first page on its own.
          setCommits([])
          setOffset(0)
          setHasMore(false)
          setSelected('')
          setDetail(null)
          setDetailState('idle')
          setListError('')
          setLoading(true)
          setRoot(nextRoot)
          return
        }
        const answer = await fetchPage(0, Math.min(MAX_LIMIT, Math.max(PAGE_LIMIT, commits.length)))
        if (!mounted.current || epoch.current !== mine) return
        const rows = answer?.commits ?? []
        setCommits(rows)
        setOffset(rows.length)
        setHasMore(answer?.hasMore === true)
        setListError('')
      } catch (error) {
        if (mounted.current && epoch.current === mine) setListError(messageOf(error))
      } finally {
        if (mounted.current && epoch.current === mine) setRefreshing(false)
      }
    }, [root, refreshing, loading, loadingMore, call, session, fetchPage, commits.length])

    useEffect(() => {
      if (!interval || !visible || !active) return undefined
      const timer = setInterval(() => { refresh() }, interval * 1000)
      return () => clearInterval(timer)
    }, [interval, visible, active, refresh])

    const graph = useMemo(
      () => (commits.length > 0
        ? buildGraph(commits, {
          rowHeight: ROW_HEIGHT,
          laneGap: LANE_GAP,
          lanePadding: LANE_PADDING,
          // Half a row above and below, so every lane path ends where its dot sits.
          topPadding: ROW_HEIGHT / 2,
          bottomPadding: ROW_HEIGHT / 2,
        })
        : EMPTY_GRAPH),
      [commits],
    )
    const buckets = useMemo(() => bucketByDay(commits, { days: 14 }), [commits])
    const activityChart = useMemo(
      () => (charts?.defineChart ? createActivityChart(charts.defineChart) : null),
      [charts],
    )
    const relatedPaths = useMemo(() => {
      if (!hover) return null
      return new Set(graph.paths.filter(path => path.relatedHashes?.includes(hover)).map(path => path.id))
    }, [graph, hover])

    const applyFilters = (event) => {
      event?.preventDefault?.()
      setApplied({ ref, q: draftQ.trim(), author: draftAuthor.trim() })
    }

    const clearFilters = () => {
      setRef('all')
      setDraftQ('')
      setDraftAuthor('')
      setApplied({ ref: 'all', q: '', author: '' })
    }

    const select = useCallback((sha) => {
      setSelected(sha)
      if (typeof document !== 'undefined') {
        document.getElementById(rowId(sha))?.scrollIntoView?.({ block: 'nearest' })
      }
    }, [])

    const onListKeyDown = (event) => {
      if (commits.length === 0) return
      const index = commits.findIndex(commit => commit.sha === selected)
      let next = -1
      if (event.key === 'ArrowDown') next = index < 0 ? 0 : Math.min(commits.length - 1, index + 1)
      else if (event.key === 'ArrowUp') next = index <= 0 ? 0 : index - 1
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = commits.length - 1
      else return
      event.preventDefault()
      const sha = commits[next]?.sha
      if (sha) select(sha)
    }

    const filtersActive = applied.ref !== 'all' || applied.q !== '' || applied.author !== ''

    const renderHead = () => h('div', { className: 'gct-head' },
      h('h2', { className: 'gct-title' },
        h('span', { className: 'gct-row-icon' }, TabIcon(h, { className: 'gct-icon' })),
        h('span', { className: 'gct-title-text' }, 'Git 提交树')),
      h('select', {
        className: 'gct-select',
        style: { width: 'auto', flex: 'none' },
        value: String(interval),
        'aria-label': '自动刷新',
        onChange: (event) => setIntervalSec(Number(event.target.value)),
      }, INTERVALS.map(seconds => h('option', { key: seconds, value: String(seconds) },
        seconds === 0 ? '不自动刷新' : `每 ${seconds} 秒`))),
      h('button', {
        className: 'gct-icon-btn',
        type: 'button',
        'aria-label': '刷新',
        title: '刷新',
        disabled: !root || refreshing,
        'data-busy': refreshing ? 'true' : 'false',
        onClick: () => { refresh() },
      }, RefreshIcon(h, { className: 'gct-icon' })))

    const renderSummary = () => {
      if (!repo) return null
      const counts = repo.counts ?? {}
      const stat = (label, value) => h('div', { className: 'gct-stat' },
        h('div', { className: 'gct-stat-value' }, String(value ?? 0)),
        h('div', { className: 'gct-stat-label' }, label))
      const status = repo.status ?? {}
      const entries = status.entries ?? []
      return h(React.Fragment, null,
        h('p', { className: 'gct-root-line', title: repo.root ?? '' }, h('bdi', null, repo.root ?? '')),
        h('div', { className: 'gct-stats' },
          stat('提交总数', counts.commits),
          stat('分支', counts.branches),
          stat('标签', counts.tags),
          stat('工作区改动', counts.changed)),
        h('div', { className: 'gct-worktree' },
          h('span', null, '当前分支 ', h('strong', null, repo.head?.branch || '（游离）')),
          entries.length === 0
            ? h('span', null, '工作区干净')
            : h('span', null, `${entries.length} 个未提交改动`),
          entries.slice(0, 3).map(entry => h('span', {
            key: `${entry.code}:${entry.path}`,
            className: 'gct-worktree-path',
            title: `${entry.code} ${entry.path}`,
          }, entry.path))))
    }

    const renderActivity = () => {
      if (commits.length === 0) return null
      const top = Math.max(1, ...buckets.map(bucket => bucket.value))
      return h('div', { className: 'gct-activity' },
        charts?.ChartHost && activityChart
          ? h(charts.ChartHost, { chart: activityChart, ...activityProps(buckets) })
          : h('div', { className: 'gct-activity-fallback', role: 'img', 'aria-label': '最近 14 天每天的提交数' },
            buckets.map(bucket => h('span', {
              key: bucket.day,
              className: 'gct-activity-bar',
              'data-empty': bucket.value === 0 ? 'true' : 'false',
              title: `${bucket.day}：${bucket.value} 条`,
              style: { height: `${Math.max(2, Math.round((bucket.value / top) * 100))}%` },
            }))),
        h('span', { className: 'gct-activity-caption' }, '最近 14 天的提交节奏（已加载的提交）'))
    }

    const renderFilters = () => {
      const branches = repo?.branches ?? []
      const tags = repo?.tags ?? []
      // A saved ref only reads as missing once the repository has answered.
      const known = !repo || applied.ref === 'all'
        || branches.some(branch => branch.name === applied.ref) || tags.includes(applied.ref)
      return h('form', { className: 'gct-filters', onSubmit: applyFilters },
        h('select', {
          className: 'gct-select',
          value: applied.ref,
          'aria-label': '分支或标签',
          onChange: (event) => {
            setRef(event.target.value)
            setApplied(prev => ({ ...prev, ref: event.target.value }))
          },
        },
        h('option', { value: 'all' }, '全部提交'),
        known ? null : h('option', { value: applied.ref }, `${applied.ref}（已不存在）`),
        branches.length > 0 ? h('optgroup', { label: '分支' }, branches.map(branch => h('option', { key: branch.name, value: branch.name },
          branch.current ? `${branch.name}（当前）` : branch.upstream ? `${branch.name} → ${branch.upstream}` : branch.name))) : null,
        tags.length > 0 ? h('optgroup', { label: '标签' }, tags.map(tag => h('option', { key: tag, value: tag }, tag))) : null),
        h('input', {
          className: 'gct-input',
          type: 'search',
          value: draftQ,
          placeholder: '搜索提交主题',
          'aria-label': '搜索提交主题',
          onChange: (event) => setDraftQ(event.target.value),
        }),
        h('input', {
          className: 'gct-input',
          type: 'search',
          value: draftAuthor,
          placeholder: '按作者筛选',
          'aria-label': '按作者筛选',
          onChange: (event) => setDraftAuthor(event.target.value),
        }),
        h('div', { className: 'gct-filters-row' },
          h('button', { className: 'gct-btn gct-btn-primary', type: 'submit' }, '应用'),
          h('button', { className: 'gct-btn', type: 'button', disabled: !filtersActive, onClick: clearFilters }, '清除')))
    }

    const renderRow = (commit) => {
      const refs = commit.refs ?? {}
      const chips = [
        ...(refs.branches ?? []).map(name => ({ name, kind: 'branch' })),
        ...(refs.tags ?? []).map(name => ({ name, kind: 'tag' })),
      ].slice(0, 2)
      const isHovered = hover === commit.sha
      return h('li', {
        key: commit.sha,
        id: rowId(commit.sha),
        className: isHovered ? 'gct-row is-hovered' : 'gct-row',
        role: 'option',
        'aria-selected': commit.sha === selected,
        title: `${commit.subject}\n${commit.authorName} · ${formatDate(commit.date)} · ${commit.sha}`,
        onClick: () => setSelected(commit.sha),
        onMouseEnter: () => setHover(commit.sha),
        onMouseLeave: () => setHover(''),
      },
      h('span', { className: 'gct-row-lane', style: { width: graph.width } }),
      h('span', { className: 'gct-row-main' },
        h('span', { className: 'gct-row-subject' },
          commit.parents?.length > 1 ? h('span', { className: 'gct-row-icon' }, MergeIcon(h)) : null,
          h('span', { className: 'gct-row-subject-text' }, commit.subject || '（无主题）'),
          chips.map(chip => h('span', { key: `${chip.kind}:${chip.name}`, className: 'gct-chip', 'data-kind': chip.kind },
            chip.kind === 'tag' ? TagIcon(h, { width: 10, height: 10 }) : BranchIcon(h, { width: 10, height: 10 }),
            chip.name))),
        h('span', { className: 'gct-row-meta' }, `${commit.authorName} · ${formatDate(commit.date)} · ${shortHash(commit.sha)}`)))
    }

    const renderGraph = () => {
      const height = commits.length > 0 ? graph.height : 0
      return h('div', {
        className: 'gct-graph-wrap',
        'data-hover': hover ? 'true' : 'false',
        style: { '--gct-row-height': `${ROW_HEIGHT}px` },
      },
      h('svg', {
        className: 'gct-canvas',
        width: graph.width,
        height,
        viewBox: `0 0 ${graph.width} ${height}`,
        'aria-hidden': 'true',
      },
      graph.paths.map(path => h('path', {
        key: path.id,
        className: `gct-path gct-lane-${laneColorIndex(path.laneIndex)}${relatedPaths?.has(path.id) ? ' is-related' : ''}`,
        d: path.path,
      })),
      graph.rows.map(row => h('circle', {
        key: row.hash,
        className: `gct-dot gct-lane-${laneColorIndex(row.laneIndex)}`,
        'data-selected': row.hash === selected ? 'true' : 'false',
        cx: row.x,
        cy: row.y,
        r: 4,
      }))),
      h('ul', {
        className: 'gct-rows',
        role: 'listbox',
        tabIndex: 0,
        'aria-label': '提交列表',
        'aria-activedescendant': selected ? rowId(selected) : undefined,
        onKeyDown: onListKeyDown,
      }, commits.map(renderRow)),
      loading ? h('p', { className: 'gct-note' }, '正在读取提交历史…') : null,
      !loading && commits.length === 0 && !listError ? h('p', { className: 'gct-note' }, '没有符合条件的提交') : null,
      listError ? h('p', { className: 'gct-error' }, listError) : null,
      hasMore ? h('div', { className: 'gct-more' },
        h('button', { className: 'gct-btn', type: 'button', disabled: loadingMore, onClick: loadMore },
          loadingMore ? '正在加载…' : '加载更多')) : null)
    }

    const renderDetail = () => {
      if (!selected) return h('p', { className: 'gct-note' }, '选择一条提交查看详情')
      if (detailState === 'loading') return h('p', { className: 'gct-note' }, '正在读取提交…')
      if (detailState === 'error') {
        return h(React.Fragment, null,
          h('p', { className: 'gct-error' }, detailError),
          h('button', { className: 'gct-btn', type: 'button', onClick: () => setDetailToken(token => token + 1) }, '重试'))
      }
      if (!detail) return null
      const files = detail.files ?? []
      const shown = files.slice(0, DETAIL_FILE_LIMIT)
      const stats = detail.stats ?? {}
      return h(React.Fragment, null,
        h('h3', { className: 'gct-detail-subject' }, detail.subject || '（无主题）'),
        h('dl', { className: 'gct-facts' },
          h('dt', null, '提交'),
          h('dd', null, detail.sha),
          h('dt', null, '作者'),
          h('dd', null, detail.authorEmail ? `${detail.authorName} <${detail.authorEmail}>` : detail.authorName),
          h('dt', null, '提交时间'),
          h('dd', null, formatDate(detail.authorDate)),
          h('dt', null, '提交者'),
          h('dd', null, detail.committerName),
          (detail.parents ?? []).length > 0 ? h('dt', null, '父提交') : null,
          (detail.parents ?? []).length > 0 ? h('dd', null, h('span', { className: 'gct-chips' },
            detail.parents.map(parent => h('button', {
              key: parent,
              className: 'gct-parent',
              type: 'button',
              onClick: () => select(parent),
            }, shortHash(parent))))) : null,
          (detail.branches ?? []).length > 0 ? h('dt', null, '分支') : null,
          (detail.branches ?? []).length > 0 ? h('dd', null, h('span', { className: 'gct-chips' },
            detail.branches.map(name => h('span', { key: name, className: 'gct-chip', 'data-kind': 'branch' },
              BranchIcon(h, { width: 10, height: 10 }), name)))) : null,
          (detail.tags ?? []).length > 0 ? h('dt', null, '标签') : null,
          (detail.tags ?? []).length > 0 ? h('dd', null, h('span', { className: 'gct-chips' },
            detail.tags.map(name => h('span', { key: name, className: 'gct-chip', 'data-kind': 'tag' },
              TagIcon(h, { width: 10, height: 10 }), name)))) : null),
        h('p', { className: 'gct-activity-caption' },
          `${stats.files ?? files.length} 个文件 · +${stats.insertions ?? 0} -${stats.deletions ?? 0}`),
        files.length > 0 ? h('table', { className: 'gct-files' },
          h('thead', null, h('tr', null,
            h('th', null, '文件'), h('th', null, '新增'), h('th', null, '删除'))),
          h('tbody', null, shown.map(file => h('tr', { key: file.path },
            h('td', null, h('span', { className: 'gct-files-path', title: file.path }, file.path)),
            h('td', { className: 'gct-num gct-add' }, file.binary ? '二进制' : `+${file.added ?? 0}`),
            h('td', { className: 'gct-num gct-del' }, file.binary ? '' : `-${file.deleted ?? 0}`))))) : null,
        files.length > DETAIL_FILE_LIMIT
          ? h('p', { className: 'gct-activity-caption' }, `仅显示前 ${DETAIL_FILE_LIMIT} 个文件，共 ${files.length} 个`)
          : null,
        detail.body ? h('pre', { className: 'gct-body' }, clampText(detail.body, 4000)) : null)
    }

    if (repoError) {
      return h('div', { className: 'gct-root', 'data-state': 'error' },
        renderHead(),
        h('p', { className: 'gct-error' }, repoError),
        h('p', { className: 'gct-note' }, '这个面板只读取当前会话工作目录里的 Git 仓库。'),
        h('button', { className: 'gct-btn', type: 'button', onClick: () => setRepoToken(token => token + 1) }, '重试'))
    }

    return h('div', { className: 'gct-root' },
      renderHead(),
      renderSummary(),
      renderActivity(),
      renderFilters(),
      h('div', { className: 'gct-list-head' },
        h('span', null, '提交历史'),
        h('span', null, '已显示 ', h('strong', null, String(commits.length)), ' 条',
          repo?.counts?.commits ? ` / 共 ${repo.counts.commits} 条` : '')),
      renderGraph(),
      h('div', { className: 'gct-detail' }, renderDetail()))
  }
}
