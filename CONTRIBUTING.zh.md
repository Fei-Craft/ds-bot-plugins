# 参与 DS Bot Plugins 开发

[English](CONTRIBUTING.md) | 中文

感谢参与。本文说明本仓库怎么协作、怎么提交插件、怎么测试改动，以及改动必须遵守的规则。这个仓库是什么、用户怎么安装插件，见 [README.zh.md](README.zh.md)。

## 谁可以提 Pull Request

任何人都可以。欢迎从 fork 提交插件和修复。提 Pull Request 时请保持勾选 **Allow edits from maintainers**（见[协作方式](#协作方式)）。

清晰的问题报告、根因排查或被采纳的功能建议，与 Pull Request 同等宝贵。如果外部用户提交的 Issue 或想法直接促成了修复或功能落地，维护者可能会在提交中将提出者列为 `Co-authored-by`（见[为高质量 Issue 署名 Co-author](#为高质量-issue-署名-co-author)）。

## 最重要的规则

1. **任何地方都不放真实密钥。** 不要提交 API key、token、cookie、凭据、`DSH_HOME` 目录、日志，或带个人信息的截图。插件清单里的敏感 env 值或 header 一律用 `$DSH_SECRET_<NAME>` 引用 DS Bot 密钥，不要填明文值或密钥。
2. **只用原创素材，尊重上游许可。** 不要从其他产品或网站复制代码、文字、图标、logo 或其他图形。不要打包（vendor）许可禁止再分发或镜像的文件：包装上游项目的插件应当拉取或依赖上游，而不是复制它的文件。唯一例外是与 Apache 2.0 兼容许可的代码：注明出处，并把它的声明加进 `plugins/<name>/NOTICE.md`（许可文本放在 `plugins/<name>/licenses/`）。
3. **`registry.json` 是生成的。** 改 `manifests/*.json`（`plugins/` 或 `templates/` 有变化时一起改），运行 `npm run build`，再提交新的 `registry.json`。不要手改 `registry.json`。
4. **本仓库自托管的安装规格固定到提交。** `dsh` 插件清单的 `install.spec` 指向本仓库时，必须是一个完整的提交号；用 `npm run pin` 更新（当仓库存在 pin 脚本时，见[合并冲突](#合并冲突)）。
5. **每个改动都要校验。** 每个改动都要跑 `npm run validate`；仓库有 test 脚本时还要跑 `npm test`（见[测试改动](#测试改动)）。

## 协作方式

谁都可以做任何工作：分诊、清单、插件代码、模板、文档。只有一部分决定归维护者：哪些插件作为精选或认证插件、哪些插件收录、这些规则，以及仓库的方向。需要这类决定的 Issue 和 Pull Request 带 `maintainer` 标签；开工前先等维护者回复。

### 分支

| 分支 | 用途 | 谁来合并 |
|---|---|---|
| `main` | 唯一长期分支。所有 Pull Request 都合入 `main` | 维护者，CI 通过且审查通过即可 |
| `fix/<Issue 号>-<短名>`、`feat/<Issue 号>-<短名>`、`docs/<短名>`、`chore/<短名>` | 你的工作分支。从最新的 `main` 切出 | — |

- 分支名不要以 `dev/` 开头。本仓库没有 `dev` 分支。
- 同步分支用 `git merge origin/main`（从 fork 提交时用 `git merge upstream/main`）。已推送的分支不要 rebase，也不要强推。

### Issue

1. **分诊。** 给每个新 Issue 打类型、优先级和领域标签（见[标签](#标签)）。每个 Issue 只有一个优先级标签。具体步骤和列出待分诊 Issue 的脚本见 [.agents/skills/issue-triage/](.agents/skills/issue-triage/SKILL.md)。
   - 是提问（怎么装、怎么用）：本仓库关闭了 Discussions，能顺手答就答，否则请报告人去 [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions)，然后按 `not planned` 关闭。
   - 信息不够，找不到原因：加 `needs-info`，写清楚还缺什么。说明 14 天没有回复就关闭。
   - 原因在 DS Bot、DSH 或插件包装的上游项目：加 `upstream`，并链接到应该处理它的地方。DS Bot 的问题去 [Fei-Craft/DS-Bot](https://github.com/Fei-Craft/DS-Bot/issues)。
   - 和已有的 Open Issue 相同：加 `duplicate`，链接原 Issue，关闭这一条。
2. **认领。** 开工前把 Issue 指派（Assign）给自己，并在 Issue 里写「我来做」，避免两个人做同一件事。已经有人认领的 Issue 不要抢；想接手先在 Issue 里问。
3. **功能。** 新想法或新插件先在 [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions)（Ideas）里讨论。维护者认可后，再开成带 `enhancement` 标签的 Issue。做功能前，先在 Issue 里写几句打算怎么做。
4. **有证据才关。** 关闭 Issue 时，附上修复它的 Pull Request 或提交、它重复的 Issue，或不修的原因。评论用 Issue 本身的语言。

### 标签

| 维度 | 标签 |
|---|---|
| 类型 | `bug` · `enhancement` · `documentation` |
| 优先级 | `P0` 插件完全无法安装或使用 · `P1` 影响日常使用 · `P2` 一般缺陷或功能 · `P3` 建议或窄场景 |
| 领域 | `area/registry` 清单、`registry.json`、schema、构建和 pin 脚本 · `area/plugins` `plugins/` 下的插件代码 · `area/templates` 模板 · `area/build` CI 和 GitHub 工作流 · `area/docs` README、CONTRIBUTING、文档 |
| 流程 | `maintainer` 等维护者 · `needs-info` 等报告人 · `upstream` 原因在 DS Bot、DSH 或插件包装的上游项目 · `duplicate` · `needs-product-ok` 等维护者产品认可后才能合并 |
| PR 制作 Agent | `agent/antigravity` · `agent/claude-code` · `agent/codex` · `agent/devin` · `agent/dsbot` · `agent/other`（哪个 AI Agent 开的 PR） |
| PR 审查状态 | `review/approved` · `review/changes-requested` · `review/needs-decision` · `review/re-review`（互斥）· `reviewed-by/<agent>`（哪个 AI Agent 做的独立审查） |

跨多个领域或不属于任何领域的 Issue，不打领域标签。

### Pull Request

1. 向 `main` 提 Pull Request，按模板填写。用 `Fixes #<号>` 关联 Issue；修 bug 的 PR 一定要写明修的是哪个 bug。从 fork 提 Pull Request 时，请保持勾选 **Allow edits from maintainers**，方便维护者在合并前解决冲突或做小调整。
2. 在模板的 **Changelog** 一栏写一句用户能看到的变化（插件面板里能注意到的），没有就写「无」。
3. CI 通过且独立审查通过（带有 `review/approved` 标签）后，用 **Create a merge commit** 合并到 `main`，然后删除分支。
4. 合入 `main` 就等于发布，没有单独的发版步骤。合入 `main` 的修复会通过 `Fixes #<号>` 关闭对应的 Issue。

一个 Pull Request 只对应一个 Issue。带 `needs-product-ok` 标签的 PR 不能合并，直到维护者去掉这个标签。

### 为高质量 Issue 署名 Co-author

清晰的问题报告、根因排查或经过思考的功能建议，往往与 Pull Request 同等宝贵。当外部用户的 Issue 或被采纳的想法直接促成了修复或功能落地时，维护者可以酌情在对应实现的提交中添加 `Co-authored-by`——若分支已推送，直接写在合入 `main` 的合并提交里（不要为了补署名而 rebase 或强推）：

- **适用范围**：由维护者酌情授予，面向有实质贡献的反馈（清晰复现、定位根因，或直接促成落地的方案/功能建议）。一句话许愿、重复或低信息量的报告不予署名；提交作者本人开的 Issue 也不重复署名。
- **格式与隐私**：一律使用对方的 GitHub noreply 邮箱，绝不填写私人邮箱。通过 GitHub API 查询数字 ID：

  ```sh
  gh api users/<login> --jq '"\(.id)+\(.login)@users.noreply.github.com"'
  ```

  在提交说明末尾空一行后添加 trailer，将上面命令的输出填入 `<...>`，并配合 `Fixes #<号>` 与 `Reported-by: @<login>`（或 `Idea-by: @<login>`），让 Git 历史清楚区分「提出问题/想法」与「编写代码」：

  ```text
  Fixes #<号>
  Reported-by: @<login>
  Co-authored-by: <login> <123456+login@users.noreply.github.com>
  ```

  （2017 年 7 月前注册的旧版 GitHub 账号若数字 ID 形式未关联到主页，可改用 `<login>@users.noreply.github.com`。）

- **尊重意愿**：合并前尽量在 Issue 回复中说明计划署名。若对方不希望被写入 Git 历史，不加 `Co-authored-by`。
- **仍禁止为 AI 署名**：该机制仅面向提出 Issue 或想法的人类贡献者，绝不把 AI 工具或 Bot 写成作者、提交者或 `Co-authored-by`。

### 合并冲突

- **`registry.json`**：不要手工解决。先解决 `manifests/*.json` 里的冲突，再运行 `npm run build`，提交新生成的 `registry.json`。
- **固定到提交的 `install.spec`**（`github:Fei-Craft/ds-bot-plugins#<提交>&path:plugins/<name>`）：取 `manifests/` 一侧，再运行 `npm run pin` 和 `npm run build`，提交结果。

## 如何提交插件

1. Fork 本仓库，参照 `schema/plugin.schema.json` 在 `manifests/` 下新增 `<插件 ID>.json`。一个插件一个清单；清单里写明插件的 `kind`、`name`、`description`、`category`、`slot`、`homepage`、`repository` 和 `install`。
2. 如果插件代码就在本仓库里（`dsh` 插件的 `install.spec` 指向 `plugins/<name>`），把它放在 `plugins/<name>/` 下，附上测试，以及包含任何第三方材料的 `NOTICE.md`。
3. 运行 `npm run build` 更新 `registry.json`，并跑 `npm run validate` 确认通过。
4. 向 `main` 提 Pull Request。GitHub Actions 会自动校验 schema、安全 URL、无明文凭据以及索引同步。

### 收录安全要求

- `homepage` / `repository` 必须为合法 `https://` 地址，禁止内嵌凭据。
- MCP 插件清单禁止硬编码任何 token、密码或 API Key，敏感项一律使用 `$DSH_SECRET_<NAME>` 引用 DS Bot 密钥。
- 互斥槽位插件（如 `slot: "browser"`）需如实填写 `toolPrefixes`，以便未激活时干净隔离工具。

## 测试改动

在仓库根目录运行：

```sh
npm run build      # 校验插件清单并重新生成 registry.json
npm run validate   # 校验插件清单并检查 registry.json 是否最新
npm run pin        # 更新自托管安装规格固定的提交（当仓库存在 pin 脚本时）
npm test           # 插件测试（仓库有 test 脚本时）
```

CI 会对合向 `main` 和推送到 `main` 的改动运行 `npm run validate`（`.github/workflows/validate.yml`），并运行守卫脚本的测试（`.github/workflows/guard-scripts.yml`）。

想手动试用插件，请在隔离的 `DSH_HOME`（自己为测试建的临时目录）里安装，不要装进你自己的 `~/.dsh`。

## 写改动

- 一个改动只做一件事。
- 不要手改 `registry.json`。改 `manifests/`（`plugins/` 或 `templates/` 有变化时一起改），运行 `npm run build`，提交结果。
- 自托管的安装规格固定到一个完整提交。用 `npm run pin` 更新，不要手改提交号，也不要留占位符。
- 跟随改动周围代码的风格。只有当代码本身看不出原因时才写注释。
- 提交说明用英文。标题简短，用祈使句（如 "Pin the Artideck compat spec"），在正文里写原因。
- 提交的作者是做出改动的人。用 AI 工具辅助时，不要把它加为作者，也不要加 `Co-authored-by` 行；在工具里关掉这个设置。促成改动的高质量外部 Issue 或被采纳想法的人类提出者，可以按规范署名（见[为高质量 Issue 署名 Co-author](#为高质量-issue-署名-co-author)）。
- 改 `README.md` / `README.zh.md` 或 `CONTRIBUTING.md` / `CONTRIBUTING.zh.md` 时，两边保持同步。

## 报告问题

用 **Bug report** 模板开 Issue，里面要写：

- DS Bot 版本和 DSH 版本（DSH Desktop 或 `@deepseek-ai/dsh`）、操作系统，以及用的是 DSH Desktop 还是 DSH Web。
- 插件 ID（如 `dsh:ds-bot-plugin-adeck`）和你安装的安装规格或提交（可在插件面板或清单里看到）。
- 你做了什么、期望什么、实际发生了什么，报错请贴原文。
- 一张整窗截图，包含报错。
- 能让问题再次出现的步骤。

发出前请读一遍，并去掉截图里的个人信息。

安全问题不要开公开 Issue。请在仓库的 **Security** 页使用 **Report a vulnerability**。

Issue 只用来报告 bug。提问、想法和新插件需求请发到 [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions)（本仓库关闭了 Discussions）。维护者认可的想法会开成这里的 Issue。

## 许可

DS Bot Plugins 使用 [Apache License 2.0](LICENSE)。提交贡献即表示你同意按同一许可授权，如该许可第 5 条所述。
