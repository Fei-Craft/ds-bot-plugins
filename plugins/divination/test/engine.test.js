import assert from 'node:assert/strict'
import test from 'node:test'

import { almanac } from '../ui/engine/almanac.mjs'
import { CAST_METHODS, MAX_NUMBER, MAX_QUESTION, castFromParams } from '../ui/engine/cast-params.mjs'
import { buildReading, castByCoins, castByTime, castDaily, tossCoins } from '../ui/engine/divination.mjs'
import { HEXAGRAM_LIST, TRIGRAMS, hexagramByKey, hexagramSymbol } from '../ui/engine/hexagrams.mjs'
import { randomInt } from '../ui/engine/random.mjs'

const NOW = new Date(2026, 11, 18, 10, 30, 0)
const VERDICTS = ['大吉', '吉', '平', '凶', '大凶']

test('the hexagram table holds 64 unique hexagrams in the received order', () => {
  assert.equal(HEXAGRAM_LIST.length, 64)
  assert.deepEqual(HEXAGRAM_LIST.map((item) => item.order), Array.from({ length: 64 }, (_, index) => index + 1))
  const keys = new Set(HEXAGRAM_LIST.map((item) => item.key))
  assert.equal(keys.size, 64)
  for (const item of HEXAGRAM_LIST) {
    assert.match(item.key, /^[01]{6}$/)
    assert.equal(hexagramSymbol(item.key).length, 6)
    assert.equal(hexagramByKey(item.key), item)
  }
  assert.equal(HEXAGRAM_LIST[0].name, '乾为天')
  assert.equal(HEXAGRAM_LIST[63].name, '火水未济')
})

test('the eight trigrams carry the early numbers 1 to 8', () => {
  assert.equal(Object.keys(TRIGRAMS).length, 8)
  assert.deepEqual(Object.values(TRIGRAMS).map((item) => item.early).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('casting by time is deterministic for a fixed moment', () => {
  const first = castByTime(NOW)
  const second = castByTime(new Date(NOW))
  assert.equal(first.hexagram.name, '风火家人')
  assert.equal(first.method, '时间起卦')
  assert.deepEqual(first.positions, second.positions)
  assert.equal(first.hexagram.key, second.hexagram.key)
  assert.equal(first.positions.length, 1)
  assert.ok(first.positions[0] >= 1 && first.positions[0] <= 6)
  assert.equal(first.sums.length, 6)
  assert.ok(first.sums.every((sum) => sum === null))
})

test('the daily cast repeats within a day and names tomorrow', () => {
  const cast = castDaily(NOW)
  assert.equal(cast.method, '每日一卦')
  assert.equal(cast.hexagram.key, castDaily(new Date(NOW)).hexagram.key)
  assert.match(cast.cadence.next, /^明日/)
})

test('coin casting rejects anything that is not six sums of 6 to 9', () => {
  assert.throws(() => castByCoins([6, 7, 8, 9, 7]), /6 到 9/)
  assert.throws(() => castByCoins([6, 7, 8, 9, 7, 5]), /6 到 9/)
  assert.throws(() => castByCoins([6, 7, 8, 9, 7, Number.NaN]), /6 到 9/)
  const cast = castByCoins([6, 7, 8, 9, 7, 8])
  assert.equal(cast.method, '摇卦')
  assert.deepEqual(cast.positions, [1, 4])
  assert.equal(cast.hexagram.name, '泽水困')
})

test('a coin toss yields three coins and a sum of 6 to 9', () => {
  for (let round = 0; round < 50; round += 1) {
    const toss = tossCoins()
    assert.equal(toss.coins.length, 3)
    assert.ok(toss.sum >= 6 && toss.sum <= 9)
    assert.equal(toss.sum, toss.coins.reduce((total, isBack) => total + (isBack ? 3 : 2), 0))
  }
})

test('the browser random source stays in range and covers both sides of a coin', () => {
  assert.equal(randomInt(1), 0)
  assert.throws(() => randomInt(0), RangeError)
  assert.throws(() => randomInt(1.5), RangeError)
  const seen = new Set()
  for (let round = 0; round < 200; round += 1) seen.add(randomInt(2))
  assert.deepEqual([...seen].sort(), [0, 1])
})

test('cast parameters are validated before the engine sees them', () => {
  assert.deepEqual([...CAST_METHODS], ['time', 'daily', 'numbers', 'coins', 'hexagram'])
  assert.equal(MAX_QUESTION, 120)
  assert.equal(MAX_NUMBER, 1_000_000_000)
  assert.throws(() => castFromParams({ method: 'nope' }, NOW), /未知的起法/)
  assert.throws(() => castFromParams({ method: 'numbers', upper: 0, lower: 5 }, NOW), /1 到 1000000000/)
  assert.throws(() => castFromParams({ method: 'numbers', upper: 1.5, lower: 5 }, NOW), /整数/)
  assert.throws(() => castFromParams({ method: 'coins', sums: [6, 7, 8] }, NOW), /6 次掷钱结果/)
  assert.throws(() => castFromParams({ method: 'hexagram', key: '01001' }, NOW), /六爻的卦 key/)
  assert.equal(castFromParams({ method: 'hexagram', key: '010110' }, NOW).hexagram.name, '泽水困')
  assert.equal(castFromParams({}, NOW).method, '时间起卦')
})

test('a reading carries every block the sidebar renders', () => {
  const reading = buildReading(castFromParams({ method: 'coins', sums: [6, 7, 8, 9, 7, 8] }, NOW), {
    question: '这笔钱该不该投',
    now: NOW,
  })
  assert.ok(VERDICTS.includes(reading.verdict.label))
  assert.equal(reading.lines.length, 6)
  assert.equal(reading.movingLines.length, 2)
  assert.equal(reading.states.length, 6)
  assert.equal(reading.jingfang.lines.length, 6)
  assert.equal(reading.sixGods.length, 6)
  assert.ok(reading.insights.length >= 5)
  assert.ok(Array.isArray(reading.advice.suitable) && reading.advice.suitable.length > 0)
  assert.ok(Array.isArray(reading.advice.avoid) && reading.advice.avoid.length > 0)
  assert.ok(reading.details.length > 0)
  assert.equal(reading.topic.key, 'wealth')
  assert.equal(reading.createdAt, NOW.toISOString())
  for (const key of ['ask', 'topic', 'verdict', 'why', 'onTopic', 'timing', 'actions', 'caution']) {
    assert.equal(typeof reading.plain[key], 'string')
  }
  assert.equal(reading.hexagram.name, '泽水困')
  assert.equal(reading.changed.name, '水泽节')
})

test('the almanac lists twelve hours with exactly one of them current', () => {
  const snapshot = almanac(NOW)
  assert.equal(snapshot.hours.length, 12)
  assert.equal(snapshot.hours.filter((item) => item.current).length, 1)
  assert.match(snapshot.date, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(snapshot.day.name, '丙寅')
})
