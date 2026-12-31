import { setup, controls as consoleMarkup, createConsole, metronome, sessionReport } from './console.mjs'
import { Soundcheck } from './soundcheck.mjs'
import { MotionAssist, Strokes, TipDetector, sampleHue, readyLift } from './tracker.mjs?v=studio1'
import { createDebug } from './debug.mjs?v=studio1'
import { createKit } from './kit.mjs?v=studio1'

const surface = $('band-midi')
const button = document.createElement('button')
button.id = 'air-open'
button.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="13" height="14" rx="3"/><path d="m15 10 7-4v12l-7-4z"/></svg> Air drums'
surface.querySelector('.band-midi-head').append(button)
const dialog = document.createElement('dialog')
dialog.id = 'air-setup'
dialog.setAttribute('aria-labelledby', 'air-title')
dialog.innerHTML = setup
document.body.append(dialog)
const panel = document.createElement('div')
panel.id = 'air-panel'
panel.hidden = true
panel.innerHTML = `
 <div id="air-view">
 <video muted playsinline autoplay></video>
 <canvas aria-hidden="true"></canvas>
 <div id="air-status"><span id="air-detected"></span><span id="air-counter"></span></div>
 <div id="air-pads"></div>
 <div id="air-guide" role="status" hidden></div>
 <div id="air-last" class="desktop-kit"></div>
 <button id="air-frozen" hidden aria-label="Pick the color of one tip"></button>
 <div id="air-hint" role="status" hidden></div>
 </div>
 ${consoleMarkup}`
surface.append(panel)
const view = $('air-view'),
  video = view.querySelector('video'),
  canvas = view.querySelector('canvas'),
  ctx = canvas.getContext('2d')
const detected = $('air-detected'),
  counter = $('air-counter'),
  pads = $('air-pads'),
  start = $('air-start')
const sample = document.createElement('canvas')
const pixels = sample.getContext('2d', { willReadFrequently: true })
const layouts = {
  3: [42, 38, 36],
  5: [49, 42, 38, 36, 45],
  6: [49, 42, 38, 36, 45, 51],
  9: [49, 46, 42, 38, 36, 50, 47, 45, 51],
}
const names = {
  42: 'Hi-hat',
  38: 'Snare',
  36: 'Kick',
  45: 'Tom',
  49: 'Crash',
  46: 'Open',
  50: 'High',
  47: 'Mid',
  51: 'Ride',
}
const colors = {
  42: '#61ffdc',
  38: '#ff80b0',
  36: '#ffb365',
  45: '#cbb0ff',
  49: '#ffdd82',
  46: '#99f982',
  50: '#94eaff',
  47: '#95baff',
  51: '#f6e6a5',
}
let kit,
  worker,
  feed,
  session = 0,
  method,
  request,
  waiting,
  workerReady = false
let strokes,
  points = [],
  count = 0,
  line,
  layout,
  lastSample = 0,
  lastVideo = -1
const originalButton = button.innerHTML
const privacy = $('air-message').textContent
const live = () => !!feed
const detector = new TipDetector()
const picker = $('air-pick'),
  frozen = $('air-frozen'),
  hint = $('air-hint')
const dashboard = createConsole(surface, button, view)
const assist = new MotionAssist()
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const fit = $('air-fit'),
  guide = $('air-guide')
let check = null,
  fitTimer
const histories = [[], []]
const controls = ['air-layout', 'air-lift', 'air-line', 'air-preset']
let customHue = null,
  picking = false,
  settings = {}
try {
  const saved = JSON.parse(localStorage.getItem('rush:air-kit'))
  if (saved && typeof saved === 'object') settings = saved
} catch {}
if (Number.isInteger(settings.hue) && settings.hue >= 0 && settings.hue < 360) customHue = settings.hue
for (const id of controls) {
  const el = $(id)
  if (settings[id] && (el.type === 'range' || [...el.options].some((o) => o.value === settings[id])))
    el.value = settings[id]
  el.addEventListener('change', () => {
    settings[id] = el.value
    save()
  })
}
if (Number.isInteger(settings.bpm) && settings.bpm >= 40 && settings.bpm <= 220)
  $('air-tempo').value = settings.bpm
