// The Overview tab: what the repository is, what the analysis found, and how it moves.

import { TREND_LABELS, overviewModel } from './lib/report.js'
import { count, monthShort, percent, plural } from './lib/format.js'

export function createOverview(React, { charts, kit, parts }) {
  const { createElement: h, Fragment, useMemo } = React
  const { ChartHost } = kit
  const { FileRow, Meter, Note, Resource, Section, Stat } = parts

  function Body({ model, onOpenFile, onOpenPerson }) {
    const { vitals, problems, cadence, activity, firefighting, concentration, recommendations } = model
    const first = cadence.rows[0]
    const last = cadence.rows[cadence.rows.length - 1]
    const ask = recommendations.talkTo
    return h(Fragment, null,
      h('div', { className: 'drx-stats' },
        vitals.filter(vital => vital.value !== '').map(vital => h(Stat, { key: vital.label, label: vital.label, value: vital.value }))),

      problems.length === 0 ? null : h(Section, { title: 'Findings' },
        h('ul', { className: 'drx-problems' }, problems.map((problem, index) => h('li', { key: index, className: 'drx-problem', 'data-level': problem.level },
          problem.anchor === '' ? null : h('span', { className: 'drx-problem-tag' }, problem.anchor),
          h('span', { className: 'drx-problem-title' }, problem.title),
          problem.detail === '' ? null : h('span', { className: 'drx-problem-detail' }, problem.detail))))),

      h(Section, { title: 'Commit cadence' },
        h('div', { className: 'drx-sub' }, `${TREND_LABELS[cadence.trend] ?? cadence.trend} · last 3 months ${Math.round(cadence.lastAvg)} commits a month, the 3 before ${Math.round(cadence.prevAvg)}`),
        h(ChartHost, { chart: charts.monthlyBars, rows: cadence.rows, label: 'Commits per month', className: 'drx-chart' }),
        first === undefined ? null : h('div', { className: 'drx-axis' }, h('span', null, monthShort(first.m)), h('span', null, monthShort(last.m))),
        cadence.total > cadence.rows.length ? h('div', { className: 'drx-sub' }, `The last ${cadence.rows.length} of ${cadence.total} months.`) : null),

      h(Section, { title: 'Daily activity' },
        h('div', { className: 'drx-sub' }, `${count(activity.total)} commits on ${plural(activity.activeDays, 'day')} in the last year`),
        h(ChartHost, { chart: charts.activityLine, points: activity.points, label: 'Commits per day over the last year', className: 'drx-chart' }),
        activity.end === '' ? null : h('div', { className: 'drx-axis' }, h('span', null, activity.start), h('span', null, activity.end))),

      h(Section, { title: 'Firefighting' },
        h('div', { className: 'drx-sub' }, `${percent(firefighting.rate, 1)} of the ${count(firefighting.total)} commits in the window are reverts, hotfixes or rollbacks`),
        h(Meter, { share: firefighting.rate, tone: firefighting.rate >= 0.05 ? 'warn' : undefined }),
        firefighting.kinds.length === 0 ? null : h('div', { className: 'drx-tags' },
          firefighting.kinds.map(kind => h('span', { key: kind.kind, className: 'drx-tag' }, `${kind.kind} ${count(kind.n)}`))),
        firefighting.recent.length === 0 ? null : h('ul', { className: 'drx-commits' },
          firefighting.recent.map(commit => h('li', { key: commit.sha, className: 'drx-commit' },
            h('span', { className: 'drx-commit-subject', title: commit.subject }, commit.subject),
            h('span', { className: 'drx-commit-meta' }, `${commit.date} · ${commit.author}`))))),

      h(Section, { title: 'Who owns the history' },
        h('div', { className: 'drx-sub' }, `${count(concentration.active3m)} of ${plural(concentration.total, 'contributor')} committed in the last 3 months · ${plural(concentration.halfCount, 'person')} wrote half of the commits`),
        concentration.warn ? h(Note, { tone: 'warn' }, 'Fewer than 30% of the contributors are still active.') : null,
        h('ul', { className: 'drx-list' }, concentration.top.map(person => h('li', { key: person.name },
          h('button', { type: 'button', className: 'drx-row', onClick: () => onOpenPerson(person.name) },
            h('span', { className: 'drx-row-main' }, h('span', { className: 'drx-row-name' }, person.name)),
            h('span', { className: 'drx-row-meta' }, `${count(person.commits)} · ${percent(person.share, 1)}`)),
          h(Meter, { share: person.share }))))),

      h(Section, { title: 'Where to start' },
        recommendations.startReading.length === 0 ? null : h('ul', { className: 'drx-list' },
          recommendations.startReading.map(path => h('li', { key: path }, h(FileRow, { path, onOpen: onOpenFile })))),
        ask === null ? null : h('div', { className: 'drx-sub' },
          'Ask ',
          h('button', { type: 'button', className: 'drx-link', onClick: () => onOpenPerson(ask.name) }, ask.name),
          ` about ${ask.file} (${percent(ask.share)} of its changes).`),
        recommendations.watchOut.length === 0 ? null : h('ul', { className: 'drx-bullets' },
          recommendations.watchOut.map((item, index) => h('li', { key: index }, item)))))
  }

  return function Overview({ state, onRetry, onOpenFile, onOpenPerson }) {
    const model = useMemo(() => overviewModel(state.value), [state.value])
    return h(Resource, { state, onRetry },
      model === null
        ? h(Note, { tone: 'warn' }, 'The host sent a report this panel cannot read.')
        : h(Body, { model, onOpenFile, onOpenPerson }))
  }
}
