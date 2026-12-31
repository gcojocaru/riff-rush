// Perspective projection of a stringed neck. Camera-space depth 1 is the strike line.
const colors = ['#ff647e', '#ffad56', '#ffe273', '#62f2c9', '#67c5ff', '#c89aff']
let openNames = ['E', 'A', 'D', 'G', 'B', 'e'],
  keys = 'ASDFGH'
function createRoad(canvas, art, pads) {
  const c = canvas.getContext('2d')
  let width, height, unit, hit, horizon, depth, ratio
  let particles = [],
    painted = ''
  let sparks, count, last
  const reduced = () => document.querySelector('#motion').checked
  const x = (lane, z) => width / 2 + ((lane - last / 2) * unit) / z
  const y = (z) => horizon + depth / z
  function configure() {
    count = openNames.length
    last = count - 1
    sparks = Array(count).fill(0)
    particles = []
    size()
  }
  function size() {
    painted = ''
    width = canvas.clientWidth
    height = canvas.clientHeight
    ratio = Math.min(devicePixelRatio, 2)
    canvas.width = width * ratio
    canvas.height = height * ratio
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    hit = height * 0.82
    horizon = height * 0.312
    depth = hit - horizon
    unit = Math.min((width * (width < 641 ? 0.918 : 0.648)) / count, height * 0.255)
    pads.style.width = unit * count + 'px'
    pads.style.setProperty('--gapY', Math.min(unit * 0.47, height * 0.083) + 'px')
    landscape(art, true)
  }
  new ResizeObserver(size).observe(canvas)
  configure()
  function line(x1, y1, x2, y2, color, w = 1, blur = 0) {
    c.beginPath()
    c.moveTo(x1, y1)
    c.lineTo(x2, y2)
    c.strokeStyle = color
    c.lineWidth = w
    c.shadowBlur = blur
    c.shadowColor = typeof color === 'string' ? color : '#aa9bff'
    c.stroke()
    c.shadowBlur = 0
  }
  function polygon(points, fill) {
    c.beginPath()
    for (const point of points) c.lineTo(...point)
    c.closePath()
    c.fillStyle = fill
    c.fill()
  }
  function strip(a, b, z1, z2, fill) {
    polygon(
      [
        [x(a, z1), y(z1)],
        [x(b, z1), y(z1)],
        [x(b, z2), y(z2)],
        [x(a, z2), y(z2)],
      ],
      fill,
    )
  }
  function gradient(y1, y2, ...colors) {
    const g = c.createLinearGradient(0, y1, 0, y2)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function disc(cx, cy, r, fill, scale = 1) {
    c.beginPath()
    c.ellipse(cx, cy, r, r * scale, 0, 0, Math.PI * 2)
    c.fillStyle = fill
    c.fill()
  }
  function glow(cx, cy, r, color) {
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    disc(cx, cy, r, g)
  }
  function label(text, cx, cy, size, color) {
    c.font = '700 ' + size + 'px Space, sans-serif'
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, cx, cy)
  }
  function burst(lane) {
    const now = performance.now()
    sparks[lane] = now + 280
    if (reduced()) return
    for (let j = 0; j < 22; j++)
      particles.push({
        start: now,
        x: x(lane, 1),
        vx: (Math.random() - 0.5) * unit * 3,
        vy: height * (0.12 + Math.random() * 0.6),
        color: colors[lane],
      })
  }
  function gem(note, z, active) {
    const lane = note.lane,
      px = x(lane, z),
      py = y(z)
    const r = Math.min(unit * 0.338, height * 0.055) / z ** 1.09
    const color = colors[lane],
      w = r * 1.15,
      h = r * 0.75
    const bevel = Math.max(1, r * 0.18)
    glow(px, py, r * 2.4, color + (active ? '77' : '36'))
    const face = (dy) => [
      [px - w, py + dy + h * 0.53],
      [px - w * 0.82, py + dy - h * 0.7],
      [px - w * 0.59, py + dy - h],
      [px + w * 0.59, py + dy - h],
      [px + w * 0.82, py + dy - h * 0.7],
      [px + w, py + dy + h * 0.53],
      [px + w * 0.79, py + dy + h],
      [px - w * 0.79, py + dy + h],
    ]
    polygon(face(bevel * 1.5), '#090d1d')
    polygon(face(bevel), color)
    polygon(face(bevel * 0.74), '#161028a6')
    polygon(face(0), gradient(py - h, py + h, '#ffffff', color, color))
    line(px - w * 0.66, py + h * 0.84, px + w * 0.66, py + h * 0.84, '#ffffffaa', 1)
    label(note.fret, px, py + 1, Math.max(7, 1.28 * r), '#100f23')
  }
  function draw(t, notes, index, now, playing) {
    const active = (k) => notes[index]?.lane === k || notes[index]?.chord?.some((n) => n.lane === k)
    const signature = [t, index, reduced(), document.fonts.status].join()
    if (!particles.length && now > Math.max(...sparks) && signature === painted) return
    painted = signature
    c.clearRect(0, 0, width, height)
    const far = 4.15,
      near = 0.72,
      top = y(far),
      bottom = y(near)
    const motion = reduced() ? 0 : t
    for (let i = 1; i < 85; i++) {
      const phase = i * 345.53,
        py = (i * 83.2 + height * 50 - motion * (6 + (i % 7))) % height
      const px = (phase + Math.sin(motion * 0.7 + i) * 12) % width
      const a = 0.6 + 0.4 * Math.sin(motion * 2 + phase)
      c.globalAlpha = a
      disc(px, py, i % 3 === 0 ? 1.35 : 0.8, i % 2 ? '#ffeecc' : '#c0b1f9')
    }
    c.globalAlpha = 1
    const pulse = reduced() ? 0 : peaks[Math.floor((t / 301) * peaks.length)] || 0
    glow(width / 2, top, unit * 2, '#f888b4' + Math.floor(35 + pulse * 0.5).toString(16))
    strip(-0.55, last + 0.55, near, far, gradient(top, bottom, '#252243ce', '#16152df9', '#0b0e1b'))
    for (let k = 0; k < count; k++) {
      strip(
        k - 0.48,
        k + 0.48,
        near,
        far,
        gradient(top, bottom, colors[k] + '02', colors[k] + '13', colors[k] + '07'),
      )
    }
    // Metal crossbars follow the track clock independently of frame rate.
    for (let i = -1; i < 10; i++) {
      const z = 1 + (i * 0.5 - (t % 0.5)) * 0.87
      if (z < near || z > far) continue
      const thin = 0.018 * z
      strip(-0.47, last + 0.47, z, z + thin, '#c9caff28')
      strip(-0.47, last + 0.47, z + thin, z + thin * 1.55, '#05071890')
      if ((i + Math.floor(t * 2)) % 4 === 0) disc(width / 2, y(z) - 5 / z, 5 / z, '#edeaf358', 0.53)
    }
    for (let k of [-0.53, last + 0.53]) {
      line(x(k, far), top, x(k, near), bottom, '#9872ff70', 6, 16)
      line(x(k, far), top, x(k, near), bottom, '#d1bcff', 1.7, 6)
    }
    for (let k = 0; k < count; k++) {
      const px = x(k, 1),
        color = colors[k],
        a = Math.max(0, (sparks[k] - now) / 280)
      const thick = (count === 4 ? 0.024 : 0.014) + (last - k) * 0.005
      const hot = active(k)
      if (hot || a > 0) {
        c.globalAlpha = a || 0.42
        line(x(k, far), top, x(k, near), bottom, color, 5, 16)
        c.globalAlpha = 1
      }
      strip(k - thick * 0.55, k + thick * 0.55, near, far, hot ? color : '#8c8ba3')
      line(x(k, far), top, x(k, near), bottom, hot ? '#ffffff' : '#ececffaa', 0.85)
      if (a > 0) glow(px, hit, unit * 0.98 * a, color + 'ad')
    }
    c.fillStyle = gradient(top, hit, '#b899ff00', '#0b0a1b00', '#130f2d00', '#9574fe24')
    c.fillRect(x(-0.55, 1), hit - 9, unit * (count + 0.1), 18)
    line(x(-0.54, 1), hit, x(last + 0.54, 1), hit, '#d3baff', 3, 14)
    line(x(-0.53, 1), hit, x(last + 0.53, 1), hit, '#fffbff', 1)
    const radius = Math.min(unit * 0.36, height * 0.065)
    for (let k = 0; k < count; k++) {
      const px = x(k, 1),
        color = colors[k],
        hot = active(k)
      glow(px, hit, radius * 1.9, color + (hot ? 'a0' : '56'))
      disc(px, hit + 5, radius * 1.06, '#090b1b', 0.8)
      disc(px, hit, radius * 1.06, color, 0.8)
      disc(px, hit, radius * 0.98, '#0d0d1d', 0.8)
      disc(
        px,
        hit,
        radius * 0.84,
        gradient(hit - radius, hit + radius, color + '88', '#16142d', color + '55'),
        0.8,
      )
      label(openNames[k], px, hit + 1, Math.min(24, radius * 0.8), color)
    }
    for (let i = Math.min(index + 24, notes.length - 1); i >= index; i--) {
      const delta = notes[i].t - t,
        z = 1 + Math.max(0, delta) * 0.87
      if (z > far) continue
      c.globalAlpha = Math.min(1, (far - z) * 1.6)
      if (notes[i].chord) {
        for (const member of notes[i].chord) gem(member, z, i === index)
      } else gem(notes[i], z, i === index)
    }
    c.globalAlpha = 1
    particles = particles.filter((p) => now - p.start < 490)
    for (const p of particles) {
      const age = (now - p.start) / 1000
      c.globalAlpha = Math.max(0, 1 - age * 2)
      const u = p.x + p.vx * age,
        v = hit - p.vy * age + height * 0.9 * age ** 2
      line(u, v, u + p.vx * 0.018, v - p.vy * 0.018, p.color, 2, 4)
    }
    c.globalAlpha = 1
    c.fillStyle = gradient(hit + radius * 0.65, height, '#090b1800', '#090b18df', '#090b18')
    c.fillRect(0, hit + radius * 0.65, width, height - hit)
  }
  return { draw, burst, configure }
}
