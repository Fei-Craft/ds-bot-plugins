import { h, useCallback, useMemo, useState } from './runtime.js'
import { almanac, zodiacProfile } from './engine/almanac.mjs'

export function AlmanacPanel() {
  const [nonce, setNonce] = useState(0)
  const refresh = useCallback(() => setNonce((value) => value + 1), [])
  const snapshot = useMemo(() => almanac(new Date()), [nonce])
  const zodiac = useMemo(() => zodiacProfile(snapshot.day.branch), [snapshot])

  return h('section', { className: 'dvg-card' },
    h('div', { className: 'dvg-head' },
      h('div', null,
        h('h2', { className: 'dvg-h' }, snapshot.date),
        h('p', { className: 'dvg-sub' }, `${snapshot.year.name}年 · ${snapshot.month.name}月 · ${snapshot.day.name}日`)),
      h('button', { type: 'button', className: 'dvg-btn', onClick: refresh }, '刷新')),
    h('dl', { className: 'dvg-facts' },
      h('dt', null, '年柱'),
      h('dd', null, `${snapshot.year.name}（${snapshot.year.zodiac}年）`),
      h('dt', null, '月柱'),
      h('dd', null, `${snapshot.month.name} · ${snapshot.month.jie}`),
      h('dt', null, '日柱'),
      h('dd', null, snapshot.day.name),
      h('dt', null, '时柱'),
      h('dd', null, `${snapshot.hour.name} ${snapshot.hour.range}`),
      h('dt', null, '建除'),
      h('dd', null, `${snapshot.jianchu.name}日 · 宜 ${snapshot.jianchu.suitable} · 忌 ${snapshot.jianchu.avoid}`),
      h('dt', null, '数九'),
      h('dd', null, snapshot.shujiu
        ? `${snapshot.shujiu.label} · ${snapshot.shujiu.stage}（第 ${snapshot.shujiu.elapsed + 1} / ${snapshot.shujiu.total} 天）`
        : '不在数九之内'),
      h('dt', null, '生肖'),
      h('dd', null, [
        `${zodiac.zodiac}（${zodiac.branch}${zodiac.element}）`,
        zodiac.harmony ? `合${zodiac.harmony}` : null,
        zodiac.triple ? `三合${zodiac.triple.name}` : null,
        `冲${zodiac.conflict}`,
      ].filter(Boolean).join(' · ')),
      h('dt', null, '吉时'),
      h('dd', null, snapshot.luckyHours.length > 0 ? snapshot.luckyHours.join('、') : '今日无黄道吉时')),
    h('h3', { className: 'dvg-sec' }, '十二时辰'),
    h('div', { className: 'dvg-hours' },
      snapshot.hours.map((item) => h('div', {
        key: item.index,
        className: `dvg-hour${item.current ? ' is-current' : ''}${item.auspicious ? '' : ' is-bad'}`,
      },
      h('div', null, `${item.name} ${item.range}`),
      h('div', null, `${item.pillar} · ${item.office} · ${item.verdict}`)))))
}
