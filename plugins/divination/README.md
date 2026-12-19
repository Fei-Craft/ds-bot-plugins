# ds-bot-plugin-divination · 灵签易占

梅花易数起卦与解卦，做成 DS Bot 右侧栏的一个 Side App。全部推演在渲染进程里完成：不发任何网络请求，
不读宿主数据，不需要 DS Bot 本体改动。

## 功能

- **起卦**：时间起卦、每日一卦、数字起卦（可随手取数）、铜钱摇卦（三枚铜钱掷六次，逐爻可见）。
- **解卦**：吉凶结论与「怎么算的」、宜忌、本卦与变卦的六爻（纳甲、六亲、六神、世应、动爻、用神、
  旬空／月破／入墓／暗动／日破／冲散／逢合／犯刑）、体用事实表、断语、起卦依据、互卦／错卦／综卦与应期。
- **卦库**：六十四卦全文（卦辞、象辞、彖传、六爻爻辞与小象），可按卦名或上下卦搜索，并「以此卦起一卦」。
- **历法**：当日四柱、建除、数九、节气、生肖与十二时辰吉凶。
- **卦历**：把起过的卦连同批注存进本地 `localStorage`，可重开或删除。

底部常驻免责声明：内容由 AI 生成，仅供娱乐，不构成任何建议、预测或决策依据。

## 安装

在 DS Bot 的插件面板里安装 `dsh:ds-bot-plugin-divination` 并启用，右侧栏即可打开「灵签易占」。
桌面端会从本包的 `dsBot.ui` 入口加载 `ui/index.js`。

## 结构

| 路径 | 作用 |
| --- | --- |
| `index.js`、`cordis.patch.yml` | DSH bundle 的宿主侧入口。功能全在 UI，这一层只负责让包成为可安装、可启用的 bundle |
| `ui/index.js` | 侧边栏入口：`ctx.style` + `ctx.slot('sidebar.right.pane.tab')` |
| `ui/app.js` 与各 `*-panel.js` | 四个面板（起卦／卦库／历法／卦历） |
| `ui/engine/` | 上游推演引擎（MIT，见 `NOTICE.md`） |
| `ui/store.js` | 卦历的 `localStorage` 存取 |
| `test/` | `npm test` 会跑的单元测试 |

## 来源与许可

本插件改编自 MiniMax MiniApps 社区的 **chinese-divination（灵签易占）**，作者 weekbin，MIT 许可。
上游许可证全文在 `licenses/chinese-divination-LICENSE.txt`，逐文件说明与改动见 `NOTICE.md`。
本仓库其余代码为 Apache-2.0。

上游的 MCP 工具（让 Agent 在对话里起卦）没有搬过来：UI 插件无法在宿主注册端点或工具。

## 验证

```sh
npm test          # node --test plugins/
npm run validate  # 清单与 registry.json 校验
```
