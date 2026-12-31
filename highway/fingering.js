// The four-fret window places the nut on the left. Reach and release are
// animated separately so a finger lifts before moving to another string.
const fingers = ['Open string', 'Index', 'Middle', 'Ring', 'Little finger']
function fingering(n) {
  if (!n?.fret) return 0
  if (n.finger > 0 && n.finger <= 4 && n.finger <= n.fret) return n.finger
  return n.fret <= 4 ? n.fret : 2
}
function handGuide(el) {
  const c = el.getContext('2d')
  const W = 410,
    H = 300
  let before = [],
    dest = [],
    since = 0,
    raf,
    active,
    names,
    base
  const stringY = (lane) => 173 - (130 * lane) / (names.length - 1)
  function line(a, b, color, weight) {
    c.strokeStyle = color
    c.lineWidth = weight
    c.beginPath()
    c.moveTo(...a)
    c.lineTo(...b)
    c.stroke()
  }
  function oval(x, y, rx, ry, color) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
  }
  function label(t, x, y, color, size = 16) {
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold ' + size + 'px Space, sans-serif'
    c.fillText(t, x, y)
  }
  function skin(x, y, x2, y2) {
    const g = c.createLinearGradient(x, y, x2, y2)
    g.addColorStop(0, '#ffe0b5')
    g.addColorStop(0.28, '#ffbc95')
    g.addColorStop(0.75, '#d07c73')
    g.addColorStop(1, '#733e56')
    return g
  }
  function pose(now) {
    const f = $('motion').checked ? 1 : Math.min(1, Math.max(0, (now - since) / 265))
    const t = f * f * (3 - 2 * f)
    return dest.map(([x, y], j) => {
      const [u, v] = before[j] || [x, y]
      return [
        u + (x - u) * t,
        v + (y - v) * t + Math.sin(Math.PI * f) * Math.min(21, Math.abs(y - v) * 0.2),
      ]
    })
  }
  function draw(now) {
    const n = active
    c.setTransform(el.width / W, 0, 0, el.height / H, 0, 0)
    c.clearRect(0, 0, W, H)
    if (!n) return
    const positions = pose(now),
      id = fingering(n),
      accent = colors[n.lane]
    // Thumb curls behind the neck.
    c.fillStyle = skin(139, 0, 192, 0)
    c.beginPath()
    c.roundRect(142, 4, 42, 115, 21)
    c.fill()
    c.fillStyle = '#322b3a'
    c.fillRect(43, 28, 359, 160)
    for (let i = 0; i < 5; i++) {
      const x = 81 + i * 80
      line(
        [x, 28],
        [x, 188],
        i === 0 && base === 1 ? '#f7dcaf' : '#948795',
        i === 0 && base === 1 ? 7 : 3,
      )
      if (i < 4) {
        label(base + i, x + 40, 15, '#f3f2ff', 19)
        if ([3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(base + i)) oval(x + 40, 108, 5, 5, '#a48f8e')
      }
    }
    for (let lane = 0; lane < names.length; lane++) {
      const y = stringY(lane),
        color = lane === n.lane ? accent : '#bcb3b9'
      label(names[lane], 19, y, color, 19)
      line([43, y], [402, y], color, (names.length === 4 ? 5 : 4.2) - lane * 0.5)
      if (!id && n.lane === lane) {
        oval(60, y, 13, 13, accent)
        label('0', 60, y, '#152033')
      }
    }
    // A single palm connects four independently articulated fingers.
    c.fillStyle = skin(108, 215, 321, 286)
    c.beginPath()
    c.moveTo(98, 238)
    c.quadraticCurveTo(92, 201, 127, 197)
    c.bezierCurveTo(177, 182, 260, 193, 303, 215)
    c.bezierCurveTo(333, 232, 301, 274, 279, 295)
    c.lineTo(269, 329)
    c.lineTo(128, 329)
    c.quadraticCurveTo(133, 291, 98, 238)
    c.fill()
    for (const i of [3, 2, 1, 0].sort((a, b) => Number(a === id - 1) - Number(b === id - 1))) {
      const [x, y] = positions[i],
        root = 126 + i * 55,
        h = 224,
        mid = (root + x) * 0.5,
        wide = i === 3 ? 30 : 36
      const bend = (i - 1.5) * 4
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(root, h)
      c.bezierCurveTo(root + bend, 184, mid + bend, y + 23, x, y)
      c.lineWidth = wide + 3
      c.strokeStyle = '#552f4166'
      c.stroke()
      c.lineWidth = wide
      c.strokeStyle = skin(x - wide * 0.48, y, x + wide * 0.5, y + (x - root) * -0.23)
      c.stroke()
      oval(x, y + 1, wide * 0.32, 12, '#ffd5c2')
      line([mid - 7, (h + y) * 0.5 + 2], [mid + 5, (h + y) * 0.5], '#ad555553', 1.7)
      if (i === id - 1) {
        c.shadowColor = accent
        c.shadowBlur = 15
        oval(x, y, 16, 16, accent)
        c.shadowBlur = 0
        label(id, x, y, '#101325', 19)
      }
    }
    c.lineCap = 'butt'
    const fade = c.createLinearGradient(0, 244, 0, H)
    fade.addColorStop(0, '#10112400')
    fade.addColorStop(1, '#101124ff')
    c.fillStyle = fade
    c.fillRect(0, 244, W, H - 244)
    if (now < since + 265 && !$('motion').checked) raf = requestAnimationFrame(draw)
  }
  return (n) => {
    const sameTuning = names?.length === openNames.length && names.every((v, i) => v === openNames[i])
    if (active === n && sameTuning && dest.length) return
    cancelAnimationFrame(raf)
    const now = performance.now()
    before = sameTuning ? pose(now) : []
    names = [...openNames]
    active = n
    since = now
    const id = fingering(n)
    base = id ? n.fret - id + 1 : 1
    dest = [1, 2, 3, 4].map((j) =>
      j === id
        ? [81 + j * 80 - 19, stringY(n.lane)]
        : [75 + j * 54, 202 - Math.sin(j * 0.82) * 6],
    )
    draw(now)
  }
}

// Load the interactive view only when expanded. The lightweight diagram
// remains available while loading and on devices without WebGL.
let neckModel, neckLoading
function showNeck(note) {
  if (neckModel) return neckModel.update(note, openNames)
  largeHand(note)
  if (neckLoading) return
  neckLoading = import('./neck.mjs')
    .then(({ createNeck }) => {
      neckModel = createNeck($('neck'), $('neckLabels'), colors)
      $('neckLegend').textContent =
        'Numbers show frets. Zero means an open string. For wide stretches and barres, follow the markers.'
      $('largeHand').hidden = true
      $('neckView').hidden = $('viewTools').hidden = false
      // The user can close the dialog and switch parts while Three.js loads.
      if ($('fingers').open) neckModel.update(notes[index], openNames)
    })
    .catch(() => {
      $('neckView').hidden = $('viewTools').hidden = true
      $('largeHand').hidden = false
      neckModel = null
    })
}
