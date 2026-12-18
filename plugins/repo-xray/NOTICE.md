# Third-party notice

This side app follows the design and the metrics of **repo-xray** (a MiniMax Code Mini App).

- Author: yujiachen-y
- Source: <https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/yujiachen-y/repo-xray>
- Licence: MIT, Copyright (c) 2026 yujiachen-y — full text in [`licenses/repo-xray-MIT.txt`](licenses/repo-xray-MIT.txt)
- Third-party code inside the upstream package: none declared

The repository as a whole is Apache-2.0. This directory keeps the upstream MIT notice because
its design and metrics follow the upstream app; the MIT licence permits redistribution inside
an Apache-2.0 work as long as the notice is retained.

## What was adapted

| Upstream file | Here | Change |
| --- | --- | --- |
| `miniapp/node/analyze.mjs` (`buildReport`, `fileDetail`, `personDetail`, `search`) | `ui/lib/report.js`, `ui/lib/detail.js` | The same figures read from the host's answers and shaped for a sidebar: vitals, findings, a bounded cadence series, a filled calendar year, risk lists and contributor rows. |
| `miniapp/node/codemap.mjs` (`mapView`) | `ui/lib/codemap.js` | The same blocks, lenses (heat, bug share, owner, last change, knowledge loss) and co-change pairs, as tiles. |
| `miniapp/node/techstack.mjs` (`buildTechStack`) | `ui/lib/detail.js` | The same groups, with the category names labelled in English. |
| `miniapp/client/app.js` (treemap, panels) | `ui/map.js`, `ui/overview.js`, `ui/lists.js`, `ui/detail.js` | Written again for a narrow sidebar with the React subset the host hands a UI plugin. |
| `miniapp/client/charts.js` | `ui/charts.js` | Charts are drawn with the rhpCharts kit instead of the page's own chart code. |
| `miniapp/node/server.mjs`, `miniapp/node/git.mjs` | — | Not shipped: DS Bot's host runs Git and serves the read-only `repo-analysis-*` endpoints. |

## What is new here

Everything that talks to a host. The panel reads DS Bot's own `api/bot` route
(`repo-analysis-repos`, `-report`, `-map`, `-file`, `-person`, `-search`, `-tech`), keeps one
request per key so a late answer never lands, and shows the states the host can be in (no Git,
no repository, no commits, a failed call, loading).

The treemap layout (`ui/lib/treemap.js`), the request hook and the sidebar layout are new. No
upstream code is copied into this directory.
