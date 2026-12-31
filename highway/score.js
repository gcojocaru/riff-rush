let imported = null,
  scoreJob = null
const originalTuning = [...openNames]
const guitarPitches = [...strings]
const scoreInstruments = {
  guitar: 'Guitar',
  bass: 'Bass',
  keyboard: 'Keyboard',
  drums: 'Drums',
  vocals: 'Vocals',
}
const partLabel = document.createElement('label')
partLabel.textContent = 'Play this part as'
const partInstrument = document.createElement('select')
partInstrument.id = 'partInstrument'
for (const [id, name] of Object.entries(scoreInstruments)) partInstrument.add(new Option(name, id))
partLabel.append(partInstrument)
$('part').parentElement.after(partLabel)
$('part').parentElement.firstChild.textContent = 'Starting part'

function processScore(data, transfer = []) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('highway/reader/parse.mjs', { type: 'module' })
    const timer = setTimeout(() => closeJob(null, 'The score took too long to process.'), 30000)
    function closeJob(output, error) {
      clearTimeout(timer)
      worker.terminate()
      scoreJob = null
      if (error) reject(new Error(error))
      else resolve(output)
    }
    scoreJob = worker
    worker.onmessage = (e) => closeJob(e.data, e.data.error)
    worker.onerror = () => closeJob(null, 'Could not start the score reader. Try refreshing the page.')
    worker.postMessage(data, transfer)
  })
}
let recording = null,
  importBusy = false
