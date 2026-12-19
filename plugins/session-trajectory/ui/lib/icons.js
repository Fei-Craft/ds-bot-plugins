// Inline SVG, so no id can collide with the host page.

export function createTrajectoryIcon(React) {
  const h = React.createElement
  return function TrajectoryIcon(props) {
    return h('svg', {
      width: 16,
      height: 16,
      viewBox: '0 0 20 20',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      ...(typeof props?.className === 'string' ? { className: props.className } : {}),
    },
    h('path', { d: 'M4 3.5v13' }),
    h('circle', { cx: '4', cy: '6.5', r: '1.6' }),
    h('circle', { cx: '4', cy: '13.5', r: '1.6' }),
    h('path', { d: 'M7.5 6.5h4.5l3 3M7.5 13.5h9' }))
  }
}
