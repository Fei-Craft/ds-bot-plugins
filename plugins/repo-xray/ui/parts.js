// Small presentational pieces every section shares.

import { CANCELLED } from './api.js'
import { baseName, clamp01, dirName, textOf } from './lib/format.js'

export function createParts(React) {
  const { createElement: h, Fragment } = React

  function Skeleton({ rows = 3 }) {
    return h('div', { className: 'drx-skeleton', role: 'status', 'aria-label': 'Loading' },
      Array.from({ length: rows }, (_, index) => h('span', { key: index, className: 'drx-skeleton-bar', style: { width: `${100 - index * 12}%` } })))
  }

  function Note({ tone, role, children }) {
    return h('div', { className: 'drx-note', 'data-tone': tone, role }, ...[].concat(children))
  }

  // A repository without commits reaches the panel as `bot/invalid` from the git branch and as
  // `bot/refused` from the model branch, both carrying the host's own sentence.
  const EMPTY_REPO = /no commits yet/i
  // A read that was cancelled, that ran out of time or that the host refused for its size is a
  // state of the request, not something to alarm the user about.
  const PLAIN_CODES = new Set([CANCELLED, 'bot/aborted', 'bot/timeout', 'bot/too-large'])

  function isEmptyRepo(error) {
    const code = error?.code
    if (code === 'empty') return true
    return (code === 'bot/invalid' || code === 'bot/refused') && EMPTY_REPO.test(textOf(error))
  }

  function Failure({ error, onRetry }) {
    if (isEmptyRepo(error)) return h(Note, null, 'This repository has no commits yet.')
    if (PLAIN_CODES.has(error?.code)) return h(Note, null, textOf(error))
    return h(Note, { tone: 'warn', role: 'alert' },
      textOf(error),
      onRetry === undefined ? null : h('button', { type: 'button', className: 'drx-btn', onClick: onRetry }, 'Retry'))
  }

  // One place decides what a request's phase looks like: skeleton, failure, or the answer.
  function Resource({ state, onRetry, children }) {
    if (state.phase === 'error') return h(Failure, { error: state.error, onRetry })
    if (state.phase !== 'ok') return h(Skeleton, { rows: 4 })
    return h(Fragment, null, ...[].concat(children))
  }

  function Section({ title, children }) {
    return h('section', { className: 'drx-section' },
      h('h3', { className: 'drx-h' }, title),
      ...[].concat(children))
  }

  function Chips({ label, items, value, onChange }) {
    return h('div', { className: 'drx-chips', role: 'group', 'aria-label': label },
      items.map(item => h('button', {
        key: item.id,
        type: 'button',
        className: 'drx-chip',
        'aria-pressed': item.id === value,
        onClick: () => onChange(item.id),
      }, item.label)))
  }

  function Meter({ share, tone }) {
    return h('span', { className: 'drx-meter', 'aria-hidden': true },
      h('span', { className: 'drx-meter-fill', 'data-tone': tone, style: { width: `${Math.round(clamp01(share) * 100)}%` } }))
  }

  function Stat({ label, value }) {
    return h('div', { className: 'drx-stat' },
      h('span', { className: 'drx-stat-value', title: value }, value),
      h('span', { className: 'drx-stat-label' }, label))
  }

  // One file as a button: its own name, its folder, and whatever the caller measured.
  function FileRow({ path, meta = '', exists = true, onOpen }) {
    const folder = dirName(path)
    return h('button', { type: 'button', className: 'drx-row', title: path, onClick: () => onOpen(path) },
      h('span', { className: 'drx-row-main' },
        h('span', { className: 'drx-row-name' }, baseName(path)),
        h('span', { className: 'drx-row-sub' }, folder === '' ? 'repository root' : folder)),
      h('span', { className: 'drx-row-meta' }, exists ? meta : `${meta === '' ? '' : `${meta} · `}deleted`))
  }

  return { Skeleton, Note, Failure, Resource, Section, Chips, Meter, Stat, FileRow }
}
