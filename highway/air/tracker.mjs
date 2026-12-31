// All coordinates are fractions of the mirrored view. Ignore detections that
// appear below the line until the player has raised that stick again.
export const readyLift = (lift) => lift * 0.62
export class Strokes {
  tracks = []
  update(points, stamp, line, lift) {
    const tracks = this.tracks.filter((t) => stamp - t.stamp <= (t.color === 3 ? 210 : 160))
    const pairs = []
    for (const p of points)
      for (const t of tracks) {
        const dx = Math.abs(p.x - t.x),
          dy = Math.abs(p.y - t.y)
        if (dx < 0.23 && dy < 0.62 && p.color === t.color) {
          const ratio = p.span && t.width ? p.span / t.width : 1
          // In a vertical swing the colored patch can briefly shrink to a
          // streak. Allow a longer gap only for a raised cap landing nearby.
          if (p.assisted && (dx > 0.1 || stamp - t.confirmed > 155)) continue
          const aligned = dx < 0.095 && p.color === 3
          if (stamp - t.stamp > 160 && (!aligned || !t.armed || p.y < line)) continue
          if (aligned ? ratio < 0.25 || ratio > 4 : ratio < 0.42 || ratio > 2.4) continue
          const predicted = t.x + Math.max(-0.08, Math.min(0.08, t.step || 0))
          pairs.push({ p, t, cost: (p.x - predicted) ** 2 * 9 + dy * dy + 0.015 * Math.log(ratio) ** 2 })
        }
      }
    // Two identical caps can swap detection order. Prefer a complete assignment
    // over the nearest single edge, which may strand the other stick.
    if (points.length === 2 && tracks.length === 2) {
      const complete = pairs.flatMap((a) =>
        pairs.filter((b) => a.t !== b.t && a.p !== b.p).map((b) => [a, b]),
      )
      const best = complete.sort(([a, b], [c, d]) => a.cost + b.cost - c.cost - d.cost)[0]
      if (best) pairs.splice(0, pairs.length, ...best)
    }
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
      t.slot = prev?.slot
      t.confirmed = p.assisted ? (prev?.confirmed ?? -Infinity) : stamp
      t.width = p.color === 3 && prev?.width && p.span ? prev.width * 0.55 + p.span * 0.45 : p.span
      // A physical cap touches a pad before its center crosses it. Keep
      // half the rearm distance clear so resting tips cannot repeat.
      const edge = p.color === 3 && p.span ? Math.min(0.023, readyLift(lift) / 2, p.span * 0.85) : 0
      t.contact = p.y + edge
      t.step = prev ? p.x - prev.x : 0
      if (p.y < line - readyLift(lift) && !p.assisted) t.armed = true
      if (!prev && t.contact >= line) t.event = 'started low'
      if (prev && stamp > prev.stamp) {
        const speed = ((p.y - prev.y) * 1000) / (stamp - prev.stamp)
        t.velocity = speed
        // A tip can brake just above the line. Keep the recent downswing
        // across slow frames, but forget it on a reversal or after 100 ms.
        if (t.armed && speed >= 0) {
          if (speed > lift * 5) t.swing = { stamp, speed }
          else if (prev.swing && stamp - prev.swing.stamp <= 100) t.swing = prev.swing
        }
        if (prev.contact < line && t.contact >= line) {
          const fraction = (line - prev.contact) / (t.contact - prev.contact)
          t.crossing = prev.stamp + (stamp - prev.stamp) * fraction
          t.xAtLine = prev.x + (p.x - prev.x) * fraction
          if (!t.armed) t.event = 'lift higher'
          else if (!t.swing || speed <= 0) t.event = 'too slow'
          else if (stamp - t.last <= 75) t.event = 'too soon'
          else {
            t.event = 'hit'
            t.hit = true
            t.last = stamp
            t.strength = Math.min(1, 0.36 + t.swing.speed * 0.17)
          }
          t.armed = false
          t.swing = undefined
        }
      }
      return t
    })
    this.tracks = [...result, ...tracks.filter((t) => !used.has(t))].slice(0, 2)
    for (const t of this.tracks)
      if (t.slot == null) t.slot = this.tracks.some((p) => p.slot === 0) ? 1 : 0
    return result
  }
}

