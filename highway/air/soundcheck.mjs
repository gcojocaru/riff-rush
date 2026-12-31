// Learn the bottom of a player's natural downswing independently of the current
// strike line. Only count a swing after the tip has actually bounced back.
export class Soundcheck {
  slots = []
  swings = []
  sample(points, stamp) {
    for (const p of points) {
      const s = this.slots[p.slot]
      if (!s || stamp - s.last > 210 || Math.abs(s.x - p.x) > 0.18) {
        this.slots[p.slot] = { x: p.x, top: p.y, bottom: p.y, last: stamp, start: stamp }
        continue
      }
      s.last = stamp
      s.x = p.x
      if (p.y < s.top || stamp - s.start > 1000) {
        if (s.bottom - s.top < 0.08 || stamp - s.start > 1000) {
          s.top = s.bottom = p.y
          s.start = stamp
        }
      }
      if (p.y >= s.bottom) s.bottom = p.y
      if (s.bottom - p.y < 0.035) continue
      const travel = s.bottom - s.top
      if (travel >= 0.08 && s.bottom >= 0.38 && stamp - s.start >= 45) {
        this.swings.push({ bottom: s.bottom, travel })
      }
      s.start = stamp
      s.bottom = s.top = p.y
      if (this.swings.length === 4) {
        // Prefer the shallower strokes, ignoring one outlier on either side.
        const middle = (key) => this.swings.map((s) => s[key]).sort((a, b) => a - b)[1]
        const travel = middle('travel')
        const height = middle('bottom') - Math.min(0.06, travel * 0.2)
        return {
          height: Math.max(35, Math.min(78, Math.round(height * 100))),
          lift: travel < 0.18 ? '.044' : '.085',
        }
      }
    }
  }
}
