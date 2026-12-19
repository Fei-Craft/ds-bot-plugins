import { h, useCallback, useState } from './runtime.js'
import { MAX_NUMBER, MAX_QUESTION, castFromParams, clampText } from './engine/cast-params.mjs'
import { buildReading, tossCoins } from './engine/divination.mjs'
import { randomInt } from './engine/random.mjs'
import { positionLabel } from './format.js'
import { ReadingView } from './reading-view.js'

const METHODS = [
  { id: 'time', label: '时间起卦', hint: '以年支序加月、日得上下卦，再加时支序得动爻；同一时辰内结果相同。' },
  { id: 'daily', label: '每日一卦', hint: '按年月日推算，同一天内结果不变，次日零点后即变。' },
  { id: 'numbers', label: '数字起卦', hint: '心里默念两个数：分取上下卦，两数之和取动爻。' },
  { id: 'coins', label: '铜钱摇卦', hint: '三枚铜钱掷六次，自初爻向上成卦；六为老阴、九为老阳。' },
]

const COIN_TOSSES = 6

export function CastPanel({ reading, onCast, onSaved }) {
  const [question, setQuestion] = useState('')
  const [method, setMethod] = useState('time')
  const [upper, setUpper] = useState('')
  const [lower, setLower] = useState('')
  const [tosses, setTosses] = useState([])
  const [problem, setProblem] = useState(null)

  const cast = useCallback((params) => {
    try {
      const now = new Date()
      const next = buildReading(castFromParams(params, now), {
        question: clampText(question, MAX_QUESTION),
        now,
      })
      setProblem(null)
      onCast(next)
    } catch (error) {
      setProblem({ message: error?.message ?? String(error), recovery: error?.recovery ?? '' })
    }
  }, [question, onCast])

  const toss = useCallback(() => {
    setTosses((current) => (current.length >= COIN_TOSSES ? current : [...current, tossCoins()]))
  }, [])

  const pickNumbers = useCallback(() => {
    setUpper(String(randomInt(MAX_NUMBER) + 1))
    setLower(String(randomInt(MAX_NUMBER) + 1))
  }, [])

  const active = METHODS.find((item) => item.id === method)

  return h('div', { className: 'dvg-panel' },
    h('section', { className: 'dvg-card' },
      h('label', { className: 'dvg-label', htmlFor: 'dvg-question' }, '所问何事'),
      h('input', {
        id: 'dvg-question',
        className: 'dvg-input',
        type: 'text',
        maxLength: MAX_QUESTION,
        placeholder: '写一句你真正想问的事（可留空）',
        value: question,
        onChange: (event) => setQuestion(event.target.value),
      }),
      h('div', { className: 'dvg-methods', role: 'group', 'aria-label': '起卦方法' },
        METHODS.map((item) => h('button', {
          key: item.id,
          type: 'button',
          className: 'dvg-btn',
          'aria-pressed': method === item.id ? 'true' : 'false',
          onClick: () => {
            setMethod(item.id)
            setProblem(null)
          },
        }, item.label))),
      h('p', { className: 'dvg-hint' }, active.hint),
      method === 'numbers' ? h('div', { className: 'dvg-row' },
        h('input', {
          className: 'dvg-input',
          type: 'number',
          min: 1,
          max: MAX_NUMBER,
          inputMode: 'numeric',
          placeholder: '第一数（上卦）',
          'aria-label': '第一数',
          value: upper,
          onChange: (event) => setUpper(event.target.value),
        }),
        h('input', {
          className: 'dvg-input',
          type: 'number',
          min: 1,
          max: MAX_NUMBER,
          inputMode: 'numeric',
          placeholder: '第二数（下卦）',
          'aria-label': '第二数',
          value: lower,
          onChange: (event) => setLower(event.target.value),
        }),
        h('button', { type: 'button', className: 'dvg-btn', onClick: pickNumbers }, '随手取数'),
        h('button', {
          type: 'button',
          className: 'dvg-btn is-primary',
          onClick: () => cast({ method: 'numbers', upper, lower }),
        }, '起卦')) : null,
      method === 'coins' ? h('div', { className: 'dvg-panel' },
        h('p', { className: 'dvg-sub', role: 'status' }, `已摇 ${tosses.length} / ${COIN_TOSSES} 爻`),
        tosses.length > 0 ? h('ol', { className: 'dvg-tosses' },
          tosses.map((item, index) => h('li', { key: index },
            `${positionLabel(index + 1)}：${item.sum} 点（${item.coins.filter(Boolean).length} 背）`))) : null,
        h('div', { className: 'dvg-row' },
          h('button', {
            type: 'button',
            className: 'dvg-btn',
            onClick: toss,
            disabled: tosses.length >= COIN_TOSSES,
          }, '掷钱'),
          h('button', {
            type: 'button',
            className: 'dvg-btn',
            onClick: () => setTosses([]),
            disabled: tosses.length === 0,
          }, '重来'),
          h('button', {
            type: 'button',
            className: 'dvg-btn is-primary',
            onClick: () => cast({ method: 'coins', sums: tosses.map((item) => item.sum) }),
            disabled: tosses.length !== COIN_TOSSES,
          }, '成卦解卦'))) : null,
      method === 'time' || method === 'daily' ? h('div', { className: 'dvg-row' },
        h('button', {
          type: 'button',
          className: 'dvg-btn is-primary',
          onClick: () => cast({ method }),
        }, '起卦')) : null,
      problem ? h('p', { className: 'dvg-error', role: 'alert' },
        problem.recovery ? `${problem.message} ${problem.recovery}` : problem.message) : null),
    reading ? h(ReadingView, { reading, onSaved }) : null)
}
