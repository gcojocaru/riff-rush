// One transport, one active arrangement. Preserve IDs for the original lessons.
const partNames = {
  guitar: 'Guitar',
  bass: 'Bass',
  keyboard: 'Keyboard',
  drums: 'Drums',
  vocals: 'Vocals',
}
const isStringPart = () => instrument === 'guitar' || instrument === 'bass'
const isMidiPart = () => instrument === 'keyboard' || instrument === 'drums'
function getPartKey(song, part) {
  const primary = song.primaryPartId ?? song.parts?.[0]?.id
  return !song.parts?.length || primary === part.id ? song.id : song.id + ':part:' + part.id
}
function timingDelta(note, offset, stamp = performance.now()) {
  const lag = audio.paused || audio.seeking ? 0 : Math.max(0, performance.now() - stamp)
  return (1000 * (audio.currentTime - note.t)) / audio.playbackRate - offset - lag
}
function bandStrike(n, stamp = performance.now(), source = 'keys') {
  if (
    stamp < inputSince ||
    !isMidiPart() ||
    mode === 'watch' ||
    !ready ||
    !running ||
    document.querySelector('dialog[open]')
  )
    return !running ? 'free play' : mode === 'watch' ? 'watch' : 'inactive'
  const target = notes[index]
  if (!target || (lesson && index >= lesson.next) || (drill && index >= drill.next)) return 'no target'
  const delta = timingDelta(target, Number($('delay').value), stamp)
  if (!holding && Math.abs(delta) > 165) {
    say(delta < 0 ? 'Too early' : 'Late', '#ffcc92', 400)
    return delta < 0 ? 'early' : 'late'
  }
  playedWith.add(source === 'midi' ? 'MIDI' : source === 'camera' ? 'camera' : 'manual controls')
  const toRole = (pitch) => (instrument === 'drums' ? bandMidi.drumPitch(pitch) : pitch)
  const goals = new Set((target.chord || [target]).map((m) => toRole(m.n)))
  const key = toRole(n)
  if (taps?.note !== target || stamp - taps.start > 230)
    taps = { note: target, start: stamp, lanes: new Set(), delta, padPoints: 0 }
  if (!goals.has(key) || key === undefined) {
    wrong(target, 'Try ' + targetName(target))
    taps = null
    return 'wrong pad'
  }
  if (!taps.lanes.has(key)) taps.padPoints += Math.abs(delta) < 65 ? 100 : 60
  taps.lanes.add(key)
  if (taps.lanes.size < goals.size) {
    const missing = (target.chord || [target]).filter((m) => !taps.lanes.has(toRole(m.n)))
    say('Add ' + missing.map((m) => bandMidi.label(m)).join(' · '), '#bfffea', 450)
    return 'partial chord'
  }
  const padScore = instrument === 'drums' ? Math.round(taps.padPoints / goals.size) : undefined
  const onset = taps.delta
  taps = null
  matched(target, onset, null, padScore)
  return 'matched'
}
const audioParts = {
  guitar: ['guitar.mp3', 'highway/backing.mp3'],
  bass: ['highway/mix/bass.mp3', 'highway/band/no-bass.mp3'],
  keyboard: ['highway/mix/piano.mp3', 'highway/band/no-piano.mp3'],
  drums: ['highway/mix/drums.mp3', 'highway/band/no-drums.mp3'],
  vocals: ['highway/mix/vocals.mp3', 'highway/band/no-vocals.mp3'],
}
function configureAudio(song, same) {
  const select = $('track'),
    band = song.kind === 'band'
  const before = select.value
  select.replaceChildren()
  select.parentElement.hidden = !band
  if (!band) {
    select.add(new Option('Lesson audio', 'score'))
    if (!same) tracks.set('score', URL.createObjectURL(song.blob))
    return
  }
  const name = instrument === 'keyboard' ? 'Piano' : partNames[instrument]
  const [solo, back] = audioParts[instrument]
  select.add(new Option('Full band', 'wamintirile.mp3'))
  select.add(new Option(name + ' only', solo))
  select.add(new Option('No ' + name.toLowerCase(), back))
  if (instrument === 'keyboard' && song === builtinSong) {
    select.add(new Option('Guitar guide', 'guitar.mp3'))
    select.add(new Option('No guide', 'highway/backing.mp3'))
  }
  select.add(new Option('Mixer…', 'mixer'))
  if (tracks.has('custom')) select.add(new Option('My mix', 'custom'))
  if (same && before === 'custom') select.value = before
}
function selectInstrument(song, part) {
  const picker = $('instrument')
  const choices = song.parts || [song]
  picker.replaceChildren(
    ...choices.map((p, i) => {
      const id = p.instrument || 'guitar'
      const repeated = choices.filter((v) => v.instrument === id).length > 1
      const label = partNames[id] + (repeated ? ' · ' + (p.name || p.detail || i + 1) : '')
      return new Option(label, String(p.id ?? i), false, p === part)
    }),
  )
  picker.disabled = choices.length < 2
  picker.title = picker.selectedOptions[0]?.text || partNames[instrument]
}
function configureInput(part) {
  const stringsView = isStringPart(),
    name = partNames[instrument]
  document.body.dataset.part = instrument
  $('road').hidden = $('pads').hidden = $('targetPanel').hidden = $('tip').hidden = !stringsView
  $('inputTitle').textContent = instrument === 'vocals' ? 'Vocal microphone' : name + ' input'
  const label =
    instrument === 'vocals' ? 'Connect mic' : isMidiPart() ? 'Connect MIDI' : 'Connect ' + instrument
  $('inputs').setAttribute('aria-label', name + ' input settings')
  if (!stream) {
    $('inputs').querySelector('span').textContent = label
    $('connect').textContent = label
    $('help').textContent =
      instrument === 'vocals'
        ? 'Wear headphones and sing into your microphone. Audio stays on this device.'
        : 'Choose your ' + instrument + ' input and wear headphones. Audio stays on this device.'
    $('tuner').textContent = 'Tuner off'
    $('soundcheck').hidden = true
  }
  if (stringsView) {
    const bass = instrument === 'bass'
    strings = part.pitches?.slice() || (bass ? [28, 33, 38, 43] : [40, 45, 50, 55, 59, 64])
    keys = bass ? 'ASDF' : 'ASDFGH'
    openNames = part.tuning?.slice() || (bass ? ['E', 'A', 'D', 'G'] : ['E', 'A', 'D', 'G', 'B', 'e'])
    configurePads()
    road.configure()
    $('road').setAttribute(
      'aria-label',
      name + ' · ' + strings.length + ' strings. Play the fret numbers as they reach the line.',
    )
  }
  if (!stream) {
    let delay = isMidiPart() ? 0 : 75
    try {
      delay = localStorage.getItem('rush:delay:' + instrument) ?? delay
    } catch {}
    $('delay').value = delay
    $('delay').oninput()
  }
  window.airDrums?.close()
  bandMidi.switchTo(instrument)
  window.bandVoice?.switchTo(instrument)
}
$('delay').addEventListener('change', () => {
  try {
    localStorage.setItem('rush:delay:' + instrument, $('delay').value)
  } catch {}
})
function updatePilotProgress() {
  if (currentSong !== builtinSong || !activePart) return
  const h = sectionHistory(partKey, activePart.count)
  try {
    localStorage.setItem(
      'rush:pilot:' + instrument,
      JSON.stringify({ mastered: h.saved.filter((v) => v?.best >= 90).length, count: h.count, best }),
    )
  } catch {}
}
async function activateSong(song, part, at = null, initialMode = 'learn') {
  const same = activePart && song === currentSong
  const old = tracks.get('score')
  run(false)
  exitPart()
  stopDrill()
  updateLoop()
  if (!activePart || instrument !== (part.instrument || 'guitar')) disconnect()
  $('fingers').close()
  currentSong = song
  activePart = part
  partKey = getPartKey(song, part)
  instrument = part.instrument || 'guitar'
  notes = part.notes
  chartRef = null
  holding = ended = false
  ready = false
  previewPeaks = song.wave || null
  selectedTrack = ''
  configureAudio(song, same)
  selectInstrument(song, part)
  configureInput(part)
  // Switching arrangements retains the song position. New lessons cue their first target.
  const time = at ?? Math.max(0, notes[0].t - (initialMode === 'perform' ? 2.5 : 0.28))
  $('scrub').max = Math.max(time + 1, notes.at(-1).t + 3)
  pendingTime = time
  const caption = song === builtinSong ? part.detail : part.detail || song.detail
  $('title').querySelector('strong').textContent = song.title
  $('title').querySelector('small').textContent = caption
  document.title = song.title + ' · ' + partNames[instrument] + ' | Riff Rush'
  scoreKey = partKey === 'builtin' ? 'rushPerformance' : 'rushPerformance:local:' + partKey
  best = 0
  try {
    best = Number(localStorage.getItem(scoreKey)) || 0
  } catch {}
  setMode(initialMode)
  if (at !== null) seek(time)
  await changeAudio()
  if (old && !same) {
    URL.revokeObjectURL(old)
    if (song.kind === 'band') tracks.delete('score')
  }
  if (ready) {
    if (at !== null && (time < notes[0].t - 5 || time > notes.at(-1).t + 2)) {
      say('Restart to jump to the first target', '#bcfff0', 3600)
    }
    readParts()
    updatePilotProgress()
    if (!same && song !== builtinSong) say(notes.length + ' targets · Ready')
  }
}
$('instrument').onchange = async (e) => {
  if (!ready) return
  const p = currentSong.parts[e.target.selectedIndex]
  e.target.blur()
  if (p === activePart) return
  const previousMode = mode
  await activateSong(currentSong, p, audio.currentTime, previousMode)
  if (currentSong === builtinSong) {
    const url = new URL(location.href)
    url.searchParams.set('instrument', instrument)
    url.searchParams.delete('panel')
    url.searchParams.set('mode', mode)
    history.replaceState(null, '', url)
  }
}
async function startBand() {
  const params = new URLSearchParams(location.search)
  const tracks = await Promise.all(
    ['tab.json', 'highway/band/bass.json', 'highway/band/drums.json', 'highway/band/vocals.json'].map(
      async (file) => {
        try {
          const response = await fetch(file)
          if (!response.ok) throw Error('Chart missing · ' + file)
          const chart = await response.json()
          if (!Array.isArray(chart) || !chart.length) throw Error('Chart empty')
          return chart
        } catch (error) {
          // A failed secondary download should leave the original lesson usable.
          if (file === 'tab.json') throw error
          return []
        }
      },
    ),
  )
  const [tab, bass, drums, vocals] = tracks
  const guitar = tab.map(([t, n]) => {
    const lane = strings.findLastIndex((s) => s <= n)
    return { t, n, lane, fret: n - strings[lane] }
  })
  // The keyboard exercise plays the supplied guitar transcription on keys.
  const keyboard = tab.map(([t, n], i) => ({
    t,
    n,
    length: Math.min(0.65, (tab[i + 1]?.[0] ?? t + 0.5) - t - 0.025),
  }))
  builtinSong.notes = guitar
  builtinSong.parts = [
    ['guitar', 'Alternosfera · Estimated', guitar],
    ['bass', 'Estimated bass · 4 strings', bass],
    ['keyboard', 'Guitar melody on keys', keyboard],
    ['drums', 'Chart · Hi-hat, snare, kick', drums],
    ['vocals', 'Estimated lead vocal', vocals],
  ]
    .filter(([, , notes]) => notes.length)
    .map(([id, detail, notes]) => ({
      id,
      instrument: id,
      detail,
      notes,
      count: songParts.filter(([t], i) =>
        notes.some((n) => n.t >= t && n.t < (songParts[i + 1]?.[0] ?? Infinity)),
      ).length,
    }))
  const part = builtinSong.parts.find((p) => p.id === params.get('instrument')) || builtinSong.parts[0]
  const initialMode = ['watch', 'perform'].includes(params.get('mode')) ? params.get('mode') : 'learn'
  await activateSong(builtinSong, part, null, initialMode)
  if (!ready) return
  const requested = params.get('instrument')
  if (requested && requested !== instrument && partNames[requested])
    say(partNames[requested] + ' chart unavailable · Showing guitar', '#ffda94', 6000)
  const panel = params.get('panel')
  if (panel === 'camera' && instrument === 'drums') window.airDrums?.open()
  if (panel === 'library') $('openScore').click()
  if (panel === 'sections' || panel === 'progress') openParts(panel === 'progress')
}
