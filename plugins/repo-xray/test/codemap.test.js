import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tileBackground } from '../ui/map.js'
import {
  LENSES, RANGES, SIZES, blockLabel, blockWeight, crumbsOf, lensHint, mapModel, normalizeMap, parentOf, tileCaption,
} from '../ui/lib/codemap.js'

const DAY = 86_400
const START = 1_767_225_600 - 100 * DAY
const LATEST = START + 200 * DAY

const map = {
  focus: '',
  size: 'files',
  range: 'all',
  since: null,
  start: START,
  latest: LATEST,
  cutoff: LATEST - 90 * DAY,
  months: ['2025-09'],
  totals: { files: 14, churn: 65, bug: 12, delChurn: 3, delBug: 0, commits: 20 },
  authors: ['Ada', 'Bo'],
  blocks: [
    { path: 'src', name: 'src', kind: 'dir', group: '', zoom: 'src', files: 6, churn: 40, bug: 10, risk: 1, last: LATEST, owners: [[0, 30], [1, 10]], loss: 0.25 },
    { path: 'docs', name: 'docs', kind: 'dir', group: '', zoom: 'docs', files: 3, churn: 0, bug: 0, risk: 0, last: null, owners: [], loss: null },
    { path: 'README.md', name: 'README.md', kind: 'file', group: '', zoom: null, files: 1, churn: 20, bug: 2, risk: 0, last: START + 100 * DAY, owners: [[1, 20]], loss: 1 },
    { path: '', name: '其他 4 项', kind: 'other', group: '', zoom: null, files: 4, churn: 5, bug: 0, risk: 0, last: START + 40 * DAY, owners: [[0, 5]], loss: 0, items: [['a.txt', 'file', 1], ['b', 'dir', 3]] },
  ],
  pairs: [{ from: 0, to: 2, degree: 0.5, shared: 6, kind: 'normal' }, { from: 0, to: 9, degree: 1, shared: 9, kind: 'normal' }],
}

test('the controls are the ones the host understands', () => {
  assert.deepEqual(LENSES.map(lens => lens.id), ['heat', 'bug', 'owner', 'last', 'loss'])
  assert.deepEqual(SIZES.map(size => size.id), ['files', 'churn'])
  assert.deepEqual(RANGES.map(range => range.id), ['all', '3', '6', '12'])
  assert.equal(lensHint('bug'), 'Darker means a larger share of the changes were fixes.')
  assert.equal(lensHint('nope'), '')
})

test('a folded block is labelled in English with the count the host gave', () => {
  assert.equal(blockLabel({ kind: 'other', name: '其他 4 项', path: '' }), 'Other (4)')
  assert.equal(blockLabel({ kind: 'other', name: 'Other', path: '' }), 'Other')
  assert.equal(blockLabel({ kind: 'dir', name: 'src', path: 'src' }), 'src')
  assert.equal(blockLabel({ kind: 'file', name: '', path: 'a/b.js' }), 'b.js')
})

test('the breadcrumb leads from the repository down to the focus', () => {
  assert.deepEqual(crumbsOf('src/host'), [{ label: 'Repository', focus: '' }, { label: 'src', focus: 'src' }, { label: 'host', focus: 'src/host' }])
  assert.deepEqual(crumbsOf(''), [{ label: 'Repository', focus: '' }])
  assert.equal(parentOf('src/host'), 'src')
  assert.equal(parentOf('src'), '')
  assert.equal(parentOf(''), '')
})

test('an answer that is not a map is not a map', () => {
  assert.equal(normalizeMap(null), null)
  assert.equal(mapModel(null), null)
  assert.equal(mapModel({}), null)
})

test('blocks become tiles sized by files, in the order the host sent them', () => {
  const model = mapModel(map, 'heat')
  assert.deepEqual(model.tiles.map(tile => tile.path), ['src', 'docs', 'README.md', ''])
  assert.deepEqual(model.empty, [])
  assert.deepEqual(model.tiles.map(tile => tile.weight), [6, 3, 1, 4])
  assert.equal(model.tiles[3].name, 'Other (4)')
  assert.deepEqual(model.tiles[3].items, [{ path: 'a.txt', kind: 'file', files: 1 }, { path: 'b', kind: 'dir', files: 3 }])
  assert.deepEqual(model.totals, { files: 14, churn: 65, bug: 12, delChurn: 3, commits: 20 })
  assert.deepEqual(model.pairs, [{ from: 'src', to: 'README.md', degree: 0.5, shared: 6, kind: 'normal' }])
  // Heat is the churn of a block against the busiest block.
  assert.deepEqual(model.tiles.map(tile => tile.value), [1, 0, 0.5, 0.125])
})

