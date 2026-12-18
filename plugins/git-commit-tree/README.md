# Git Commit Tree

A DS Bot side app that shows the commit history of the Git repository behind the
current session's working folder: a swim-lane commit graph, branches and tags,
per-commit detail with file changes, and a small activity chart.

Adapted from [git-tree](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/microbiosis/git-tree)
by Microbiosis, Apache-2.0. See [NOTICE.md](NOTICE.md).

## What it shows

| Area | Source | Detail |
| --- | --- | --- |
| Repository line | host `git-repo` | The repository top level the panel reads |
| Stats | host `git-repo` | Total commits, branches, tags, working-tree changes |
| Worktree state | host `git-repo` | Current branch, and the first changed paths |
| Activity | the loaded commits | Commits per day over the last 14 days |
| Filters | host `git-repo` / `git-log` | Branch or tag, subject search, author |
| Commit graph | host `git-log` | One SVG canvas: lane paths, dots, selection, hover highlight |
| Commit rows | host `git-log` | Subject with branch and tag chips, author, date, short hash |
| Commit detail | host `git-commit` | Subject, author, committer, parents, branches, tags, file changes, message body |

## Requirements

- A DS Bot build that answers the read-only `git-repo`, `git-log` and
  `git-commit` endpoints on its own `api/bot` route: any build newer than 0.4.13
  that includes <https://github.com/Fei-Craft/DS-Bot/pull/4167>. Without them the panel
  shows the host's refusal and a retry button; it never falls back to another
  data source.
- The session's working folder must be inside a Git repository. The host only
  reads a repository that lies inside the folders the session may already see.

The panel reads nothing itself: it has no Node process, opens no socket and
makes no request outside the DS Bot origin.

## Optional: rhp Charts

When the **rhp Charts** plugin (`ds-bot-plugin-rhp-charts`) is installed, the
activity chart is drawn with its `rhpCharts` kit. The dependency is read
optionally, so the panel opens without it and falls back to plain bars.

## Preferences

Filter state and the auto-refresh interval are kept in `localStorage` under
`ds-bot-plugin-git-commit-tree:prefs`:

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `ref` | string | `all` | `all`, a branch, or a tag |
| `q` | string | `""` | Substring search on the commit subject |
| `author` | string | `""` | Matches author name or email |
| `interval` | `0` \| `5` \| `10` \| `30` \| `60` | `0` | Auto refresh in seconds; runs only while the panel is visible and active |

## Layout

| Path | What it is |
| --- | --- |
| `ui/index.js` | The side app entry: registers the **Git 提交树** tab |
| `ui/pane.js` | The panel: loading, filters, graph, rows, detail |
| `ui/api.js` | The host request helper for `api/bot` |
| `ui/lib/graph.js` | Maps host rows to the lane layout |
| `ui/lib/git-graph.js` | The lane algorithm, ported from git-tree / ZCode |
| `ui/lib/activity.js` | Commits per day, and the rhp chart that draws them |
| `ui/lib/refs.js` | Decoration parsing and formatting helpers |
| `ui/lib/icons.js` | Inline icons |
| `ui/style.js` | Panel styles on the host's `--bt-*` tokens |

## Tests

```sh
node --test plugins/git-commit-tree/test
```

## Licence

This plugin's own code is Apache-2.0, like the rest of this repository. The
adapted material is Apache-2.0 as well; the full texts are in
[`licenses/`](licenses) and the attribution is in [NOTICE.md](NOTICE.md).
