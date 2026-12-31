const $ = (id) => document.getElementById(id),
  audio = document.querySelector('audio')
const icon = (name) =>
  '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><use href="studio/icons.svg#i-' +
  name +
  '"/></svg>'
document.querySelectorAll('[data-i]').forEach((e) => (e.outerHTML = icon(e.dataset.i)))
let instrument = 'guitar',
  activePart,
  partKey = 'builtin'
let strings = [40, 45, 50, 55, 59, 64]
const nameOf = (n) => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[n % 12] + (Math.floor(n / 12) - 1)
const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
const road = createRoad($('road'), $('view'), $('pads'))
let stream,
  ac,
  analyser,
  buffer,
  prior,
  latched,
  lastSample = 0
let notes = [],
  index = 0,
  mode = 'learn',
  running = false,
  holding = false,
  ready = false,
  ended = false
let points = 0,
  streak = 0,
  longest = 0,
  hits = 0,
  total = 0,
  missed = [],
  best = 0,
  loop = null
let feedbackUntil = 0,
  cacheKey = '',
  pendingTime = 11.4,
  selectedTrack = '',
  frameKey = ''
const tracks = new Map()
let taps = null,
  inputSince = 0
const playedWith = new Set()
function inputSummary() {
  return playedWith.size ? 'Played with ' + Array.from(playedWith).join(' + ') : ''
}
const targetName = (note) =>
  isMidiPart()
    ? bandMidi.label(note)
    : note.chord
      ? note.chord.map((n) => nameOf(n.n)).join(' ')
      : nameOf(note.n)
try {
  best = Number(localStorage.getItem('rushPerformance')) || 0
} catch {}
$('motion').checked = matchMedia('(prefers-reduced-motion: reduce)').matches
audio.preservesPitch = true
audio.volume = 0.85
function say(text, color = '#fff', life = 750) {
  $('response').textContent = text
  $('response').style.color = color
  feedbackUntil = performance.now() + life
}
function stats() {
  $('pointLabel').textContent = { learn: 'Matched', watch: 'Note', perform: 'Score' }[mode]
  $('points').textContent =
    mode === 'perform' ? points : mode === 'watch' ? Math.min(index + 1, notes.length) : hits
  $('combo').textContent = mode === 'watch' ? 'of ' + notes.length : streak + '× streak'
  $('record').textContent =
    mode === 'perform'
      ? total
        ? Math.round((100 * hits) / total) + '% accuracy'
        : 'Best ' + best
      : mode === 'learn'
        ? 'Best streak ' + longest
        : 'Auto play'
}
function reset() {
  playedWith.clear()
  points = streak = longest = hits = total = 0
  missed = []
  ended = false
  stats()
}
const placement = handGuide($('placement')),
  largeHand = handGuide($('largeHand'))
let scoreKey = 'rushPerformance',
  previewPeaks = null
