// The Side App entry. It registers the Charts tab and provides the chart kit to other UI plugins
// as the `rhpCharts` service (they declare `"inject": ["rhpCharts"]` and read `ctx.get('rhpCharts')`).
// The vendored runtime and the panel load on first use, so an app that never opens the tab pays
// nothing for them.
import { createChartKit } from './kit.js'
import { PANEL_CSS } from './styles.js'

export const SERVICE = 'rhpCharts'

export function apply(ctx) {
  const React = ctx.get('react')
  const h = React.createElement
  const kit = createChartKit(React)

  function ChartsIcon() {
    return h('svg', {
      width: 14, height: 14, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
    },
      h('path', { d: 'M4 16V9M9 16V5M14 16v-4' }),
      h('path', { d: 'M3 16h14' }))
  }

  ctx.style(PANEL_CSS)
  ctx.provide(SERVICE, kit)

  function ChartsPane(props) {
    const [Panel, setPanel] = React.useState(null)
    const [failure, setFailure] = React.useState(null)

    React.useEffect(() => {
      let alive = true
      import('./panel.js').then(
        (module) => { if (alive) setPanel(() => module.createPanel(React, kit)) },
        (error) => { if (alive) setFailure(String(error && error.message ? error.message : error)) },
      )
      return () => { alive = false }
    }, [])

    if (failure) return h('div', { className: 'rhpc-root' }, h('p', { className: 'rhpc-note' }, `Charts failed to load: ${failure}`))
    if (!Panel) return h('div', { className: 'rhpc-root' }, h('p', { className: 'rhpc-note' }, 'Loading charts…'))
    return h(Panel, props)
  }

  ctx.slot({
    name: 'sidebar.right.pane.tab',
    id: 'rhp-charts',
    meta: {
      label: 'Charts',
      icon: ChartsIcon,
      width: { min: 320, initial: 420, max: 760 },
      teamOnly: false,
    },
  }, ChartsPane)
}
