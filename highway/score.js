let imported = null,
  scoreJob = null
const originalTuning = [...openNames]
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
    imported.title ||= file.name.replace(/\.[^.]+$/, '')
    $('part').replaceChildren(
      ...imported.parts.map(
        (p, i) => new Option(i + 1 + ' · ' + p.name + ' (' + p.notes.length + ' notes)', i),
      ),
    )
    $('part').selectedIndex = Math.max(
      0,
      imported.parts.findIndex((p) => /guitar|chitar|gitar/i.test(p.name)),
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
function updatePart() {
  const part = imported.parts[$('part').selectedIndex],
    local = $('source').value === 'file'
  $('sync').hidden = $('source').value === 'guide'
  $('align').hidden = !local
  $('lead').max = local ? recording.duration : 300
  $('lead').value = local ? (recording.targets[0]?.[0] || 0).toFixed(2) : '11.70'
  $('partInfo').textContent =
    part.tuning.map(nameOf).join('  ') +
    (part.capo ? ' · Capo ' + part.capo : '') +
    ($('sync').hidden
      ? ' · Synthesized pitch guide.'
      : ' · Adjust the first note and speed to match your recording. Later targets outside the audio are skipped.')
}
$('part').onchange = $('source').onchange = updatePart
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
async function makeLesson() {
  const title = $('songName').value.trim()
  if (!title) throw Error('Give the lesson a title.')
  const id = crypto.randomUUID()
  const kind = imported ? $('source').value : 'file'
  const song = { id, title, kind, tuning: originalTuning }
  if (kind === 'file') {
    song.blob = recording.blob
    song.wave = recording.wave
  }
  if (!imported) {
    if (!recording.targets.length)
      throw Error('No clear pitches found. Add a matching tab or try another recording.')
    song.detail = 'MP3 · Estimated notes'
    song.notes = recording.targets.map(([t, n]) => {
      const lane = strings.findLastIndex((s) => s <= n)
      return { t, n, lane, fret: n - strings[lane] }
    })
    return song
  }
  const part = imported.parts[$('part').selectedIndex]
  const offset = $('lead').valueAsNumber,
    rate = $('rate').valueAsNumber / 100
  const end = kind === 'file' ? recording.duration : 300.95
  const synth = kind === 'guide',
    style = $('chordStyle').value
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
  const first = part.notes[0].t
  let rows = part.notes.map((n) => ({ ...n, t: synth ? n.t + 1 : (n.t - first) / rate + offset }))
  if (!synth) rows = rows.filter((n) => n.t < end - 0.1)
  if (style === 'top') rows = rows.filter((n, i, a) => !i || n.t !== a[i - 1].t)
  if (!rows.length) throw Error('No playable notes in this interval.')
  song.detail =
    part.name +
    (part.capo ? ' · Capo ' + part.capo : '') +
    ' · ' +
    { file: 'MP3', guide: 'Tab', band: 'Wamintirile' }[kind]
  song.tuning = part.tuning.map((p, i) => (p === 64 && i === 5 ? 'e' : nameOf(p).slice(0, -1)))
  if (synth) {
    const { wav } = await processScore({ notes: rows })
    song.blob = new Blob([wav], { type: 'audio/wav' })
    const duration = rows.at(-1).t + 3
    song.wave = new Array(1400).fill(1)
    for (const note of rows) {
      const pos = Math.floor((note.t / duration) * song.wave.length)
      song.wave.fill(80, pos, pos + Math.max(2, Math.ceil((note.length * 400) / duration)))
    }
  }
  song.notes = style === 'strum' ? groupStrums(rows) : rows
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