const metro = metronome(
  () => kit,
  () => {
    settings.bpm = Number($('air-tempo').value)
    save()
  },
)
const debug = createDebug({
  button,
  view,
  sample,
  settings: () => ({
    method,
    hands: method === 'hands',
    hue: method === 'blue' ? customHue : null,
    line,
    ready: line - readyLift(Number($('air-lift').value)),
    labels: layout.map((n) => names[n]),
    colors: layout.map((n) => colors[n]),
    camera: [video.videoWidth, video.videoHeight],
    view: [view.clientWidth, view.clientHeight],
    delayMs: Number($('delay').value),
  }),
  lock: (disabled) => {
    for (const el of [
      report.button,
      fit,
      picker,
      $('air-reset'),
      $('air-focus'),
      ...controls.map((id) => $(id)),
    ])
      el.disabled = disabled
  },
})
const report = sessionReport(names, colors, () => {
  count = 0
})
function save() {
  try {
    localStorage.setItem('rush:air-kit', JSON.stringify(settings))
  } catch {}
}
function colorControls() {
  $('air-color-tools').hidden = method !== 'blue'
  $('air-reset').hidden = customHue === null || picking
  picker.innerHTML = picking ? 'Cancel' : '<span></span>Pick color'
  picker.style.setProperty('--sample', 'hsl(' + (customHue ?? 196) + ' 90% 60%)')
}
function finishPick() {
  picking = false
  frozen.hidden = hint.hidden = true
  view.classList.remove('picking')
  debug.trigger.disabled = false
  fit.disabled = false
  $('air-focus').disabled = report.button.disabled = false
  colorControls()
  resetMotion()
}
picker.onclick = () => {
  if (picking) return finishPick()
  if (!live() || !sample.width) return
  if (running) run(false)
  metro.stop()
  fit.disabled = true
  $('air-focus').disabled = report.button.disabled = true
  picking = true
  debug.trigger.disabled = true
  resetMotion()
  frozen.hidden = hint.hidden = false
  hint.textContent = 'Tap the colored cap on one stick'
  view.classList.add('picking')
  colorControls()
}
frozen.onclick = (e) => {
  const r = frozen.getBoundingClientRect()
  const x = Math.floor(((e.clientX - r.left) * sample.width) / r.width)
  const y = Math.floor(((e.clientY - r.top) * sample.height) / r.height)
  const value = sampleHue(pixels.getImageData(0, 0, sample.width, sample.height), x, y)
  if (value === null) {
    hint.textContent = 'Choose a brighter, more colorful spot on the cap'
    return
  }
  settings.hue = customHue = value
  save()
  finishPick()
}
$('air-reset').onclick = () => {
  settings.hue = customHue = null
  save()
  finishPick()
}
function guideText(message, timeout = 0) {
  clearTimeout(fitTimer)
  guide.textContent = message
  guide.hidden = !message
  if (timeout) fitTimer = setTimeout(() => (guide.hidden = true), timeout)
}
const fitLabel = fit.innerHTML
function lockFit(disabled) {
  for (const el of [
    report.button,
    debug.trigger,
    picker,
    $('air-reset'),
    $('air-line'),
    $('air-lift'),
    $('air-layout'),
    $('air-focus'),
  ])
    el.disabled = disabled
}
function stopFit(message = '') {
  check = null
  lockFit(false)
  fit.innerHTML = fitLabel
  guideText(message, message ? 3400 : 0)
  resetMotion()
}
fit.onclick = () => {
  if (check) return stopFit()
  if (!live() || picking) return
  if (running) run(false)
  metro.stop()
  check = new Soundcheck()
  resetMotion()
  lockFit(true)
  fit.textContent = 'Cancel soundcheck'
  guideText('Play 4 natural strokes, lifting after each one')
  fitTimer = setTimeout(() => stopFit('Try again with both tips or hands clearly visible'), 20000)
}
function calibrate(stamp) {
  const before = check.swings.length
  const result = check.sample(points, stamp)
  if (!result) {
    if (check.swings.length !== before)
      guide.textContent = check.swings.length + ' / 4   ·   Keep playing'
    return
  }
  $('air-line').value = result.height
  $('air-lift').value = result.lift
  settings['air-line'] = $('air-line').value
  settings['air-lift'] = result.lift
  save()
  adjust()
  stopFit(
    'Kit fitted  ·  ' + result.height + '% height  ·  ' + $('air-lift').selectedOptions[0].textContent,
  )
}
function resetMotion() {
  histories.forEach((path) => (path.length = 0))
  assist.reset()
  strokes = new Strokes()
  points = []
  delete detected.dataset.armed
  detected.classList.remove('lift')
}
function adjust() {
  line = Number($('air-line').value) / 100
  pads.style.top = $('air-percent').textContent = $('air-line').value + '%'
  view.style.setProperty('--line', pads.style.top)
  resetMotion()
}
function build() {
  layout = layouts[$('air-layout').value]
  pads.dataset.size = layout.length
  pads.replaceChildren(
    ...layout.map((pitch) => {
      const pad = document.createElement('button')
      pad.style.setProperty('--glow', colors[pitch])
      pad.dataset.pitch = pitch
      pad.className = [42, 46, 49, 51].includes(pitch) ? 'cymbal' : 'drum'
      const key = { 42: 'A', 46: 'S', 38: 'D', 36: 'F', 45: 'G', 47: 'H', 50: 'J', 49: 'K', 51: 'L' }[
        pitch
      ]
      pad.innerHTML =
        '<span><i></i></span><b>' + names[pitch] + '<kbd class="desktop-kit">' + key + '</kbd></b>'
      pad.onpointerdown = (e) => {
        e.preventDefault()
        bandMidi.attack(pitch, performance.now(), 'touch')
      }
      pad.onclick = (e) => {
        if (!e.detail) bandMidi.attack(pitch, performance.now(), 'touch')
      }
      return pad
    }),
  )
  adjust()
}
$('air-line').oninput = adjust
$('air-layout').onchange = build
$('air-lift').onchange = resetMotion

