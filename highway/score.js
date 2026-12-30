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
function busy(on, text) {
  $('fileStatus').textContent = text
  for (const id of ['scoreFile', 'part', 'source', 'chordStyle', 'useScore', 'lead', 'rate', 'builtin'])
    $(id).disabled = on
}
$('openScore').onclick = () => {
  run(false)
  $('scorePicker').showModal()
}
$('scoreFile').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  imported = null
  $('parts').hidden = true
  if (file.size > 10 * 1024 * 1024) {
    busy(false, 'Choose a file under 10 MB.')
    return
  }
  busy(true, 'Reading your score…')
  try {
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
    $('parts').hidden = false
    $('source').value = 'guide'
    updatePart()
    busy(false, imported.title)
  } catch (e) {
    busy(false, e.message)
  }
}
function updatePart() {
  const part = imported.parts[$('part').selectedIndex]
  $('sync').hidden = $('source').value === 'guide'
  $('partInfo').textContent =
    part.tuning.map(nameOf).join('  ') +
    (part.capo ? ' · Capo ' + part.capo : '') +
    ($('sync').hidden
      ? ' · Synthesized pitch guide. Bends and slides are labeled, not performed.'
      : ' · Adjust timing to match your recording. Other arrangements may drift.')
}
$('part').onchange = $('source').onchange = updatePart
$('builtin').onclick = () => location.reload()
$('useScore').onclick = async () => {
  const part = imported.parts[$('part').selectedIndex]
  const synth = $('source').value === 'guide'
  const offset = $('lead').valueAsNumber,
    rate = $('rate').valueAsNumber / 100
  if (
    !synth &&
    (!Number.isFinite(offset) ||
      !Number.isFinite(rate) ||
      offset < 0 ||
      offset >= 300 ||
      rate < 0.25 ||
      rate > 2.5)
  ) {
    busy(false, 'Check the start time and speed.')
    return
  }
  const first = part.notes[0].t
  let rows = part.notes.map((n) => ({ ...n, t: synth ? n.t + 1 : (n.t - first) / rate + offset }))
  if (!synth) rows = rows.filter((n) => n.t < 300.85)
  if ($('chordStyle').value === 'top') rows = rows.filter((n, i, a) => i === 0 || n.t !== a[i - 1].t)
  if (!rows.length) {
    busy(false, 'No playable notes in this part.')
    return
  }
  busy(true, 'Preparing your lesson…')
  try {
    let url
    if (synth) {
      const { wav } = await processScore({ notes: rows })
      url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
    }
    if (!$('scorePicker').open) {
      if (url) URL.revokeObjectURL(url)
      busy(false, imported.title)
      return
    }
    exitPart()
    stopDrill()
    const old = tracks.get('score')
    if (url) tracks.set('score', url)
    else tracks.delete('score')
    if (old) URL.revokeObjectURL(old)
    $('track').querySelector('[value="score"]')?.remove()
    if (synth) $('track').add(new Option('Score audio', 'score'))
    $('track').parentElement.hidden = synth
    $('track').value = synth ? 'score' : 'wamintirile.mp3'
    selectedTrack = ''
    pendingTime = Math.max(0, rows[0].t - 0.28)
    ready = false
    notes = rows
    if ($('chordStyle').value === 'strum') {
      notes = []
      for (let i = 0; i < rows.length; ) {
        const first = rows[i]
        let end = i + 1
        while (end < rows.length && rows[end].t === first.t) end++
        notes.push(end === i + 1 ? first : { ...first, chord: rows.slice(i, end) })
        i = end
      }
    }
    index = 0
    cacheKey = frameKey = ''
    holding = false
    openNames.splice(
      0,
      6,
      ...part.tuning.map((p, i) => (p === 64 && i === 5 ? 'e' : nameOf(p).slice(0, -1))),
    )
    document.querySelector('#title strong').textContent = imported.title
    document.querySelector('#title small').textContent =
      part.name + (part.capo ? ' · Capo ' + part.capo : '')
    document.title = imported.title + ' · Guitar Highway'
    scoreKey =
      'rushPerformance:' + imported.title + ':' + $('part').selectedIndex + ':' + $('chordStyle').value
    best = 0
    try {
      best = Number(localStorage.getItem(scoreKey)) || 0
    } catch {}
    previewPeaks = synth ? new Array(1400).fill(1) : null
    if (synth) {
      const end = rows.at(-1).t + 3
      for (const note of rows) {
        const pos = Math.floor((note.t / end) * previewPeaks.length)
        previewPeaks.fill(80, pos, pos + Math.max(2, Math.ceil((note.length * 400) / end)))
      }
    }
    $('scorePicker').close()
    setMode('learn')
    await changeAudio()
    busy(false, imported.title)
    if (ready) say(rows.length + ' notes · Ready')
  } catch (e) {
    busy(false, e.message)
  }
}
