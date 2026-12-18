# gh 和 GitHub 的坑

分诊时踩过的，动手前读一遍。

## 标签

- `gh issue edit --add-label P2` **不会**去掉原来的 `P3`。改优先级要写成 `--add-label P2 --remove-label P3`，改完按 SKILL 第 5 步回读。
- 标签名区分大小写，`p1` 和 `P1` 是两个标签。只用已有的标签，不要临时新建。

## 关闭

- `Fixes #N` 只在 PR 合进**默认分支 `main`** 时生效。本仓库没有 `dev` 分支，合进 `main` 就是发布，所以 PR 合并时 Issue 一般会被自动关闭；还开着就补一条带证据的评论再关。
- 关闭原因只有两种：`completed`（修好了、答复了）和 `not planned`（重复、上游、不做、缺信息到期）。`gh issue close` 的 `--reason` 要加引号：`--reason "not planned"`。
- 所有 `gh` 命令都要带 `--repo Fei-Craft/ds-bot-plugins`（或在仓库根目录运行）：默认仓库是 `Fei-Craft/ds-bot-plugins`，别误操作到 DS Bot 仓库。

## 转讨论

- 本仓库关闭了 GitHub Discussions，**Convert to discussion 用不了**。提问指向 [DS Bot Discussions](https://github.com/Fei-Craft/DS-Bot/discussions)，然后按 `not planned` 关闭；新插件或功能的建议也指到那里的 Ideas。

## 中文和 Windows

- 在 PowerShell 或 cmd 里直接把中文写进 `--body`、`--comment`，可能乱码或被截断。中文先写进 UTF-8 文件，再用 `--body-file` 或 `--comment-file`。
- Git Bash 会把传给 Windows 程序的 `/tmp/...` 参数改写成 `%TEMP%\...`。`snapshot.mjs --out /tmp/triage` 实际写到了 `%TEMP%\triage`；之后在 node 里读文件，要用脚本最后打印的那个路径。
- `--jq` 的字符串里不能写 `\s`、`\|` 这类转义，要写成 `[\n ]`、`[|]`。
- `gh issue list --search` 对中文标题的匹配不可靠，可能漏结果。查重复时用 `--json number,title,body` 拉全量，在本地过滤。

## 查询

- `gh issue list` 默认只返回 30 条，要加 `--limit`。
- `gh issue list --json comments` 会把全部评论拉下来，数量多时很慢；快照脚本只在需要时才这样拉。
- 在 `--jq` 里过滤标签用 `[.labels[].name]`，不要用 `.labels.name`。
