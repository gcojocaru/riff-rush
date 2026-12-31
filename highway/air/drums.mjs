import { Strokes, TipDetector, sampleHue, readyLift } from './tracker.mjs?v=caps1'
import { createDebug } from './debug.mjs?v=caps1'
import { createKit } from './kit.mjs'

const surface = $('band-midi')
const button = document.createElement('button')
button.id = 'air-open'
button.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="13" height="14" rx="3"/><path d="m15 10 7-4v12l-7-4z"/></svg> Air drums'
surface.querySelector('.band-midi-head').append(button)
const dialog = document.createElement('dialog')
dialog.id = 'air-setup'
dialog.setAttribute('aria-labelledby', 'air-title')
dialog.innerHTML = `
 <div class="air-cover"><form method="dialog"><button aria-label="Close air drums">${icon('x')}</button></form>
 <small>CAMERA KIT</small><h2 id="air-title">Air drums</h2></div>
 <div class="air-info">
 <p>Use blunt sticks and leave room to swing. Lift above the dashed line, then strike through the glowing line. Lift again to repeat.</p>
 <label><input type="radio" name="tracker" value="blue" checked><span><b>Matching blue tips</b>Use two cyan or blue caps. Choose Pick color for another matching pair.</span><i class="air-swatches"></i></label>
 <label><input type="radio" name="tracker" value="hands"><span><b>Hands</b>Use bare hands or hold sticks. Follow the dots on your knuckles.</span></label>
 <label><input type="radio" name="tracker" value="tips"><span><b>Green and pink tips</b>Use a different color on each stick.</span><i class="air-swatches duo"></i></label>
 <p id="air-message" role="status">Play freely while paused. Press Play for the song. No microphone. Recording is off unless you start a local clip in Debug.</p>
 <button id="air-start" class="primary">Start camera</button>
 </div>`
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
 <button id="air-frozen" hidden aria-label="Pick the color of one tip"></button>
 <div id="air-hint" role="status" hidden></div>
 </div>
 <div class="air-tools">
 <div id="air-color-tools"><button id="air-pick"><span></span>Pick color</button><button id="air-reset" hidden title="Reset to blue tips" aria-label="Reset to blue tips">↺</button></div>
 <label>Height <input id="air-line" type="range" min="35" max="78" value="64" aria-label="Strike line height"></label>
 <select id="air-lift" aria-label="Stroke size"><option value=".044">Small strokes</option><option value=".085" selected>Normal strokes</option><option value=".145">Big strokes</option></select>
 <select id="air-layout" aria-label="Drum layout"><option value="3">3 pads</option><option value="5">5 pads</option><option value="6">6 pads</option><option value="9">9 pads</option></select>
 </div>`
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
const controls = ['air-layout', 'air-lift', 'air-line']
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
    for (const el of [picker, $('air-reset'), ...controls.map((id) => $(id))]) el.disabled = disabled
  },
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
  colorControls()
  resetMotion()
}
picker.onclick = () => {
  if (picking) return finishPick()
  if (!live() || !sample.width) return
  if (running) run(false)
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
function resetMotion() {
  strokes = new Strokes()
  points = []
  delete detected.dataset.armed
  detected.classList.remove('lift')
}
function adjust() {
  line = Number($('air-line').value) / 100
  pads.style.top = line * 100 + '%'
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
      pad.innerHTML = '<span></span><b>' + names[pitch] + '</b>'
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

function sound(pitch, velocity) {
  if (picking || !live() || document.querySelector('dialog[open]')) return
  kit.hit(pitch, velocity / 127, audio.muted ? 0 : audio.volume)
  count++
  const pad = pads.querySelector('[data-pitch="' + pitch + '"]')
  if (pad) {
    pad.classList.add('struck')
    clearTimeout(pad.timer)
    pad.timer = setTimeout(() => pad.classList.remove('struck'), 135)
  }
}
function close() {
  if ($('air-results').hidden) debug.dialog.close()
  debug.stop()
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
  resetMotion()
  finishPick()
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
      interpret(detector.detect(pixels.getImageData(0, 0, w, h), profile), stamp)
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
    kit = createKit()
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
  if (now - lastSample < 280)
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
