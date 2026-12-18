<!--
Base branch: main. There is no dev branch; every pull request goes into main.
目标分支选 main。没有 dev 分支，所有 Pull Request 都合入 main。
-->

## Issue

Fixes #

## Agent

<!-- Required when an AI agent opens this PR. Keep human as git author. / 由 AI Agent 开 PR 时必填；git 提交作者仍保留人类。 -->
Agent: <Agent> (<Model>)

## What changed / 改了什么



## Changelog

<!-- One sentence that users will notice in the Plugins panel, or "none". / 一句用户能在插件面板里注意到的变化，没有写「无」。 -->



## How I checked it / 怎么验证的

- [ ] `npm run validate`
- [ ] `npm test` (if the repository has a test script) / 仓库有 test 脚本时跑过 `npm test`
- [ ] Plugin installed and exercised in an isolated `DSH_HOME`, for plugin code changes / 改了插件代码时，在隔离的 `DSH_HOME` 里装过并试过插件
- [ ] Screenshot attached, for interface changes / 界面改动已附截图

## Checklist / 检查

- [ ] One issue, one subject. / 只做一件事。
- [ ] `manifests/` changed → `registry.json` regenerated with `npm run build` and committed. / 改了 `manifests/` 已用 `npm run build` 重新生成并提交 `registry.json`。
- [ ] Self-hosted install specs name the full commit of the latest change to their `plugins/<name>` directory (run `npm run pin` when the repository has a pin script). / 自托管的安装规格已固定到对应 `plugins/<name>` 目录最近一次改动所在提交的完整提交号（仓库有 pin 脚本时运行 `npm run pin`）。
- [ ] No keys, tokens or personal data, also in screenshots. / 没有密钥、token 或个人信息，截图里也没有。
- [ ] No AI tool as author or `Co-authored-by`. / 没有把 AI 工具写成作者或 `Co-authored-by`。
- [ ] Substantive external issue/idea credited with `Co-authored-by` (GitHub noreply, unless opted out), or N/A. / 促成改动的高质量外部 Issue/想法已按规范加 `Co-authored-by`（GitHub noreply 邮箱，对方介意除外），或不适用。
