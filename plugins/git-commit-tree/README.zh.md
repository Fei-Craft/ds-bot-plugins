# Git 提交树

DS Bot 侧边栏应用：展示当前会话工作目录所在 Git 仓库的提交历史——泳道式提交图、
分支与标签、提交详情与文件改动，以及一个提交活跃度小图。

改编自 Microbiosis 的
[git-tree](https://github.com/MiniMax-AI/MiniMax-Code-MiniApps/tree/main/plugins/microbiosis/git-tree)（Apache-2.0），
署名与改动说明见 [NOTICE.md](NOTICE.md)。

## 展示内容

| 区域 | 数据来源 | 说明 |
| --- | --- | --- |
| 仓库路径 | 宿主 `git-repo` | 面板读取的仓库根目录 |
| 统计 | 宿主 `git-repo` | 提交总数、分支、标签、工作区改动 |
| 工作区状态 | 宿主 `git-repo` | 当前分支与前几个改动路径 |
| 活跃度 | 已加载的提交 | 最近 14 天每天的提交数 |
| 筛选 | 宿主 `git-repo` / `git-log` | 分支或标签、主题搜索、作者 |
| 提交图 | 宿主 `git-log` | 单张 SVG：泳道路径、圆点、选中与悬停高亮 |
| 提交列表 | 宿主 `git-log` | 主题（带分支与标签标记）、作者、时间、短哈希 |
| 提交详情 | 宿主 `git-commit` | 主题、作者、提交者、父提交、分支、标签、文件改动、正文 |

## 依赖

- 需要 DS Bot 提供只读的 `git-repo`、`git-log`、`git-commit` 端点（走宿主自身的
  `api/bot` 通道），即 0.4.13 之后、包含 <https://github.com/Fei-Craft/DS-Bot/pull/4167>
  的版本。没有这些端点时，面板显示宿主的拒绝原因和重试按钮，不会改用其他数据源。
- 会话工作目录必须位于某个 Git 仓库内。宿主只读取位于该会话可见目录范围内的仓库。

面板自身不读任何东西：没有 Node 进程，不开套接字，不向 DS Bot 源之外发任何请求。

## 可选：rhp Charts

安装了 **rhp Charts** 插件（`ds-bot-plugin-rhp-charts`）时，活跃度图使用它的
`rhpCharts` 套件绘制。该依赖是可选读取的：没有它面板照常打开，改用纯色柱条。

## 偏好

筛选条件与自动刷新间隔保存在 `localStorage` 的
`ds-bot-plugin-git-commit-tree:prefs` 下：

| 键 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `ref` | string | `all` | `all`、分支名或标签名 |
| `q` | string | `""` | 按提交主题做子串搜索 |
| `author` | string | `""` | 匹配作者姓名或邮箱 |
| `interval` | `0` \| `5` \| `10` \| `30` \| `60` | `0` | 自动刷新秒数；仅在面板可见且激活时运行 |

## 目录

| 路径 | 内容 |
| --- | --- |
| `ui/index.js` | 侧边栏应用入口：注册「Git 提交树」标签页 |
| `ui/pane.js` | 面板：加载、筛选、提交图、列表、详情 |
| `ui/api.js` | `api/bot` 请求封装 |
| `ui/lib/graph.js` | 把宿主返回的提交行喂给泳道布局 |
| `ui/lib/git-graph.js` | 泳道算法，移植自 git-tree / ZCode |
| `ui/lib/activity.js` | 每天提交数与绘制它的 rhp 图表 |
| `ui/lib/refs.js` | 装饰解析与格式化 |
| `ui/lib/icons.js` | 内联图标 |
| `ui/style.js` | 基于宿主 `--bt-*` 变量的面板样式 |

## 测试

```sh
node --test plugins/git-commit-tree/test
```

## 许可证

本插件自身代码为 Apache-2.0，与本仓库一致。改编材料同为 Apache-2.0，全文见
[`licenses/`](licenses)，署名见 [NOTICE.md](NOTICE.md)。
