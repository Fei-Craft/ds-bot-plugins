# rhp 图表

DS Bot 侧边栏应用的图表底座。插件内置 [rhp](https://github.com/bezda-team/rhp) 图表运行时，给其他
UI 插件提供一套在右侧面板画图的套件，并自带一个侧边栏应用 **Charts** 作为验证。

插件只有 UI 部分：不在宿主注册任何东西，也不需要宿主改动。

## 为什么运行时在这里重新构建

rhp 发布了 `@bezda/rhp/standalone`（单模块、含 Solid），它的示例用 rhp 的 `html` 模板标签写图表。
这个模板在运行期用 Function 构造器编译自己，而 DS Bot 渲染进程的 CSP 是 `script-src 'self'`，会
直接拒绝，图表一画就抛 `EvalError`。

所以 `ui/vendor/rhp.js` 由 `scripts/build-vendor.mjs` 从已发布的包构建：rhp 的浏览器构建、它需要的
Solid 运行时，以及 Solid 的 hyperscript。产物没有 import、不发网络请求、运行期不编译任何代码。
这里的图表用 `createComponent` 与 `h` 写，不用 `html` 模板。许可证与被去掉的部分见
`THIRD_PARTY_NOTICES.md`。

## 目录

| 路径 | 内容 |
|---|---|
| `ui/index.js` | 侧边栏应用入口：注册 **Charts** 页签，提供 `rhpCharts` 服务 |
| `ui/kit.js` | 套件：`defineChart`、`loadRhp`、`mountChart`、主题读取与监听、`ChartHost` |
| `ui/charts.js` | 两个按其他侧边栏应用的写法定义的图表 |
| `ui/panel.js` | 预览面板：切换图表、实时数据开关 |
| `ui/vendor/rhp.js` | 生成的运行时，旁边是两份许可证文本 |
| `scripts/build-vendor.mjs` | 按已安装的依赖重建运行时 |

## 在别的侧边栏应用里用这套套件

插件把套件作为 `rhpCharts` UI 服务提供。别的应用声明依赖后读取：

```json
"dsBot": { "ui": { "entry": "./ui/index.js", "inject": ["rhpCharts"] } }
```

```js
export function apply(ctx) {
  const React = ctx.get('react')
  const { ChartHost, defineChart } = ctx.get('rhpCharts')

  // 应用不引入运行时：工厂在图表第一次绘制时拿到它。
  const usageBars = defineChart(({ Bar, Chart, Plot, createComponent, createMemo, h, nice, slat }) => {
    const Row = slat({ thickness: 30, room: { start: 'auto', end: 48 } }, (d) => h('div', { class: 'row' },
      createComponent(Bar, { get to() { return d.value } }),
    )())
    return (props) => {
      const rows = () => props.rows ?? []
      const scale = createMemo(() => nice(0, rows().reduce((top, row) => Math.max(top, Number(row?.value) || 0), 1)))
      let plot
      return createComponent(Chart, {
        get scale() { return [scale().min, scale().max] },
        get ticks() { return scale().ticks },
        get label() { return props.label ?? 'Usage' },
        get children() {
          return (plot ??= createComponent(Plot, { get rows() { return rows() }, children: Row }))
        },
      })
    }
  })

  function UsagePane() {
    const rows = React.useMemo(() => [{ name: 'deepseek-chat', value: 412 }], [])
    return React.createElement(ChartHost, { chart: usageBars, rows })
  }
  // ...
}
```

`ChartHost` 接收 `chart`，其余 props 都转交给图表。它在首次使用时加载运行时，随新 props 更新图表，
把 DS Bot 的 `--bt-*` 变量读成图表主题，并在宿主切换深浅色时重画主题。

已经持有运行时的应用也可以直接传图表函数：`(props, rhp) => element`。
`mountChart(rhp, chart, element, props)` 会把 props 与运行时一起交给这两种写法。

## 写图表

在这套运行时下有五条规则：

1. 用 `defineChart((rhp) => (props) => element)` 定义，模块本身不引入运行时。
2. rhp 组件用 `createComponent` 创建；普通元素用 `h` 并调用返回值
   （`h('div', { class: 'row' }, ...)()`），因为 slat 必须返回一个元素。
3. 需要保持响应式的值写成 getter：`get to() { return d.value }`。rhp 读的是属性的值，写成函数会被
   当成文本画进图表。
4. rhp 本身就当作函数用的值（slat、`order`、`key`）原样传入。
5. 组件子节点在父组件的 `children` getter 里创建并保存，这样它只在父组件的上下文里创建一次。

坐标轴只从有效数值算，避免一条缺失或 `NaN` 的记录把整张图截成 `0..1`；`ui/charts.js` 里的
`barDomain` 与 `sparkDomain` 是范例。

## 重建运行时

```sh
npm install --no-save --prefix .tmp-vendor @bezda/rhp@2.2.0 solid-js@1.9.15 esbuild@0.28.2
node scripts/build-vendor.mjs --deps .tmp-vendor
```

文件头的版本号取自已安装的依赖。

## 测试

```sh
node --test plugins/rhp-charts/test
```

测试覆盖包结构与清单、套件的辅助函数、其他侧边栏应用消费套件的方式（`defineChart` 与
`mountChart`）、范例图表的数据域，以及内置运行时：自包含、运行期不编译、导出齐全、来源与许可证
文本齐全。

## 许可证

插件自身代码为 Apache-2.0，与本仓库一致。内置运行时打包了 rhp 与 Solid，均为 MIT，许可证文本随产物
一起提供，并汇总在 `THIRD_PARTY_NOTICES.md`。
