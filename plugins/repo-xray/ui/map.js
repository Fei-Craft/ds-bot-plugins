// The Map tab: a treemap of the focus folder; a folder block drills in, a file block opens.

import { LENSES, RANGES, SIZES, crumbsOf, lensHint, mapModel, parentOf, tileCaption } from './lib/codemap.js'
import { baseName, count, dirName, percent, plural } from './lib/format.js'
import { fitTreemap } from './lib/treemap.js'

// A block thinner than this in pixels can be neither read nor clicked, so it is listed instead.
const MIN_TILE = 10

const OWNER_TONES = [
  'var(--bt-accent, #4d6bfe)',
  'var(--bt-green, #00c972)',
  'var(--bt-star, #ff9800)',
  'var(--bt-danger, #e02135)',
  'var(--bt-warn, #8a5a00)',
]

// A tint over the card, so the tile keeps its text readable in the light and the dark theme.
function tint(color, share) {
  return `color-mix(in srgb, ${color} ${share}%, transparent)`
}

export function tileBackground(tile) {
  if (tile.lens === 'owner') {
    // Only the first five owners have a colour, as the legend shows; the rest keep the default.
    const tone = tile.tone !== null && tile.tone >= 0 ? (OWNER_TONES[tile.tone] ?? null) : null
    return tone === null ? undefined : tint(tone, 42)
  }
  return tile.value === null ? undefined : tint('var(--bt-accent, #4d6bfe)', Math.round(12 + tile.value * 58))
}

function tileTitle(tile) {
  const parts = [tile.path === '' ? tile.name : tile.path, plural(tile.files, 'file'), `${count(tile.churn)} changes`]
  if (tile.churn > 0) parts.push(`${percent(tile.bug / tile.churn)} fixes`)
  if (tile.owner !== null) parts.push(`top owner ${tile.owner.name}`)
  if (tile.lastDate !== '') parts.push(`last change ${tile.lastDate}`)
  return parts.join(' · ')
}

