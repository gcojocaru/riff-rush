// Keep blobs and charts out of the list query. Both stores change together.
const builtinSong = {
  id: 'builtin',
  title: 'Wamintirile',
  detail: 'Alternosfera',
  tuning: [...openNames],
  kind: 'band',
}
let currentSong = builtinSong,
  libraryDB,
  removing,
  libraryVersion = 0
function openDatabase() {
  if (!libraryDB)
    libraryDB = new Promise((resolve, reject) => {
      const request = indexedDB.open('riff-rush-library', 1)
      request.onupgradeneeded = () => {
        for (const name of ['songs', 'lessons']) request.result.createObjectStore(name)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = request.onblocked = () => reject(new Error('Browser storage is unavailable.'))
    })
  return libraryDB
}
async function libraryData(action, id, entry) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const writing = action === 'save' || action === 'delete'
    const tx = db.transaction(['songs', 'lessons'], writing ? 'readwrite' : 'readonly')
    const songs = tx.objectStore('songs'),
      lessons = tx.objectStore('lessons')
    let request
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve(request?.result)
    if (action === 'save') {
      const { title, detail, kind } = entry
      songs.put(
        { id, title, detail, kind, count: baseParts(entry.notes).length, created: Date.now() },
        id,
      )
      lessons.put(entry, id)
    } else if (action === 'delete') {
      songs.delete(id)
      lessons.delete(id)
    } else request = action === 'list' ? songs.getAll() : lessons.get(id)
  })
}
function showImport(show) {
  if (!show) $('audition').pause()
  $('importPanel').hidden = !show
  $('addSong').setAttribute('aria-expanded', show)
  $('addSong').textContent = show ? '− Hide import' : '+ Add a song'
}
function songRow(entry) {
  const row = document.createElement('div'),
    b = document.createElement('button')
  row.className = 'songCard' + (entry.id === currentSong.id ? ' current' : '')
  if (entry === builtinSong) b.id = 'builtin'
  b.className = 'songLink'
  b.innerHTML =
    '<b>' +
    icon(entry.id === currentSong.id ? 'audio-lines' : 'play') +
    '</b><span><strong></strong><small></small><progress></progress></span><em></em>'
  b.querySelector('strong').textContent = entry.title
  const history = sectionHistory(entry.id, entry.count)
  const mastered = history.saved.filter((r) => r?.best >= 90).length
  b.querySelector('small').textContent =
    entry.detail + ' · ' + history.count + (history.count === 1 ? ' section' : ' sections')
  const meter = b.querySelector('progress')
  meter.max = history.count || 1
  meter.value = mastered
  meter.setAttribute('aria-label', 'Mastered sections')
  b.querySelector('em').textContent = mastered + ' / ' + history.count
  b.title = entry.title + ' · ' + mastered + ' sections mastered'
  b.onclick = async () => {
    if (importBusy) return
    busy(true, 'Opening song…')
    try {
      const song = entry === builtinSong ? entry : await libraryData('get', entry.id)
      if (!song) throw Error()
      if ($('scorePicker').open) await loadSong(song)
    } catch {
      $('libraryMsg').textContent = 'Could not open this song. Try adding the files again.'
    } finally {
      busy(false, '')
    }
  }
  row.append(b)
  if (entry !== builtinSong) {
    const remove = document.createElement('button')
    remove.className = 'removeTrack'
    remove.setAttribute('aria-label', 'Remove ' + entry.title)
    remove.innerHTML = icon('x')
    remove.onclick = () => {
      if (importBusy) return
      removing = entry
      $('removeHint').textContent =
        'Remove “' + entry.title + '”, its saved audio, custom sections and progress from this browser?'
      $('removeSong').showModal()
    }
    row.append(remove)
  }
  return row
}
async function showLibrary() {
  const version = ++libraryVersion
  $('libraryMsg').textContent = ''
  $('shelf').replaceChildren(songRow(builtinSong))
  try {
    const saved = await libraryData('list')
    if (version !== libraryVersion) return
    saved.sort((a, b) => b.created - a.created)
    for (const entry of saved) $('shelf').append(songRow(entry))
  } catch {
    $('libraryMsg').textContent = 'Library storage unavailable. You can still practice in this tab.'
    $('keepSong').checked = false
    $('keepLabel').hidden = true
  }
}
$('deleteEntry').onclick = async () => {
  const id = removing.id
  $('deleteEntry').disabled = true
  try {
    await libraryData('delete', id)
    if (currentSong.id === id) await loadSong(builtinSong, false)
    try {
      for (const prefix of ['rush:sections:2:', 'rush:ranges:', 'rushPerformance:local:'])
        localStorage.removeItem(prefix + id)
    } catch {}
    $('removeSong').close()
    showLibrary()
  } catch {
    $('removeSong').close()
    $('libraryMsg').textContent = 'Could not remove this lesson. Try again.'
  } finally {
    $('deleteEntry').disabled = false
  }
}
$('keepEntry').onclick = () => $('removeSong').close()
$('openScore').onclick = () => {
  run(false)
  if (!builtinSong.notes) builtinSong.notes = notes
  showLibrary()
  $('scorePicker').showModal()
  $('scorePicker').scrollTop = 0
}
$('addSong').onclick = () => {
  showImport($('importPanel').hidden)
  if (!$('importPanel').hidden) $('importPanel').scrollIntoView({ block: 'nearest' })
}
async function loadSong(song, close = true) {
  $('audition').pause()
  exitPart()
  stopDrill()
  run(false)
  const old = tracks.get('score')
  const band = song.kind === 'band'
  $('track').querySelector('[value="score"]')?.remove()
  if (!band) {
    tracks.set('score', URL.createObjectURL(song.blob))
    $('track').add(new Option('Lesson audio', 'score'))
  } else tracks.delete('score')
  $('track').parentElement.hidden = !band
  $('track').value = band ? 'wamintirile.mp3' : 'score'
  selectedTrack = ''
  currentSong = song
  chartRef = null
  notes = song.notes
  index = 0
  cacheKey = frameKey = ''
  holding = ready = false
  pendingTime = Math.max(0, notes[0].t - 0.28)
  openNames.splice(0, 6, ...song.tuning)
  document.querySelector('#title strong').textContent = song.title
  document.querySelector('#title small').textContent = song.detail
  document.title = song.title + ' · Guitar Highway'
  scoreKey = song === builtinSong ? 'rushPerformance' : 'rushPerformance:local:' + song.id
  best = 0
  try {
    best = Number(localStorage.getItem(scoreKey)) || 0
  } catch {}
  previewPeaks = song.wave || null
  if (close) $('scorePicker').close()
  setMode('learn')
  await changeAudio()
  if (old) URL.revokeObjectURL(old)
  if (ready) say(notes.length + ' targets · Ready')
}
