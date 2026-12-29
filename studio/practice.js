const $ = (id) => document.getElementById(id),
  audio = document.querySelector('audio'),
  canvas = $('roll'),
  ctx = canvas.getContext('2d')
const strings = [64, 59, 55, 50, 45, 40],
  labels = ['e', 'B', 'G', 'D', 'A', 'E']
const nameOf = (n) => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[n % 12] + (Math.floor(n / 12) - 1)
const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
let tab = [],
  index = 0,
  running = false,
  holding = false,
  A = null,
  B = null,
  stream,
  ac,
  analyser,
  buffer,
  prior = null,
  latched = null,
  last = 0,
  good = -1
let initialTime = null
let mixURL = 'wamintirile.mp3',
  soloURL = null,
  solo = false
$('solo').onclick = async () => {
  $('solo').disabled = true
  try {
    if (!soloURL) {
      $('heard').textContent = 'Loading guitar…'
      const response = await fetch('guitar.mp3')
      if (!response.ok) throw Error()
      soloURL = URL.createObjectURL(await response.blob())
    }
    const t = initialTime ?? audio.currentTime
    solo = !solo
    $('heard').textContent = ''
    audio.src = solo ? soloURL : mixURL
    audio.currentTime = t
    audio.playbackRate = +$('speed').value
    run(running)
    $('solo').setAttribute('aria-pressed', solo)

    $('solo').title = solo ? 'Switch to full band' : 'Isolate guitar'
  } catch {
    $('heard').textContent = 'Guitar unavailable. Try again.'
  } finally {
    $('solo').disabled = false
  }
}
audio.preservesPitch = true
audio.playbackRate = 0.5
$('speed').onchange = () => (audio.defaultPlaybackRate = audio.playbackRate = +$('speed').value)
audio.onloadedmetadata = () => {
  if (Number.isFinite(audio.duration)) $('seek').max = audio.duration
}
function startAtFirstNote() {
  if (!tab.length || !audio.readyState || initialTime === null) return
  audio.currentTime = initialTime
  initialTime = null
}
audio.addEventListener('canplay', startAtFirstNote)
audio.defaultPlaybackRate = 0.5
// A local blob supports precise looping even on hosts without byte-range requests.
const mixReady = fetch(mixURL)
  .then(response => {
    if (!response.ok) throw Error('Audio unavailable')
    return response.blob()
  })
  .then(file => { mixURL = URL.createObjectURL(file) })
  .catch(() => { /* Fall back to direct media playback */ })
  .then(() => {
    audio.src = mixURL
    audio.playbackRate = +$('speed').value
    $('solo').disabled = false
  })
$('solo').disabled = true
fetch('tab.json')
  .then((r) => r.json())
  .then((rows) => {
    tab = rows.map(([t, n]) => {
      const string = strings.findIndex((v) => v <= n)
      return { t, n, string, fret: n - strings[string] }
    })
    initialTime = tab[0].t
    startAtFirstNote()
    mixReady.then(() => { $('play').disabled = false })
    refresh()
  })
  .catch(() => ($('target').textContent = 'Tab unavailable. Reload to try again.'))
