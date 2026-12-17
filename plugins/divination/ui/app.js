import { h, useCallback, useState } from './runtime.js'
import { CastPanel } from './cast-panel.js'
import { LibraryPanel } from './library-panel.js'
import { AlmanacPanel } from './almanac-panel.js'
import { HistoryPanel } from './history-panel.js'

const TABS = [
  { id: 'cast', label: '起卦' },
  { id: 'library', label: '卦库' },
  { id: 'almanac', label: '历法' },
  { id: 'history', label: '卦历' },
]

/** Builds the sidebar root. Panels stay mounted so a draft question survives a tab switch. */
export function createApp() {
  return function DivinationApp() {
    const [tab, setTab] = useState('cast')
    const [reading, setReading] = useState(null)
    const [savedVersion, setSavedVersion] = useState(0)

    const openReading = useCallback((next) => {
      setReading(next)
      setTab('cast')
    }, [])
    const bumpSaved = useCallback(() => setSavedVersion((value) => value + 1), [])

    return h('div', { className: 'dvg' },
      h('div', { className: 'dvg-tabs', role: 'tablist', 'aria-label': '灵签易占' },
        TABS.map((item) => h('button', {
          key: item.id,
          type: 'button',
          role: 'tab',
          className: 'dvg-tab',
          'aria-selected': tab === item.id ? 'true' : 'false',
          onClick: () => setTab(item.id),
        }, item.label))),
      h('div', { className: 'dvg-panel', hidden: tab !== 'cast' },
        h(CastPanel, { reading, onCast: setReading, onSaved: bumpSaved })),
      h('div', { className: 'dvg-panel', hidden: tab !== 'library' },
        h(LibraryPanel, { onCast: openReading })),
      h('div', { className: 'dvg-panel', hidden: tab !== 'almanac' },
        h(AlmanacPanel, null)),
      h('div', { className: 'dvg-panel', hidden: tab !== 'history' },
        h(HistoryPanel, { version: savedVersion, onOpen: openReading, onChanged: bumpSaved })))
  }
}