test('sizing by churn weighs the changes in the range and leaves out what did not change', () => {
  assert.equal(blockWeight({ files: 6, churn: 40 }, 'files'), 6)
  assert.equal(blockWeight({ files: 6, churn: 40 }, 'churn'), 40)
  const model = mapModel({ ...map, size: 'churn' }, 'heat')
  assert.deepEqual(model.tiles.map(tile => tile.path), ['src', 'README.md', ''])
  assert.deepEqual(model.tiles.map(tile => tile.weight), [40, 20, 5])
  assert.deepEqual(model.empty.map(tile => tile.path), ['docs'])
})

test('every lens is a share, and nothing where the block has nothing to show', () => {
  assert.deepEqual(mapModel(map, 'bug').tiles.map(tile => tile.value), [0.25, null, 0.1, 0])
  assert.deepEqual(mapModel(map, 'last').tiles.map(tile => tile.value), [1, null, 0.5, 0.2])
  assert.deepEqual(mapModel(map, 'loss').tiles.map(tile => tile.value), [0.25, null, 1, 0])
  for (const lens of ['bug', 'last', 'loss']) {
    assert.equal(mapModel({ ...map, size: 'churn' }, lens).empty[0].value, null, `${lens} has nothing to show for a block without changes`)
  }
})

test('the owner lens names the top owner and ranks the colours by who owns most', () => {
  const model = mapModel(map, 'owner')
  assert.deepEqual(model.owners, ['Ada', 'Bo'])
  assert.deepEqual(model.tiles.map(tile => tile.owner), [{ name: 'Ada', commits: 30 }, null, { name: 'Bo', commits: 20 }, { name: 'Ada', commits: 5 }])
  assert.deepEqual(model.tiles.map(tile => tile.tone), [0, null, 1, 0])
  const quiet = mapModel({ ...map, size: 'churn' }, 'owner').empty[0]
  assert.equal(quiet.owner, null)
  assert.equal(quiet.tone, null)
})

test('an owner beyond the five legend colours keeps the default background', () => {
  const authors = ['Ada', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus']
  const many = {
    ...map,
    authors,
    blocks: authors.map((name, index) => ({
      path: `${name}.js`, name: `${name}.js`, kind: 'file', group: '', zoom: null,
      files: 10 - index, churn: 10 - index, bug: 0, risk: 0, last: LATEST, owners: [[index, 10 - index]], loss: null,
    })),
  }
  const model = mapModel(many, 'owner')
  assert.deepEqual(model.tiles.map(tile => tile.tone), [0, 1, 2, 3, 4, 5, 6])
  const backgrounds = model.tiles.map(tile => tileBackground({ ...tile, lens: 'owner' }))
  for (const background of backgrounds) {
    assert.equal(typeof background === 'string' && background.includes('undefined'), false, 'no background names a colour that is not there')
  }
  assert.match(backgrounds[0], /color-mix\(in srgb, var\(--bt-accent/)
  assert.equal(backgrounds[5], undefined, 'the sixth owner falls back to the default background')
  assert.equal(backgrounds[6], undefined)
  assert.equal(tileBackground({ lens: 'owner', tone: null }), undefined)
  assert.equal(tileBackground({ lens: 'owner', tone: -1 }), undefined)
})

test('a tile caption says what the lens shows', () => {
  const [src, , readme] = mapModel(map, 'heat').tiles
  assert.equal(tileCaption(src, 'heat'), '40 changes')
  assert.equal(tileCaption(src, 'bug'), '25% fixes')
  assert.equal(tileCaption(src, 'owner'), 'Ada')
  assert.equal(tileCaption(readme, 'last'), '2026-01-01')
  assert.equal(tileCaption(readme, 'loss'), '100% lost')
  assert.equal(tileCaption({ churn: 0, bug: 0 }, 'bug'), '')
  assert.equal(tileCaption({ owner: null }, 'owner'), 'No owner')
  assert.equal(tileCaption({ loss: null }, 'loss'), '')
})
