import { layoutGitGraphDetailed } from './git-graph.js'

// The host rows carry `sha`; the layout wants `hash`. The rows it returns keep
// `hash`, which is that same sha.
//
// The layout walks a window from newest to oldest and expects every parent to sit below
// its commit. A parent that points back up at an earlier row makes its algorithm spin
// forever, so such a parent is dropped here: the commit then draws like one whose parent
// is not loaded, which is what an edge to an earlier row would have to be anyway.
function toLayoutCommits(commits) {
  const rowOf = new Map()
  commits.forEach((commit, index) => {
    if (!rowOf.has(commit.sha)) rowOf.set(commit.sha, index)
  })
  return commits.map((commit, index) => ({
    hash: commit.sha,
    parents: (Array.isArray(commit.parents) ? commit.parents : [])
      .filter((parent) => {
        const at = rowOf.get(parent)
        return at === undefined || at > index
      }),
  }))
}

export function buildGraph(commits, options = {}) {
  const source = Array.isArray(commits) ? commits : []
  const layout = layoutGitGraphDetailed(toLayoutCommits(source), options)
  return {
    ...layout,
    laneOf: new Map(layout.rows.map((row) => [row.hash, row.laneIndex])),
  }
}