function busy(on, text) {
  importBusy = on
  $('fileStatus').textContent = text
  for (const input of document.querySelectorAll(
    '#importPanel input,#importPanel select,#importPanel button,#addSong',
  ))
    input.disabled = on
}
function clearPreview() {
  const player = $('audition')
  player.pause()
  if (player.src) URL.revokeObjectURL(player.src)
  player.removeAttribute('src')
  player.load()
  player.hidden = true
}
$('scorePicker').addEventListener('close', () => $('audition').pause())
$('align').onclick = () => {
  $('audition').pause()
  $('lead').value = $('audition').currentTime.toFixed(2)
}
function resetFiles() {
  clearPreview()
  recording = imported = null
  for (const id of ['recording', 'scoreFile', 'songName']) $(id).value = ''
  $('parts').hidden = $('songSetup').hidden = $('fileSource').hidden = true
  $('source').value = 'guide'
  $('chordStyle').value = 'all'
  $('rate').value = '100'
  $('fileStatus').textContent = 'MP3 up to 20 min · GP3–5, GPX, GP, XML or MXL up to 10 MB'
}
$('clearImport').onclick = resetFiles
function setupImport() {
  showImport(true)
  $('songSetup').hidden = !imported && !recording
  $('parts').hidden = !imported
  $('estimateHint').hidden = !!imported
  $('fileSource').hidden = !recording
  $('source').value = recording ? 'file' : 'guide'
  $('songName').value = (imported?.title || recording?.title || '').slice(0, 90)
  if (imported) updatePart()
}
$('scoreFile').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  imported = null
  busy(true, 'Reading your score…')
  try {
    if (file.size > 10 * 1024 * 1024) throw Error('Choose a score under 10 MB.')
    const bytes = await file.arrayBuffer()
    imported = await processScore({ bytes }, [bytes])
    imported.parts.forEach(checkScorePart)
    imported.title ||= file.name.replace(/\.[^.]+$/, '')
    $('part').replaceChildren(
      ...imported.parts.map(
        (p, i) => new Option(i + 1 + ' · ' + p.name + ' (' + p.notes.length + ' notes)', i),
      ),
    )
    $('part').selectedIndex = Math.max(
      0,
      imported.parts.findIndex((p) => p.instrument === 'guitar'),
    )
    busy(false, imported.title)
  } catch (error) {
    e.target.value = ''
    busy(false, error.message)
  }
  setupImport()
}
function analyze(samples, rate) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('highway/analyze.js')
    worker.onmessage = (e) => {
      worker.terminate()
      resolve(e.data)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(Error('Cannot analyze this recording.'))
    }
    worker.postMessage({ samples, rate }, [samples.buffer])
  })
}
$('recording').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  recording = null
  clearPreview()
  busy(true, 'Decoding the MP3 in this browser…')
  try {
    if (!/\.mp3$/i.test(file.name) || file.size > 64 * 1024 * 1024)
      throw Error('Choose an MP3 under 64 MB.')
    const bytes = await file.arrayBuffer()
    const blob = new Blob([bytes], { type: 'audio/mpeg' })
    const decoder = new OfflineAudioContext(1, 1, 11025)
    const decoded = await decoder.decodeAudioData(bytes)
    if (decoded.duration > 1200 || decoded.duration < 0.5)
      throw Error('Choose a recording between 0.5 seconds and 20 minutes.')
    const samples = decoded.getChannelData(0).slice()
    if (decoded.numberOfChannels > 1) {
      const right = decoded.getChannelData(1)
      for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) * 0.5
    }
    busy(true, 'Finding attacks and pitches…')
    const { targets, wave } = await analyze(samples, decoded.sampleRate)
    recording = {
      duration: decoded.duration,
      title: file.name.replace(/\.mp3$/i, ''),
      blob,
      targets,
      wave,
    }
    $('audition').src = URL.createObjectURL(blob)
    $('audition').hidden = false
    busy(false, clock(decoded.duration) + ' · ' + targets.length + ' estimated targets')
  } catch (error) {
    e.target.value = ''
    busy(
      false,
      error.name === 'EncodingError' ? 'Could not decode this MP3. Try another file.' : error.message,
    )
  }
  setupImport()
}
function partPitches(part) {
  if (part.instrument !== 'bass' && part.instrument !== 'guitar') return null
  const defaults = part.instrument === 'bass' ? [28, 33, 38, 43] : guitarPitches
  return part.tuning.length === defaults.length ? part.tuning : defaults
}
function checkScorePart(part) {
  part.warning = ''
  part.unsupported = false
  if (part.instrument === 'vocals') {
    const overlap = part.notes.some(
      (note, i, notes) => i > 0 && notes[i - 1].t + notes[i - 1].length > note.t + 0.01,
    )
    if (overlap) {
      part.unsupported = true
      part.warning = 'Overlapping vocal notes. Supply a single melody or assign this part to keyboard.'
    }
  }
  if (part.instrument === 'drums') {
    const unknown = new Set()
    for (const note of part.notes) if (window.bandMidi.drumPitch(note.n) == null) unknown.add(note.n)
    if (unknown.size) part.warning = 'Skipped unmapped drum notes ' + [...unknown].join(', ') + '.'
  }
}
function updatePart(resetLead = true) {
  const part = imported.parts[$('part').selectedIndex],
    local = $('source').value === 'file'
  partInstrument.value = part.instrument
  const pitches = partPitches(part)
  $('chordStyle').parentElement.style.display = part.instrument === 'guitar' ? '' : 'none'
  $('chordStyle').value = part.style || 'all'
  $('sync').hidden = $('source').value === 'guide'
  $('align').hidden = !local
  $('lead').max = local ? recording.duration : 300
  if (resetLead) $('lead').value = local ? (recording.targets[0]?.[0] || 0).toFixed(2) : '11.70'
  const warnings = imported.parts.filter((p) => p.warning).map((p) => p.name + ' · ' + p.warning)
  const description = pitches
    ? pitches.map(nameOf).join('  ') + (part.capo ? ' · Capo ' + part.capo : '')
    : {
        keyboard: 'Play simultaneous keys together',
        drums: 'General MIDI kit',
        vocals: 'Use one vocal line without harmonies',
      }[part.instrument]
  $('partInfo').textContent =
    description +
    '. ' +
    (imported.parts.length > 1 ? 'All playable parts stay together. ' : '') +
    ($('sync').hidden
      ? 'Preview uses the score.'
      : 'Align the starting part’s first note. Targets outside the recording are skipped.') +
    (warnings.length ? ' ' + warnings.join(' ') : '')
}
partInstrument.onchange = () => {
  const part = imported.parts[$('part').selectedIndex]
  part.instrument = partInstrument.value
  checkScorePart(part)
  updatePart(false)
}
$('chordStyle').onchange = () => {
  imported.parts[$('part').selectedIndex].style = $('chordStyle').value
}
$('part').onchange = $('source').onchange = () => updatePart()
function groupStrums(rows) {
  const groups = []
  for (let i = 0; i < rows.length; ) {
    let end = i + 1
    while (end < rows.length && rows[end].t === rows[i].t) end++
    groups.push(end === i + 1 ? rows[i] : { ...rows[i], chord: rows.slice(i, end) })
    i = end
  }
  return groups
}
// Translate one score timeline into the recording's seconds. Author-specified
// frets take priority when the score supplies a matching string tuning.
function arrangePart(part, { first, rate, offset }, end) {
  const { id, instrument, name, capo } = part
  const pitches = partPitches(part)
  const style = instrument === 'guitar' ? part.style : null
  const group = instrument === 'keyboard' || instrument === 'drums' || style === 'strum'
  const rows = []
  const taken = new Set()
  for (const source of part.notes) {
    const t = (source.t - first) / rate + offset
    if (t < 0 || t >= end - 0.1) continue
    const previous = rows.at(-1)
    if (previous?.t !== t) taken.clear()
    else if (style === 'top') continue
    const n = source.n
    const target = { t, n, length: Math.min(source.length / rate, end - t) }
    if (pitches) {
      const tab =
        Number.isInteger(source.lane) && (!part.tuning.length || part.tuning.length === pitches.length)
      const lane = tab
        ? source.lane
        : pitches.findLastIndex((pitch, k) => pitch + capo <= n && !taken.has(k))
      if (lane < 0 || lane >= pitches.length || taken.has(lane)) continue
      const fret = tab && Number.isInteger(source.fret) ? source.fret : n - pitches[lane] - capo
      if (!Number.isInteger(fret) || fret < 0 || fret > 30) continue
      taken.add(lane)
      Object.assign(target, { lane, fret, finger: source.finger, technique: source.technique })
    } else {
      const role = instrument === 'drums' ? window.bandMidi.drumPitch(n) : n
      if (role == null || taken.has(role)) continue
      taken.add(role)
      if (instrument === 'drums') target.role = role
      if (instrument === 'vocals' && previous)
        previous.length = Math.min(previous.length, t - previous.t)
    }
    rows.push(target)
  }
  const detail = name + (pitches && capo ? ' · Capo ' + capo : '')
  const result = {
    id,
    name,
    instrument,
    detail,
    source: 'score',
    status: 'imported',
    notes: group ? groupStrums(rows) : rows,
  }
  if (pitches) {
    result.pitches = [...pitches]
    result.capo = capo
    result.tuning = pitches.map((p, i) => (p === 64 && i === 5 ? 'e' : nameOf(p).slice(0, -1)))
  }
  return result
}
async function makeScoreGuide(song) {
  const rows = []
  for (const part of song.parts) {
    for (const target of part.notes) {
      for (const { t, n, length } of target.chord || [target])
        rows.push({ t, n, length, drum: part.instrument === 'drums' })
    }
  }
  rows.sort((a, b) => a.t - b.t)
  const { wav, duration } = await processScore({ notes: rows })
  song.duration = duration
  song.blob = new Blob([wav], { type: 'audio/wav' })
  song.wave = new Array(1400).fill(1)
  for (const note of rows) {
    const pos = Math.floor((note.t / duration) * song.wave.length)
    song.wave.fill(80, pos, pos + Math.max(2, Math.ceil((note.length * 400) / duration)))
  }
}
async function makeLesson() {
  const title = $('songName').value.trim()
  if (!title) throw Error('Give the lesson a title.')
  const id = crypto.randomUUID()
  const kind = imported ? $('source').value : 'file'
  const song = { id, title, kind, tuning: originalTuning }
  if (kind === 'file') {
    song.duration = recording.duration
    song.blob = recording.blob
    song.wave = recording.wave
  }
  if (!imported) {
    if (!recording.targets.length)
      throw Error('No clear pitches found. Add a matching tab or try another recording.')
    song.detail = 'MP3 · Estimated notes'
    song.notes = recording.targets.map(([t, n]) => {
      const lane = guitarPitches.findLastIndex((s) => s <= n)
      return { t, n, lane, fret: n - guitarPitches[lane], length: 0.4 }
    })
    song.primaryPartId = 'guitar'
    song.parts = [
      {
        id: 'guitar',
        instrument: 'guitar',
        name: 'Guitar',
        detail: song.detail,
        source: 'mp3',
        status: 'estimated',
        tuning: originalTuning,
        pitches: [...guitarPitches],
        capo: 0,
        notes: song.notes,
      },
    ]
    return song
  }
  const part = imported.parts[$('part').selectedIndex]
  const offset = $('lead').valueAsNumber,
    rate = $('rate').valueAsNumber / 100
  const end = kind === 'file' ? recording.duration : 300.95
  const synth = kind === 'guide'
  if (
    !synth &&
    (!Number.isFinite(offset) ||
      !Number.isFinite(rate) ||
      offset < 0 ||
      offset >= end ||
      rate < 0.25 ||
      rate > 2.5)
  )
    throw Error('Check the start time and speed.')
  if (part.unsupported) throw Error(part.warning)
  const ordered = [part, ...imported.parts.filter((p) => p !== part && !p.unsupported)]
  song.primaryPartId = part.id
  song.alignment = synth ? { first: 0, rate: 1, offset: 1 } : { first: part.notes[0].t, rate, offset }
  if (!synth) song.duration = end
  const aligned = ordered.map((p) => arrangePart(p, song.alignment, synth ? Infinity : end))
  if (!aligned[0].notes.length)
    throw Error('No playable notes for this instrument. Check the part and alignment.')
  song.parts = aligned.filter((p) => p.notes.length)
  song.notes = aligned[0].notes
  song.tuning = aligned[0].tuning
  song.detail = aligned[0].detail + ' · ' + { file: 'MP3', guide: 'Score', band: 'Wamintirile' }[kind]
  if (synth) await makeScoreGuide(song)
  return song
}
$('useScore').onclick = async () => {
  busy(true, 'Preparing your lesson…')
  try {
    const song = await makeLesson()
    if (!$('scorePicker').open) {
      busy(false, '')
      return
    }
    let failed = false
    if ($('keepSong').checked) {
      try {
        await libraryData('save', song.id, song)
      } catch {
        failed = true
      }
    }
    song.temporary = failed || !$('keepSong').checked
    if ($('scorePicker').open) {
      await loadSong(song)
      if (failed) say('Storage unavailable · Playing without saving', '#ffcc92', 4500)
    }
    busy(false, '')
    resetFiles()
    showImport(false)
  } catch (e) {
    busy(false, e.message)
  }
}
