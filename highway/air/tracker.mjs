// All coordinates are fractions of the mirrored view. Ignore detections that
// appear below the line until the player has raised that stick again.
export class Strokes {
  tracks = []
  update(points, stamp, line, lift) {
    const tracks = this.tracks.filter((t) => stamp - t.stamp <= 160)
    const pairs = []
    for (const p of points)
      for (const t of tracks) {
        const dx = Math.abs(p.x - t.x),
          dy = Math.abs(p.y - t.y)
        if (dx < 0.23 && dy < 0.55 && p.color === t.color)
          pairs.push({ p, t, cost: dx * dx * 3 + dy * dy })
      }
    // A hand can change detector order, or disappear for one frame.
    const matched = new Map(),
      used = new Set()
    for (const { p, t } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (used.has(t) || matched.has(p)) continue
      matched.set(p, t)
      used.add(t)
    }
    const result = points.map((p) => {
      const prev = matched.get(p)
      const t = { ...p, stamp, armed: prev?.armed || false, last: prev?.last ?? -Infinity, velocity: 0 }
      if (p.y < line - lift) t.armed = true
      if (prev && stamp > prev.stamp) {
        const speed = ((p.y - prev.y) * 1000) / (stamp - prev.stamp)
        t.velocity = Math.max(speed, prev.velocity * 0.55)
        if (t.armed && prev.y < line && p.y >= line) {
          t.armed = false
          if (t.velocity > lift * 5 && stamp - prev.last > 90) {
            t.hit = true
            t.last = stamp
            t.strength = Math.min(1, 0.36 + t.velocity * 0.17)
            t.crossing = prev.stamp + ((stamp - prev.stamp) * (line - prev.y)) / (p.y - prev.y)
            t.xAtLine = prev.x + ((p.x - prev.x) * (line - prev.y)) / (p.y - prev.y)
          }
        }
      }
      return t
    })
    this.tracks = [...result, ...tracks.filter((t) => !used.has(t))].slice(0, 2)
    return result
  }
}

// Two high-saturation tape colors. Connected components keep background
// speckles from skewing the tip position or triggering phantom strokes.
export function findTips({ data, width, height }) {
  const size = width * height,
    mask = new Uint8Array(size),
    queue = new Int32Array(size)
  for (let i = 0; i < size; i++) {
    const r = data[4 * i],
      g = data[4 * i + 1],
      b = data[4 * i + 2]
    if (g > 86 && g > r * 1.33 && g > b * 1.26) mask[i] = 1
    else if (r > 100 && b > 65 && r > g * 1.5 && b > g * 1.27 && b > r * 0.41 && r > b * 0.77)
      mask[i] = 2
  }
  const tips = []
  for (let i = 0; i < size; i++) {
    const color = mask[i]
    if (!color) continue
    let count = 1,
      sumX = 0,
      sumY = 0
    queue[0] = i
    mask[i] = 0
    const add = (j) => {
      if (mask[j] === color) {
        mask[j] = 0
        queue[count++] = j
      }
    }
    for (let pos = 0; pos < count; pos++) {
      const j = queue[pos],
        x = j % width
      sumX += x
      sumY += Math.floor(j / width)
      if (x > 0) add(j - 1)
      if (x + 1 < width) add(j + 1)
      add(j - width)
      add(j + width)
    }
    if (count >= 7 && count < size * 0.025)
      tips.push({ x: sumX / count / width, y: sumY / count / height, color, count })
  }
  return tips.sort((a, b) => b.count - a.count).slice(0, 2)
}
