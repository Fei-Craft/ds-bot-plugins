import { layoutGitGraphDetailed } from './git-graph.js'

// The host rows carry `sha`; the layout wants `hash`. The rows it returns keep
// `hash`, which is that same sha.
function toLayoutCommit(commit) {
  return {
    hash: commit.sha,
    parents: Array.isArray(commit.parents) ? commit.parents : [],
  }
}

export function buildGraph(commits, options = {}) {
  const source = Array.isArray(commits) ? commits : []
  const layout = layoutGitGraphDetailed(source.map(toLayoutCommit), options)
  return {
    ...layout,
    laneOf: new Map(layout.rows.map((row) => [row.hash, row.laneIndex])),
  }
}
