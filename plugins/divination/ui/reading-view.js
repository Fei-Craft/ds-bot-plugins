import { h, useCallback, useMemo, useState } from './runtime.js'
import { HexagramFigure } from './hexagram-figure.js'
import { DISCLAIMER, factRows, formatMoment, summaryTail } from './format.js'
import { MAX_NOTE, findReading, removeReading, saveReading } from './store.js'

export function ReadingView({ reading, onSaved }) {
  const [note, setNote] = useState('')
  const [status, setStatus] = useState(null)
  // Saving or removing changes what the store holds for this id, so the lookup cannot
  // depend on `reading.id` alone: without `savedVersion` the button would keep showing
  // the state from the first render.
  const [savedVersion, setSavedVersion] = useState(0)
  const saved = useMemo(() => findReading(reading.id) !== null, [reading.id, savedVersion])
  const verdict = reading.verdict

  const save = useCallback(() => {
    const result = saveReading(reading, note)
    setSavedVersion((value) => value + 1)
    if (result.ok) {
      setStatus({ text: '已存入卦历。', bad: false })
      onSaved?.()
      return
    }
    setStatus({ text: result.error, bad: true })
  }, [reading, note, onSaved])

  const drop = useCallback(() => {
    const removed = removeReading(reading.id)
    setSavedVersion((value) => value + 1)
    if (!removed) {
      setStatus({ text: '这一卦已经不在卦历里了。', bad: true })
      return
    }
    setStatus({ text: '已从卦历移除。', bad: false })
    onSaved?.()
  }, [reading.id, onSaved])

  return h('section', { className: 'dvg-card' },
    h('div', { className: 'dvg-head' },
      h('div', null,
        h('h2', { className: 'dvg-h' }, reading.question || reading.method),
        h('p', { className: 'dvg-sub' }, `${reading.method} · ${formatMoment(reading.createdAt)}`)),
      h('span', { className: 'dvg-badge' }, `${verdict.label} · ${verdict.key}`)),
    h('section', { className: 'dvg-verdict', 'aria-label': '结论' },
      h('p', { className: 'dvg-verdict-lead' },
        h('span', { className: 'dvg-verdict-mark' }, verdict.label),
        h('span', { className: 'dvg-verdict-tail' }, summaryTail(verdict.summary))),
      h('p', { className: 'dvg-text' }, verdict.text),
      reading.topicLine ? h('p', { className: 'dvg-text' }, reading.topicLine) : null,
      h('p', { className: 'dvg-sub' },
        `怎么算的：${verdict.key}，光看生克本为${verdict.relationVerdict}；体卦逢当月令为「${verdict.vitality}」，两下一合 ${verdict.score} 分，落到${verdict.label}。`),
      h('div', { className: 'dvg-picks' },
        h('div', null,
          h('h3', { className: 'dvg-sec' }, '宜'),
          h('ul', { className: 'dvg-list' }, reading.advice.suitable.map((item) => h('li', { key: item }, item)))),
        h('div', null,
          h('h3', { className: 'dvg-sec' }, '忌'),
          h('ul', { className: 'dvg-list' }, reading.advice.avoid.map((item) => h('li', { key: item }, item))))),
      reading.advice.caution ? h('p', { className: 'dvg-text' }, reading.advice.caution) : null),
    h(HexagramFigure, {
      title: '本卦',
      hexagram: reading.hexagram,
      lines: reading.lines,
      jingfang: reading.jingfang,
      states: reading.states,
      sixGods: reading.sixGods,
      useGodPosition: reading.useGod?.picked?.position ?? null,
      hidden: reading.useGod?.hidden ?? [],
    }),
    reading.changed ? h(HexagramFigure, {
      title: '变卦',
      hexagram: reading.changed,
      jingfang: reading.changedJingfang,
      transforms: reading.transforms,
    }) : null,
    h('dl', { className: 'dvg-facts' },
      factRows(reading).flatMap(([term, value]) => [
        h('dt', { key: `${term}:term` }, term),
        h('dd', { key: `${term}:value` }, value),
      ])),
    reading.cadence ? h('p', { className: 'dvg-sub' }, `何时会变：${reading.cadence.text}`) : null,
    h('ul', { className: 'dvg-insights' },
      reading.insights.map((item, index) => h('li', { key: index },
        h('strong', null, item.title),
        h('span', null, item.text)))),
    h('div', { className: 'dvg-cols' },
      h('div', null,
        h('h3', { className: 'dvg-sec' }, '起卦依据'),
        h('ul', { className: 'dvg-list' },
          reading.details.map((item, index) => h('li', { key: index }, `${item.label}：${item.value}`)))),
      h('div', null,
        h('h3', { className: 'dvg-sec' }, '参详之卦'),
        h('ul', { className: 'dvg-list' },
          h('li', null, `互卦（过程）：${reading.mutual.name}`),
          h('li', null, `错卦（旁支）：${reading.opposite.name}`),
          h('li', null, `综卦（反求）：${reading.inverted.name}`),
          reading.timing ? h('li', { key: 'timing' }, `应期：${reading.timing}`) : null))),
    h('div', { className: 'dvg-row' },
      h('input', {
        className: 'dvg-input',
        type: 'text',
        maxLength: MAX_NOTE,
        placeholder: '补一句批注（可留空）',
        'aria-label': '批注',
        value: note,
        onChange: (event) => setNote(event.target.value),
      }),
      saved
        ? h('button', { type: 'button', className: 'dvg-btn is-danger', onClick: drop }, '从卦历移除')
        : h('button', { type: 'button', className: 'dvg-btn is-primary', onClick: save }, '存入卦历')),
    status ? h('p', { className: status.bad ? 'dvg-error' : 'dvg-sub', role: 'status' }, status.text) : null,
    h('p', { className: 'dvg-note' }, DISCLAIMER))
}
