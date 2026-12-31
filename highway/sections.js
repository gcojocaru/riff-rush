// Times mark changes in the isolated guitar and vocal parts of the supplied
// recording. Use note indices for scoring so equal-time attacks stay together.
const songParts = [
  [0, 'Intro'],
  [39, 'Verse 1'],
  [81.8, 'Chorus 1'],
  [103, 'Verse 2'],
  [142, 'Chorus 2'],
  [162.2, 'Instrumental'],
  [201, 'Guitar break'],
  [221.4, 'Bridge'],
  [241, 'Final refrain'],
  [261.8, 'Instrumental reprise'],
  [280.1, 'Outro'],
]
let lesson = null,
  parts = [],
  chartRef,
  progressKey,
  records = [],
  persisted = true,
  subtitle,
  lastPart
function baseParts(chart) {
  const notes = chart
  const boundaries = []
  for (let i = 0; i < notes.length; i++) {
    const time = notes[i].t,
      elapsed = time - boundaries.at(-1)?.[0]
    if (!i || elapsed >= 24 || (elapsed >= 14 && time - notes[i - 1].t >= 1.4))
      boundaries.push([time, 'Part ' + (boundaries.length + 1)])
  }
  return boundaries
}
function historyKey(id) {
  if (id !== 'builtin') return 'rush:sections:2:' + id
  const chart = builtinSong.notes || notes
  let fingerprint = 0
  for (const n of chart)
    fingerprint = (Math.imul(31, fingerprint) + Math.round(n.t * 1000) * 128 + n.n * 6 + n.lane) >>> 0
  return 'rush:sections:1:' + fingerprint + ':' + chart.length
}
function sectionHistory(id, baseCount) {
  if (id === partKey && chartRef === notes) return { saved: records, count: parts.length }
  let saved = [],
    ranges = []
  try {
    saved = JSON.parse(localStorage.getItem(historyKey(id))) || []
    ranges = JSON.parse(localStorage.getItem('rush:ranges:' + id)) || []
  } catch {}
  const count = id === 'builtin' ? songParts.length : baseCount
  return { saved, count: (count || 0) + ranges.length }
}
function readParts() {
  if (chartRef === notes) return
  chartRef = notes
  const boundaries = currentSong === builtinSong ? songParts : baseParts(notes)
  parts = []
  let next = 0
  for (const [i, [, name]] of boundaries.entries()) {
    const first = next
    while (next < notes.length && notes[next].t < (boundaries[i + 1]?.[0] ?? Infinity)) next++
    if (first === next) continue
    const begin = notes[first].t,
      end = notes[next - 1].t
    const from = begin - Math.min(0.65, (begin - (notes[first - 1]?.t ?? 0)) * 0.5)
    let to = Math.min(
      audio.duration,
      end + Math.min(0.55, ((notes[next]?.t ?? audio.duration) - end) * 0.55),
    )
    if (instrument === 'vocals') to = Math.min(audio.duration, end + (notes[next - 1].length || 0.15))
    parts.push({ first, next, name, from, to })
  }
  progressKey = historyKey(partKey)
  records = []
  persisted = !currentSong.temporary
  if (!persisted) return
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey))
    if (Array.isArray(saved)) records = saved
    const ranges = JSON.parse(localStorage.getItem('rush:ranges:' + partKey))
    if (Array.isArray(ranges)) parts.push(...ranges)
  } catch {
    persisted = false
  }
}
function saveRanges() {
  if (currentSong.temporary) return
  try {
    localStorage.setItem('rush:ranges:' + partKey, JSON.stringify(parts.filter((p) => p.custom)))
    localStorage.setItem(progressKey, JSON.stringify(records))
    persisted = true
    updatePilotProgress()
  } catch {
    persisted = false
  }
}
function createRange(event) {
  event.preventDefault()
  const name = $('rangeName').value.trim(),
    from = $('rangeStart').valueAsNumber,
    to = $('rangeEnd').valueAsNumber
  const first = notes.findIndex((n) => n.t >= from)
  if (
    !name ||
    from < 0 ||
    from >= to ||
    to > audio.duration + 0.001 ||
    first < 0 ||
    notes[first].t >= to
  ) {
    $('rangeError').textContent =
      'Give the section a name and include at least one target within this song.'
    return
  }
  let next = first + 1
  while (next < notes.length && notes[next].t < to) next++
  parts.push({ name, from, to: Math.min(to, audio.duration), first, next, custom: true })
  saveRanges()
  $('customPart').open = false
  openParts()
  $('sectionList').lastElementChild.scrollIntoView({ block: 'nearest' })
}
function sectionHUD() {
  if (!lesson) return
  $('title').querySelector('small').textContent =
    lesson.name +
    ' · ' +
    Math.min(index - lesson.first + 1, lesson.next - lesson.first) +
    ' / ' +
    (lesson.next - lesson.first)
}
function exitPart() {
  if (!lesson) return
  lesson = null
  $('title').querySelector('small').textContent = subtitle
  $('sectionsBtn').setAttribute('aria-pressed', 'false')
  frameKey = cacheKey = ''
}
function startPart(id, clean = 0) {
  const part = parts[id]
  if (!part || !ready) return
  const tempo = lesson && !$('sections').open ? $('tempo').value : $('partSpeed').value
  $('sections').close()
  $('partResult').close()
  if (mode !== 'learn') setMode('learn')
  run(false)
  stopDrill()
  updateLoop()
  if (!lesson) subtitle = $('title').querySelector('small').textContent
  lesson = { ...part, id, errors: new Set(), clean }
  $('sectionsBtn').setAttribute('aria-pressed', 'true')
  $('tempo').value = tempo
  speed()
  seek(part.from)
  index = part.first
  run(true)
}
function summaryCells(el, items) {
  el.replaceChildren()
  for (const [value, label] of items) {
    const cell = document.createElement('div'),
      b = document.createElement('b')
    b.textContent = value
    cell.append(b, label)
    el.append(cell)
  }
}
function finishPart() {
  run(false)
  const { id, name, errors, first, next, clean } = lesson
  const count = next - first,
    good = count - errors.size,
    accuracy = Math.floor((100 * good) / count)
  const old = records[id] || {}
  records[id] = {
    attempts: (old.attempts || 0) + 1,
    best: Math.max(old.best || 0, accuracy),
    streak: Math.max(old.streak || 0, longest),
    last: accuracy,
    input: inputSummary(),
    byInput: {
      ...old.byInput,
      [inputSummary()]: Math.max(old.byInput?.[inputSummary()] || 0, accuracy),
    },
  }
  saveRanges()
  const last = $('tempo').options.length - 1
  const promote = !errors.size && clean === 1
  if ($('repeatPart').checked && !(promote && $('tempo').selectedIndex === last)) {
    if (promote) $('tempo').selectedIndex++
    startPart(id, errors.size || promote ? 0 : clean + 1)
    say(
      accuracy +
        '% · ' +
        (promote
          ? 'Speed up to ' + audio.playbackRate + '×'
          : errors.size
            ? 'Try again'
            : 'One more clean pass'),
      '#66f5cf',
      1500,
    )
    return
  }
  lastPart = id
  $('partSpeed').value = $('tempo').value
  exitPart()
  $('fingers').close()
  $('partTitle').textContent = name
  $('partGrade').textContent = accuracy >= 90 ? 'Section mastered' : 'Section complete'
  summaryCells($('partStats'), [
    [accuracy + '%', 'First try'],
    [longest, 'Streak'],
    [records[id].best + '%', 'Best'],
  ])
  const trouble = [...errors].slice(0, 3).map((i) => clock(notes[i].t) + ' · ' + targetName(notes[i]))
  $('partAdvice').textContent =
    good +
    ' of ' +
    count +
    ' right on the first try. ' +
    (trouble.length ? 'Revisit ' + trouble.join(', ') + '.' : 'Clean pass!') +
    (inputSummary() ? ' ' + inputSummary() + '.' : '') +
    (persisted ? '' : ' Progress is only available during this lesson.')
  $('partNext').hidden = id === parts.length - 1
  $('partResult').showModal()
}
function openParts(historyOnly = false) {
  run(false)
  readParts()
  $('sectionsTitle').textContent = partNames[instrument] + (historyOnly ? ' progress' : ' sections')
  $('sections').querySelector('.lessonOptions').hidden = historyOnly
  $('customPart').hidden = historyOnly
  $('sections').querySelector('.kicker').textContent = historyOnly
    ? 'Best performance · ' + best + ' points'
    : 'Learn · Practice history'
  $('partSpeed').value = mode === 'learn' ? $('tempo').value : '.5'
  const done = records.filter((r) => r?.best >= 90).length
  summaryCells($('sectionTotals'), [
    [done + ' / ' + parts.length, 'Mastered'],
    [records.reduce((a, r) => a + (r?.attempts || 0), 0), 'Passes'],
    [records.reduce((a, r) => Math.max(a, r?.streak || 0), 0), 'Best streak'],
  ])
  $('customPart').open = false
  $('rangeName').value = ''
  $('rangeError').textContent = ''
  $('rangeStart').value = Math.floor(audio.currentTime * 1000) / 1000
  $('rangeEnd').value = Math.round(Math.min(audio.duration, audio.currentTime + 10) * 1000) / 1000
  $('sectionList').replaceChildren()
  parts.forEach((part, id) => {
    const record = records[id],
      row = document.createElement('button')
    row.className = 'sectionRow'
    row.setAttribute('aria-current', lesson?.id === id)
    row.innerHTML =
      '<span class="trackNo"></span><span class="partName"></span><span class="grade"></span>' +
      icon('play')
    const num = row.children[0],
      title = row.children[1],
      grade = row.children[2]
    if (record?.best >= 90) num.innerHTML = icon('check')
    else num.textContent = String(id + 1).padStart(2, '0')
    title.textContent = part.name
    const sub = document.createElement('small')
    sub.textContent =
      clock(part.custom ? part.from : notes[part.first].t) +
      ' – ' +
      clock(part.to) +
      ' · ' +
      (part.next - part.first) +
      ' targets'
    title.append(sub)
    grade.textContent = record ? record.best + '%' : '—'
    if (record) {
      const detail = document.createElement('small')
      detail.textContent = record.attempts + '× · ' + record.streak + ' streak'
      grade.append(detail)
      for (const [source, value] of Object.entries(record.byInput || {})) {
        if (!source) continue
        const line = document.createElement('small')
        line.textContent = source.replace('Played with ', '') + ' · ' + value + '%'
        grade.append(line)
      }
    }
    row.onclick = () => startPart(id)
    if (!part.custom) $('sectionList').append(row)
    else {
      const wrapper = document.createElement('div'),
        remove = document.createElement('button')
      wrapper.className = 'customRow'
      remove.className = 'removeRange'
      remove.innerHTML = icon('x')
      remove.setAttribute('aria-label', 'Delete section ' + part.name)
      remove.onclick = () => {
        if (!confirm('Delete “' + part.name + '” and its practice history?')) return
        if (lesson?.id === id) exitPart()
        else if (lesson?.id > id) lesson.id--
        parts.splice(id, 1)
        records.splice(id, 1)
        saveRanges()
        openParts()
      }
      wrapper.append(row, remove)
      $('sectionList').append(wrapper)
    }
  })
  $('leavePart').hidden = !lesson
  $('historyHint').textContent =
    'Master a section with 90% correct on the first try. Repeat raises speed after two clean passes. ' +
    (persisted
      ? 'Progress for this part is saved in this browser.'
      : 'Progress is only available during this lesson.')
  if (!$('sections').open) $('sections').showModal()
  $('sectionList').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}
function setupSections() {
  $('rangeForm').onsubmit = createRange
  $('partSpeed').innerHTML = $('tempo').innerHTML
  $('sectionsBtn').onclick = () => openParts()
  $('partAgain').onclick = () => startPart(lastPart)
  $('partNext').onclick = () => startPart(lastPart + 1)
  $('partMenu').onclick = () => {
    $('partResult').close()
    openParts()
  }
  $('leavePart').onclick = () => {
    exitPart()
    $('sections').close()
    seek(audio.currentTime)
  }
}