function sound(pitch, velocity, stamp) {
  if (check || picking || !live() || document.querySelector('dialog[open]')) return
  kit.hit(pitch, velocity / 127, audio.muted ? 0 : audio.volume, $('air-preset').value)
  const last = $('air-last')
  last.textContent = names[pitch] || 'Hit'
  last.style.color = colors[pitch] || 'white'
  last.classList.add('lit')
  clearTimeout(last.timer)
  last.timer = setTimeout(() => last.classList.remove('lit'), 460)
  report.add(pitch, metro.measure(stamp ?? performance.now()))
  count++
  const pad = pads.querySelector('[data-pitch="' + pitch + '"]')
  if (pad) {
    if (!reducedMotion.matches) {
      const ring = document.createElement('em')
      pad.append(ring)
      ring.animate(
        [
          { opacity: 0.95, transform: 'scale(.42)' },
          { opacity: 0, transform: 'scale(1.35)' },
        ],
        { duration: 290, easing: 'ease-out' },
      ).onfinish = () => ring.remove()
    }
    pad.classList.add('struck')
    clearTimeout(pad.timer)
    pad.timer = setTimeout(() => pad.classList.remove('struck'), 135)
  }
}
function close() {
  if (check) stopFit()
  guideText('')
  metro.stop()
  report.reset()
  if ($('air-results').hidden) debug.dialog.close()
  debug.stop()
  finishPick()
  dashboard.reset()
  session++
  if (request != null) {
    if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(request)
    else cancelAnimationFrame(request)
  }
  request = null
  worker?.terminate()
  worker = null
  workerReady = waiting = false
  feed?.getTracks().forEach((t) => t.stop())
  feed = null
  video.srcObject = null
  kit?.close()
  kit = null
  sample.width = canvas.width = 0
  panel.hidden = true
  detected.textContent = ''
  surface.classList.remove('air-active')
  button.innerHTML = originalButton
  start.disabled = false
  start.textContent = 'Start camera'
}
function open(message = privacy) {
  if (instrument !== 'drums') return
  run(false)
  $('air-message').textContent = message
  if (!dialog.open) dialog.showModal()
}
function fail(id, message) {
  if (session !== id) return
  close()
  open(message)
}
button.onclick = () => {
  if (live()) {
    run(false)
    close()
  } else open()
}
dialog.onclose = () => {
  if (start.disabled && panel.hidden) close()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    dialog.close()
    close()
  }
})
window.addEventListener('pagehide', close)

