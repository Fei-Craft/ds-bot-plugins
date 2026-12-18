// The list tabs: hotspots and risk, contributors, search results and the tech stack.

import { RISK_LENSES, peopleModel, riskModel } from './lib/report.js'
import { searchModel, techModel } from './lib/detail.js'
import { count, percent, plural } from './lib/format.js'

export function createLists(React, { parts }) {
  const { createElement: h, Fragment, useMemo } = React
  const { Chips, Failure, FileRow, Meter, Note, Resource, Section, Skeleton } = parts

  function RiskRows({ report, lens, onOpenFile }) {
    const rows = useMemo(() => riskModel(report, lens), [report, lens])
    if (rows.length === 0) return h(Note, null, lens === 'high' ? 'No file is both a hotspot and a bug magnet.' : 'The host lists nothing here.')
    return h('ul', { className: 'drx-list' }, rows.map(row => h('li', { key: row.path },
      h(FileRow, {
        path: row.path,
        exists: row.exists,
        onOpen: onOpenFile,
        meta: lens === 'high' ? `#${row.hotRank} hot · #${row.bugRank} bug` : `${count(row.count)} changes`,
      }),
      lens === 'high'
        ? h('div', { className: 'drx-row-foot' },
          h(Meter, { share: row.owner?.share ?? 0, tone: (row.owner?.share ?? 0) >= 0.8 ? 'warn' : undefined }),
          h('span', { className: 'drx-sub' }, row.owner === null ? 'No owner' : `${row.owner.name} · ${percent(row.owner.share)} of its changes`))
        : h(Meter, { share: row.share }))))
  }

  function Risk({ state, onRetry, lens, onLens, onOpenFile }) {
    return h(Fragment, null,
      h(Chips, { label: 'Risk list', items: RISK_LENSES, value: lens, onChange: onLens }),
      h(Resource, { state, onRetry }, h(RiskRows, { report: state.value, lens, onOpenFile })))
  }

  function PeopleRows({ report, onOpenPerson }) {
    const rows = useMemo(() => peopleModel(report), [report])
    if (rows.length === 0) return h(Note, null, 'The host lists no contributors.')
    return h(Fragment, null,
      h('div', { className: 'drx-sub' }, `${plural(rows.length, 'contributor')}, most commits first`),
      h('ul', { className: 'drx-list' }, rows.map(row => h('li', { key: row.name },
        h('button', { type: 'button', className: 'drx-row', title: row.name, onClick: () => onOpenPerson(row.name) },
          h('span', { className: 'drx-row-main' },
            h('span', { className: 'drx-row-name' }, `${row.rank}. ${row.name}${row.active ? ' · active' : ''}`),
            h('span', { className: 'drx-row-sub' }, `${row.first} → ${row.last} · ${count(row.recent)} commits in the last 12 months`)),
          h('span', { className: 'drx-row-meta' }, `${count(row.commits)} · ${percent(row.share, 1)}`)),
        h(Meter, { share: row.share })))))
  }

  function People({ state, onRetry, onOpenPerson }) {
    return h(Resource, { state, onRetry }, h(PeopleRows, { report: state.value, onOpenPerson }))
  }

  function SearchResults({ model, onOpenFile, onOpenPerson }) {
    if (model.files.length === 0 && model.people.length === 0) return h(Note, null, 'Nothing matches.')
    return h(Fragment, null,
      model.people.length === 0 ? null : h(Section, { title: 'Contributors' },
        h('ul', { className: 'drx-list' }, model.people.map(person => h('li', { key: person.name },
          h('button', { type: 'button', className: 'drx-row', onClick: () => onOpenPerson(person.name) },
            h('span', { className: 'drx-row-main' }, h('span', { className: 'drx-row-name' }, person.name)),
            h('span', { className: 'drx-row-meta' }, `${count(person.commits)} commits`)))))),
      model.files.length === 0 ? null : h(Section, { title: 'Files' },
        h('ul', { className: 'drx-list' }, model.files.map(file => h('li', { key: file.path },
          h(FileRow, { path: file.path, exists: file.exists, onOpen: onOpenFile, meta: `${count(file.count)} changes` }))))))
  }

  function Search({ state, query, onQuery, onOpenFile, onOpenPerson, onRetry }) {
    const model = useMemo(() => searchModel(state.value), [state.value])
    const typed = query.trim() !== ''
    let results
    if (!typed) results = h(Note, null, 'Type part of a file path or a contributor name.')
    else if (state.phase === 'error') results = h(Failure, { error: state.error, onRetry })
    else if (state.phase !== 'ok') results = h(Skeleton, { rows: 3 })
    else results = h(SearchResults, { model, onOpenFile, onOpenPerson })
    return h(Fragment, null,
      h('input', {
        type: 'search',
        className: 'drx-search',
        value: query,
        placeholder: 'Search files and contributors…',
        'aria-label': 'Search files and contributors',
        onChange: event => onQuery(event.target.value),
      }),
      results,
      typed && state.phase === 'loading' ? h('div', { className: 'drx-sub', role: 'status' }, 'Searching…') : null)
  }

  function Tech({ state, onRetry }) {
    const model = useMemo(() => techModel(state.value), [state.value])
    if (state.phase === 'error') return h(Failure, { error: state.error, onRetry })
    if (state.phase !== 'ok') return h(Skeleton, { rows: 4 })
    if (model === null || model.empty) return h(Note, null, 'The host detected no languages, frameworks or tooling in this repository.')
    return h(Fragment, null,
      model.languages.length === 0 ? null : h(Section, { title: 'Languages' },
        h('ul', { className: 'drx-list' }, model.languages.slice(0, 12).map(language => h('li', { key: language.name },
          h('div', { className: 'drx-row' },
            h('span', { className: 'drx-row-main' }, h('span', { className: 'drx-row-name' }, language.name)),
            h('span', { className: 'drx-row-meta' }, `${count(language.files)} · ${percent(language.share, 1)}`)),
          h(Meter, { share: language.share }))))),
      model.groups.map(group => h(Section, { key: group.category, title: group.category },
        h('div', { className: 'drx-tags' }, group.items.map(item => h('span', { key: item.name, className: 'drx-tag', title: item.evidence.join('\n') }, item.name))))),
      model.packageManagers.length === 0 ? null : h(Section, { title: 'Package managers' },
        h('div', { className: 'drx-tags' }, model.packageManagers.map(manager => h('span', { key: manager.name, className: 'drx-tag' }, manager.name)))),
      model.docs.length === 0 ? null : h(Section, { title: 'Docs and data files' },
        h('div', { className: 'drx-tags' }, model.docs.map(doc => h('span', { key: doc.name, className: 'drx-tag' }, `${doc.name} ${count(doc.files)}`)))),
      model.otherDeps.length === 0 ? null : h(Section, { title: 'Other dependencies' },
        h('div', { className: 'drx-tags' }, model.otherDeps.map(dep => h('span', { key: dep.name, className: 'drx-tag' }, dep.name)))),
      h('div', { className: 'drx-sub' }, `${count(model.files)} files at HEAD · ${count(model.packages)} package manifests read`))
  }

  return { Risk, People, Search, Tech }
}
