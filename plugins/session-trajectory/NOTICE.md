# Third-party notice

This side app is an adaptation of **mmc-trajectory** (会话轨迹).

- Author: avatasia
- Source: <https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/avatasia/mmc-trajectory>
- Licence: MIT, Copyright (c) 2026 avatasia — full text in [`licenses/mmc-trajectory-MIT.txt`](licenses/mmc-trajectory-MIT.txt)
- Third-party code inside the upstream package: none declared. Its `package.json` lists no dependency, its fonts are system stacks and its icons are inline SVG drawn in the file.

The repository as a whole is Apache-2.0. This directory keeps the upstream MIT
notice because it contains MIT-derived material; the MIT licence permits
redistribution inside an Apache-2.0 work as long as the notice is retained.

## What was adapted

The upstream app reads MiniMax Code's own session files (`messages.jsonl`) through
its Node backend and projects them into turns and records. A DS Bot side app runs
in the renderer and cannot start a backend, and a DS Bot Classic session is a DSH
journal with another shape, so the data layer is new: the step index and each
step's recorded prompt come from the host's `session-trace` route, and timing,
token usage and tool results are read from the journal events the host's
`session-page` route returns.

| Upstream | Here | Change |
| --- | --- | --- |
| `miniapp/client/index.html` (`formatInt`, `trimZeros`, `formatDuration`, `formatBytes`, `truncateText`, `safeText`, `stringify`) | `ui/lib/format.js` | Same arithmetic and thresholds; the language is a parameter instead of a module global, and `trimZeros` drops every trailing zero. |
| `miniapp/client/index.html` (`buildHandoffMarkdown`, `HANDOFF_RAW_LIMIT`) | `ui/lib/report.js` | Same shape (ask, locator, figures, raw JSON capped at 8000 characters) over a DSH model step instead of a MiniMax record. The handoff button became "Copy report", because a side app cannot write into the chat input. |
| Step ledger with per-turn tokens and duration, KPI cards, inspector tabs, search, raw record view | `ui/pane.js`, `ui/lib/journal.js`, `ui/lib/prompt.js` | Rewritten for DSH events and messages, and for a 320–560 px sidebar. |
| `miniapp/node/server.mjs`, `miniapp/node/search-segments.mjs`, `miniapp/node/miniapp-api.ts`, `miniapp/miniapp.json`, `package.json` | — | Dropped: a side app has no backend. |
| `icon.png` | — | Not shipped; the tab icon is new inline SVG. |

## Behaviour that changed on purpose

- **Classic sessions only.** The host answers `session-trace` for top-level
  sessions of DS Bot's Classic Agent. Bot chats, group chats and background
  sessions are refused by the host, and the panel says so and offers the Classic
  sessions the host lists.
- **Figures come from the journal, not from the trace.** `session-trace` carries
  no usage and no timing. The panel reads the selected step's events through
  `session-page` and derives duration, first-token and model time, reasoning
  time, token accounting, failed attempts and tool outcomes from them. Token
  figures count one row per billed attempt, as the host's own usage fold does. A
  step the host could only partly page is marked as such.
- **Figures for the newest steps load in the background.** The list shows tokens,
  duration and tool counts for the newest twelve steps; an older step gets its
  figures when it is opened.
- **No live updates.** Upstream polled its backend. The panel reads once per
  session, refreshes on demand, and reads again when it becomes visible after
  more than twenty seconds hidden. It makes no request while hidden.
- **Search is per step.** The needle filters the selected step's prompt, tool
  calls or events. A search across every step would need the whole journal in the
  renderer and is not implemented.
- **Dropped:** the time-range filter, the overview lanes and brush, the anomaly
  rules, the generation picker, the session-list cache with ETag, and the handoff
  into the chat input.
- **Storage key** is `ds-bot-plugin-session-trajectory:lang`, so the language
  choice cannot collide with other host storage.
- **The tab label is the fixed string 会话轨迹**, because the host's side-app
  registry reads a label as text; the panel itself follows the browser language
  and has an English/中文 switch.