function interpret(centers, stamp) {
  if (!live() || stamp <= lastSample) return
  lastSample = stamp
  // Tip frames are already mirrored and cropped. Transform only full hand frames.
  const w = view.clientWidth,
    h = view.clientHeight
  const scale = Math.max(w / video.videoWidth, h / video.videoHeight)
  const seen =
    method !== 'hands'
      ? centers
      : centers
          .map((p) => ({
            ...p,
            x: 0.5 + ((0.5 - p.x) * video.videoWidth * scale) / w,
            y: 0.5 + ((p.y - 0.5) * video.videoHeight * scale) / h,
          }))
          .filter((p) => p.x >= 0 && p.x < 1 && p.y >= 0 && p.y <= 1)
  if (document.querySelector('dialog[open]')) {
    resetMotion()
    return
  }
  points = strokes.update(seen, stamp, line, Number($('air-lift').value))
  const armed = String(points.filter((p) => p.armed).length)
  if (detected.dataset.armed !== armed) detected.dataset.armed = armed
  detected.classList.toggle('lift', points.length > 0 && armed === '0')
  const item = method === 'hands' ? 'hand' : 'tip'
  const label = points.length
    ? points.length + ' ' + item + (points.length === 1 ? '' : 's') + ' tracked'
    : method === 'blue'
      ? customHue === null
        ? 'Show blue tips'
        : 'Show matching tips'
      : 'Show ' + (method === 'hands' ? 'your hands' : 'pink & green tips')
  if (detected.textContent !== label) detected.textContent = label
  dashboard.update(points, stamp, method === 'hands')
  for (const p of points) {
    const trail = histories[p.slot]
    if (stamp - trail.at(-1)?.stamp > 110 || Math.abs(p.x - trail.at(-1)?.x) > 0.16) trail.length = 0
    trail.push(p)
    if (trail.length > 10) trail.shift()
  }
  if (check) {
    calibrate(stamp)
    return
  }
  const tracked = points
  for (const p of tracked) {
    if (!p.hit) continue
    const pitch = layout[Math.floor(p.xAtLine * layout.length)]
    p.outcome = bandMidi.attack(pitch, p.crossing, 'camera', Math.round(p.strength * 127))
  }
  debug.frame(stamp, tracked)
}

