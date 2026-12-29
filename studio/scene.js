// Paint a twilight panorama at the current banner's aspect ratio.
function landscape(canvas, stage = false) {
  const c = canvas.getContext('2d'),
    h = 260,
    w = Math.max(stage ? 1 : 440, Math.round((canvas.clientWidth * h) / canvas.clientHeight))
  canvas.width = w * 2
  canvas.height = h * 2
  c.scale(2, 2)
  let seed = 773
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const moon = w * (stage ? 0.5 : 0.72),
    lake = 147
  function gradient(y, end, colors) {
    const g = c.createLinearGradient(0, y, 0, end)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function block(x, y, b, d, color) {
    c.fillStyle = color
    c.fillRect(x, y, b, d)
  }
  function orb(x, y, size, color) {
    c.beginPath()
    c.arc(x, y, size, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  }
  function aura(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    orb(x, y, r, g)
  }
  function polygon(points, color) {
    c.fillStyle = color
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.closePath()
    c.fill()
  }
  block(0, 0, w, lake, gradient(0, lake, ['#211c56', '#533491', '#b260c0', '#ff9fb3', '#ffc392']))
  aura(moon, 109, 290, '#ff887db0')
  for (let i = 0; i < w * 0.55; i++) {
    const x = random() * w,
      y = random() * 110
    orb(x, y, 0.25 + random() ** 5, '#fff4ff99')
    if (i % 32 === 0) {
      block(x - 2, y, 4, 0.4, '#fff')
      block(x, y - 3, 0.4, 6, '#fff')
    }
  }
  for (let i = 0; i < 2; i++) {
    const x = moon - 165 + i * 320,
      y = 41 - i * 17
    polygon(
      [
        [x, y],
        [x + 70, y - 25],
        [x + 4, y],
      ],
      '#ffded299',
    )
  }
  aura(moon, 84, 118, '#ffce9a')
  orb(moon, 84, 43, gradient(40, 130, ['#fffad9', '#ffc6a3', '#ff9f96']))
  for (let i = 0; i < 67; i++) {
    const x = random() * w,
      y = 58 + random() * 80,
      b = 8 + random() ** 3 * 154
    polygon(
      [
        [x - b, y],
        [x - b * 0.3, y - 1],
        [x, y - 3 * random()],
        [x + b, y],
        [x, y + 1],
      ],
      '#ffdaea37',
    )
  }
  function tree(x, y, height, color) {
    block(x - height * 0.012, y - height, height * 0.024, height, color)
    for (let j = 1; j <= 15; j++) {
      const v = j / 17,
        dy = y - height + height * v
      for (let s of [-1, 1]) {
        const b = (0.035 + 0.13 * v) * height * (0.55 + 0.55 * random()) * s
        polygon(
          [
            [x, dy - height * 0.15],
            [x + b * 0.46, dy - height * 0.05],
            [x + b, dy + random() * height * 0.04],
            [x + b * 0.42, dy],
            [x + b * 0.7, dy + height * 0.035],
            [x, dy + height * 0.016],
          ],
          color,
        )
      }
    }
  }
  function ridge(x1, x2, ground, base, amplitude, color, trees = 0) {
    let noise = 0
    const points = [[x1, ground]],
      phase = random() * 80
    for (let x = x1; x < x2; x += 2) {
      noise = noise * 0.88 + random() * 3 - 1.5
      const slope = Math.min(1, Math.abs(x - moon) / 250)
      const y =
        base -
        amplitude *
          (0.58 * Math.sin(x / 46 + phase) + 0.22 * Math.sin(x / 15) + 0.08 * Math.sin(x / 6) + slope) +
        noise
      points.push([x, y])
      if (trees) tree(x, y + 2, trees * (0.35 + 0.75 * random()), color)
    }
    polygon([...points, [x2, ground]], color)
  }
  ridge(0, w, lake, 116, 35, '#ad64a5')
  ridge(0, w, lake, 123, 30, '#794f9b')
  ridge(0, w, lake, 134, 22, '#523b87', 6)
  ridge(0, w, lake, 143, 15, '#342965', 10)
  block(0, lake, w, h - lake, gradient(lake, h, ['#c17bc0', '#544487', '#262354', '#0b0e20']))
  for (let i = 0; i < w * 1.6; i++) {
    const y = random() ** 2 * 110
    block(random() * w, y + lake, random() * 42, 0.3 + random() * 0.7, '#261d5759')
  }
  for (let i = 0; i < 280; i++) {
    const y = random() ** 2 * 100
    block(
      moon + (random() - 0.5) * (70 + y) - 8,
      lake + y,
      random() * 26,
      0.45 + random() * 0.9,
      '#ffbfad66',
    )
  }
  for (const side of [-1, 1]) {
    c.save()
    c.translate(moon, 0)
    c.scale(side, 1)
    for (let i = 0; i < 2; i++) {
      const start = 65 + 100 * i + random() * 42,
        color = i ? '#0a0d24' : '#191740'
      const pts = [[start, 156 + 22 * i]]
      for (let x = start; x < w; x += 3) {
        let y = 156 + 22 * i - (x - start) * 0.17 + random() * 3
        pts.push([x, y])
        tree(x, y + 3, (0.25 + random()) * Math.min(62, (x - start) * 0.19), color)
      }
      polygon([...pts, [w, 260], [start + 450, 250]], color)
    }
    for (let i = 0; i < 15; i++) {
      const x = 255 + i * 23 + random() * 20
      tree(x, 195, 50 + random() * 155, '#090c20')
    }
    c.restore()
  }
  for (let i = 0; i < 7; i++) {
    const x = moon - 135 + random() * 109,
      y = 50 + random() * 40,
      b = 2 + random() * 4
    polygon(
      [
        [x - b, y - 2],
        [x - 2, y - 2],
        [x, y],
        [x + 2, y - 3],
        [x + b, y - 4],
        [x + 2, y - 2],
        [x, y + 1],
      ],
      '#3a2459',
    )
  }
  if (stage) return
  const shade = c.createLinearGradient(0, 0, w, 0)
  shade.addColorStop(0, '#0f1027fa')
  shade.addColorStop(0.23, '#14122ad9')
  shade.addColorStop(0.56, '#1b182200')
  block(0, 0, w, h, shade)
  block(0, 125, w, 135, gradient(125, 260, ['#0c0c1b00', '#0c0e1c99', '#10121f']))
}