// Sample a small patch rather than a single highlight or a dark edge.
// Only a hue (degrees) needs to survive calibration.
function hue(r, g, b) {
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    range = hi - lo
  if (hi < 72 || range < 44 || range < hi * 0.35) return null
  const sector = hi === r ? (g - b) / range : hi === g ? 2 + (b - r) / range : 4 + (r - g) / range
  return (sector * 60 + 360) % 360
}
export function sampleHue({ data, width, height }, x, y) {
  let sx = 0,
    sy = 0,
    count = 0
  for (let j = Math.max(0, y - 3); j <= Math.min(height - 1, y + 3); j++) {
    for (let i = Math.max(0, x - 3); i <= Math.min(width - 1, x + 3); i++) {
      const k = 4 * (j * width + i)
      const value = hue(data[k], data[k + 1], data[k + 2])
      if (value === null) continue
      sx += Math.cos((value * Math.PI) / 180)
      sy += Math.sin((value * Math.PI) / 180)
      count++
    }
  }
  if (count < 6 || Math.hypot(sx, sy) < count * 0.85) return null
  return Math.round((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360
}

// Process only the visible crop. Reuse the buffers while the camera is running.
export class TipDetector {
  detect({ data, width, height }, profile) {
    const size = width * height
    if (this.mask?.length !== size) {
      this.mask = new Uint8Array(size)
      this.queue = new Int32Array(size)
    }
    const { mask, queue } = this
    const pair = profile !== 'tips'
    const center = profile === 'blue' ? 196 : profile
    const cyan = pair && center >= 177 && center <= 207
    const tolerance = profile === 'blue' ? 24 : 18
    for (let i = 0; i < size; i++) {
      const r = data[4 * i],
        g = data[4 * i + 1],
        b = data[4 * i + 2]
      if (pair) {
        // A blurred cyan cap under warm light can turn teal and lose
        // saturation. Require both channels to stand out against red.
        const green = g - r,
          blue = b - r
        if (
          cyan &&
          g >= 65 &&
          green >= Math.max(20, g * 0.16) &&
          blue >= Math.max(10, green * 0.32) &&
          green >= blue * 0.45
        ) {
          mask[i] = 3
          continue
        }
        const angle = hue(r, g, b)
        if (angle === null) continue
        const delta = Math.abs(angle - center)
        if (delta <= tolerance || delta >= 360 - tolerance) mask[i] = 3
      } else if (g > 86 && g > r * 1.33 && g > b * 1.26) mask[i] = 1
      else if (r > 100 && b > 65 && r > g * 1.5 && b > g * 1.27 && b > r * 0.41 && r > b * 0.77)
        mask[i] = 2
    }
    const candidates = []
    for (let i = 0; i < size; i++) {
      const color = mask[i]
      if (!color) continue
      let count = 1,
        left = width,
        right = 0,
        bottom = 0
      const top = Math.floor(i / width)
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
        left = Math.min(left, x)
        right = Math.max(right, x)
        bottom = Math.max(bottom, Math.floor(j / width))
        if (x > 0) add(j - 1)
        if (x + 1 < width) add(j + 1)
        add(j - width)
        add(j + width)
      }
      if (count < 8 || count > size * 0.05) continue
      const w = right - left + 1,
        h = bottom - top + 1
      if (w < 3 || h < 3 || w > width * 0.26 || h > height * 0.45) continue
      // The cap may touch a thin blue stripe running down the black grip.
      // Use the top cap for the strike point, not the center of the whole handle.
      const capHeight = pair ? Math.min(h, Math.ceil(w * 0.95)) : h
      let sx = 0,
        sy = 0,
        n = 0
      for (let pos = 0; pos < count; pos++) {
        const j = queue[pos],
          y = Math.floor(j / width)
        if (y >= top + capHeight) continue
        sx += j % width
        sy += y
        n++
      }
      const density = n / (w * capHeight)
      if (density < 0.26 || n < 7) continue
      const score = n * density * Math.min(1, (w * 1.5) / h, (h * 2) / w)
      candidates.push({ x: sx / n + 0.5, y: sy / n + 0.5, w, h, score, color })
    }
    const selected = []
    for (const c of candidates.sort((a, b) => b.score - a.score)) {
      // Avoid counting disconnected blue grip accents below one cap as a second stick.
      if (
        pair &&
        selected.some(
          (p) =>
            Math.abs(c.x - p.x) < p.w * 1.1 && c.y > p.y && c.y - p.y < p.w * 3.5 && c.w < p.w * 0.82,
        )
      )
        continue
      if (pair && selected.length) {
        const best = selected[0]
        const gap = Math.abs(c.x - best.x)
        // Ignore small diagonal grip accents. Across the kit a moving
        // tip can be much fainter than a stationary one.
        if (cyan && gap < best.w * 1.6 && Math.abs(c.y - best.y) < best.w * 3 && c.w < best.w * 0.65)
          continue
        const separate = cyan && gap > width * 0.11
        if (c.score < best.score * (separate ? 0.03 : 0.075)) continue
      }
      if (!pair && selected.some((p) => p.color === c.color)) continue
      selected.push(c)
      if (selected.length === 2) break
    }
    return selected.map(({ x, y, color, w }) => ({
      x: x / width,
      y: y / height,
      color,
      span: w / width,
    }))
  }
}

// Search for low-contrast motion only in the path of a recently visible cyan
// stick. A weak patch cannot start a track or keep one alive indefinitely.
export class MotionAssist {
  reset() {
    this.background = null
  }
  recover(image, points, tracks, stamp) {
    const { width: w, height: h, data } = image
    if (!this.background || this.background.length !== w * h) {
      this.background = new Float32Array(w * h)
      for (let i = 0; i < w * h; i++) this.background[i] = data[4 * i + 1] - data[4 * i]
      return points
    }
    const bg = this.background
    const recovered = [...points]
    for (const track of tracks) {
      const age = stamp - track.stamp
      if (
        recovered.length === 2 ||
        track.color !== 3 ||
        age > 145 ||
        age <= 0 ||
        stamp - track.confirmed > 155 ||
        recovered.some((p) => Math.abs(p.x - track.x) < 0.09)
      )
        continue
      // Search overlapping, cap-sized tiles. Exclude pixels already teal in
      // the background, warm skin, and edges around the other stick.
      const step = Math.max(3, Math.min(7, Math.round(((track.width || 0.02) * w) / 2)))
      const x0 = track.x * w,
        y0 = track.y * h
      const reachX = Math.min(0.092, 0.032 + age * 0.00055) * w
      const reachY = Math.min(0.54, 0.09 + age * 0.0055) * h
      let best = null
      for (
        let y = Math.max(0, Math.floor(y0 - reachY));
        y < Math.min(h - step * 2, y0 + reachY);
        y += step
      )
        for (
          let x = Math.max(0, Math.floor(x0 - reachX));
          x < Math.min(w - step * 2, x0 + reachX);
          x += step
        ) {
          if (recovered.some((p) => Math.abs(p.x * w - x - step) < w * 0.09)) continue
          let score = 0,
            sx = 0,
            sy = 0,
            n = 0
          for (let j = y; j < y + step * 2; j++)
            for (let i = x; i < x + step * 2; i++) {
              const k = j * w + i
              const r = data[4 * k],
                g = data[4 * k + 1],
                b = data[4 * k + 2],
                green = g - r
              if (g < 55 || green < 11 || b - r < 3 || b - r > green * 2.5 || green - bg[k] < 10)
                continue
              const weight = Math.min(40, green)
              score += weight
              sx += weight * (i + 0.5)
              sy += weight * (j + 0.5)
              n++
            }
          if (n < Math.max(8, step * step * 0.65)) continue
          const px = sx / score,
            py = sy / score
          const quality = score / (1 + ((px - x0) / reachX) ** 2 + ((py - y0) / reachY) ** 2)
          if (quality > 125 && (!best || quality > best.quality))
            best = { x: px / w, y: py / h, quality }
        }
      if (best) recovered.push({ x: best.x, y: best.y, color: 3, span: track.width, assisted: true })
    }
    for (let k = 0; k < w * h; k++) bg[k] += 0.06 * (data[4 * k + 1] - data[4 * k] - bg[k])
    return recovered
  }
}
