// Inline icons. Every path is drawn here so no id can collide with the host page
// and no icon font or image file has to be served.

const base = (h, props, children) => h('svg', {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 1.5,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
  focusable: 'false',
  ...props,
}, children)

export function TabIcon(h, props = {}) {
  return base(h, props, [
    h('circle', { key: 'a', cx: 5, cy: 4, r: 1.8 }),
    h('circle', { key: 'b', cx: 5, cy: 12, r: 1.8 }),
    h('circle', { key: 'c', cx: 11.5, cy: 8, r: 1.8 }),
    h('path', { key: 'd', d: 'M5 5.8v4.4M5 5.8c0 1.6 2 2.2 4.7 2.2M5 10.2c0-1.6 2-2.2 4.7-2.2' }),
  ])
}

export function RefreshIcon(h, props = {}) {
  return base(h, props, [
    h('path', { key: 'a', d: 'M13.5 8a5.5 5.5 0 1 1-1.7-4' }),
    h('path', { key: 'b', d: 'M13.6 2.4v2.9h-2.9' }),
  ])
}

export function BranchIcon(h, props = {}) {
  return base(h, props, [
    h('circle', { key: 'a', cx: 5, cy: 3.5, r: 1.6 }),
    h('circle', { key: 'b', cx: 5, cy: 12.5, r: 1.6 }),
    h('circle', { key: 'c', cx: 11.5, cy: 6, r: 1.6 }),
    h('path', { key: 'd', d: 'M5 5.1v5.8M11.5 7.6c0 2-2.6 2.4-6.5 2.4' }),
  ])
}

export function TagIcon(h, props = {}) {
  return base(h, props, [
    h('path', { key: 'a', d: 'M2.5 8.6V3.2c0-.4.3-.7.7-.7h5.4l5 5-5.4 5.4z' }),
    h('circle', { key: 'b', cx: 5.4, cy: 5.4, r: 1 }),
  ])
}

export function MergeIcon(h, props = {}) {
  return base(h, props, [
    h('circle', { key: 'a', cx: 5, cy: 3.5, r: 1.6 }),
    h('circle', { key: 'b', cx: 5, cy: 12.5, r: 1.6 }),
    h('path', { key: 'c', d: 'M5 5.1v5.8M5 5.1c0 2.4 1.8 3.4 4.2 3.9 1 .2 2.4.2 3.8.2' }),
  ])
}