function startDetector(id) {
  if (!window.createImageBitmap || !window.OffscreenCanvas) {
    fail(id, 'This browser cannot run hand tracking. Choose matching blue tips instead.')
    return
  }
  worker = new Worker(new URL('hands-worker.js', import.meta.url))
  const unavailable = () =>
    fail(id, 'Hand tracking could not start. Try the blue tips mode or use the on-screen pads.')
  worker.onerror = unavailable
  worker.onmessage = ({ data }) => {
    if (id !== session) return
    if (data.error) return unavailable()
    if (data.ready) {
      workerReady = true
      detected.textContent = 'Show your hands'
    } else {
      waiting = false
      interpret(data.centers, data.stamp)
    }
  }
  worker.postMessage({})
}
function schedule(id) {
  if (id !== session || !live()) return
  function onFrame(stamp) {
    if (id !== session) return
    schedule(id)
    if (picking || video.readyState < 2 || lastVideo === video.currentTime || waiting || !workerReady)
      return
    lastVideo = video.currentTime
    if (!video.videoWidth || !video.videoHeight) return
    const hands = method === 'hands'
    const sourceW = video.videoWidth,
      sourceH = video.videoHeight
    if (!view.clientWidth || !view.clientHeight) return
    const crop = hands ? 1 : Math.max(view.clientWidth / sourceW, view.clientHeight / sourceH)
    const sw = hands ? sourceW : view.clientWidth / crop
    const sh = hands ? sourceH : view.clientHeight / crop
    const scale = Math.min(1, (hands ? 512 : 448) / Math.max(sw, sh))
    const w = Math.round(sw * scale),
      h = Math.round(sh * scale)
    if (sample.width !== w || sample.height !== h) {
      sample.width = w
      sample.height = h
      resetMotion()
    }
    if (!hands) {
      pixels.setTransform(-1, 0, 0, 1, w, 0)
      pixels.drawImage(video, (sourceW - sw) / 2, (sourceH - sh) / 2, sw, sh, 0, 0, w, h)
      pixels.resetTransform()
      const profile = method === 'blue' ? (customHue ?? 'blue') : 'tips'
      const frame = pixels.getImageData(0, 0, w, h)
      const tips = detector.detect(frame, profile)
      const cyan = profile === 'blue' || (profile >= 177 && profile <= 207)
      interpret(cyan ? assist.recover(frame, tips, strokes.tracks, stamp) : tips, stamp)
    } else {
      pixels.drawImage(video, 0, 0, w, h)
      waiting = true
      createImageBitmap(sample)
        .then((frame) => {
          if (id !== session) return frame.close()
          worker.postMessage({ frame, stamp }, [frame])
        })
        .catch(() => fail(id, 'This browser could not process the video. Try the blue tips mode.'))
    }
  }
  request = video.requestVideoFrameCallback
    ? video.requestVideoFrameCallback(onFrame)
    : requestAnimationFrame(onFrame)
}
start.onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    open('Camera access needs HTTPS or localhost and a browser with camera support.')
    return
  }
  const id = ++session
  start.disabled = true
  detected.textContent = 'Starting camera…'
  start.textContent = 'Waiting for camera…'
  method = dialog.querySelector('input:checked').value
  try {
    kit = createKit(() => (audio.muted ? 0 : audio.volume), metro.flash)
    await kit.resume()
    if (id !== session) return
    const media = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 960 },
        height: { ideal: 540 },
        frameRate: { ideal: 60 },
      },
    })
    if (id !== session || !dialog.open || document.hidden) {
      media.getTracks().forEach((t) => t.stop())
      if (id === session) close()
      return
    }
    feed = media
    media.getVideoTracks()[0].onended = () =>
      fail(id, 'The camera disconnected. Reconnect it and try again.')
    video.srcObject = media
    video.muted = true
    await video.play()
    if (id !== session) return
    if (!dialog.open) {
      close()
      return
    }
    start.disabled = false
    dialog.close()
    count = lastSample = 0
    lastVideo = -1
    button.textContent = 'Stop camera'
    surface.classList.add('air-active')
    panel.hidden = false
    if (!settings['air-layout']) $('air-layout').value = method === 'blue' ? '6' : '3'
    colorControls()
    build()
    detected.textContent = method === 'hands' ? 'Loading hand tracking…' : 'Show your stick tips'
    if (method === 'hands') startDetector(id)
    else workerReady = true
    schedule(id)
  } catch (e) {
    fail(
      id,
      e.name === 'NotAllowedError'
        ? 'Camera access was denied. Allow camera access in your browser or close this window to play with keys.'
        : 'Camera unavailable. Check that it is connected and free, then try again.',
    )
  }
}

