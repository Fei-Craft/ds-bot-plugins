// Pure helpers shared by the panels: no React, no DOM, no engine imports, so the unit
// tests can exercise them directly.

/** 免责声明逐字取自上游 MCP 层，措辞不在这里另写一份。 */
export const DISCLAIMER = '内容由 AI 生成，仅供娱乐，无实际预测功能。卦象不构成任何建议、预测或决策依据，不应作为医疗、法律、财务等重要决定的参考。'

const POSITION_LABELS = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻']

/** @param {number} position 1 至 6 */
export function positionLabel(position) {
  return POSITION_LABELS[position - 1] ?? `${position}爻`
}

/** 爻辞与象辞都带「爻题：」前缀，正文从这里取。 */
export function afterColon(entry) {
  const text = String(entry ?? '')
  const at = text.indexOf('：')
  return at < 0 ? text : text.slice(at + 1)
}

/** `summary` 形如「大吉：可进」：徽章已经摆了大吉，这里只留可执行的那半。 */
export function summaryTail(summary) {
  const text = String(summary ?? '')
  const at = text.indexOf('：')
  return at < 0 ? text : text.slice(at + 1)
}

/** 起卦时刻按本地时区显示，不带秒。 */
export function formatMoment(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso ?? '')
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 一爻上要摆的小标。先空破墓，再冲合刑，顺序固定，扫读时不用找。 */
export function stateMarks(state) {
  if (!state) return []
  const marks = []
  if (state.void) marks.push(state.voidKind ? `旬空·${state.voidKind}` : '旬空')
  if (state.broken) marks.push('月破')
  if (state.tomb) marks.push('入墓')
  if (state.dark) marks.push('暗动')
  if (state.dayBroken) marks.push('日破')
  if (state.pressed) marks.push('冲散')
  if (state.combined) marks.push('逢合')
  if (state.punished) marks.push('犯刑')
  return marks
}

/** 用神那一格：上了卦说上卦在哪，不上卦说伏在哪。 */
export function useGodFact(useGod) {
  if (!useGod) return ''
  if (useGod.picked) return `取${useGod.present.join('、')} · ${useGod.picked.label}（${useGod.why}）`
  const named = useGod.absent.join('、')
  if (!Array.isArray(useGod.hidden) || useGod.hidden.length === 0) return `取${named} · 不上卦，本宫首卦亦无`
  const where = useGod.hidden.map((item) => `伏${item.position}爻 ${item.hushen}`).join('、')
  return `取${named} · 不上卦，${where}`
}

/** 卦体层面的冲合，一行说完。 */
export function clashFact(clash) {
  if (!clash) return ''
  const parts = []
  if (clash.chong) parts.push('本卦六冲')
  if (clash.he) parts.push('本卦六合')
  if (clash.changedChong) parts.push('变卦六冲')
  if (clash.changedHe) parts.push('变卦六合')
  if (clash.heToChong) parts.push('六合变六冲')
  if (clash.chongToChong) parts.push('六冲变六冲')
  if (Array.isArray(clash.transformClash) && clash.transformClash.length > 0) {
    parts.push(`动爻变冲：${clash.transformClash.map((position) => positionLabel(position)).join('、')}`)
  }
  return parts.join(' · ')
}

/** 事实表：体用、生克、世应、用神、旺衰，一行一条。 */
export function factRows(reading) {
  const structure = reading.structure
  const jingfang = reading.jingfang
  const clash = clashFact(reading.clash)
  return [
    ['体卦（我）', `${structure.body.name} · ${structure.body.element} · ${structure.body.nature} · ${structure.body.direction} · ${structure.body.position}`],
    ['用卦（事）', `${structure.use.name} · ${structure.use.element} · ${structure.use.nature} · ${structure.use.direction} · ${structure.use.position}`],
    ['生克', `${reading.verdict.key} · 生克本为${reading.verdict.relationVerdict}`],
    ['主客', `体在${structure.shi.label}，用在${structure.ying.label}`],
    jingfang
      ? ['六亲世应', `${jingfang.palaceName}${jingfang.stage}卦 · 世${jingfang.shi}爻持${jingfang.lines[jingfang.shi - 1].relative} · 应${jingfang.ying}爻为${jingfang.lines[jingfang.ying - 1].relative}`]
      : null,
    clash ? ['卦体冲合', clash] : null,
    reading.useGod ? ['用神', useGodFact(reading.useGod)] : null,
    ['月令旺衰', `当令 ${structure.monthElement} · 体 ${structure.bodyVitality} · 用 ${structure.useVitality}`],
    reading.void ? ['旬空月破', `${reading.void.headName}旬空 ${reading.void.names.join('')} · 本月破 ${reading.void.brokenName}`] : null,
  ].filter(Boolean)
}
