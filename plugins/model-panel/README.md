# Model Panel (`ds-bot-plugin-model-panel`)

A sidebar tab for DS Bot Desktop: the model routes DS Bot serves, the models each route
keeps, and token usage per model.

Adapted from [openrouter-model-manager](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/ocoomber/openrouter-model-manager)
by ocoomber (MIT). See [NOTICE.md](./NOTICE.md) for what was adapted.

## What it shows

- **Routes and models.** Every configured provider route with its models, grouped by
  family (the part of a model id before its first slash).
- **Search and filters.** Search by id or name, filter with All / Enabled / Disabled,
  collapse or expand every route at once.
- **Toggles.** Enable or disable one model, or every model the current search shows on
  that route. Each change is saved at once and one level of undo restores the previous
  list.
- **Badges.** Context window and image input when the host reports them for that model,
  how many Bots run on it, and a route whose key is missing.
- **Usage.** Tokens and calls per model over 24 hours, 7 days or 30 days.

## Where the data comes from

| Part | Host endpoint | What it answers |
| --- | --- | --- |
| Routes | `providers` | the configured routes and their key state |
| Models | `provider-detail` | the route's stored list, the models it serves, its revision |
| Toggles | `provider-save` | writes `patch.models` against that revision |
| Default model, Bots | `state` | the default model and which Bot runs on what |
| Usage | `usage` | hourly rows, summed in the panel |

The panel runs in DS Bot's renderer and reaches the host through the same-origin
`api/bot` route. It makes no other network requests and ships no dependencies.

## How the upstream app maps onto DS Bot

| Upstream | Here |
| --- | --- |
| Browse, search, family groups, filters, bulk actions | kept |
| Enable or disable a model | A route's model list: a model left out of the list is no longer served |
| One-level undo | Kept; it refuses when the route changed since the last change |
| Context-limit badges | Shown when the host reports a context window for that model |
| OpenRouter links | Dropped: the panel links nowhere outside the window |
| Automatic config backups | Dropped: the host owns the settings |
| Restart reminder | Dropped: the host refreshes its model catalog when a route is saved |

Additions that the host's endpoints make possible: usage per model, the Bots in use, and
the key state of each route.

## When a route is read-only

- The route keeps per-model overrides. Saving a model list beside them would drop the
  overrides, so the route is edited in Settings instead.
- The route is hand-declared. It keeps only the models it lists, so one removed here
  would be gone from the host; add and remove them in Settings.
- The host lists no catalog behind the route, or reports it as not writable or as having
  no model list.
- The host is read-only. A save is then refused and the panel shows the host's message.

A model that the host would no longer list after the change (one typed by hand into a
route's list) is left on: the panel refuses that one toggle and says why.

A route with a fixed list also shows a note: models the endpoint adds later stay off until
they are enabled here.

## Install

From DS Bot's Plugins panel once the manifest is in the registry, or with DSH:

```sh
dsh plugin --profile <profile> add "github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/model-panel"
```

The panel is a desktop UI plugin (`dsBot.ui` in `package.json`). It needs DS Bot Desktop;
DSH Web does not mount it. It was written and exercised against DS Bot 0.4.13: the
`sidebar.right.pane.tab` slot, the React subset `ctx.get('react')` hands a UI plugin, and
the `providers`, `provider-detail`, `provider-save`, `state` and `usage` endpoints.

## Verify

```sh
node --test plugins/model-panel/test/
```

## License

Apache-2.0, like this repository. The upstream MIT notice is kept in
`licenses/openrouter-model-manager-LICENSE.txt`.
