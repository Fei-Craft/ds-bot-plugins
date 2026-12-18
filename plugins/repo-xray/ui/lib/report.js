// View models over the host's `repo-analysis-repos` and `repo-analysis-report` answers.
// Pure: an answer in, plain data out, so `node --test` can exercise it without a host.

import { count, dateLabel, isNum } from './format.js'

// A sidebar cannot show hundreds of columns; the cadence chart keeps the recent ones.
export const CADENCE_MONTHS = 24

export const TREND_LABELS = Object.freeze({
  rising: 'Rising',
  declining: 'Declining',
  stable: 'Stable',
  erratic: 'Erratic',
  insufficient: 'Not enough history',
})

export const ANCHOR_LABELS = Object.freeze({
  risk: 'Risk',
  people: 'People',
  momentum: 'Momentum',
  fire: 'Firefighting',
  vitals: 'Vitals',
})

export const RISK_LENSES = Object.freeze([
  { id: 'high', label: 'High risk' },
  { id: 'hot', label: 'Hotspots' },
  { id: 'bug', label: 'Bug magnets' },
])

const TIER_LABELS = { small: 'Small', medium: 'Medium', large: 'Large' }

const DAY_MS = 86_400_000

const num = value => (isNum(value) ? value : 0)
const list = value => (Array.isArray(value) ? value : [])
const text = value => (typeof value === 'string' ? value : '')

export function normalizeRepos(answer) {
  const repos = []
  for (const row of list(answer?.repos)) {
    if (text(row?.tag) === '') continue
    repos.push({
      tag: row.tag,
      name: text(row.name) || row.tag,
      head: text(row.head),
      branch: text(row.branch),
      branches: num(row.branches),
      commits: num(row.commits),
    })
  }
  return { gitAvailable: answer?.gitAvailable !== false, repos }
}

// The chosen repository while it is still there, else the first one with commits.
export function pickRepo(repos, tag) {
  if (repos.length === 0) return null
  return repos.find(repo => repo.tag === tag) ?? repos.find(repo => repo.commits > 0) ?? repos[0]
}

// The host lists only the days that have commits; the chart needs every day of the year.
function activityModel(activity) {
  const daily = activity?.daily !== null && typeof activity?.daily === 'object' ? activity.daily : {}
  const end = /^\d{4}-\d{2}-\d{2}$/.test(text(activity?.end)) ? activity.end : ''
  const days = []
  if (end !== '') {
    const endMs = Date.parse(`${end}T00:00:00Z`)
    for (let back = 364; back >= 0; back -= 1) {
      const date = new Date(endMs - back * DAY_MS).toISOString().slice(0, 10)
      days.push({ date, n: Object.hasOwn(daily, date) ? num(daily[date]) : 0 })
    }
  }
  const busiest = days.reduce((best, day) => (day.n > best.n ? day : best), { date: '', n: 0 })
  return {
    start: days[0]?.date ?? '',
    end,
    points: days.map((day, index) => [index, day.n]),
    total: days.reduce((sum, day) => sum + day.n, 0),
    activeDays: days.filter(day => day.n > 0).length,
    busiest,
  }
}

export function overviewModel(report) {
  if (report === null || typeof report !== 'object') return null
  const vitals = report.vitals ?? {}
  const momentum = report.momentum ?? {}
  const fire = report.firefighting ?? {}
  const bus = report.busFactor ?? {}
  const rec = report.recommendations ?? {}
  const months = list(momentum.months).filter(row => text(row?.m) !== '')
  return {
    vitals: [
      { label: 'Commits', value: count(vitals.commits) },
      { label: 'Files at HEAD', value: count(vitals.files) },
      { label: 'Branches', value: count(vitals.branches) },
      { label: 'First commit', value: dateLabel(vitals.first) },
      { label: 'Last commit', value: dateLabel(vitals.latest) },
      { label: 'Analysis window', value: text(vitals.window) },
      { label: 'Size tier', value: TIER_LABELS[vitals.tier] ?? '' },
    ],
    problems: list(report.problems)
      .filter(problem => problem !== null && typeof problem === 'object')
      .map(problem => ({
        level: problem.level === 'warn' || problem.level === 'good' ? problem.level : 'info',
        anchor: ANCHOR_LABELS[problem.anchor] ?? '',
        title: text(problem.title),
        detail: text(problem.detail),
      })),
    cadence: {
      rows: months.slice(-CADENCE_MONTHS).map(row => ({ m: row.m, n: num(row.n) })),
      total: months.length,
      trend: text(momentum.trend),
      lastAvg: num(momentum.lastAvg),
      prevAvg: num(momentum.prevAvg),
    },
    activity: activityModel(report.activity),
    firefighting: {
      rate: num(fire.rate),
      count: num(fire.count),
      total: num(fire.total),
      kinds: list(fire.kinds).filter(Array.isArray).map(([kind, n]) => ({ kind: text(kind), n: num(n) })),
      recent: list(fire.list).slice(0, 8).map(commit => ({
        sha: text(commit?.sha),
        subject: text(commit?.subj),
        date: dateLabel(commit?.date),
        author: text(commit?.author),
      })),
    },
    concentration: {
      total: num(bus.total),
      active3m: num(bus.active3m),
      ratio: num(bus.ratio),
      warn: bus.warn === true,
      halfCount: num(bus.halfCount),
      topShare: num(bus.topShare),
      top: list(report.contributors).slice(0, 5).map(person => ({
        name: text(person?.name),
        commits: num(person?.commits),
        share: num(person?.share),
      })),
    },
    recommendations: {
      startReading: list(rec.startReading).filter(path => typeof path === 'string'),
      talkTo: text(rec.talkTo?.name) === ''
        ? null
        : { name: rec.talkTo.name, file: text(rec.talkTo.file), share: num(rec.talkTo.share) },
      watchOut: list(rec.watchOut).map(String),
    },
  }
}

// Hotspots and bug magnets ranked by count; high risk is the overlap of the two lists.
export function riskModel(report, lens = 'high') {
  const source = lens === 'hot' ? report?.hotspots : lens === 'bug' ? report?.bugMagnets : report?.highRisk
  const rows = list(source).filter(row => text(row?.path) !== '')
  if (lens === 'high') {
    return rows.map(row => ({
      path: row.path,
      exists: row.exists !== false,
      hotRank: num(row.hotRank),
      bugRank: num(row.bugRank),
      hotCount: num(row.hotCount),
      bugCount: num(row.bugCount),
      owner: text(row.owner?.name) === '' ? null : { name: row.owner.name, share: num(row.owner.share) },
    }))
  }
  const top = rows.reduce((most, row) => Math.max(most, num(row.count)), 0)
  return rows.map(row => ({
    path: row.path,
    exists: row.exists !== false,
    rank: num(row.rank),
    count: num(row.count),
    share: top > 0 ? num(row.count) / top : 0,
  }))
}

export function peopleModel(report) {
  return list(report?.contributors)
    .filter(person => text(person?.name) !== '')
    .map(person => ({
      rank: num(person.rank),
      name: person.name,
      aliases: list(person.aliases).map(text).filter(Boolean),
      commits: num(person.commits),
      share: num(person.share),
      first: dateLabel(person.first),
      last: dateLabel(person.last),
      active: person.active === true,
      fixes: num(person.fixes),
      recent: list(person.monthly).reduce((sum, n) => sum + num(n), 0),
    }))
}
