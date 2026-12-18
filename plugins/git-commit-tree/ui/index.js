// Entry of the Git Commit Tree side app.
//
// Declares one sidebar tab through the documented `sidebar.right.pane.tab` slot.
// The plugin has no host-side half: every git read goes through the host's own
// api/bot route, which DS Bot answers with its read-only git endpoints.
//
// The rhp Charts kit is used for the activity chart when the rhp Charts plugin is
// installed, and read optionally so this panel still opens without it.

import { createApi } from './api.js'
import { TabIcon } from './lib/icons.js'
import { createPane } from './pane.js'
import { PANEL_CSS } from './style.js'

export const SLOT = 'sidebar.right.pane.tab'
export const KEY = 'dsbot-git-commit-tree'

export function apply(ctx) {
  const React = ctx?.get?.('react')
  if (!React || typeof React.createElement !== 'function') {
    throw new TypeError('ds-bot-plugin-git-commit-tree: the host did not provide the react service')
  }
  ctx.style(PANEL_CSS)
  // The kit is read when the panel renders, not here: plugins load in package-name
  // order and asynchronously, so rhpCharts can register after this apply() runs, and a
  // hot reload or a disable has to let go of the old reference.
  const getCharts = () => (ctx.has?.('rhpCharts') ? ctx.get('rhpCharts') : null)
  const Panel = createPane(React, { call: createApi(), getCharts })
  const Icon = props => TabIcon(React.createElement, props)
  return ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT,
    key: KEY,
    inject: sessionId => ({ sessionId }),
    meta: {
      label: 'Git 提交树',
      icon: Icon,
      width: { min: 320, initial: 400, max: 560 },
      teamOnly: false,
    },
  }, Panel))
}

export default apply
