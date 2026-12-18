// Desktop UI entry (package.json `dsBot.ui.entry`). It adds one tab to the right-hand
// sidebar; all data comes from the host's own api/bot route.

import { createApi } from './api.js'
import { panelCss } from './styles.js'
import { createLensIcon, createPanel } from './view.js'

export const SLOT = 'sidebar.right.pane.tab'
export const KEY = 'dsbot-mcp-call-lens'

export function apply(ctx) {
  const React = ctx?.get?.('react')
  if (!React || typeof React.createElement !== 'function') return undefined
  const stopStyle = ctx.style(panelCss)
  // rhpCharts is optional: with the rhp Charts plugin installed the panel draws rhp
  // charts, and without it the same figures as plain bars.
  const Panel = createPanel(React, { call: createApi(), getKit: () => ctx.get?.('rhpCharts') ?? null })
  const Icon = createLensIcon(React)
  const stopSlot = ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT,
    key: KEY,
    inject: sessionId => ({ sessionId }),
    meta: { label: 'MCP Lens', icon: Icon, width: { min: 320, initial: 420, max: 760 } },
  }, Panel))
  // Unloading the plugin takes the tab and the styles down together.
  return () => {
    stopSlot?.()
    stopStyle?.()
  }
}

export default apply
