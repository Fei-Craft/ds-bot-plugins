# DS Bot Plugins

[中文](README.zh.md) | English

Official plugin registry and starter templates for [DS Bot](https://github.com/Fei-Craft/DS-Bot).

DS Bot's **Plugins** panel reads [`registry.json`](registry.json) from this repository so users can discover, install, and hot-swap Bot plugins (starting with replaceable browser plugins) in one click.

## Featured first-batch plugins (Browser slot)

| Plugin | Kind | Slot | Description |
|---|---|---|---|
| **Playwright MCP** (`mcp:playwright-mcp`) | MCP server | `browser` | Official Playwright MCP server (`@playwright/mcp`). Runs in a separate browser window outside DS Bot's sidebar. |
| **Chrome DevTools MCP** (`mcp:chrome-devtools-mcp`) | MCP server | `browser` | Chrome DevTools Protocol MCP server (`chrome-devtools-mcp`). Controls an external Chrome window outside DS Bot's sidebar. |

*(DS Bot also ships four built-in replaceable browser backends out of the box: `builtin:readonly`, `builtin:refs`, `builtin:script`, and `builtin:task`.)*

## Repository layout

- `manifests/*.json`: One manifest file per listed plugin (one file per plugin avoids merge conflicts across community PRs).
- `registry.json`: Generated index consumed by DS Bot's Plugins panel (do not edit by hand; run `npm run build`).
- `schema/plugin.schema.json`: JSON Schema for manifest v1 (supports DS Bot v0.4.14 `execution`, `capabilities`, and `replaces` fields).
- `schema/kill-list.schema.json`: JSON Schema for optional `kill-list.json` emergency revocation documents embedded into `registry.json`.
- `scripts/build-registry.mjs`: Validator and deterministic `registry.json` generator.
- `scripts/pin.mjs`: Pins each manifest's install spec to the commit that last touched its plugin directory, and checks that existing pins are still current (`npm run pin` rewrites them). PRs modifying self-hosted `plugins/*` packages must be merged with a regular merge commit (`--merge`, never squash or rebase) so pinned ancestor SHAs remain reachable on `main`.
- `plugins/adeck/`: The `ds-bot-plugin-adeck` compat layer for [Artideck](https://github.com/Innei/artideck) (see below).
- `templates/basic-bot-plugin/`: Starter template for a general Bot plugin using `defineBotPlugin`.
- `templates/browser-provider-plugin/`: Starter template for a replaceable browser plugin using `defineBrowserProvider`.

## Artideck (compat)

`dsh:ds-bot-plugin-adeck` is a compatibility layer for the Artideck DSH plugin. It does not contain any Artideck files: on the user's machine it uses Git to fetch the latest upstream Artideck release (sparse checkout of `.dsh/` and `skills/`), verifies the bundle contract, and activates upstream's own DSH bundle, which drives upstream's CLI. It needs Git and Node.js.

- Follows the latest upstream release daily. Pinning `version` to an exact `x.y.z` in the plugin config turns off update checks.
- `mode: "artifacts"` (default) exposes only the artifacts skills and strips the route bootstrap; `mode: "full"` keeps upstream behavior.
- The route bootstrap only applies to Bots that have the plugin enabled; group chats are skipped by default (`injectInGroups: true` includes them).
- Upstream is under the Artideck License 1.1. This repository contains none of its files; the upstream `artideck` CLI is proprietary and is downloaded by upstream's own launcher.
- Updates to upstream Artideck happen at runtime and do not need a plugin update. Updating the compat layer itself works through DSH's plugin manager Git update path (the install spec is pinned to a full commit, so it reports `update: 'git'`). DS Bot's plugin panel currently updates through npm versions and refuses Git installs, so there updating means remove and reinstall.

## Submitting a plugin

1. Fork this repository and add `manifests/<your-plugin-id>.json` following `schema/plugin.schema.json`.
2. Run `npm run build` to regenerate `registry.json`, then verify with `npm run validate`.
3. Open a pull request. CI automatically validates schema compliance, safe HTTPS links, secret-handling rules (no hardcoded credentials), and `registry.json` freshness.

### Security rules for listed plugins

- All homepage and repository URLs must use `https://` with no embedded credentials.
- Install specs must never use bare dist-tags (such as `"latest"`) or unpinned Git refs; npm specs must match `install.packageName`, and `github:` / `git+https://` specs must pin a full 40-character commit SHA.
- MCP manifests must never include plaintext tokens, passwords, or API keys in `env`, `headers`, or URL query parameters — reference DS Bot Secrets via `$DSH_SECRET_<NAME>`.
- Optional `execution` / `capabilities` declarations are checked fail-closed against the plugin kind (`dsh` bundles and `stdio` MCP servers always imply `trusted-worker`).
- Exclusive-slot plugins (such as `slot: "browser"`) must declare accurate `toolPrefixes` so DS Bot cleanly isolates inactive backends.

## License

Apache-2.0
