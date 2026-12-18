// Squarified treemap layout (Bruls, Huizing, van Wijk). Pure: weights in, rectangles out.
// Each rectangle is a share of the container (0..1), so the caller places it in percent
// and the map follows the sidebar's width.

const sum = values => values.reduce((total, value) => total + value, 0)

// How far a row of areas is from a square when it is laid along a side of that length.
function worst(areas, side) {
  const total = sum(areas)
  if (!(total > 0) || !(side > 0)) return Infinity
  const side2 = side * side
  const total2 = total * total
  return Math.max((side2 * Math.max(...areas)) / total2, total2 / (side2 * Math.min(...areas)))
}

export function layoutTreemap(items, { width = 1, height = 1 } = {}) {
  const placed = []
  const cells = (Array.isArray(items) ? items : [])
    .map((item, order) => ({ id: item?.id, order, weight: Number(item?.weight) }))
    .filter(cell => Number.isFinite(cell.weight) && cell.weight > 0)
  if (cells.length === 0 || !(width > 0) || !(height > 0)) return placed

  const scale = (width * height) / sum(cells.map(cell => cell.weight))
  const queue = cells
    .sort((a, b) => b.weight - a.weight || a.order - b.order)
    .map(cell => ({ id: cell.id, area: cell.weight * scale }))
  let box = { x: 0, y: 0, w: width, h: height }

  const layRow = (row) => {
    const area = sum(row.map(cell => cell.area))
    if (box.w >= box.h) {
      const w = Math.min(box.w, area / box.h)
      let y = box.y
      for (const cell of row) {
        const h = cell.area / w
        placed.push({ id: cell.id, x: box.x, y, w, h })
        y += h
      }
      box = { x: box.x + w, y: box.y, w: box.w - w, h: box.h }
    } else {
      const h = Math.min(box.h, area / box.w)
      let x = box.x
      for (const cell of row) {
        const w = cell.area / h
        placed.push({ id: cell.id, x, y: box.y, w, h })
        x += w
      }
      box = { x: box.x, y: box.y + h, w: box.w, h: box.h - h }
    }
  }

  let row = []
  while (queue.length > 0) {
    const side = Math.min(box.w, box.h)
    const next = queue[0]
    const grown = worst([...row.map(cell => cell.area), next.area], side)
    if (row.length === 0 || grown <= worst(row.map(cell => cell.area), side)) {
      row.push(queue.shift())
      continue
    }
    layRow(row)
    row = []
  }
  if (row.length > 0) layRow(row)

  return placed.map(cell => ({
    id: cell.id,
    x: cell.x / width,
    y: cell.y / height,
    w: cell.w / width,
    h: cell.h / height,
  }))
}

// Lay the tiles out, set aside the ones that would come out thinner than `min` pixels on
// either side, and lay the rest out again, until every drawn tile is large enough to read
// and to click. When everything left is too small, it is all drawn rather than nothing.
export function fitTreemap(items, { width, height, min = 10 }) {
  let queue = Array.isArray(items) ? items : []
  const dropped = []
  for (;;) {
    const rects = layoutTreemap(queue, { width, height })
    const tiny = rects.filter(rect => rect.w * width < min || rect.h * height < min).map(rect => rect.id)
    if (tiny.length === 0 || tiny.length === queue.length) return { rects, dropped }
    dropped.push(...tiny)
    queue = queue.filter(item => !tiny.includes(item.id))
  }
}
