// View model over the host's `repo-analysis-map` answer: the blocks of one focus as tiles.
// Pure: an answer in, plain data out.

import { baseName, clamp01, count, dateLabel, isNum, percent } from './format.js'

// The sidebar is narrow, so the host is asked for fewer blocks than a full window shows.
export const MAP_BLOCKS = 28

export const LENSES = Object.freeze([
  { id: 'heat', label: 'Heat', hint: 'Darker means more changes in the range.' },
  { id: 'bug', label: 'Bug share', hint: 'Darker means a larger share of the changes were fixes.' },
  { id: 'owner', label: 'Owner', hint: 'Each block takes the colour of the person who changed it most in the range.' },
  { id: 'last', label: 'Last change', hint: 'Darker means changed more recently.' },
  { id: 'loss', label: 'Knowledge loss', hint: 'Darker means more of the history belongs to people who went inactive.' },
])

export const SIZES = Object.freeze([
  { id: 'files', label: 'Files' },
  { id: 'churn', label: 'Churn' },
])

export const RANGES = Object.freeze([
  { id: 'all', label: 'All time' },
  { id: '3', label: '3 months' },
  { id: '6', label: '6 months' },
  { id: '12', label: '12 months' },
])

const num = value => (isNum(value) ? value : 0)
const list = value => (Array.isArray(value) ? value : [])
const text = value => (typeof value === 'string' ? value : '')

export function lensHint(lens) {
  return LENSES.find(item => item.id === lens)?.hint ?? ''
}

// The host names a folded block in its own language and puts the count in that name.
export function blockLabel(block) {
  if (block.kind !== 'other') return text(block.name) || baseName(block.path) || block.path
  const found = /(\d+)/.exec(text(block.name))
  return found === null ? 'Other' : `Other (${found[1]})`
}

export function parentOf(focus) {
  const at = focus.lastIndexOf('/')
  return at < 0 ? '' : focus.slice(0, at)
}

export function crumbsOf(focus) {
  const crumbs = [{ label: 'Repository', focus: '' }]
  let path = ''
  for (const part of focus === '' ? [] : focus.split('/')) {
    path = path === '' ? part : `${path}/${part}`
    crumbs.push({ label: part, focus: path })
  }
  return crumbs
}

export function normalizeMap(view) {
  if (view === null || typeof view !== 'object' || !Array.isArray(view.blocks)) return null
  return {
    focus: text(view.focus),
    size: view.size === 'churn' ? 'churn' : 'files',
    range: text(view.range) || 'all',
    start: num(view.start),
    latest: num(view.latest),
    authors: list(view.authors).map(text),
    totals: {
      files: num(view.totals?.files),
      churn: num(view.totals?.churn),
      bug: num(view.totals?.bug),
      delChurn: num(view.totals?.delChurn),
      commits: num(view.totals?.commits),
    },
    // A folded block carries the path of its parent, which is empty at the repository root.
    blocks: view.blocks.filter(block => block !== null && typeof block === 'object' && typeof block.path === 'string'),
    pairs: list(view.pairs).filter(pair => pair !== null && typeof pair === 'object'),
  }
}

export function blockWeight(block, size) {
  return size === 'churn' ? num(block.churn) : num(block.files)
}

function topOwner(block, authors) {
  const first = list(block.owners)[0]
  const name = Array.isArray(first) ? text(authors[first[0]]) : ''
  return name === '' ? null : { name, commits: num(first[1]) }
}

// Every lens is a 0..1 intensity, or null where the block has nothing to show.
function lensValue(lens, block, span) {
  const churn = num(block.churn)
  if (lens === 'bug') return churn > 0 ? num(block.bug) / churn : null
  if (lens === 'last') {
    const last = num(block.last)
    return last > 0 && span.latest > span.start ? clamp01((last - span.start) / (span.latest - span.start)) : null
  }
  if (lens === 'loss') return isNum(block.loss) ? clamp01(block.loss) : null
  return span.maxChurn > 0 ? churn / span.maxChurn : null
}

function ownerOrder(blocks, authors) {
  const totals = new Map()
  for (const block of blocks) {
    for (const entry of list(block.owners)) {
      if (Array.isArray(entry)) totals.set(entry[0], (totals.get(entry[0]) ?? 0) + num(entry[1]))
    }
  }
  return [...totals.entries()]
    .map(([index, total]) => ({ name: text(authors[index]), total }))
    .filter(owner => owner.name !== '')
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .map(owner => owner.name)
}

export function mapModel(view, lens = 'heat') {
  const map = normalizeMap(view)
  if (map === null) return null
  const owners = ownerOrder(map.blocks, map.authors)
  const span = {
    start: map.start,
    latest: map.latest,
    maxChurn: map.blocks.reduce((most, block) => Math.max(most, num(block.churn)), 0),
  }
  const tiles = []
  const empty = []
  map.blocks.forEach((block, index) => {
    const owner = topOwner(block, map.authors)
    const tile = {
      id: `${index}:${block.path}`,
      index,
      path: block.path,
      name: blockLabel(block),
      kind: text(block.kind),
      zoom: text(block.zoom) === '' ? null : block.zoom,
      files: num(block.files),
      churn: num(block.churn),
      bug: num(block.bug),
      risk: num(block.risk),
      owner,
      lastDate: dateLabel(block.last),
      loss: isNum(block.loss) ? clamp01(block.loss) : null,
      weight: blockWeight(block, map.size),
      value: lensValue(lens, block, span),
      tone: owner === null ? null : owners.indexOf(owner.name),
      items: list(block.items)
        .filter(Array.isArray)
        .map(([path, kind, files]) => ({ path: text(path), kind: text(kind), files: num(files) }))
        .filter(item => item.path !== ''),
    }
    if (tile.weight > 0) tiles.push(tile)
    else empty.push(tile)
  })
  const nameOf = index => (map.blocks[index] === undefined ? '' : blockLabel(map.blocks[index]))
  return {
    focus: map.focus,
    size: map.size,
    range: map.range,
    totals: map.totals,
    lens,
    tiles,
    empty,
    owners,
    pairs: map.pairs
      .map(pair => ({
        from: nameOf(pair.from),
        to: nameOf(pair.to),
        degree: num(pair.degree),
        shared: num(pair.shared),
        kind: text(pair.kind),
      }))
      .filter(pair => pair.from !== '' && pair.to !== ''),
  }
}

// The second line of a tile: what the current lens says about that block.
export function tileCaption(tile, lens) {
  if (lens === 'bug') return tile.churn > 0 ? `${percent(tile.bug / tile.churn)} fixes` : ''
  if (lens === 'owner') return tile.owner === null ? 'No owner' : tile.owner.name
  if (lens === 'last') return tile.lastDate
  if (lens === 'loss') return tile.loss === null ? '' : `${percent(tile.loss)} lost`
  return `${count(tile.churn)} changes`
}
