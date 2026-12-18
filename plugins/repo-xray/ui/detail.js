// The detail views: one file's history and one contributor's history.

import { fileModel, personModel } from './lib/detail.js'
import { baseName, count, monthShort, percent, shortSha } from './lib/format.js'

export function createDetail(React, { charts, kit, parts }) {
  const { createElement: h, Fragment, useMemo } = React
  const { ChartHost } = kit
  const { Failure, FileRow, Meter, Note, Section, Skeleton, Stat } = parts

  function Monthly({ rows, label }) {
    if (rows.length === 0) return h(Note, null, 'No changes to chart.')
    return h(Fragment, null,
      h(ChartHost, { chart: charts.monthlyBars, rows, label, className: 'drx-chart' }),
      h('div', { className: 'drx-axis' }, h('span', null, monthShort(rows[0].m)), h('span', null, monthShort(rows[rows.length - 1].m))))
  }

  function Commits({ commits, withAuthor = false }) {
    if (commits.length === 0) return h(Note, null, 'No commits.')
    return h('ul', { className: 'drx-commits' }, commits.map((commit, index) => h('li', { key: `${commit.sha}:${index}`, className: 'drx-commit' },
      h('span', { className: 'drx-commit-subject', title: commit.subject }, commit.subject),
      h('span', { className: 'drx-commit-meta' }, [
        commit.date,
        withAuthor ? commit.author : '',
        shortSha(commit.sha),
        commit.status,
        commit.fix ? 'fix' : '',
        commit.fire ? 'firefighting' : '',
      ].filter(Boolean).join(' · ')))))
  }

  function FileDetail({ state, onRetry, onOpenFile, onOpenPerson }) {
    const model = useMemo(() => fileModel(state.value), [state.value])
    if (state.phase === 'error') return h(Failure, { error: state.error, onRetry })
    if (state.phase !== 'ok') return h(Skeleton, { rows: 5 })
    if (model === null) return h(Note, { tone: 'warn' }, 'The host has no history for this path.')
    const coupled = model.coupling.strong.length > 0 ? model.coupling.strong : model.coupling.weak
    return h(Fragment, null,
      h('div', { className: 'drx-detail-head' },
        h('div', { className: 'drx-detail-name' }, baseName(model.path)),
        h('div', { className: 'drx-sub' }, model.path),
        model.exists ? null : h(Note, { tone: 'warn' }, 'This file is no longer in HEAD; these are the figures of its history.')),
      h('div', { className: 'drx-stats' },
        h(Stat, { label: 'Changes', value: count(model.total) }),
        h(Stat, { label: 'Fixes', value: count(model.fixes) }),
        h(Stat, { label: 'Fix share', value: percent(model.fixShare) }),
        h(Stat, { label: 'Owners', value: count(model.ownerCount) }),
        h(Stat, { label: 'First added', value: model.firstAdd === '' ? '–' : model.firstAdd })),
      h(Section, { title: 'Owners' },
        model.owners.length === 0 ? h(Note, null, 'No human-owned changes.') : h('ul', { className: 'drx-list' }, model.owners.map(owner => h('li', { key: owner.name },
          h('button', { type: 'button', className: 'drx-row', onClick: () => onOpenPerson(owner.name) },
            h('span', { className: 'drx-row-main' }, h('span', { className: 'drx-row-name' }, owner.name)),
            h('span', { className: 'drx-row-meta' }, `${count(owner.commits)} · ${percent(owner.share)}`)),
          h(Meter, { share: owner.share }))))),
      h(Section, { title: 'Monthly touches' }, h(Monthly, { rows: model.months, label: 'Changes per month' })),
      h(Section, { title: model.coupling.strong.length > 0 ? 'Changes together with' : 'Often in the same commit' },
        coupled.length === 0
          ? h(Note, null, 'No other file changes with this one often enough to call it coupled.')
          : h('ul', { className: 'drx-list' }, coupled.map(partner => h('li', { key: partner.path },
            h(FileRow, { path: partner.path, exists: partner.exists, onOpen: onOpenFile, meta: `${percent(partner.degree)} · ${count(partner.shared)} commits` }))))),
      h(Section, { title: 'Recent commits' }, h(Commits, { commits: model.commits, withAuthor: true })))
  }

  function PersonDetail({ state, onRetry, onOpenFile }) {
    const model = useMemo(() => personModel(state.value), [state.value])
    if (state.phase === 'error') return h(Failure, { error: state.error, onRetry })
    if (state.phase !== 'ok') return h(Skeleton, { rows: 5 })
    if (model === null) return h(Note, { tone: 'warn' }, 'The host has no history for this contributor.')
    return h(Fragment, null,
      h('div', { className: 'drx-detail-head' },
        h('div', { className: 'drx-detail-name' }, model.name),
        model.bot ? h(Note, null, 'This identity looks like a bot or an automation account.') : null,
        model.aliases.length === 0 ? null : h('div', { className: 'drx-sub' }, `Also seen as ${model.aliases.join(', ')}`),
        model.emails.length === 0 ? null : h('div', { className: 'drx-sub' }, model.emails.join(' · '))),
      h('div', { className: 'drx-stats' },
        h(Stat, { label: 'Commits', value: count(model.commits) }),
        h(Stat, { label: 'Merges', value: count(model.merges) }),
        h(Stat, { label: 'Fixes', value: count(model.fixes) }),
        h(Stat, { label: 'First commit', value: model.first === '' ? '–' : model.first }),
        h(Stat, { label: 'Last commit', value: model.last === '' ? '–' : model.last })),
      h(Section, { title: 'Monthly commits' }, h(Monthly, { rows: model.months, label: 'Commits per month' })),
      h(Section, { title: 'Most changed files' },
        model.files.length === 0 ? h(Note, null, 'No files.') : h('ul', { className: 'drx-list' }, model.files.map(file => h('li', { key: file.path },
          h(FileRow, { path: file.path, exists: file.exists, onOpen: onOpenFile, meta: `${count(file.count)} changes` }))))),
      model.dirs.length === 0 ? null : h(Section, { title: 'Folders' },
        h('div', { className: 'drx-tags' }, model.dirs.map(folder => h('span', { key: folder.name, className: 'drx-tag' }, `${folder.name} ${count(folder.n)}`)))),
      h(Section, { title: 'Recent commits' }, h(Commits, { commits: model.recent })))
  }

  return { FileDetail, PersonDetail }
}
