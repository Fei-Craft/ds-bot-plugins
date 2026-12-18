# 会话轨迹（`ds-bot-plugin-session-trajectory`）

DS Bot Desktop 的侧边栏标签页：一次 DS Bot Classic 会话里的每个模型步骤、这一步发给模型的内容、它调用了什么工具、花了多少 token。

改编自 avatasia 的 [mmc-trajectory](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/avatasia/mmc-trajectory)（MIT）。改编内容见 [NOTICE.md](./NOTICE.md)。

## 显示什么

- **模型步骤**：按时间倒序列出会话的步骤；读到事件后，每步显示耗时、token 合计与工具调用次数。点「更早步骤」可向前翻页。
- **所选步骤的指标**：耗时、首字延迟与模型耗时、思考耗时、token 明细（未缓存输入、缓存读、缓存写、输出、推理）、工具调用及其结果、失败尝试次数、轮次结束原因、回答的模型。
- **提示词**：这一步录制的提示词（供应商格式化之前）：请求配置与生效的工具、系统提示，以及按模型顺序排列的每条消息，含文本、推理、工具调用、工具结果与附件；工具结果会链到发起它的那条消息。
- **工具**：这一步的工具调用，含参数、结果、耗时与失败信息。
- **事件**：这一步的原始日志事件，每条可展开看 JSON。
- **搜索**所选步骤内的内容；提示词可按角色过滤；任意消息、工具调用或事件可「复制 JSON」；「复制报告」把这一步导出为 Markdown 摘要。
- **中英文**：默认跟随浏览器语言，可手动切换。

## 数据来源

| 部分 | 宿主端点 | 内容 |
| --- | --- | --- |
| 会话选择 | `engine-classic-sessions` | 宿主拥有的 Classic 会话 |
| 步骤索引、录制的提示词 | `session-trace` | 步骤列表，以及某一步的提示词与请求头 |
| 耗时、token、工具调用、原始事件 | `session-page` | 该步骤的日志事件 |

面板运行在 DS Bot 的渲染进程里，通过同源的 `api/bot` 路由访问宿主，不发任何其他网络请求，也不带任何依赖。

Token 数字按宿主自己的用量折叠口径计：每次计费尝试算一行，重试是独立的一次尝试，同一次尝试的后续采样覆盖前一次，只在流里报告用量的尝试从流里读取。这样重试过的步骤合计与宿主的用量页一致。

## 限制

- **仅 Classic 会话**：`session-trace` 只面向 DS Bot Classic Agent 的顶层会话。Bot 聊天、群聊与后台会话会被宿主拒绝，面板会说明并改为列出 Classic 会话。
- **逐步指标依赖日志**：`session-trace` 不带用量与耗时。面板用 `session-page` 翻页读取该步骤的事件（每页 200 条消息，每步最多 8 页）并自行推导；只读到一部分的步骤会标注。
- **后台只为最新 12 步加载指标**；更早的步骤在打开时加载。
- **搜索只在所选步骤内**，不跨会话。
- **不实时刷新**：点「刷新」会重新读取；隐藏超过 20 秒后再次显示也会重读。
- **未实现**：上游的时间范围过滤、总览条、异常规则、代际选择。

## 安装

清单进入注册表后，可在 DS Bot 的插件面板安装，或用 DSH：

```sh
dsh plugin --profile <profile> add "github:Fei-Craft/ds-bot-plugins#<commit>&path:plugins/session-trajectory"
```

这是桌面端 UI 插件（`package.json` 里的 `dsBot.ui`），需要 DS Bot Desktop，DSH Web 不会挂载。它按 DS Bot 0.4.13 编写：`sidebar.right.pane.tab` 插槽、`ctx.get('react')` 给 UI 插件的 React 子集，以及 `engine-classic-sessions`、`session-trace`、`session-page` 三个端点。

## 验证

```sh
node --test plugins/session-trajectory/test/
```

## 许可证

Apache-2.0，与本仓库一致。上游 MIT 声明保留在 `licenses/mmc-trajectory-MIT.txt`。
