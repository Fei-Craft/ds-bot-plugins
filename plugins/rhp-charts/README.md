# rhp Charts

A chart base for DS Bot side apps. It vendors the [rhp](https://github.com/bezda-team/rhp) chart
runtime, gives other UI plugins a small kit for drawing charts in the right panel, and ships one
Side App, **Charts**, that shows the kit working.

The plugin is UI only. It registers nothing on the host and needs no host changes.

## Why the runtime is built here

rhp publishes `@bezda/rhp/standalone`, one module with Solid inside, and its recipes write charts
with rhp's `html` tagged template. That template builds itself with the Function constructor at run
time. DS Bot's renderer runs under a Content-Security-Policy with `script-src 'self'`, which refuses
it, so a chart written that way fails with an `EvalError` the moment it is drawn.

`ui/vendor/rhp.js` is therefore built by `scripts/build-vendor.mjs` from the published packages:
rhp's browser build, the Solid runtime it needs, and Solid's hyperscript. It has no imports, no
network calls and nothing that compiles code at run time. Charts here are written with
`createComponent` and `h` instead of the `html` template. See `THIRD_PARTY_NOTICES.md` for the
licences and for what the bundle leaves out.

## What is in the box

| Path | What it is |
|---|---|
| `ui/index.js` | The Side App entry: registers the **Charts** tab and provides the `rhpCharts` service |
| `ui/kit.js` | The kit: `defineChart`, `loadRhp`, `mountChart`, theme reading and watching, `ChartHost` |
| `ui/charts.js` | Two charts defined the way another side app defines them |
| `ui/panel.js` | The preview panel: chart switch, live data toggle |
| `ui/vendor/rhp.js` | The generated runtime, with both licence texts beside it |
| `scripts/build-vendor.mjs` | Rebuilds the runtime from the installed packages |

## Using the kit from another side app

The plugin provides the kit as the `rhpCharts` UI service. A side app declares it and reads it:

```json
"dsBot": { "ui": { "entry": "./ui/index.js", "inject": ["rhpCharts"] } }
```

```js
export function apply(ctx) {
  const React = ctx.get('react')
  const { ChartHost, defineChart } = ctx.get('rhpCharts')

  // The side app never imports the runtime: the factory gets it when the chart is first drawn.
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

`ChartHost` takes `chart` and hands it every other prop. It loads the runtime on first use, keeps
the chart in step with new props, reads DS Bot's `--bt-*` tokens into the chart's theme, and redraws
the theme when the host switches between light and dark.

A side app that already holds the runtime can pass a plain chart function instead:
`(props, rhp) => element`. `mountChart(rhp, chart, element, props)` calls either form with the
props and the runtime.

## Writing a chart

Five rules keep a chart right under this runtime:

1. Define it with `defineChart((rhp) => (props) => element)`, so the module never imports the runtime.
2. Make rhp components with `createComponent`; make plain elements with `h` and call the result
   (`h('div', { class: 'row' }, ...)()`), because a slat has to return one element.
3. A value that must stay reactive is a getter: `get to() { return d.value }`. rhp reads the prop's
   value, so a function would end up in the chart as text.
4. A value rhp expects to be a function itself (a slat, `order`, `key`) is passed as it is.
5. A component child is made inside the parent's `children` getter and kept, so it is created once,
   in the parent's context, and the parent's effects never rebuild it.

Build the scale from the finite values only, so one missing or `NaN` value cannot cut the chart
down to a `0..1` scale; `barDomain` and `sparkDomain` in `ui/charts.js` show it.

## Rebuilding the runtime

```sh
npm install --no-save --prefix .tmp-vendor @bezda/rhp@2.2.0 solid-js@1.9.15 esbuild@0.28.2
node scripts/build-vendor.mjs --deps .tmp-vendor
```

The banner's versions are read from the installed packages.

## Tests

```sh
node --test plugins/rhp-charts/test
```

The tests check the package shape and manifest, the kit's helpers, the way another side app
consumes the kit (`defineChart` and `mountChart`), the example charts' data domains, and the
vendored runtime: self-contained, no run-time compilation, expected exports, provenance and
licence texts.

## Licence

This plugin's own code is Apache-2.0, like the rest of this repository. The vendored runtime bundles
rhp and Solid, both MIT; their licence texts ship beside it and in `THIRD_PARTY_NOTICES.md`.
