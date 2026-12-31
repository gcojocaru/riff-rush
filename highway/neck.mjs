import * as T from './vendor/three.mjs'

const V = (...args) => new T.Vector3(...args)
const fretX = (i) => -6 + (13 * (1 - 2 ** (-i / 12))) / (1 - 2 ** (-6 / 12))
function rosewood() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 256
  const c = canvas.getContext('2d')
  c.fillStyle = '#613830'
  c.fillRect(0, 0, 1024, 256)
  for (let i = 0; i < 1100; i++) {
    const y = Math.random() * 256
    c.beginPath()
    c.moveTo(0, y)
    c.bezierCurveTo(300, y + Math.sin(y / 12) * 5, 650, y - 7, 1024, y + Math.sin(y / 22) * 9)
    c.strokeStyle = i % 4 ? '#1a0e1919' : '#ffbd8320'
    c.lineWidth = Math.random() * 2
    c.stroke()
  }
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}
export function createNeck(canvas, labels, colors) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const camera = new T.PerspectiveCamera(25, canvas.width / canvas.height, 0.1, 70)
  const scene = new T.Scene()
  const material = (color, roughness = 0.45, metalness = 0) =>
    new T.MeshStandardMaterial({ color, roughness, metalness })
  const skin = material(0xe29c79, 0.64),
    nail = material(0xffd1bc),
    metal = material(0xc8ccd7, 0.26, 0.55)
  const wood = material(0xffffff, 0.77)
  wood.map = rosewood()
  scene.add(new T.HemisphereLight(0xfff6ee, 0xa79acb, 1.65))
  function light(x, y, z, color, power) {
    const l = new T.DirectionalLight(color, power)
    l.position.set(x, y, z)
    scene.add(l)
  }
  light(-6, 8, 11, 0xffead4, 2.05)
  light(7, -4, 3, 0xb6dfff, 1.1)
  light(-1, 1, -6, 0xac97ff, 2.4)
  const ball = new T.SphereGeometry(1, 24, 20)
  function mesh(geom, mat, x, y, z, parent = scene) {
    const item = new T.Mesh(geom, mat)
    item.position.set(x, y, z)
    parent.add(item)
    return item
  }
  function oval(parent, mat, x, y, z, w, h, d) {
    const item = mesh(ball, mat, x, y, z, parent)
    item.scale.set(w, h, d)
    return item
  }
  // A laminated neck with a rounded back, binding, wire crowns and inlays.
  const maple = material(0x9c5c36),
    binding = material(0xe0bd83)
  const back = mesh(
    new T.CylinderGeometry(1, 1, 14.75, 48, 1, false, Math.PI / 2, Math.PI),
    maple,
    0.05,
    0,
    -0.46,
  )
  back.rotation.z = Math.PI / 2
  back.scale.set(2.46, 1, 1.1)
  mesh(new T.BoxGeometry(14.75, 4.94, 0.14), binding, 0.05, 0, -0.39)
  mesh(new T.BoxGeometry(14.75, 4.9, 0.34), wood, 0.05, 0, -0.17)
  const frets = []
  for (let i = 0; i <= 6; i++)
    frets.push(mesh(new T.CylinderGeometry(0.065, 0.065, 4.87, 14), metal, fretX(i), 0, 0.015))
  const nut = mesh(new T.BoxGeometry(0.23, 4.91, 0.21), material(0xfce9bf), fretX(0) - 0.08, 0, 0.06)
  const mother = material(0xdecdb9, 0.3, 0.15)
  const dots = Array.from({ length: 6 }, (_, i) =>
    [0, 1].map(() => oval(scene, mother, (fretX(i) + fretX(i + 1)) / 2, 0, 0, 0.14, 0.14, 0.017)),
  )
  const wires = colors.map((color, i) => {
    const radius = 0.038 - 0.0045 * i
    const wire = mesh(
      new T.CylinderGeometry(radius, radius, 14.75, 12),
      material(0xddd8cc, 0.32, 0.38),
      0.05,
      0,
      0.14,
    )
    wire.rotation.z = Math.PI / 2
    return wire
  })
  const hand = new T.Group()
  scene.add(hand)
  const palm = oval(hand, skin, -0.7, -4.6, -0.73, 3.29, 2.17, 1.08)
  palm.rotation.z = -0.07
  oval(hand, skin, -0.95, -5.72, -0.87, 2.76, 2.38, 1.02)
  const thumb = oval(hand, skin, -1.65, 0.3, -1.94, 0.75, 2.65, 0.68)
  thumb.rotation.z = 0.14
  // Joint centres are solved in 3D. Each fingertip lands behind its fret.
  const digits = Array.from({ length: 4 }, (_, i) => {
    const radius = [0.5, 0.51, 0.48, 0.41][i]
    const joints = [1, 0.95, 0.86, 0.81].map((scale) =>
      oval(hand, skin, 0, 0, 0, radius * scale, radius * scale, radius * scale),
    )
    const bones = joints
      .slice(1)
      .map((j, k) =>
        mesh(new T.CylinderGeometry(j.scale.x, joints[k].scale.x, 1, 20), skin, 0, 0, 0, hand),
      )
    const tip = oval(hand, nail, 0, 0, 0, radius * 0.58, radius * 0.72, 0.085)
    return { joints, bones, tip }
  })
  const up = V(0, 1, 0)
  function finger(i, end, amount) {
    const { joints, bones, tip } = digits[i]
    const root = V(-2.82 + i * 1.42, -4.12 - Math.abs(i - 1.45) * 0.23, -0.15)
    const mid = root.clone().lerp(end, 0.37)
    mid.y = Math.min(-3.14, mid.y)
    mid.z = 0.93 + amount * 0.63
    const knuckle = mid.clone().lerp(end, 0.68)
    knuckle.z = 1.83 + amount * 0.32
    knuckle.y += 0.05
    const points = [root, mid, knuckle, end]
    points.forEach((p, j) => {
      joints[j].position.copy(p)
      if (!j) return
      const a = points[j - 1],
        bone = bones[j - 1]
      bone.position.copy(a).lerp(p, 0.5)
      bone.scale.y = a.distanceTo(p)
      bone.quaternion.setFromUnitVectors(up, p.clone().sub(a).normalize())
    })
    tip.position.copy(end).add(V(0, 0.12, 0.27))
    tip.rotation.x = -0.35
  }
  let yaw = 0.13,
    tilt = 0.36,
    drag,
    anim,
    active,
    tuning,
    base = 1,
    start = 0,
    origin = [],
    destination = [],
    amounts = []
  const tagList = []
  function tag(text, pos, color, marker = false) {
    const el = document.createElement('span')
    el.textContent = text
    if (marker) {
      el.className = 'noteMark'
      el.style.background = color
    } else if (color) el.style.color = color
    labels.append(el)
    tagList.push({ el, pos })
  }
  function render() {
    camera.position.set(
      23 * Math.sin(yaw) * Math.cos(tilt),
      23 * Math.sin(tilt) - 0.7,
      23 * Math.cos(yaw) * Math.cos(tilt),
    )
    camera.lookAt(0, -0.7, 0)
    renderer.render(scene, camera)
    for (const { el, pos } of tagList) {
      const p = pos.clone().project(camera)
      el.style.left = 50 + p.x * 50 + '%'
      el.style.top = 50 - p.y * 50 + '%'
    }
  }
  function animate(time) {
    const progress = document.getElementById('motion').checked
      ? 1
      : Math.min(1, Math.max(0, (time - start) / 290))
    const blend = progress * progress * (3 - 2 * progress)
    destination.forEach((d, i) => {
      const src = origin[i] || d
      const end = src.clone().lerp(d, blend)
      end.z += Math.min(0.8, src.distanceTo(d) * 0.35) * Math.sin(Math.PI * progress)
      finger(i, end, amounts[i])
    })
    render()
    if (progress < 1) anim = requestAnimationFrame(animate)
  }
  function update(note, names) {
    const nextTuning = names.join(',')
    const sameTuning = tuning === nextTuning
    if (active === note && sameTuning && tagList.length) {
      render()
      return
    }
    tuning = nextTuning
    const laneY = (lane) => (4 * lane) / (names.length - 1) - 2
    active = note
    const targets = note?.chord || (note ? [note] : [])
    const fretted = targets.filter((n) => n.fret).sort((a, b) => a.fret - b.fret || a.lane - b.lane)
    const first = fretted[0]
    const last = fretted.at(-1)?.fret || 0
    base = first ? Math.max(1, last - 5, Math.min(first.fret - 1, first.fret - fingering(first) + 1)) : 1
    if (first && first.fret < base) base = first.fret
    const span = Math.max(6, last - base + 1)
    const xAt = (f) => fretX(((f - base + 1) * 6) / span)
    while (frets.length <= span) frets.push(mesh(frets[1].geometry, metal, 0, 0, 0.015))
    frets.forEach((f, i) => {
      f.visible = i <= span
      f.position.x = xAt(base + i - 1)
    })
    nut.visible = base === 1
    labels.replaceChildren()
    tagList.length = 0
    for (let i = 0; i < span; i++) {
      const fret = base + i,
        center = (xAt(fret - 1) + xAt(fret)) / 2
      if (span < 10 || i % 2 === 0) tag(fret, V(center, 2.99, 0.04))
      if (!dots[i]) continue
      dots[i].forEach((dot, j) => {
        dot.visible = fret % 12 === 0 || (!j && [3, 5, 7, 9].includes(fret % 12))
        dot.position.set(center, fret % 12 === 0 ? (j ? -0.81 : 0.81) : 0, 0)
      })
    }
    wires.forEach((wire, lane) => {
      wire.visible = lane < names.length
      if (!wire.visible) return
      wire.position.y = laneY(lane)
      const hit = targets.find((n) => n.lane === lane)
      wire.material.color.set(hit ? colors[lane] : 0xddd8cc)
      wire.material.emissive.set(hit ? colors[lane] : 0x000000).multiplyScalar(0.38)
      wire.scale.x = wire.scale.z = (hit ? 1.75 : 1) * (names.length === 4 ? 1.4 : 1)
      tag(names[lane], V(-7.78, laneY(lane), 0.12), hit ? colors[lane] : null)
    })
    for (const n of targets) {
      const x = n.fret ? xAt(n.fret) - 0.46 : -6.7
      tag(n.fret, V(x, laneY(n.lane), 0.2), colors[n.lane], true)
    }
    cancelAnimationFrame(anim)
    origin = sameTuning && destination.length ? digits.map((d) => d.joints[3].position.clone()) : []
    destination = digits.map((_, i) => V(-3.24 + 1.63 * i, -2.31 + Math.sin(i * 1.4) * 0.29, 1.21))
    amounts = [0, 0, 0, 0]
    // Keep the fingers in fret order. For stretches or barres that need
    // more than one contact per finger, show markers without guessing a grip.
    if (fretted.length === 1) {
      const n = fretted[0],
        i = fingering(n) - 1
      amounts[i] = 1
      destination[i] = V(xAt(n.fret) - 0.46, laneY(n.lane), 0.48)
    } else if (fretted.length <= 4 && last - first?.fret < 4) {
      let previous = -1
      fretted.forEach((n, j) => {
        const i = Math.min(4 - fretted.length + j, Math.max(previous + 1, n.fret - base))
        amounts[i] = 1
        destination[i] = V(xAt(n.fret) - 0.46, laneY(n.lane), 0.48)
        previous = i
      })
    }
    start = performance.now()
    animate(start)
  }
  function angle(x, y) {
    yaw = Math.max(-0.51, Math.min(0.51, x))
    tilt = Math.max(-0.18, Math.min(0.69, y))
    render()
  }
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw, tilt }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (drag) angle(drag.yaw + (e.clientX - drag.x) * 0.005, drag.tilt + (e.clientY - drag.y) * 0.005)
  }
  canvas.onlostpointercapture = () => (drag = null)
  canvas.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    angle(
      yaw + (e.key === 'ArrowLeft' ? -0.08 : e.key === 'ArrowRight' ? 0.08 : 0),
      tilt + (e.key === 'ArrowUp' ? 0.08 : e.key === 'ArrowDown' ? -0.08 : 0),
    )
  }
  document.getElementById('faceView').onclick = () => angle(0, 0)
  document.getElementById('angleView').onclick = () => angle(0.13, 0.36)
  document.getElementById('showHand').onclick = (e) => {
    hand.visible = !hand.visible
    e.currentTarget.setAttribute('aria-pressed', hand.visible)
    render()
  }
  return { update }
}
