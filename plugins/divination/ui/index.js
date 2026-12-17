import { bindReact, h } from './runtime.js'
import { createApp } from './app.js'
import { STYLE_TEXT } from './styles.js'

/**
 * Sidebar entry. Everything runs in the renderer: the engine is vendored under
 * `ui/engine/`, so the app makes no request and needs no host endpoint.
 */
export function apply(ctx) {
  bindReact(ctx.get('react'))
  ctx.style(STYLE_TEXT)
  ctx.slot({
    name: 'sidebar.right.pane.tab',
    id: 'divination',
    meta: {
      label: '灵签易占',
      icon: DivinationIcon,
      width: { min: 320, initial: 420, max: 640 },
    },
  }, createApp())
}

/** Three lines, the middle one broken: a hexagram small enough for a tab strip. */
function DivinationIcon() {
  return h('svg', {
    width: 15,
    height: 15,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  },
  h('path', { d: 'M4 5.5h12' }),
  h('path', { d: 'M4 10h4.5' }),
  h('path', { d: 'M11.5 10H16' }),
  h('path', { d: 'M4 14.5h12' }))
}
