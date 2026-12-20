// Desktop UI entry (package.json `dsBot.ui.entry`). It adds one tab to the right-hand
// sidebar; all data comes from the host's own api/bot route.

import { createApi } from './api.js'
import { panelCss } from './styles.js'
import { createModelPanel, createModelsIcon } from './view.js'

export const SLOT = 'sidebar.right.pane.tab'
export const KEY = 'dsbot-model-panel'

function timeZoneOf() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined }
}

export function apply(ctx) {
  const React = ctx?.get?.('react')
  if (!React || typeof React.createElement !== 'function') return undefined
  const stopStyle = ctx.style(panelCss)
  try {
    const Panel = createModelPanel(React, { call: createApi(), timeZone: timeZoneOf() })
    const Icon = createModelsIcon(React)
    const stopSlot = ctx.slots.inject(SLOT, () => ctx.slots.register({
      name: SLOT,
      key: KEY,
      inject: sessionId => ({ sessionId }),
      meta: { label: 'Models', icon: Icon, width: { min: 320, initial: 400, max: 560 } },
    }, Panel))
    return () => {
      try { stopSlot?.() } finally { stopStyle?.() }
    }
  } catch (error) {
    stopStyle?.()
    throw error
  }
}

export default apply