function draw(t, notes, index, now, running) {
  if (!live() || panel.hidden) return
  if (check && (running || document.querySelector('dialog[open]'))) stopFit()
  metro.sync(!!check || picking)
  const w = view.clientWidth,
    h = view.clientHeight
  const dpr = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    // A video frame may arrive before the first canvas paint. Keep that lift.
    if (canvas.width) resetMotion()
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (picking) {
    if (running) finishPick()
    else {
      ctx.drawImage(sample, 0, 0, w, h)
      return
    }
  }
  const text = (running ? '' : 'Free play · ') + count + (count === 1 ? ' hit' : ' hits')
  if (counter.textContent !== text) counter.textContent = text
  const ready = h * (line - readyLift(Number($('air-lift').value)))
  ctx.save()
  ctx.setLineDash([5, 6])
  ctx.strokeStyle = '#ffffffa6'
  ctx.shadowColor = '#101427'
  ctx.shadowBlur = 3
  ctx.beginPath()
  ctx.moveTo(0, ready)
  ctx.lineTo(w, ready)
  ctx.stroke()
  ctx.restore()
  const lane = w / layout.length
  const goal = notes[index]
  for (let i = 0; i < layout.length; i++) {
    const lit =
      running &&
      goal &&
      Math.abs(goal.t - t) < 0.25 &&
      (goal.chord || [goal]).some((n) => bandMidi.drumPitch(n.n) === layout[i])
    const pad = pads.children[i]
    pad.classList.toggle('expected', !!lit)
    pad.classList.toggle(
      'extra',
      running && currentSong === builtinSong && ![42, 38, 36].includes(layout[i]),
    )
  }
  // Approaching beats land on the same line the player crosses.
  if (running)
    for (let i = index; i < notes.length && notes[i].t - t < 1.45; i++) {
      const note = notes[i],
        y = h * line * (1 - Math.max(0, note.t - t) / 1.45)
      for (const v of note.chord || [note]) {
        const col = layout.indexOf(bandMidi.drumPitch(v.n))
        if (col < 0) continue
        ctx.fillStyle = colors[layout[col]]
        ctx.beginPath()
        ctx.roundRect((col + 0.22) * lane, y - 7, lane * 0.56, 7, 4)
        ctx.fill()
      }
    }
  if (now - lastSample < 155)
    for (const p of points) {
      const color =
        p.color === 3
          ? p.slot
            ? '#fce497'
            : '#72edff'
          : p.color === 2
            ? '#ff7ed6'
            : p.color === 1
              ? '#a4ff68'
              : '#7efbe3'
      const x = p.x * w,
        y = p.y * h
      ctx.save()
      const trail = histories[p.slot]
      if (!reducedMotion.matches) {
        ctx.lineCap = 'round'
        ctx.strokeStyle = color
        ctx.shadowColor = color
        ctx.shadowBlur = 7
        for (let i = 1; i < trail.length; i++) {
          const a = trail[i - 1],
            b = trail[i],
            alpha = 1 - (now - a.stamp) / 165
          if (alpha <= 0) continue
          ctx.lineWidth = 1 + alpha * 5
          ctx.globalAlpha = alpha * 0.65
          ctx.beginPath()
          ctx.moveTo(a.x * w, a.y * h)
          ctx.lineTo(b.x * w, b.y * h)
          ctx.stroke()
        }
        ctx.globalAlpha = 1
        ctx.lineWidth = 1
        ctx.shadowBlur = 0
      }
      if (p.armed && p.y < line) {
        ctx.strokeStyle = color
        ctx.globalAlpha = 0.65
        ctx.setLineDash([3, 5])
        ctx.beginPath()
        ctx.moveTo(x, y + 12)
        ctx.lineTo(x, line * h)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.globalAlpha = 1
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(x - 6, line * h - 9)
        ctx.lineTo(x + 6, line * h - 9)
        ctx.lineTo(x, line * h)
        ctx.fill()
      }
      ctx.beginPath()
      ctx.arc(x, y, 11, 0, Math.PI * 2)
      ctx.strokeStyle = '#070f21ad'
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.strokeStyle = color
      ctx.lineWidth = 2.5
      ctx.stroke()
      ctx.fillStyle = p.armed ? color : '#0d1024af'
      ctx.beginPath()
      ctx.arc(x, y, p.armed ? 4 : 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
}
window.airDrums = { close, open, live, sound, draw, resetMotion }
