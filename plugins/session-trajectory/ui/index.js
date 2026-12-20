// Desktop UI entry (package.json `dsBot.ui.entry`). It adds one tab to the
// right-hand sidebar; all data comes from the host's own api/bot route.

import { createApi } from './api.js'
import { createTrajectoryIcon } from './lib/icons.js'
import { createPane } from './pane.js'
import { panelCss } from './styles.js'

export const SLOT = 'sidebar.right.pane.tab'
export const KEY = 'session-trajectory'

export function apply(ctx) {
  const React = ctx?.get?.('react')
  if (!React || typeof React.createElement !== 'function') {
    throw new TypeError('ds-bot-plugin-session-trajectory: the host did not provide the react service')
  }
  ctx.style(panelCss)
  const Pane = createPane(React, { call: createApi(), now: () => Date.now() })
  const Icon = createTrajectoryIcon(React)
  return ctx.slot({
    name: SLOT,
    id: KEY,
    meta: {
      label: '会话轨迹',
      icon: props => Icon(props),
      width: { min: 320, initial: 400, max: 560 },
      teamOnly: false,
    },
  }, Pane)
}

export default apply
