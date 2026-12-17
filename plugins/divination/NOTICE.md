# Third-party notices

## chinese-divination (灵签易占)

- Upstream: <https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/weekbin/chinese-divination>
- Author: weekbin
- License: MIT, Copyright (c) 2026 weekbin — full text in `licenses/chinese-divination-LICENSE.txt`

### What is vendored

The divination engine under `ui/engine/` is copied from the upstream `miniapp/node/` directory:

`almanac.mjs`, `cast-params.mjs`, `divination.mjs`, `guaqi.mjs`, `hexagrams.mjs`, `jingfang.mjs`,
`topics.mjs`, `tuan.mjs`, `xiang-chuan.mjs`, `xiang.mjs`, `yao.mjs`.

### What changed

- `divination.mjs` imports `randomInt` from `./random.mjs` instead of `node:crypto`. A UI plugin runs in
  the renderer, where `node:crypto` does not exist; `random.mjs` keeps the same contract (a uniform
  integer in `[0, max)`) on top of `crypto.getRandomValues`.
- Nothing else in those files was edited.

### What is not vendored

- `miniapp/node/server.mjs`, `store.mjs` and `mcp/divination-http.mjs`: they need a Node process, which a
  UI plugin cannot start. Saved readings therefore live in the renderer's `localStorage`, and the upstream
  MCP tools are not part of this plugin.
- The upstream page (`miniapp/client/index.html`), its styles, its icon and its skill.

### What is new

Everything under `ui/` outside `ui/engine/`, plus `index.js`, `cordis.patch.yml` and `package.json`, was
written for this plugin.
