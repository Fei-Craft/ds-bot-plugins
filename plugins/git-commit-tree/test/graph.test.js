import test from 'node:test'
import assert from 'node:assert/strict'
import { buildGraph } from '../ui/lib/graph.js'

const hostCommits = [
  { sha: 'm', parents: ['a', 'b'], subject: 'merge' },
  { sha: 'a', parents: ['c'] },
  { sha: 'b', parents: ['c'] },
  { sha: 'c', parents: [] },
]

test('buildGraph returns a row per commit, each with a lane', () => {
  const graph = buildGraph(hostCommits)
  assert.equal(graph.rows.length, hostCommits.length)
  assert.deepEqual(graph.rows.map((row) => row.hash), ['m', 'a', 'b', 'c'])
  assert.ok(graph.rows.every((row) => Number.isInteger(row.laneIndex)))
  assert.deepEqual(graph.rows.map((row) => row.y), [0, graph.rowHeight, 2 * graph.rowHeight, 3 * graph.rowHeight])
})

test('buildGraph lane count matches the widest row', () => {
  const graph = buildGraph(hostCommits)
  const widest = Math.max(...graph.rows.map((row) => row.laneIndex))
  assert.equal(widest, 1)
  assert.equal(graph.laneCount, widest + 1)
  assert.ok(graph.width > 0)
  assert.equal(graph.height, (hostCommits.length - 1) * graph.rowHeight)
})

test('buildGraph maps each sha to its lane', () => {
  const graph = buildGraph(hostCommits)
  assert.ok(graph.laneOf instanceof Map)
  assert.deepEqual([...graph.laneOf.entries()], [['m', 0], ['a', 0], ['b', 1], ['c', 0]])
})

test('buildGraph carries the layout edges, paths and lane segments', () => {
  const graph = buildGraph(hostCommits)
  assert.equal(graph.edges.length, 4)
  assert.ok(graph.paths.length > 0)
  assert.ok(graph.laneSegments.length > 0)
  assert.ok(graph.edges.every((edge) => typeof edge.path === 'string' && edge.path.startsWith('M ')))
})

test('buildGraph reads rows without a parents list as roots', () => {
  const graph = buildGraph([{ sha: 'a' }, { sha: 'b', parents: null }])
  assert.equal(graph.rows.length, 2)
  assert.equal(graph.edges.length, 0)
  assert.equal(graph.laneCount, 1)
})

test('a parent that points back up the window is dropped, not followed', () => {
  const graph = buildGraph([
    { sha: 'c1', parents: ['c0'] },
    { sha: 'c0', parents: [] },
    { sha: 'c2', parents: ['c1'] },
  ])
  assert.deepEqual(graph.rows.map((row) => row.hash), ['c1', 'c0', 'c2'])
  assert.equal(graph.edges.some((edge) => edge.fromHash === 'c2' && edge.toHash === 'c1'), false)
})

test('a half-row padding puts every lane path on a row centre', () => {
  const rowHeight = 34
  const graph = buildGraph(hostCommits, { rowHeight, topPadding: rowHeight / 2, bottomPadding: rowHeight / 2 })
  const ys = graph.rows.map((row) => row.y)
  assert.deepEqual(ys, [17, 51, 85, 119])
  assert.equal(graph.height, hostCommits.length * rowHeight)
  assert.ok(graph.paths.length > 0)
  for (const path of graph.paths) {
    const fromY = Number(path.path.split(' ')[2])
    assert.ok(ys.includes(fromY), `a lane path starts at ${fromY}, which is not a row centre`)
  }
})

test('buildGraph accepts an empty log', () => {
  const graph = buildGraph([])
  assert.deepEqual(graph.rows, [])
  assert.equal(graph.laneCount, 1)
  assert.equal(graph.height, 0)
})