$('handButton').onclick = () => {
  $('fingers').showModal()
  showNeck(notes[index])
}
$('handPrev').onclick = () => $('prev').click()
$('handNext').onclick = () => $('next').click()
$('handHit').onclick = () => {
  if (notes[index]) input(notes[index].lane)
}
$('handPlay').onclick = () => $('toggle').click()
function describe() {
  const n = notes[index]
  const key = [index, holding, mode, running, !!stream, ready, ended].join()
  if (cacheKey === key) return
  cacheKey = key
  sectionHUD()
  if (!isStringPart()) {
    stats()
    return
  }
  placement(n)
  if ($('fingers').open) showNeck(n)
  $('handPrev').disabled = $('handNext').disabled = mode === 'perform'
  $('handPlay').textContent = running ? 'Pause' : 'Play'
  $('handHit').hidden = !!stream || mode === 'watch' || !running || !n
  if (n) $('handHit').textContent = 'Play string ' + (strings.length - n.lane)
  $('cue').textContent = holding ? 'Play now' : mode === 'watch' ? 'Follow' : 'Target note'
  $('pitchName').textContent = n ? nameOf(n.n) : '–'
  $('pitchName').style.color = n ? colors[n.lane] : '#fff'
  $('finger').textContent = n
    ? 'String ' + (strings.length - n.lane) + ' · ' + (n.fret ? 'Fret ' + n.fret : 'Open')
    : 'End of tab'
  $('course').textContent = n ? [fingers[fingering(n)], n.technique].filter(Boolean).join(' · ') : ''
  $('targetPanel').classList.toggle('chord', !!n?.chord)
  if (n?.chord) {
    $('cue').textContent = holding ? 'Strum now' : 'Chord'
    $('pitchName').textContent = 'Strum'
    $('finger').textContent = targetName(n)
    $('course').textContent = 'Strings ' + n.chord.map((v) => strings.length - v.lane).join(' · ')
    $('handHit').hidden = true
  }
  $('handHint').textContent = n?.chord
    ? n.chord
        .map((v) => 'S' + (strings.length - v.lane) + ' · ' + (v.fret ? 'fret ' + v.fret : 'open'))
        .join('  /  ')
    : n
      ? nameOf(n.n) + ' · ' + $('finger').textContent + ' · ' + $('course').textContent
      : 'End of tab'
  $('tip').textContent = !ready
    ? 'Loading audio…'
    : ended
      ? 'Play again to restart'
      : mode === 'watch'
        ? 'Follow the fret numbers as they reach the line'
        : holding
          ? n.chord
            ? stream
              ? 'Strum the lit strings, then mute'
              : 'Tap all lit strings together'
            : 'Play ' + nameOf(n.n) + (stream ? ' on your ' + instrument : ' or tap the glowing string')
          : !running
            ? mode === 'learn'
              ? 'Press play · The song waits for each note'
              : 'Press play · Hit the notes on time'
            : stream
              ? 'Listening to ' + instrument + ' · Mute between repeated notes'
              : 'Tap the strings or use ' + keys.split('').join(' ')
  $('pads')
    .querySelectorAll('button')
    .forEach((b) => (b.disabled = mode === 'watch' || !!stream))
  stats()
}
function speed() {
  audio.defaultPlaybackRate = audio.playbackRate = Number($('tempo').value)
}
function run(on) {
  if (on && instrument === 'vocals' && mode !== 'watch' && !stream) {
    say('Connect a mic to sing, or choose Watch', '#ffcc92', 3000)
    if (!document.querySelector('dialog[open]')) $('setup').showModal()
    on = false
  }
  if (on && !running) inputSince = performance.now()
  running = on && ready
  if (!running) {
    taps = null
    window.bandMidi?.reset()
  }
  $('toggle').innerHTML = icon(running ? 'pause' : 'play')
  $('toggle').setAttribute('aria-label', running ? 'Pause' : 'Play')
  if (running && !holding)
    audio.play().catch((e) => {
      if (e.name !== 'AbortError') {
        run(false)
        say('Playback unavailable')
      }
    })
  else audio.pause()
}
function seek(t, clear = true) {
  inputSince = performance.now()
  if (clear) reset()
  if (clear) faults = 0
  ended = false
  holding = false
  prior = latched = null
  taps = null
  guitarTools.resetAttack()
  window.bandVoice?.reset()
  window.bandMidi?.reset()
  pendingTime = Math.max(0, Math.min(t, Number($('scrub').max)))
  if (ready) audio.currentTime = pendingTime
  index = notes.findIndex((n) => n.t >= pendingTime - 0.005)
  if (index < 0) index = notes.length
  say('')
  cacheKey = ''
  frameKey = ''
  if (running) run(true)
}
function updateLoop(t = null) {
  loop = t === null ? null : { start: t, end: Math.min(t + 10, Number($('scrub').max)) }
  $('cycle').setAttribute('aria-pressed', !!loop)
  $('cycle').querySelector('span').textContent = loop ? 'Loop on' : 'Loop 10s'
  frameKey = ''
}
function restart() {
  if (lesson) return startPart(lesson.id)
  run(false)
  stopDrill()
  updateLoop()
  seek(mode === 'learn' ? notes[0].t - 0.28 : mode === 'perform' ? notes[0].t - 2.5 : 0)
}
function setMode(m) {
  exitPart()
  run(false)
  stopDrill()
  mode = m
  updateLoop()
  $('tempo').value = mode === 'learn' ? '.5' : '1'
  speed()
  for (const b of document.querySelectorAll('[data-mode]'))
    b.setAttribute('aria-pressed', b.dataset.mode === m)
  for (const id of ['tempo', 'cycle', 'prev', 'next', 'scrub'])
    $(id).disabled = mode === 'perform' || !ready
  if (mode === 'perform' || ended) restart()
  else seek(ready ? audio.currentTime : pendingTime)
}
function controls(active) {
  $('instrument').disabled = !active || $('instrument').options.length < 2
  for (const id of ['toggle', 'restart', 'track', 'coach', 'openScore', 'sectionsBtn'])
    $(id).disabled = !active
  for (const id of ['tempo', 'cycle', 'prev', 'next', 'scrub'])
    $(id).disabled = !active || mode === 'perform'
  for (const b of document.querySelectorAll('[data-mode]')) b.disabled = !active
}
async function changeAudio() {
  const next = $('track').value
  const t = ready ? audio.currentTime : pendingTime,
    resume = running
  run(false)
  ready = false
  controls(false)
  try {
    if (!tracks.has(next)) {
      const res = await fetch(next)
      if (!res.ok) throw Error()
      tracks.set(next, URL.createObjectURL(await res.blob()))
    }
    await new Promise((resolve, reject) => {
      audio.onloadedmetadata = resolve
      audio.onerror = reject
      audio.src = tracks.get(next)
    })
    $('scrub').max = audio.duration
    $('duration').textContent = clock(audio.duration)
    audio.currentTime = t
    selectedTrack = next
    speed()
    ready = true
    controls(true)
    if (resume) run(true)
  } catch {
    if (selectedTrack && selectedTrack !== next) {
      $('track').value = selectedTrack
      pendingTime = t
      await changeAudio()
      say('Could not load that mix')
    } else say('Audio unavailable · Reload to retry', '#fff', Infinity)
  }
}
function finish() {
  if (instrument === 'vocals' && mode !== 'watch') bandVoice.advance(audio.duration, true)
  if (lesson && index >= lesson.next) return finishPart()
  if (drill) {
    if (index >= drill.next && evaluatePass()) return
    seek(drill.from, false)
    return
  }
  if (loop) {
    seek(loop.start, false)
    return
  }
  run(false)
  ended = true
  if (mode === 'perform' && points > best) {
    best = points
    try {
      if (!currentSong.temporary) localStorage.setItem(scoreKey, String(points))
    } catch {}
  }
  updatePilotProgress()
  $('summary').textContent =
    mode === 'perform'
      ? points + ' points'
      : mode === 'learn'
        ? 'Practice complete'
        : 'Playback complete'
  $('details').textContent =
    mode === 'watch'
      ? 'Ready to try the part?'
      : hits +
        ' of ' +
        total +
        ' matched · ' +
        longest +
        '× longest streak' +
        (mode === 'perform'
          ? '\n' + Math.round((100 * hits) / Math.max(1, total)) + '% accuracy · Best ' + best
          : '')
  if (playedWith.size) $('details').textContent += '\n' + inputSummary()
  $('review').hidden = !missed.length
  $('fingers').close()
  $('results').showModal()
}
$('retry').onclick = () => {
  $('results').close()
  restart()
  run(true)
}
$('review').onclick = () => {
  let first = 0,
    maxCount = 0,
    begin = 0
  for (let i = 0; i < missed.length; i++) {
    while (missed[i] - missed[first] >= 8) first++
    if (i - first + 1 > maxCount) {
      maxCount = i - first + 1
      begin = missed[first]
    }
  }
  const position = notes.findIndex((n) => n.t >= begin)
  $('results').close()
  practiceAt(position)
}
function wrong(n, message) {
  if (instrument === 'vocals') playedWith.add('microphone')
  streak = 0
  if (lesson) lesson.errors.add(index)
  if (mode === 'learn' && !lesson && instrument !== 'vocals') {
    drillError()
    if (!drill && $('adaptive').checked && faults >= 2) {
      practiceAt(Math.max(0, index - 2))
      say('Practice this phrase', '#66f5cf')
      return
    }
  }
  say(message, '#ffc2be')
  if (mode === 'perform') {
    if (instrument === 'drums' && taps?.note === n && n.chord && taps.lanes.size) {
      // Give credit for each pad that arrived, even if the simultaneous group was incomplete.
      points += Math.round(taps.padPoints / n.chord.length)
      say(taps.lanes.size + ' / ' + n.chord.length + ' pads', '#ffda94')
    }
    taps = null
    missed.push(n.t)
    total++
    index++
  }
  stats()
}
function input(value, fromGuitar = false, chordError = null) {
  if (lesson && index >= lesson.next) return
  if (drill && index >= drill.next) return
  if (!ready || !running || mode === 'watch' || !notes[index] || (!fromGuitar && stream)) return
  const note = notes[index],
    offset = fromGuitar ? Number($('delay').value) : 0
  const delta = timingDelta(note, offset)
  if (!holding && Math.abs(delta) > 165) {
    if (delta < 0) say('Too early', '#ffcc92', 420)
    else if (mode === 'perform') say('Late', '#ffcc92', 420)
    return
  }
  playedWith.add(fromGuitar ? 'audio input' : 'manual controls')
  if (note.chord) {
    if (fromGuitar) {
      if (chordError === null) return
      if (chordError) {
        wrong(note, chordError)
        return
      }
    } else {
      const now = performance.now()
      if (taps?.note !== note || now - taps.start > 230) taps = { note, start: now, lanes: new Set() }
      if (!note.chord.some((n) => n.lane === value)) {
        taps = null
        wrong(note, 'Try strings ' + note.chord.map((n) => strings.length - n.lane).join(' · '))
        return
      }
      taps.lanes.add(value)
      if (!note.chord.every((n) => taps.lanes.has(n.lane))) return
      taps = null
    }
  } else if ((fromGuitar ? note.n : note.lane) !== value) {
    wrong(
      note,
      fromGuitar
        ? 'Heard ' + nameOf(value) + ' · Try ' + nameOf(note.n)
        : 'Try string ' + (strings.length - note.lane),
    )
    return
  }
  matched(note, delta)
}
function matched(note, delta, vocalQuality, padScore) {
  const exact = vocalQuality == null ? Math.abs(delta) < 65 : vocalQuality >= 0.8
  if (vocalQuality != null) playedWith.add('microphone')
  faults = 0
  streak++
  longest = Math.max(streak, longest)
  points += padScore ?? (exact ? 100 : 60)
  hits++
  total++
  say(
    vocalQuality != null
      ? exact
        ? 'In tune'
        : 'Good · Hold longer'
      : mode === 'learn' || exact
        ? 'Perfect'
        : delta < 0
          ? 'Early'
          : 'Late',
    exact || mode === 'learn' ? '#66f5cf' : '#ffda94',
    460,
  )
  if (isStringPart()) for (const n of note.chord || [note]) road.burst(n.lane)
  index++
  if (mode === 'learn' && notes[index]?.t === note.t) {
    audio.pause()
    audio.currentTime = note.t
    holding = true
    return
  }
  if (holding) {
    holding = false
    run(true)
  }
  stats()
}
function listen() {
  analyser.getFloatTimeDomainData(buffer)
  if (instrument === 'vocals') return bandVoice.listen(buffer, ac.sampleRate)
  if (guitarTools.process()) return
  const p = pitch(buffer, ac.sampleRate, guitarTools.gate, instrument === 'bass' ? 35 : 70)
  if (p === null || !Number.isFinite(p)) {
    prior = latched = null
    $('tuner').textContent = 'Pick a string'
    return
  }
  const n = Math.round(p),
    cents = Math.round((p - n) * 100)
  $('tuner').textContent = nameOf(n) + ' · ' + (cents > 0 ? '+' : '') + cents + ' cents'
  $('tuner').style.color = Math.abs(cents) < 10 ? '#87ffa2' : '#ffda56'
  $('needle').style.left = 50 + cents + '%'
  if (prior !== n) {
    prior = n
    latched = null
    return
  }
  if (!running || latched === n) return
  latched = n
  input(n, true)
}
function advance() {
  const t = audio.currentTime
  if (lesson && index >= lesson.next) {
    if (t >= lesson.to) finishPart()
    return
  }
  if (evaluatePass()) return
  if (drill && index >= drill.next) return
  if (loop && t >= loop.end) {
    seek(loop.start, false)
    return
  }
  if (instrument === 'vocals' && mode !== 'watch') return bandVoice.advance(t)
  while (notes[index]) {
    const n = notes[index]
    if (mode === 'perform') {
      if (timingDelta(n, stream || isMidiPart() ? Number($('delay').value) : 0) <= 165) break
      wrong(n, 'Miss · ' + targetName(n))
    } else if (t >= n.t) {
      if (mode === 'learn') {
        holding = true
        audio.pause()
        audio.currentTime = n.t
        break
      }
      if (isStringPart()) for (const member of n.chord || [n]) road.burst(member.lane)
      index++
    } else break
  }
}
$('tempo').onchange = speed
$('scrub').oninput = () => {
  exitPart()
  stopDrill()
  updateLoop()
  seek(Number($('scrub').value))
}
$('cycle').onclick = () => {
  exitPart()
  stopDrill()
  updateLoop(loop ? null : Math.max(0, Math.min(audio.currentTime, audio.duration - 10)))
}
$('toggle').onclick = () => {
  if (ended) restart()
  run(!running)
}
$('restart').onclick = restart
function stepNote(d) {
  exitPart()
  run(false)
  stopDrill()
  updateLoop()
  const target = Math.max(0, Math.min(notes.length - 1, index + d))
  seek(notes[target].t)
  // When the notes share a timestamp, step to the requested chord tone.
  index = target
}
$('prev').onclick = () => stepNote(-1)
$('next').onclick = () => stepNote(1)
audio.onended = finish
$('motion').checked = matchMedia('(prefers-reduced-motion: reduce)').matches
$('delay').oninput = () => ($('delayText').textContent = $('delay').value + ' ms')
$('delay').oninput()
$('sound').onclick = () => {
  if (!audio.volume) {
    audio.volume = 0.85
    audio.muted = false
  } else audio.muted = !audio.muted
}
audio.onvolumechange = () => {
  const off = audio.muted || !audio.volume
  $('sound').innerHTML = icon(off ? 'volume-x' : 'volume-2')
  $('sound').setAttribute('aria-label', off ? 'Unmute' : 'Mute')
  $('level').value = off ? 0 : audio.volume
}
$('level').oninput = () => {
  audio.muted = false
  audio.volume = Number($('level').value)
}
$('screen').hidden = !document.fullscreenEnabled
$('screen').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
document.onfullscreenchange = () =>
  ($('screen').innerHTML = icon(document.fullscreenElement ? 'minimize' : 'expand'))
