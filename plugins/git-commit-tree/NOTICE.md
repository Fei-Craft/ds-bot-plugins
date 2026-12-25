# Third-party notice

This side app is an adaptation of **git-tree** (Git Commit Tree).

- Author: Microbiosis (GitHub `Microbiosis`)
- Source: <https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/microbiosis/git-tree>
- Licence: Apache-2.0 — full text in [`licenses/git-tree-LICENSE.txt`](licenses/git-tree-LICENSE.txt)

The lane-assignment algorithm in `ui/lib/git-graph.js` is, in the upstream
package, a JavaScript port of the git graph layout in
[`zai-org/ZCode`](https://github.com/zai-org/ZCode)
(`packages/ui/src/git-graph/layoutAlgorithm.ts` and `packages/ui/src/git-graph/layout.ts`).

- Original authors: Z.ai / zai-org contributors
- Licence: Apache-2.0 — full text in [`licenses/ZCode-LICENSE.txt`](licenses/ZCode-LICENSE.txt)

The repository as a whole is Apache-2.0, and both upstream works are Apache-2.0,
so no relicensing is involved; the notices are kept because the material is
adapted rather than original.

## What was adapted

| Upstream file | Here | Change |
| --- | --- | --- |
| `miniapp/node/git-graph.mjs` | `ui/lib/git-graph.js` | Unchanged algorithm, constants and exports; attribution header kept and extended with the immediate source. |
| `miniapp/node/server.mjs` (git recipes) | — | Not ported. DS Bot answers its own read-only `git-repo`, `git-log` and `git-commit` endpoints; this plugin only calls them. |
| `miniapp/client/index.html` (graph canvas, rows, detail, filters, stats) | `ui/pane.js`, `ui/style.js`, `ui/lib/icons.js` | Rewritten as React on the host's `ctx.get('react')`, for a narrow sidebar, on `--bt-*` host tokens, with inline icons. |
| `miniapp/client/index.html` (SVG canvas rendering) | `ui/lib/graph.js` | The layout now runs in the renderer over the whole loaded window, because the host returns raw rows. |
| — | `ui/lib/activity.js` | New: commits per day, drawn with the rhp Charts kit when it is installed. |
| — | `ui/api.js` | New: the host's `api/bot` request helper. |

## Behaviour that changed on purpose

- **No Node process, no page.** The original served a page from its own loopback
  server; a side app is an ES module in the renderer and reads through the host.
- **No repository discovery.** The original scanned drive roots and home
  directories for repositories. Here the host decides what may be read: the
  session's working folder and the folders already attached to the session.
- **One detail view.** The original drew an inline detail row and a right-hand
  panel. A 320-560 px sidebar gets one detail panel under the list.
- **No theme toggle.** The host owns light, dark and custom themes.
- **Preferences live in `localStorage`** under a namespaced key, not in a
  `prefs.json` written by a server.
- **Storage key** is `ds-bot-plugin-git-commit-tree:prefs`, so nothing can
  collide with other host storage.
- **The interface stays Chinese**, as upstream documents it.
