// The preview Side App: two charts from the kit, sample data, and a live toggle that shows a
// drawn chart taking new values.
import { rankedBars, sparkRows } from './charts.js'
import { barsAt, sparksAt } from './sample-data.js'

export function createPanel(React, kit) {
  const { createElement, useEffect, useMemo, useState } = React
  const { ChartHost } = kit

  return function ChartsPanel({ visible, active }) {
    const [view, setView] = useState('bars')
    const [live, setLive] = useState(false)
    const [step, setStep] = useState(0)
    const running = visible !== false && active !== false

    useEffect(() => {
      if (!live || !running) return undefined
      const timer = setInterval(() => setStep((value) => value + 1), 1200)
      return () => clearInterval(timer)
    }, [live, running])

    const rows = useMemo(() => (view === 'bars' ? barsAt(step) : sparksAt(step)), [view, step])

    return createElement('div', { className: 'rhpc-root' },
      createElement('div', { className: 'rhpc-head' },
        createElement('div', { className: 'rhpc-title' }, 'rhp charts'),
        createElement('div', { className: 'rhpc-sub' }, 'Vendored rhp runtime, drawn without eval')),
      createElement('div', { className: 'rhpc-choices', role: 'group', 'aria-label': 'Chart' },
        createElement('button', {
          type: 'button', className: 'rhpc-chip', 'aria-pressed': String(view === 'bars'),
          onClick: () => setView('bars'),
        }, 'Ranked bars'),
        createElement('button', {
          type: 'button', className: 'rhpc-chip', 'aria-pressed': String(view === 'sparks'),
          onClick: () => setView('sparks'),
        }, 'Sparklines')),
      createElement('div', { className: 'rhpc-choices' },
        createElement('button', {
          type: 'button', className: 'rhpc-chip', 'aria-pressed': String(live),
          onClick: () => setLive((on) => !on),
        }, live ? 'Live: on' : 'Live: off')),
      createElement('div', { className: 'rhpc-card' },
        view === 'bars'
          ? createElement(ChartHost, { chart: rankedBars, rows, label: 'Tokens by model, millions' })
          : createElement(ChartHost, { chart: sparkRows, rows, label: 'Requests per minute' })),
      createElement('p', { className: 'rhpc-note' },
        'Other side apps reuse this base through the rhpCharts UI service; see README.md.'))
  }
}
