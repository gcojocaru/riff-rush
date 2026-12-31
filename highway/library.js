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
      const { title, detail, kind, primaryPartId, created = Date.now() } = entry
      const parts = entry.parts?.map(({ id, instrument, name, notes }) => ({
        id,
        instrument,
        name,
        count: baseParts(notes).length,
      }))
      const count = parts ? parts[0].count : baseParts(entry.notes).length
      songs.put({ id, title, detail, kind, count, parts, primaryPartId, created }, id)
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
  const arrangements = entry.parts || [entry]
  let count = 0,
    mastered = 0
  for (const part of arrangements) {
    const key = getPartKey(entry, part)
    const baseCount = part.count ?? (part.notes ? baseParts(part.notes).length : entry.count)
    const history = sectionHistory(key, baseCount)
    count += history.count
    mastered += history.saved.filter((r) => r?.best >= 90).length
  }
  const summary = arrangements.length > 1 ? arrangements.length + ' parts' : entry.detail
  b.querySelector('small').textContent =
    summary + ' · ' + count + (count === 1 ? ' section' : ' sections')
  const meter = b.querySelector('progress')
  meter.max = count || 1
  meter.value = mastered
  meter.setAttribute('aria-label', 'Mastered sections')
  b.querySelector('em').textContent = mastered + ' / ' + count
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
      removeSelection.replaceChildren(new Option('Entire lesson', ''))
      if (entry.parts?.length > 1) {
        for (const part of entry.parts) {
          const text = part.name + ' · ' + scoreInstruments[part.instrument]
          removeSelection.add(new Option(text, part.id))
        }
      }
      removeSelection.hidden = removeSelection.options.length === 1
      removeSelection.onchange()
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
const removeSelection = document.createElement('select')
removeSelection.id = 'removeSelection'
removeSelection.setAttribute('aria-label', 'Lesson or part to remove')
removeSelection.style.cssText = 'max-width:100%;background:#111224;padding:9px;border-radius:8px'
$('removeHint').before(removeSelection)
removeSelection.onchange = () => {
  $('removeHint').textContent = removeSelection.value
    ? 'Remove this part, its custom sections and progress? Other parts and the shared audio stay in this browser.'
    : 'Remove “' + removing.title + '”, its saved audio, custom sections and progress from this browser?'
}
$('deleteEntry').onclick = async () => {
  const id = removing.id
  const selected = removeSelection.value
  $('deleteEntry').disabled = removeSelection.disabled = true
  try {
    let remaining
    if (selected) {
      remaining = await libraryData('get', id)
      remaining.primaryPartId ??= remaining.parts[0].id
      remaining.parts = remaining.parts.filter((part) => part.id !== selected)
      // primaryPartId stays fixed even when its part is removed. Reordering
      // must never transfer the original part's progress to the next one.
      remaining.created = removing.created
      remaining.notes = remaining.parts[0].notes
      remaining.tuning = remaining.parts[0].tuning
      remaining.detail = remaining.parts[0].detail
      await libraryData('save', id, remaining)
    } else await libraryData('delete', id)
    try {
      for (const part of removing.parts || [removing]) {
        if (selected && selected !== part.id) continue
        const key = getPartKey(removing, part)
        for (const prefix of ['rush:sections:2:', 'rush:ranges:', 'rushPerformance:local:'])
          localStorage.removeItem(prefix + key)
      }
    } catch {}
    if (currentSong.id === id) await loadSong(remaining || builtinSong, false)
    $('removeSong').close()
    showLibrary()
  } catch {
    $('removeSong').close()
    $('libraryMsg').textContent = 'Could not remove this lesson. Try again.'
  } finally {
    $('deleteEntry').disabled = removeSelection.disabled = false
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
  if (close) $('scorePicker').close()
  await activateSong(song, song.parts?.[0] || song)
}