function run(on) {
  running = on
  $('play').innerHTML = icon(on ? 'pause' : 'play')
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
  if (on && !holding)
    audio.play().catch((e) => {
      if (e.name !== 'AbortError') {
        run(false)
        $('heard').textContent = 'Playback unavailable'
      }
    })
  else audio.pause()
}
function jump(t) {
  initialTime = audio.readyState ? null : t
  holding = false
  good = -1
  feedback('', false)
  latched = null
  if (B !== null && (t < A - 0.01 || t >= B)) $('clear').click()
  audio.currentTime = t
  index = tab.findIndex((x) => x.t >= t - 0.015)
  if (index < 0) index = tab.length
  if (running) run(true)
}
$('play').onclick = () => {
  if (initialTime !== null) jump(initialTime)
  if (audio.ended) jump(A ?? 0)
  run(!running)
}
$('seek').oninput = () => jump(+$('seek').value)
$('first').onclick = () => {
  if (tab.length) {
    A = B = null
    $('loop').textContent = ''
    jump(tab[0].t)
  }
}
function step(d) {
  if (tab.length) {
    run(false)
    jump(tab[Math.min(tab.length - 1, Math.max(0, index + d))].t)
  }
}
$('back').onclick = () => step(-1)
$('next').onclick = () => step(1)
$('start').onclick = () => {
  A = audio.currentTime
  B = null
  $('loop').textContent = 'A ' + clock(A)
}
$('end').onclick = () => {
  A ??= 0
  if (audio.currentTime < A + 0.3) {
    $('loop').textContent = 'Set B after A'
    return
  }
  B = audio.currentTime
  $('loop').textContent = clock(A) + ' – ' + clock(B)
  jump(A)
}
$('clear').onclick = () => {
  A = B = null
  $('loop').textContent = ''
}
$('wait').onchange = () => {
  if (holding) {
    holding = false
    index++
    run(running)
  }
}
audio.onended = () => {
  if (B !== null && running) jump(A)
  else run(false)
}
function pitch(samples, rate) {
  let power = 0
  for (const v of samples) power += v * v
  if (power / samples.length < 0.000012) return null
  const limit = Math.min(samples.length >> 1, Math.ceil(rate / 70)),
    d = new Float32Array(limit + 1)
  let sum = 0
  for (let lag = 1; lag <= limit; lag++) {
    let diff = 0
    for (let i = 0; i < limit; i++) {
      const v = samples[i] - samples[i + lag]
      diff += v * v
    }
    sum += diff
    d[lag] = (diff * lag) / (sum || 1)
    if (lag > rate / 1200 && d[lag - 1] < 0.16 && d[lag] > d[lag - 1]) {
      const a = d[lag - 2],
        b = d[lag - 1],
        c = d[lag]
      return 69 + 12 * Math.log2(rate / (lag - 1 + (0.5 * (a - c)) / (a - 2 * b + c)) / 440)
    }
  }
  return null
}
function listen() {
  analyser.getFloatTimeDomainData(buffer)
  const p = pitch(buffer, ac.sampleRate)
  if (p === null || !Number.isFinite(p)) {
    prior = latched = null
    $('tuner').textContent = 'Pick a string'
    return
  }
  const n = Math.round(p),
    cents = Math.round((p - n) * 100)
  $('tuner').textContent = nameOf(n) + ' · ' + (cents > 0 ? '+' : '') + cents + ' cents'
  $('tuner').style.color = Math.abs(cents) < 10 ? '#87ffa2' : '#ffda56'
  if (prior !== n) {
    prior = n
    latched = null
    return
  }
  $('needle').style.left = 50 + cents + '%'
  if (!running || latched === n || !tab[index]) return
  const note = tab[index]
  if (!holding && Math.abs(audio.currentTime - note.t) > 0.17) return
  latched = n
  checkNote(n)
}
function disconnect() {
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  ac?.close()
  ac = null
  analyser = null
  prior = latched = null
  $('device').hidden = true
  $('connect').textContent = 'Connect guitar'
  $('tuner').textContent = 'Tuner off'
  $('inputs').querySelector('span').textContent = 'Connect guitar'
}
async function connect(id) {
  disconnect()
  $('connect').disabled = true
  try {
    ac = new AudioContext()
    await ac.resume()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: id ? { exact: id } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    analyser = ac.createAnalyser()
    analyser.fftSize = 4096
    buffer = new Float32Array(4096)
    ac.createMediaStreamSource(stream).connect(analyser)
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput',
    )
    $('device').replaceChildren(...devices.map((d) => new Option(d.label || 'Audio input', d.deviceId)))
    const track = stream.getAudioTracks()[0]
    $('device').value = track.getSettings().deviceId
    track.onended = disconnect
    $('connect').textContent = 'Disconnect'
    $('device').hidden = false
    $('inputs').querySelector('span').textContent = 'Guitar connected'
    $('help').textContent =
      'Pick one note at a time. Mute between repeated notes. Green means you matched the pitch. Audio stays on this device.'
  } catch {
    disconnect()
    $('help').textContent = 'Check your input device and microphone permission, then reconnect.'
  } finally {
    $('connect').disabled = false
  }
}
$('connect').onclick = () => (stream ? disconnect() : connect())
$('device').onchange = () => connect($('device').value)
window.onpagehide = () => {
  run(false)
  disconnect()
}
const sheet = $('sheet'),
  cursor = document.createElement('div')
cursor.id = 'cursor'
let secondsPerLine = 0,
  lines = [],
  buttons = [],
  activeLine = -1,
  previousNote,
  previousGood
