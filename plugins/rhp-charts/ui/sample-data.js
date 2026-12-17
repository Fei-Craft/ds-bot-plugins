// Sample data for the preview panel. A real side app reads its own numbers instead.

const MODELS = ['deepseek-chat', 'deepseek-reasoner', 'ds-v4-flash', 'ds-v4', 'embed-small']
const BASE = [412, 268, 189, 96, 41]
const SERIES = ['api', 'desktop', 'web', 'mobile']
const SPARK_BASE = [18, 11, 7, 4]

/** Deterministic pseudo-random walk, so the preview shows the same numbers on every run. */
function wobble(seed, step, spread) {
  const x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453
  return (x - Math.floor(x) - 0.5) * spread
}

export function barsAt(step = 0) {
  return MODELS.map((name, index) => ({
    name,
    value: Math.max(1, Math.round(BASE[index] * (1 + wobble(index + 1, step, 0.24)))),
  }))
}

export function sparksAt(step = 0) {
  return SERIES.map((name, index) => {
    const points = []
    for (let i = 0; i < 24; i++) {
      points.push([i, Math.max(0, SPARK_BASE[index] + wobble(index + 3, i + step, 6))])
    }
    return { name, points, last: points[points.length - 1][1] }
  })
}
