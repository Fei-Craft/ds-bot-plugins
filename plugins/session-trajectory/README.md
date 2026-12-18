# Session Trajectory (`ds-bot-plugin-session-trajectory`)

A sidebar tab for DS Bot Desktop: every model step of a DS Bot Classic session,
what the model was sent at that step, what it called, and what it cost.

Adapted from [mmc-trajectory](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/avatasia/mmc-trajectory)
by avatasia (MIT). See [NOTICE.md](./NOTICE.md) for what was adapted.

## What it shows

- **Model steps.** The session's steps, newest first, each with its duration,
  token total and tool-call count once its events have been read. "Older steps"
  pages back through a long session.
- **Figures for the selected step.** Duration, first-token and model time,
  reasoning time, token accounting (uncached input, cache read, cache write,
  output, reasoning), tool calls with their outcome, failed attempts, how the
  turn ended, and the model that answered.
- **Prompt.** The recorded prompt of that step, before provider formatting: the
  request configuration and the tools in force, the system prompt, and every
  message in model order with its text, reasoning, tool calls, tool results and
  attachments. A tool result is linked to the message that asked for it.
- **Tools.** The step's tool calls with arguments, result, duration and failure.
- **Events.** The step's raw journal events, each expandable to its JSON.
- **Search** inside the selected step, a role filter for the prompt, "Copy JSON"
  for any message, tool call or event, and "Copy report" for a Markdown summary
  of the step.
- **English and Chinese**, following the browser language, with a switch.

## Where the data comes from

| Part | Host endpoint | What it answers |
| --- | --- | --- |
| Session picker | `engine-classic-sessions` | the Classic sessions this host owns |
| Step index, recorded prompt | `session-trace` | the steps, and one step's prompt and request header |
| Timing, tokens, tool calls, raw events | `session-page` | the step's journal events |

Token figures count one row per billed attempt, the way the host's own usage fold
does: a retry is a separate attempt, a later sample of the same attempt replaces
the earlier one, and an attempt that reported its usage only in its stream is
counted from there. So a retried step's total matches the host's Usage page.

The panel runs in DS Bot's renderer and reaches the host through the same-origin
`api/bot` route. It makes no other network request and ships no dependency.

## Limits

- **Classic sessions only.** `session-trace` is a read for top-level sessions of
  DS Bot's Classic Agent. Bot chats, group chats and background sessions are
  refused by the host; the panel says so and offers the Classic sessions instead.
- **Per-step figures need the journal.** `session-trace` carries no usage and no
  timing. The panel pages the step's events with `session-page` (200 messages a
  page, at most 8 pages a step) and derives the figures; a step it could only
  partly read is marked.
- **Figures load for the newest twelve steps** in the background. An older step
  gets its figures when it is opened.
- **Search is per step**, not across the session.
- **No live updates.** Refresh reads the session again; so does becoming visible
  after more than twenty seconds hidden.
- **Not implemented:** the upstream time-range filter, overview lanes, anomaly
  rules and generation picker.

## Install

From DS Bot's Plugins panel once the manifest is in the registry, or with DSH:

```sh
dsh plugin --profile <profile> add "github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/session-trajectory"
```

The panel is a desktop UI plugin (`dsBot.ui` in `package.json`). It needs DS Bot
Desktop; DSH Web does not mount it. It was written against DS Bot 0.4.13: the
`sidebar.right.pane.tab` slot, the React subset `ctx.get('react')` hands a UI
plugin, and the `engine-classic-sessions`, `session-trace` and `session-page`
endpoints.

## Verify

```sh
node --test plugins/session-trajectory/test/
```

## License

Apache-2.0, like this repository. The upstream MIT notice is kept in
`licenses/mmc-trajectory-MIT.txt`.