function buildSheet() {
  secondsPerLine = Math.max(2, Math.floor((sheet.clientWidth - 50) / 105))
  sheet.replaceChildren()
  activeLine = -1
  previousNote = previousGood = null
  lines = Array.from({ length: Math.ceil((tab.at(-1).t + 0.2) / secondsPerLine) }, (_, i) => {
    const from = i * secondsPerLine,
      to = from + secondsPerLine
    const row = document.createElement('div')
    row.className = 'phrase'
    const loop = document.createElement('button')
    loop.textContent = '↻ ' + clock(from) + ' – ' + clock(Math.min(to, audio.duration || 301))
    loop.onclick = () => {
      A = from
      B = Math.min(to, audio.duration || 301)
      $('loop').textContent = clock(A) + ' – ' + clock(B)
      $('loops').setAttribute('aria-expanded', 'true')
      $('loopbar').hidden = false
      jump(A)
      run(true)
    }
    const staff = document.createElement('div')
    staff.className = 'staff'
    labels.forEach((label, j) => {
      const string = document.createElement('span')
      string.textContent = label
      string.style.top = j * 22 + 'px'
      staff.append(string)
    })
    row.append(loop, staff)
    sheet.append(row)
    return staff
  })
  buttons = tab.map((note, i) => {
    const button = document.createElement('button')
    button.className = 'fret'
    button.textContent = note.fret
    button.title = clock(note.t) + ' · ' + nameOf(note.n) + ' · String ' + (note.string + 1)
    button.style.top = note.string * 22 + 'px'
    button.style.left = (100 * (note.t % secondsPerLine)) / secondsPerLine + '%'
    button.onclick = () => jump(note.t)
    lines[Math.floor(note.t / secondsPerLine)].append(button)
    return button
  })
}
function updateSheet(t) {
  const line = Math.min(lines.length - 1, Math.floor(t / secondsPerLine))
  if (activeLine !== line) {
    lines[activeLine]?.parentElement.classList.remove('live')
    const row = lines[line].parentElement
    row.classList.add('live')
    lines[line].append(cursor)
    if ($('follow').checked) sheet.scrollTop = row.offsetTop - lines[0].parentElement.offsetTop
    activeLine = line
  }
  cursor.style.left = Math.min(100, 100 * (t / secondsPerLine - line)) + '%'
  if (previousNote !== index) {
    buttons[previousNote]?.classList.remove('current')
    buttons[index]?.classList.add('current')
    previousNote = index
  }
  if (previousGood !== good) {
    buttons[previousGood]?.classList.remove('correct')
    buttons[good]?.classList.add('correct')
    previousGood = good
  }
}
$('follow').onchange = () => {
  lines[activeLine]?.parentElement.classList.remove('live')
  activeLine = -1
}

function draw(now) {
  requestAnimationFrame(draw)
  if (!tab.length) return
  if (running && B !== null && audio.currentTime >= B) jump(A)
  let t = initialTime ?? audio.currentTime
  if (running && tab[index] && !holding && !audio.seeking) {
    if ($('wait').checked && t >= tab[index].t) {
      holding = true
      audio.pause()
      audio.currentTime = t = tab[index].t
    } else if (!$('wait').checked) while (tab[index] && t > tab[index].t + 0.17) index++
  }
  if (analyser && now - last > 33) {
    last = now
    listen()
  }
  if (!$('score').hidden && lines.length) updateSheet(t)
  else drawRoll(t)
  if (!dragging) $('seek').value = t
  const total = +$('seek').max
  $('position').textContent = clock(t)
  $('duration').textContent = clock(total)
  drawPeaks(t, total)
  showTarget()
}

