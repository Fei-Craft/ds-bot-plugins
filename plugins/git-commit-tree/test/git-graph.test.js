import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createGitGraphLayoutModel,
  layoutGitGraphDetailed,
  DEFAULT_ROW_HEIGHT,
  DEFAULT_LANE_GAP,
  DEFAULT_LANE_PADDING,
} from '../ui/lib/git-graph.js'

const commit = (hash, parents = []) => ({ hash, parents })

test('a linear history stays on one lane', () => {
  const layout = layoutGitGraphDetailed([commit('a', ['b']), commit('b', ['c']), commit('c')])
  assert.deepEqual(
    layout.rows.map((row) => [row.hash, row.laneIndex]),
    [['a', 0], ['b', 0], ['c', 0]],
  )
  assert.equal(layout.laneCount, 1)
  assert.equal(layout.height, 2 * layout.rowHeight)
  assert.ok(layout.edges.every((edge) => edge.truncated === false))
})

test('a merge commit opens a lane for its side parent', () => {
  const layout = layoutGitGraphDetailed([
    commit('m', ['a', 'b']),
    commit('a', ['c']),
    commit('b', ['c']),
    commit('c'),
  ])
  assert.deepEqual(
    layout.rows.map((row) => [row.hash, row.laneIndex]),
    [['m', 0], ['a', 0], ['b', 1], ['c', 0]],
  )
  assert.equal(layout.laneCount, 2)
  const sideEdge = layout.edges.find((edge) => edge.fromHash === 'm' && edge.toHash === 'b')
  assert.deepEqual([sideEdge.fromLaneIndex, sideEdge.toLaneIndex, sideEdge.truncated], [0, 1, false])
})

test('a parent outside the loaded window leaves a truncated edge', () => {
  const layout = layoutGitGraphDetailed([commit('a', ['b']), commit('b', ['missing'])])
  assert.equal(layout.rows.length, 2)
  const truncated = layout.edges.filter((edge) => edge.truncated)
  assert.equal(truncated.length, 1)
  assert.equal(truncated[0].fromHash, 'b')
  assert.equal(truncated[0].toHash, 'missing')
})

test('a finished side branch hands its lane to the next one', () => {
  const layout = layoutGitGraphDetailed([
    commit('h', ['h1', 's1']),
    commit('h1', ['h2']),
    commit('s1'),
    commit('h2', ['h3', 's2']),
    commit('s2'),
    commit('h3'),
  ])
  const laneOf = (hash) => layout.rows.find((row) => row.hash === hash).laneIndex
  assert.equal(laneOf('s1'), 1)
  assert.equal(laneOf('s2'), 1)
  assert.equal(laneOf('h'), 0)
  assert.equal(layout.laneCount, 2)
})

test('the layout keeps its defaults and takes overrides', () => {
  const commits = [commit('a', ['b']), commit('b')]
  const layout = layoutGitGraphDetailed(commits)
  assert.equal(layout.rowHeight, DEFAULT_ROW_HEIGHT)
  assert.equal(layout.laneGap, DEFAULT_LANE_GAP)
  assert.equal(layout.rows[1].x, DEFAULT_LANE_PADDING)
  const tall = layoutGitGraphDetailed(commits, { rowHeight: 40, laneGap: 20 })
  assert.equal(tall.rowHeight, 40)
  assert.equal(tall.height, 40)
})

test('the raw model exposes one vertex per commit', () => {
  const model = createGitGraphLayoutModel([commit('a', ['b']), commit('b')])
  assert.deepEqual(model.vertices.map((vertex) => vertex.hash), ['a', 'b'])
  assert.equal(model.vertexByHash.get('b').parents.length, 0)
  assert.ok(Array.isArray(model.branchLines))
})
