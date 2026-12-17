import { h } from './runtime.js'
import { stateMarks } from './format.js'

/**
 * One hexagram drawn as six rows, top line first. `lines` is the cast's own line list
 * (本卦); a changed hexagram has none and falls back to its key.
 */
export function HexagramFigure({
  title,
  hexagram,
  lines = null,
  jingfang = null,
  states = [],
  sixGods = null,
  useGodPosition = null,
  transforms = [],
  hidden = [],
}) {
  const rows = []
  for (let position = 6; position >= 1; position -= 1) {
    const index = position - 1
    const line = lines ? lines[index] : null
    const value = line ? line.value : (hexagram.key[index] === '1' ? 1 : 0)
    const na = jingfang ? jingfang.lines[index] : null
    const transform = transforms.find((item) => item.position === position) ?? null
    const hiddenHere = hidden.filter((item) => item.position === position)
    rows.push(h('div', {
      key: position,
      className: line && line.moving ? 'dvg-line is-moving' : 'dvg-line',
    },
    h('span', { className: 'dvg-line-god' }, sixGods ? sixGods[index] : ''),
    h('span', { className: 'dvg-line-na' }, na ? `${na.stem}${na.branch}${na.element}` : ''),
    h('span', { className: 'dvg-line-kin' }, na ? na.relative : ''),
    h('span', {
      className: value === 1 ? 'dvg-bar is-yang' : 'dvg-bar is-yin',
      'aria-label': value === 1 ? '阳爻' : '阴爻',
    }),
    h('span', { className: 'dvg-line-tags' },
      na && na.role ? h('span', { key: 'role', className: 'dvg-tag is-role' }, na.role) : null,
      line && line.moving ? h('span', { key: 'moving', className: 'dvg-tag is-moving' }, '动') : null,
      useGodPosition === position ? h('span', { key: 'god', className: 'dvg-tag is-god' }, '用神') : null,
      stateMarks(states[index]).map((mark) => h('span', { key: mark, className: 'dvg-tag' }, mark)),
      transform ? h('span', { key: 'transform', className: 'dvg-tag' }, transform.relation) : null,
      hiddenHere.map((item) => h('span', { key: `hidden:${item.relative}`, className: 'dvg-tag' }, `伏${item.relative}`)))))
  }
  return h('section', { className: 'dvg-figure' },
    h('div', { className: 'dvg-figure-head' },
      h('span', { className: 'dvg-figure-title' }, title),
      h('span', { className: 'dvg-figure-name' }, hexagram.name),
      h('span', { className: 'dvg-figure-symbol' }, hexagram.symbol)),
    h('div', { className: 'dvg-lines' }, rows))
}
