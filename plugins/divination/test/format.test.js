import assert from 'node:assert/strict'
import test from 'node:test'

import { buildReading } from '../ui/engine/divination.mjs'
import { castFromParams } from '../ui/engine/cast-params.mjs'
import {
  DISCLAIMER,
  afterColon,
  clashFact,
  factRows,
  formatMoment,
  positionLabel,
  stateMarks,
  summaryTail,
  useGodFact,
} from '../ui/format.js'

const NOW = new Date(2026, 11, 18, 10, 30, 0)

test('the disclaimer is the upstream wording', () => {
  assert.match(DISCLAIMER, /仅供娱乐/)
  assert.match(DISCLAIMER, /不构成任何建议/)
})

test('summaryTail keeps only the actionable half', () => {
  assert.equal(summaryTail('大吉：可进'), '可进')
  assert.equal(summaryTail('平'), '平')
  assert.equal(summaryTail(undefined), '')
})

test('afterColon drops the line title', () => {
  assert.equal(afterColon('初九：潜龙勿用。'), '潜龙勿用。')
  assert.equal(afterColon('没有冒号'), '没有冒号')
})

test('stateMarks lists void, break and tomb before clash, combine and punish', () => {
  assert.deepEqual(stateMarks(null), [])
  assert.deepEqual(
    stateMarks({ void: true, voidKind: '假空', broken: true, tomb: false, dark: true, dayBroken: false, pressed: false, combined: false, punished: false }),
    ['旬空·假空', '月破', '暗动'],
  )
  assert.deepEqual(
    stateMarks({ void: false, broken: false, tomb: true, dark: false, dayBroken: true, pressed: false, combined: true, punished: true }),
    ['入墓', '日破', '逢合', '犯刑'],
  )
})

test('useGodFact says where the god sits, or where it hides', () => {
  assert.equal(useGodFact(null), '')
  assert.equal(
    useGodFact({ picked: { label: '初爻' }, present: ['妻财'], absent: [], why: '卦中独一', hidden: [] }),
    '取妻财 · 初爻（卦中独一）',
  )
  assert.equal(
    useGodFact({ picked: null, present: [], absent: ['官鬼'], hidden: [] }),
    '取官鬼 · 不上卦，本宫首卦亦无',
  )
  assert.equal(
    useGodFact({ picked: null, present: [], absent: ['官鬼'], hidden: [{ position: 3, hushen: '甲寅木' }] }),
    '取官鬼 · 不上卦，伏3爻 甲寅木',
  )
})

test('clashFact names the whole-hexagram clashes', () => {
  assert.equal(clashFact(null), '')
  assert.equal(
    clashFact({ chong: false, he: true, changedChong: false, changedHe: true, heToChong: false, chongToChong: false, transformClash: [2] }),
    '本卦六合 · 变卦六合 · 动爻变冲：二爻',
  )
})

test('positionLabel and formatMoment stay local and stable', () => {
  assert.equal(positionLabel(1), '初爻')
  assert.equal(positionLabel(6), '上爻')
  assert.equal(formatMoment(NOW.toISOString()), '2026-12-18 10:30')
  assert.equal(formatMoment('not a date'), 'not a date')
})

test('factRows covers body, use, relation, host and guest', () => {
  const reading = buildReading(castFromParams({ method: 'coins', sums: [6, 7, 8, 9, 7, 8] }, NOW), {
    question: '这笔钱该不该投',
    now: NOW,
  })
  const terms = factRows(reading).map(([term]) => term)
  assert.deepEqual(terms.slice(0, 4), ['体卦（我）', '用卦（事）', '生克', '主客'])
  assert.ok(terms.includes('六亲世应'))
  assert.ok(terms.includes('用神'))
  assert.ok(terms.includes('月令旺衰'))
  assert.ok(terms.includes('旬空月破'))
})
