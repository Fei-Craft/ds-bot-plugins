import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CADENCE_MONTHS, normalizeRepos, overviewModel, peopleModel, pickRepo, riskModel } from '../ui/lib/report.js'

const monthKey = index => `${2024 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`

const report = {
  vitals: { commits: 1200, first: '2024-01-05', latest: '2026-12-01', branches: 3, tier: 'medium', N: 20, window: '1 year ago', since: 1_767_225_600, anchorFallback: false, windowCommits: 300, files: 88 },
  hotspots: [{ path: 'src/a.js', count: 40, rank: 1, exists: true }, { path: 'src/gone.js', count: 10, rank: 2, exists: false }],
  bugMagnets: [{ path: 'src/a.js', count: 12, rank: 1, exists: true }],
  highRisk: [{ path: 'src/a.js', hotRank: 1, bugRank: 1, hotCount: 40, bugCount: 12, exists: true, owner: { name: 'Ada', commits: 30, share: 0.75 }, owners: [] }],
  contributors: [
    { rank: 1, name: 'Ada', aliases: ['ada'], commits: 600, share: 0.5, first: '2024-01-05', last: '2026-12-01', active: true, window: 200, fixes: 50, dirs: [], monthly: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    { rank: 2, name: 'Bo', aliases: [], commits: 600, share: 0.5, first: '2024-02-05', last: '2025-01-01', active: false, window: 0, fixes: 0, dirs: [], monthly: [] },
  ],
  busFactor: { total: 2, active3m: 1, ratio: 0.5, warn: false, halfCount: 1, topShare: 0.5 },
  momentum: { months: Array.from({ length: 30 }, (_, index) => ({ m: monthKey(index), n: index })), trend: 'rising', lastAvg: 30, prevAvg: 20, partialMonth: null },
  firefighting: { count: 6, total: 300, rate: 0.02, list: [{ sha: 'abc1234', subj: 'revert: bad', date: '2026-11-01', author: 'Ada', kind: 'revert' }], kinds: [['revert', 4], ['hotfix', 2]] },
  problems: [
    { level: 'warn', anchor: 'risk', title: '2 high-risk files', detail: 'a.js' },
    { level: 'good', anchor: 'momentum', title: 'rising' },
    { level: 'other', anchor: 'nope', title: 'x' },
  ],
  recommendations: { startReading: ['src/a.js'], talkTo: { name: 'Ada', file: 'src/a.js', share: 0.75 }, watchOut: ['firefighting'] },
  activity: { start: '2025-12-18', end: '2026-12-17', daily: { '2026-12-17': 3, '2026-01-01': 1 } },
}

test('normalizeRepos keeps what the picker needs and drops a row without a tag', () => {
  assert.deepEqual(normalizeRepos({ gitAvailable: true, repos: [{ tag: 't1', name: 'one', head: 'abc', branch: 'main', branches: 2, commits: 10 }, { name: 'no tag' }] }), {
    gitAvailable: true,
    repos: [{ tag: 't1', name: 'one', head: 'abc', branch: 'main', branches: 2, commits: 10 }],
  })
  assert.deepEqual(normalizeRepos({ gitAvailable: false, repos: [] }), { gitAvailable: false, repos: [] })
  assert.deepEqual(normalizeRepos(null), { gitAvailable: true, repos: [] })
  assert.equal(normalizeRepos({ repos: [{ tag: 't' }] }).repos[0].name, 't')
})

test('pickRepo keeps the chosen repository, else the first with commits', () => {
  const repos = [{ tag: 'a', commits: 0 }, { tag: 'b', commits: 3 }, { tag: 'c', commits: 9 }]
  assert.equal(pickRepo(repos, 'c').tag, 'c')
  assert.equal(pickRepo(repos, 'gone').tag, 'b')
  assert.equal(pickRepo([{ tag: 'a', commits: 0 }], 'gone').tag, 'a')
  assert.equal(pickRepo([], ''), null)
})

test('overviewModel turns the report into what the tab shows', () => {
  const model = overviewModel(report)
  assert.deepEqual(model.vitals.map(vital => [vital.label, vital.value]), [
    ['Commits', '1,200'],
    ['Files at HEAD', '88'],
    ['Branches', '3'],
    ['First commit', '2024-01-05'],
    ['Last commit', '2026-12-01'],
    ['Analysis window', '1 year ago'],
    ['Size tier', 'Medium'],
  ])
  assert.deepEqual(model.problems.map(problem => [problem.level, problem.anchor]), [['warn', 'Risk'], ['good', 'Momentum'], ['info', '']])
  assert.equal(model.cadence.rows.length, CADENCE_MONTHS)
  assert.deepEqual(model.cadence.rows[0], { m: '2024-07', n: 6 })
  assert.deepEqual(model.cadence.rows.at(-1), { m: '2026-06', n: 29 })
  assert.equal(model.cadence.total, 30)
  assert.deepEqual(model.firefighting.kinds, [{ kind: 'revert', n: 4 }, { kind: 'hotfix', n: 2 }])
  assert.deepEqual(model.firefighting.recent[0], { sha: 'abc1234', subject: 'revert: bad', date: '2026-11-01', author: 'Ada' })
  assert.deepEqual(model.concentration.top.map(person => person.name), ['Ada', 'Bo'])
  assert.equal(model.concentration.halfCount, 1)
  assert.deepEqual(model.recommendations, { startReading: ['src/a.js'], talkTo: { name: 'Ada', file: 'src/a.js', share: 0.75 }, watchOut: ['firefighting'] })
})

test('the activity calendar fills the year and keeps the days the host counted', () => {
  const model = overviewModel(report).activity
  assert.equal(model.points.length, 365)
  assert.equal(model.start, '2025-12-18')
  assert.equal(model.end, '2026-12-17')
  assert.deepEqual(model.points.at(-1), [364, 3])
  assert.deepEqual(model.points[14], [14, 1])
  assert.equal(model.total, 4)
  assert.equal(model.activeDays, 2)
  assert.deepEqual(model.busiest, { date: '2026-12-17', n: 3 })
  assert.deepEqual(overviewModel({}).activity, { start: '', end: '', points: [], total: 0, activeDays: 0, busiest: { date: '', n: 0 } })
})

test('an answer that is not a report is not an overview', () => {
  assert.equal(overviewModel(null), null)
  assert.equal(overviewModel('nope'), null)
})

test('riskModel ranks hotspots and bug magnets against the top count', () => {
  assert.deepEqual(riskModel(report, 'hot'), [
    { path: 'src/a.js', exists: true, rank: 1, count: 40, share: 1 },
    { path: 'src/gone.js', exists: false, rank: 2, count: 10, share: 0.25 },
  ])
  assert.deepEqual(riskModel(report, 'bug').map(row => row.path), ['src/a.js'])
  assert.deepEqual(riskModel(report, 'high'), [
    { path: 'src/a.js', exists: true, hotRank: 1, bugRank: 1, hotCount: 40, bugCount: 12, owner: { name: 'Ada', share: 0.75 } },
  ])
  assert.deepEqual(riskModel(null, 'high'), [])
  assert.deepEqual(riskModel({ hotspots: [{ path: 'x', count: 0 }] }, 'hot'), [{ path: 'x', exists: true, rank: 0, count: 0, share: 0 }])
})

test('peopleModel keeps the rank, the dates and the last twelve months', () => {
  const rows = peopleModel(report)
  assert.deepEqual(rows[0], { rank: 1, name: 'Ada', aliases: ['ada'], commits: 600, share: 0.5, first: '2024-01-05', last: '2026-12-01', active: true, fixes: 50, recent: 78 })
  assert.equal(rows[1].active, false)
  assert.equal(rows[1].recent, 0)
  assert.deepEqual(peopleModel({}), [])
})
