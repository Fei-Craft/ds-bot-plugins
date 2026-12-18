// Desktop UI entry (package.json `dsBot.ui.entry`). It adds one tab to the right-hand sidebar,
// draws its charts with the rhpCharts kit, and reads everything from the host's api/bot route.

import { createApi } from './api.js'
import { createCharts } from './charts.js'
import { panelCss } from './styles.js'
import { createRepoXray, createXrayIcon } from './view.js'

export const SLOT = 'sidebar.right.pane.tab'
export const KEY = 'dsbot-repo-xray'
export const SERVICE = 'rhpCharts'

export function apply(ctx) {
  const React = ctx?.get?.('react')
  const kit = ctx?.get?.(SERVICE)
  if (!React || typeof React.createElement !== 'function' || !kit || typeof kit.ChartHost !== 'function') return undefined
  const unstyle = ctx.style(panelCss)
  const Panel = createRepoXray(React, { api: createApi(), charts: createCharts(kit), kit })
  const Icon = createXrayIcon(React)
  // The host authorizes team Bot conversations only, so a Classic session must not see this tab.
  const unslot = ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT,
    key: KEY,
    inject: sessionId => ({ sessionId }),
    meta: { label: 'Repo X-Ray', icon: Icon, width: { min: 240, initial: 400, max: 560 }, teamOnly: true },
  }, Panel))
  return () => { unstyle?.(); unslot?.() }
}

export default apply