for (const [button, id] of [
  ['inputs', 'setup'],
  ['helpBtn', 'guide'],
  ['settingsBtn', 'settings'],
])
  $(button).onclick = () => {
    run(false)
    if (id === 'setup' && isMidiPart()) return bandMidi.setup()
    $(id).showModal()
  }
for (const b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => {
    if (mode !== b.dataset.mode) setMode(b.dataset.mode)
    b.blur()
  }
function configurePads() {
  $('pads').replaceChildren()
  keys.split('').forEach((letter, lane) => {
    const b = document.createElement('button')
    b.innerHTML = '<span>' + letter + '</span>'
    b.setAttribute('aria-label', 'String ' + (strings.length - lane) + ' · ' + letter)
    b.onpointerdown = (e) => {
      e.preventDefault()
      input(lane)
    }
    b.onclick = (e) => {
      if (e.detail === 0) input(lane)
    }
    $('pads').append(b)
  })
}
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return
  if (e.target.matches('select') || (e.target.matches('input') && e.code !== 'Space')) return
  const lane = keys.indexOf(e.key.toUpperCase())
  if (isStringPart() && lane !== -1) {
    input(lane)
    return
  }
  const action = { Space: 'toggle', ArrowLeft: 'prev', ArrowRight: 'next' }[e.code]
  if (action) {
    if (e.code === 'Space' && e.target.matches('button:focus-visible') && e.target !== $('toggle'))
      return
    e.preventDefault()
    $(action).click()
  }
})
document.onvisibilitychange = () => {
  if (document.hidden) run(false)
}
for (const control of [$('tempo'), $('track')]) control.addEventListener('change', () => control.blur())
window.onpagehide = () => {
  run(false)
  disconnect()
}
function timeline(t) {
  const el = $('waveform'),
    w = el.clientWidth,
    h = el.clientHeight,
    max = Number($('scrub').max),
    p = t / max
  const signature = [w, Math.round(p * w), loop?.start, drill?.from, Math.floor(t)].join()
  if (signature === frameKey) return
  $('scrub').value = t
  frameKey = signature
  $('time').textContent = clock(t)
  const c = el.getContext('2d')
  el.width = w * 2
  el.height = h * 2
  c.scale(2, 2)
  if (loop || drill || lesson) {
    const a = lesson?.from ?? drill?.from ?? loop.start,
      b = lesson?.to ?? drill?.to ?? loop.end
    c.fillStyle = '#66f5cf40'
    c.fillRect((w * a) / max, 0, Math.max(3, ((b - a) * w) / max), h)
  }
  const levels = previewPeaks || peaks
  for (let i = 0; i < w; i += 3) {
    const b = 3 + (0.8 * h * levels[Math.floor((i / w) * levels.length)]) / 100
    c.fillStyle = i < w * p ? '#66f5cf' : '#837fa1'
    c.fillRect(i, (h - b) / 2, 1.8, b)
  }
  c.fillStyle = 'white'
  c.fillRect(w * p, 0, 2, h)
}
function frame(now) {
  if (running && !holding && !audio.seeking) advance()
  if (analyser && now - lastSample > 30) {
    lastSample = now
    listen()
  }
  if (now > feedbackUntil && $('response').textContent) $('response').textContent = ''
  const t = ready ? audio.currentTime : pendingTime
  describe()
  timeline(t)
  if (isStringPart()) road.draw(t, notes, index, now, running)
  else if (isMidiPart()) bandMidi.draw(t, notes, index, now, running)
  else bandVoice.draw(t, notes, index, now, running)
  requestAnimationFrame(frame)
}
setupSections()
controls(false)
document.addEventListener('DOMContentLoaded', () => {
  requestAnimationFrame(frame)
  startBand().catch((error) => {
    console.error(error)
    say('Could not load this lesson · Reload to retry', '#fff', Infinity)
  })
})
