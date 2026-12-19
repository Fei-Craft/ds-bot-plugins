import { h, useCallback, useMemo, useState } from './runtime.js'
import { HEXAGRAM_LIST } from './engine/hexagrams.mjs'
import { lineText } from './engine/yao.mjs'
import { lineXiang } from './engine/xiang-chuan.mjs'
import { MAX_QUESTION, castFromParams, clampText } from './engine/cast-params.mjs'
import { buildReading } from './engine/divination.mjs'
import { afterColon } from './format.js'

const POSITIONS = [1, 2, 3, 4, 5, 6]

export function LibraryPanel({ onCast }) {
  const [keyword, setKeyword] = useState('')
  const [selected, setSelected] = useState(HEXAGRAM_LIST[0].order)
  const [question, setQuestion] = useState('')
  const [problem, setProblem] = useState(null)

  const matches = useMemo(() => {
    const needle = keyword.trim()
    if (needle === '') return HEXAGRAM_LIST
    return HEXAGRAM_LIST.filter((item) => item.name.includes(needle)
      || item.upperTrigram.name.includes(needle)
      || item.lowerTrigram.name.includes(needle))
  }, [keyword])

  const current = HEXAGRAM_LIST[selected - 1]

  const cast = useCallback(() => {
    try {
      const now = new Date()
      const reading = buildReading(castFromParams({ method: 'hexagram', key: current.key }, now), {
        question: clampText(question, MAX_QUESTION),
        now,
      })
      setProblem(null)
      onCast(reading)
    } catch (error) {
      setProblem(error?.message ?? String(error))
    }
  }, [current.key, question, onCast])

  return h('div', { className: 'dvg-panel' },
    h('section', { className: 'dvg-card' },
      h('label', { className: 'dvg-label', htmlFor: 'dvg-library-search' }, '搜卦'),
      h('input', {
        id: 'dvg-library-search',
        className: 'dvg-input',
        type: 'text',
        maxLength: 40,
        placeholder: '卦名或上下卦，如「乾」「雷」',
        value: keyword,
        onChange: (event) => setKeyword(event.target.value),
      }),
      matches.length === 0
        ? h('p', { className: 'dvg-empty' }, '没有匹配的卦。')
        : h('div', { className: 'dvg-grid' },
          matches.map((item) => h('button', {
            key: item.order,
            type: 'button',
            className: 'dvg-cell',
            'aria-pressed': selected === item.order ? 'true' : 'false',
            onClick: () => setSelected(item.order),
          },
          h('span', { className: 'dvg-cell-order' }, item.order),
          h('span', { className: 'dvg-cell-symbol' }, item.symbol),
          h('span', { className: 'dvg-cell-name' }, item.name))))),
    h('section', { className: 'dvg-card' },
      h('div', { className: 'dvg-figure-head' },
        h('span', { className: 'dvg-figure-name' }, current.name),
        h('span', { className: 'dvg-figure-symbol' }, current.symbol),
        h('span', { className: 'dvg-figure-title' }, `第 ${current.order} 卦`)),
      h('p', { className: 'dvg-text' }, `卦辞：${current.judgment}`),
      h('p', { className: 'dvg-text' }, `象曰：${current.image}`),
      h('p', { className: 'dvg-sub' }, `彖曰：${current.tuan}`),
      h('ul', { className: 'dvg-list' },
        POSITIONS.map((position) => h('li', { key: position },
          h('span', null, lineText(current.order, position)),
          h('span', { className: 'dvg-sub' }, ` 象曰：${afterColon(lineXiang(current.order, position))}`)))),
      h('label', { className: 'dvg-label', htmlFor: 'dvg-library-question' }, '以此卦起一卦 · 所问何事'),
      h('input', {
        id: 'dvg-library-question',
        className: 'dvg-input',
        type: 'text',
        maxLength: MAX_QUESTION,
        placeholder: '写一句你真正想问的事（可留空）',
        value: question,
        onChange: (event) => setQuestion(event.target.value),
      }),
      h('div', { className: 'dvg-row' },
        h('button', { type: 'button', className: 'dvg-btn is-primary', onClick: cast }, '以此卦起一卦')),
      problem ? h('p', { className: 'dvg-error', role: 'alert' }, problem) : null))
}
