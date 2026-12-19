import { h, useCallback, useMemo } from './runtime.js'
import { formatMoment } from './format.js'
import { listReadings, removeReading } from './store.js'

export function HistoryPanel({ version, onOpen, onChanged }) {
  const entries = useMemo(() => listReadings(), [version])

  const drop = useCallback((id) => {
    if (removeReading(id)) onChanged?.()
  }, [onChanged])

  if (entries.length === 0) {
    return h('section', { className: 'dvg-card' },
      h('p', { className: 'dvg-empty' }, '还没有存过卦。起一卦之后点「存入卦历」，它就会出现在这里。'))
  }

  return h('section', { className: 'dvg-card' },
    entries.map((entry) => h('div', { key: entry.id, className: 'dvg-entry' },
      h('div', null,
        h('p', { className: 'dvg-h' }, entry.reading.question || entry.reading.method),
        h('p', { className: 'dvg-sub' }, [
          entry.reading.method,
          formatMoment(entry.reading.createdAt),
          entry.reading.hexagram?.name,
          entry.reading.verdict?.label,
        ].filter(Boolean).join(' · ')),
        entry.note ? h('p', { className: 'dvg-sub' }, `批注：${entry.note}`) : null),
      h('div', { className: 'dvg-row' },
        h('button', {
          type: 'button',
          className: 'dvg-btn',
          onClick: () => onOpen(entry.reading),
        }, '打开'),
        h('button', {
          type: 'button',
          className: 'dvg-btn is-danger',
          onClick: () => drop(entry.id),
        }, '删除')))))
}