export function createCodeMap(React, { parts }) {
  const { createElement: h, Fragment, useLayoutEffect, useMemo, useState } = React
  const { Chips, Failure, FileRow, Note, Section, Skeleton } = parts

  // The sidebar is resizable, and what fits in a tile depends on its width in pixels.
  // The box is held in state, so every node the map draws is measured and observed, including
  // the one a drill-down builds after its answer arrives.
  function useWidth() {
    const [node, setNode] = useState(null)
    const [width, setWidth] = useState(0)
    useLayoutEffect(() => {
      if (node === null) return undefined
      const measure = () => setWidth(current => {
        const next = Math.round(node.clientWidth ?? 0)
        return current === next ? current : next
      })
      measure()
      if (typeof ResizeObserver !== 'function') return undefined
      const observer = new ResizeObserver(measure)
      observer.observe(node)
      return () => observer.disconnect()
    }, [node])
    return [setNode, width]
  }

  function tileNode(tile, width, height, { view, onView, onOpenFile }) {
    const pixels = { w: tile.rect.w * width, h: tile.rect.h * height }
    const caption = tileCaption(tile, tile.lens)
    const text = [
      pixels.w >= 34 && pixels.h >= 14 ? h('span', { key: 'name', className: 'drx-tile-name' }, tile.name) : null,
      pixels.w >= 52 && pixels.h >= 28 && caption !== '' ? h('span', { key: 'sub', className: 'drx-tile-sub' }, caption) : null,
    ]
    const style = {
      left: `${tile.rect.x * 100}%`,
      top: `${tile.rect.y * 100}%`,
      width: `${tile.rect.w * 100}%`,
      height: `${tile.rect.h * 100}%`,
      background: tileBackground(tile),
    }
    const open = tile.kind === 'file'
      ? () => onOpenFile(tile.path)
      : tile.zoom === null ? null : () => onView({ ...view, focus: tile.zoom })
    if (open === null) return h('span', { key: tile.id, className: 'drx-tile', 'data-kind': tile.kind, style, title: tileTitle(tile) }, text)
    return h('button', {
      key: tile.id,
      type: 'button',
      className: 'drx-tile',
      'data-kind': tile.kind,
      style,
      title: tileTitle(tile),
      'aria-label': tileTitle(tile),
      onClick: open,
    }, text)
  }

  // One block below the map: a file opens, a folder drills in.
  function entryRow({ path, kind, files }, actions) {
    const meta = plural(files, 'file')
    if (kind === 'file') return h(FileRow, { path, onOpen: actions.onOpenFile, meta })
    return h('button', { type: 'button', className: 'drx-row', onClick: () => actions.onView({ ...actions.view, focus: path }) },
      h('span', { className: 'drx-row-main' },
        h('span', { className: 'drx-row-name' }, baseName(path)),
        h('span', { className: 'drx-row-sub' }, dirName(path) || 'repository root')),
      h('span', { className: 'drx-row-meta' }, meta))
  }

  function legend(model) {
    if (model.lens !== 'owner') {
      return [h('span', { key: 'less' }, 'less'), h('span', { key: 'ramp', className: 'drx-ramp' }), h('span', { key: 'more' }, 'more')]
    }
    return model.owners.slice(0, OWNER_TONES.length).map((name, index) => h('span', { key: name, className: 'drx-legend-item' },
      h('span', { className: 'drx-swatch', style: { background: tint(OWNER_TONES[index], 42) } }), name))
  }

  return function CodeMap({ state, view, lens, onView, onLens, onOpenFile, onRetry }) {
    const [bindBox, width] = useWidth()
    const model = useMemo(() => mapModel(state.value, lens), [state.value, lens])
    const pixels = width === 0 ? 320 : width
    const height = width === 0 ? 240 : Math.min(420, Math.max(180, Math.round(width * 0.8)))
    const { placed, small } = useMemo(() => {
      if (model === null) return { placed: [], small: [] }
      const tiles = new Map(model.tiles.map(tile => [tile.id, tile]))
      const { rects, dropped } = fitTreemap(model.tiles, { width: pixels, height, min: MIN_TILE })
      return {
        placed: rects.map(rect => ({ ...tiles.get(rect.id), lens, rect })),
        // A folded block lists its own items below, so only a file or a folder is listed here.
        small: dropped.map(id => tiles.get(id)).filter(tile => tile !== undefined && (tile.kind === 'file' || tile.zoom !== null)),
      }
    }, [model, lens, pixels, height])

    const controls = h('div', { className: 'drx-controls' },
      h(Chips, { label: 'Block size', items: SIZES, value: view.size, onChange: size => onView({ ...view, size }) }),
      h(Chips, { label: 'Range', items: RANGES, value: view.range, onChange: range => onView({ ...view, range }) }),
      h(Chips, { label: 'Lens', items: LENSES, value: lens, onChange: onLens }))

    // The trail follows where the user is going, so it is there while the folder loads.
    const trail = h('nav', { className: 'drx-crumbs', 'aria-label': 'Code map location' },
      crumbsOf(view.focus).flatMap((crumb, index, all) => [
        index === 0 ? null : h('span', { key: `${crumb.focus}/`, className: 'drx-crumb-sep', 'aria-hidden': true }, '/'),
        index === all.length - 1
          ? h('span', { key: crumb.focus, className: 'drx-crumb', 'aria-current': 'true' }, crumb.label)
          : h('button', { key: crumb.focus, type: 'button', className: 'drx-crumb', onClick: () => onView({ ...view, focus: crumb.focus }) }, crumb.label),
      ]))

    if (state.phase === 'error') return h(Fragment, null, controls, trail, h(Failure, { error: state.error, onRetry }))
    if (model === null) {
      if (state.phase !== 'ok') return h(Fragment, null, controls, trail, h(Skeleton, { rows: 5 }))
      return h(Fragment, null, controls, trail,
        h(Note, { tone: 'warn' },
          'This folder is not in HEAD any more.',
          view.focus === '' ? null : h('button', { type: 'button', className: 'drx-btn', onClick: () => onView({ ...view, focus: parentOf(view.focus) }) }, 'Go up')))
    }

    const actions = { view, onView, onOpenFile }
    const folded = model.tiles.filter(tile => tile.kind === 'other' && tile.zoom === null && tile.items.length > 0)
    const quiet = model.empty.filter(tile => tile.kind === 'file')
    return h(Fragment, null,
      controls,
      trail,
      h('div', { className: 'drx-sub' }, [
        `${count(model.totals.files)} files`,
        `${count(model.totals.churn)} changes`,
        `${count(model.totals.bug)} fixes`,
        model.totals.delChurn > 0 ? `${count(model.totals.delChurn)} more in files that left HEAD` : null,
      ].filter(Boolean).join(' · ')),
      h('div', { className: 'drx-map', ref: bindBox, style: { height: `${height}px` } },
        placed.map(tile => tileNode(tile, pixels, height, actions))),
      h('div', { className: 'drx-legend' }, legend(model)),
      h('div', { className: 'drx-sub' }, lensHint(lens)),

      folded.map(tile => h(Section, { key: tile.id, title: tile.name },
        h('ul', { className: 'drx-list' }, tile.items.map(item => h('li', { key: item.path }, entryRow(item, actions)))))),

      small.length === 0 ? null : h(Section, { title: 'Too small to draw' },
        h('ul', { className: 'drx-list' }, small.map(tile => h('li', { key: tile.id },
          entryRow({ path: tile.kind === 'file' ? tile.path : tile.zoom, kind: tile.kind === 'file' ? 'file' : 'dir', files: tile.files }, actions))))),

      quiet.length === 0 ? null : h(Section, { title: 'No changes in this range' },
        h('ul', { className: 'drx-list' }, quiet.map(tile => h('li', { key: tile.id },
          h(FileRow, { path: tile.path, onOpen: onOpenFile, meta: plural(tile.files, 'file') }))))),

      model.pairs.length === 0 ? null : h(Section, { title: 'Changed together' },
        h('ul', { className: 'drx-list' }, model.pairs.slice(0, 6).map((pair, index) => h('li', { key: index, className: 'drx-pair' },
          h('span', { className: 'drx-row-name' }, `${pair.from} ↔ ${pair.to}`),
          h('span', { className: 'drx-row-meta' }, `${percent(pair.degree)} · ${count(pair.shared)} commits`))))))
  }
}