function icon(name) {
  return (
    '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><use href="studio/icons.svg#i-' +
    name +
    '"/></svg>'
  )
}
document.querySelectorAll('[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)))
$('inputs').onclick = () => $('setup').showModal()
$('tips').onclick = () => $('guide').showModal()
$('refs').onclick = () => $('links').showModal()
$('loops').onclick = () => {
  $('loopbar').hidden = !$('loopbar').hidden
  $('loops').setAttribute('aria-expanded', !$('loopbar').hidden)
}
$('volume').oninput = () => {
  audio.volume = +$('volume').value
  audio.muted = false
}
audio.onvolumechange = () => {
  const silent = audio.muted || audio.volume === 0
  $('mute').innerHTML = icon(silent ? 'volume-x' : 'volume-2')
  $('mute').setAttribute('aria-label', silent ? 'Unmute' : 'Mute')
  $('volume').value = silent ? 0 : audio.volume
}
$('mute').onclick = () => {
  if (!audio.volume) {
    audio.muted = false
    audio.volume = 0.85
  } else audio.muted = !audio.muted
}
audio.volume = 0.85
function viewScore(full) {
  $('score').hidden = $('following').hidden = !full
  $('scrolltab').hidden = full
  $('live').setAttribute('aria-pressed', !full)
  $('full').setAttribute('aria-pressed', full)
  if (full && tab.length) buildSheet()
  lastRoll = null
}
$('live').onclick = () => viewScore(false)
$('full').onclick = () => viewScore(true)
addEventListener('keydown', (e) => {
  if (
    e.metaKey ||
    e.altKey ||
    e.ctrlKey ||
    document.querySelector('dialog[open]') ||
    e.target.matches('select,input')
  )
    return
  if (e.code === 'Space' && e.target.matches('button:focus-visible') && e.target !== $('play')) return
  const action = { Space: 'play', ArrowLeft: 'back', ArrowRight: 'next', KeyL: 'loops' }[e.code]
  if (action) {
    e.preventDefault()
    if (!e.repeat) $(action).click()
  }
})
let preview
function pluck(pitch) {
  // A short decaying single pitch for ear training.
  if (!window.AudioContext || audio.muted || !audio.volume) return
  preview ??= new AudioContext()
  if (preview.state === 'suspended') preview.resume()
  const now = preview.currentTime
  for (const [harmonic, volume, life] of [
    [1, 0.18, 1],
    [2, 0.06, 0.55],
    [3, 0.036, 0.34],
    [5, 0.014, 0.2],
  ]) {
    const oscillator = preview.createOscillator(),
      gain = preview.createGain()
    oscillator.frequency.value = 440 * 2 ** ((pitch - 69) / 12) * harmonic
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(volume * audio.volume, now + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + life)
    oscillator.connect(gain).connect(preview.destination)
    oscillator.start(now)
    oscillator.stop(now + life)
  }
}
$('target').onclick = () => {
  if (tab[index]) pluck(tab[index].n)
}
let feedbackTimer,
  count = 0,
  shown = '',
  fretButtons = [],
  leftFret = 0,
  lastFret = 0
function feedback(message, correct) {
  clearTimeout(feedbackTimer)
  $('heard').textContent = message
  $('heard').style.color = correct ? '#88ffbb' : '#ffaba8'
  if (message) feedbackTimer = setTimeout(() => ($('heard').textContent = ''), 1100)
}
function checkNote(n) {
  const note = tab[index]
  if (!note || !running || (!holding && Math.abs(audio.currentTime - note.t) > 0.17)) return
  if (n !== note.n) {
    feedback('Heard ' + nameOf(n), false)
    return 'wrong'
  }
  good = index++
  feedback('✓ ' + nameOf(n), true)
  $('hits').hidden = false
  $('hits').textContent = ++count + ' matched'
  if (holding) {
    holding = false
    run(true)
  }
  return 'hit'
}
function buildNeck(fret) {
  const neck = $('neck'),
    w = neck.clientWidth
  const range = w < 510 ? 6 : w < 750 ? 9 : 12
  leftFret = fret <= range ? 0 : Math.min(14 - range, fret - Math.floor(range * 0.6))
  lastFret = leftFret + range
  const weights = Array.from({ length: range + 1 }, (_, j) =>
    j === 0 && !leftFret ? 0.56 : 1.24 * Math.pow(0.956, j),
  )
  neck.style.setProperty('--frets', weights.map((v) => v + 'fr').join(' '))
  neck.innerHTML =
    '<div class=stringnames>' +
    labels.map((l) => '<span>' + l + '</span>').join('') +
    '</div><div class=wood></div><div class=numbers></div>'
  const wood = neck.querySelector('.wood')
  let used = 0
  weights.forEach((v, i) => {
    const num = i + leftFret
    const marker = document.createElement('span')
    marker.textContent = num
    neck.lastChild.append(marker)
    if ([3, 5, 7, 9, 12].includes(num)) {
      for (const y of num === 12 ? [33.33, 66.67] : [50]) {
        const dot = document.createElement('div')
        dot.className = 'inlay'
        dot.style.top = y + '%'
        dot.style.left = ((used + v / 2) / weights.reduce((a, b) => a + b)) * 100 + '%'
        wood.append(dot)
      }
    }
    used += v
  })
  fretButtons = strings.map((open, s) => {
    const row = document.createElement('div')
    row.className = 'string'
    row.style.setProperty('--thick', 1 + s * 0.45 + 'px')
    wood.append(row)
    const cells = []
    for (let j = leftFret; j <= lastFret; j++) {
      const n = open + j,
        btn = document.createElement('button')
      btn.title = 'String ' + (s + 1) + ' · ' + (j ? 'Fret ' + j : 'Open') + ' · ' + nameOf(n)
      btn.setAttribute('aria-label', btn.title)
      btn.innerHTML = '<span></span>'
      btn.dataset.tone = nameOf(n).slice(0, -1)
      btn.onclick = () => {
        pluck(n)
        const result = checkNote(n) || 'touched'
        btn.classList.add(result)
        btn.firstChild.textContent = nameOf(n).slice(0, -1)
        setTimeout(() => {
          btn.classList.remove(result)
          shown = ''
        }, 280)
      }
      row.append(btn)
      cells[j] = btn
    }
    return cells
  })
}
function showTarget() {
  const id = index + '-' + holding
  if (shown === id) return
  shown = id
  const current = tab[index],
    next = tab[index + 1]
  if (
    !fretButtons.length ||
    (current && (current.fret < leftFret || current.fret > lastFret || (leftFret && current.fret <= 5)))
  )
    buildNeck(current?.fret || 0)
  for (const row of fretButtons)
    for (const cell of row) {
      if (!cell) continue
      cell.classList.remove('future', 'current', 'repeat')
      if (!cell.className) cell.firstChild.textContent = showNotes ? cell.dataset.tone : ''
    }
  function mark(note, style) {
    if (!note) return
    const cell = fretButtons[note.string][note.fret]
    if (!cell) return
    cell.classList.add(style)
    cell.firstChild.textContent = nameOf(note.n).slice(0, -1)
  }
  mark(current, 'current')
  if (current?.n === next?.n && current) {
    mark(current, 'repeat')
    mark(
      tab.slice(index + 1).find((n) => n.n !== current.n),
      'future',
    )
  } else mark(next, 'future')
  const dot = document.querySelector('.string .current span')
  if (dot && running && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    dot.animate([{ transform: 'scale(1.24)' }, { transform: 'scale(1)' }], { duration: 270 })
  $('target').innerHTML = current ? icon('volume-2') + nameOf(current.n) : 'End'
  $('fingering').textContent = current
    ? (holding ? 'Play ' : '') +
      'String ' +
      (current.string + 1) +
      ' · ' +
      (current.fret ? 'Fret ' + current.fret : 'Open')
    : ''
  $('hint').innerHTML =
    icon('mouse-pointer-click') + (holding ? 'Play the highlighted note' : 'Tap a fret to play')
}
let dragging = false,
  lastWave = '',
  lastRoll = null,
  locations = []
const wave = $('peaks'),
  seek = $('seek')
seek.onpointerdown = () => (dragging = true)
function hover(e) {
  const pct = Math.max(0, Math.min(1, e.offsetX / seek.clientWidth))
  $('peek').hidden = false
  $('peek').style.left = pct * 100 + '%'
  $('peek').textContent = clock(pct * seek.max)
}
seek.onpointermove = hover
seek.onpointerleave = () => {
  $('peek').hidden = true
}
addEventListener('pointerup', () => {
  dragging = false
  $('peek').hidden = true
})
seek.onpointercancel = () => (dragging = false)
function prepare(el) {
  const d = devicePixelRatio,
    w = el.clientWidth,
    h = el.clientHeight
  if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) {
    el.width = Math.round(w * d)
    el.height = Math.round(h * d)
  }
  const c = el.getContext('2d')
  c.setTransform(d, 0, 0, d, 0, 0)
  c.clearRect(0, 0, w, h)
  return c
}
function drawPeaks(t, total) {
  const w = wave.clientWidth,
    h = wave.clientHeight,
    x = (t * w) / total
  const state = [Math.round(x * 2), w, total, A, B].join()
  if (state === lastWave) return
  lastWave = state
  const c = prepare(wave)
  if (A !== null) {
    c.fillStyle = '#66f5cf33'
    c.fillRect((A * w) / total, 0, (((B ?? A) - A) * w) / total, h)
    c.fillStyle = '#ffdb91'
    for (const point of [A, B]) if (point !== null) c.fillRect((point * w) / total, 0, 2, h)
  }
  const count = Math.floor(w / 3.6)
  for (let j = 0; j < count; j++) {
    const pos = Math.floor((j / count) * peaks.length)
    const v = 3 + peaks[pos] * 0.36
    c.fillStyle = (j * w) / count < x ? '#63ffcf' : '#f2edffd1'
    c.beginPath()
    c.roundRect((j * w) / count, (h - v) / 2, 2, v, 1)
    c.fill()
  }
  c.fillStyle = '#66f5cf'
  c.fillRect(x - 1, 0, 2, h)
  c.beginPath()
  c.arc(x, 4, 3.7, 0, 7)
  c.fill()
}
canvas.onclick = (e) => {
  const hit = locations.find((p) => Math.hypot(e.offsetX - p.x, e.offsetY - p.y) < 19)
  if (hit) jump(hit.time)
}
function drawRoll(t) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  const state = [Math.round(t * 120), index, good, w, holding].join()
  if (state === lastRoll) return
  lastRoll = state
  locations = []
  prepare(canvas)
  const x0 = Math.max(55, w * 0.095),
    scale = Math.max(115, w / 8),
    y0 = 38
  ctx.textAlign = 'center'
  ctx.font = '600 11px Space'
  for (let i = Math.floor(t) - 1; i < t + 9; i++) {
    const x = x0 + (i - t) * scale
    if (x < 40 || x > w - 16) continue
    ctx.fillStyle = '#888fa8'
    ctx.fillText(clock(i), x, 13)
    ctx.fillStyle = '#ffffff0d'
    ctx.fillRect(x, 22, 1, h - 22)
  }
  for (let i = 0; i < 6; i++) {
    const y = y0 + i * 29
    ctx.fillStyle = '#454960'
    ctx.fillRect(26, y, w - 26, 1 + i * 0.21)
    ctx.fillStyle = '#c4c9dd'
    ctx.font = '600 14px Space'
    ctx.fillText(labels[i], 8, y + 5)
  }
  const halo = ctx.createLinearGradient(x0 - 33, 0, x0 + 33, 0)
  halo.addColorStop(0, '#66f5cf00')
  halo.addColorStop(0.5, '#66f5cf22')
  halo.addColorStop(1, '#66f5cf00')
  ctx.fillStyle = halo
  ctx.fillRect(x0 - 33, 21, 66, h)
  ctx.fillStyle = '#66f5cf'
  ctx.fillRect(x0 - 1, 21, 2, h)
  ctx.beginPath()
  ctx.moveTo(x0 - 5, 21)
  ctx.lineTo(x0 + 5, 21)
  ctx.lineTo(x0, 28)
  ctx.fill()
  for (let i = Math.max(0, index - 10); i < tab.length; i++) {
    const n = tab[i],
      x = x0 + (n.t - t) * scale,
      y = y0 + n.string * 29
    if (x > w + 15) break
    if (x < 36) continue
    locations.push({ x, y, time: n.t })
    ctx.fillStyle = i === good ? '#98ffae' : i === index ? '#66f5cf' : i < index ? '#60647d' : '#c0a4ff'
    ctx.beginPath()
    ctx.roundRect(x - 14, y - 12, 28, 24, 7)
    ctx.fill()
    ctx.font = 'bold 15px Space'
    ctx.fillStyle = '#121328'
    ctx.fillText(n.fret, x, y + 5)
  }
}
function refresh() {
  if ($('scene').clientHeight) landscape($('scene'))
  shown = ''
  fretButtons = []
  lastRoll = null
  lastWave = ''
  if (!$('score').hidden && tab.length) buildSheet()
}
let showNotes = false
$('names').onclick = () => {
  showNotes = !showNotes
  $('names').setAttribute('aria-pressed', showNotes)
  $('names').textContent = showNotes ? 'Hide notes' : 'Show notes'
  shown = ''
}
$('focus').onclick = () => {
  const small = document.body.classList.toggle('compact')
  $('focus').innerHTML = icon(small ? 'minimize' : 'expand')
  $('focus').title = small ? 'Show artwork' : 'Compact view'
  $('focus').setAttribute('aria-label', $('focus').title)
  refresh()
}
addEventListener('resize', refresh)
requestAnimationFrame(draw)
