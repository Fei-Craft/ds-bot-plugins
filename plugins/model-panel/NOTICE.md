# NOTICE

This plugin is adapted from **openrouter-model-manager** (a MiniMax Code Mini App).

- Upstream: <https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/ocoomber/openrouter-model-manager>
- Author: ocoomber
- License: MIT (full text in `licenses/openrouter-model-manager-LICENSE.txt`)

## What comes from upstream

The interaction model and the client-side logic behind it: search across model ids and
names, grouping models by the part of the id before the first slash, the All / Enabled /
Disabled filters, bulk enable and disable scoped to what the search shows, one-level undo
that refuses when the source changed underneath it, and the context-window badge format.

## What is new here

Everything that talks to a host. The panel reads DS Bot's own `api/bot` route
(`providers`, `provider-detail`, `state`, `usage`) and writes through `provider-save`.
The view is written against the React subset DS Bot hands a UI plugin, and the per-model
usage figures, the Bots-in-use and key-state badges are additions.

The upstream app's Node runtime, its `config.yaml` reader and writer, its backup files,
its OpenRouter links and its restart reminder are not carried over.
