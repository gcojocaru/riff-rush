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
function readParts() {
  if (chartRef === notes) return
  chartRef = notes
  const builtIn = scoreKey === 'rushPerformance'
  const boundaries = builtIn ? songParts : []
  if (!builtIn) {
    // Divide local imports at pauses where possible, otherwise at 24 seconds.
    for (let i = 0; i < notes.length; i++) {
      const time = notes[i].t,
        elapsed = time - boundaries.at(-1)?.[0]
      if (!i || elapsed >= 24 || (elapsed >= 14 && time - notes[i - 1].t >= 1.4))
        boundaries.push([time, 'Part ' + (boundaries.length + 1)])
    }
  }
  parts = []
  let next = 0
  for (const [i, [, name]] of boundaries.entries()) {
    const first = next
    while (next < notes.length && notes[next].t < (boundaries[i + 1]?.[0] ?? Infinity)) next++
    if (first === next) continue
    const begin = notes[first].t,
      end = notes[next - 1].t
    const from = begin - Math.min(0.65, (begin - (notes[first - 1]?.t ?? 0)) * 0.5)
    const to = Math.min(
      audio.duration,
      end + Math.min(0.55, ((notes[next]?.t ?? audio.duration) - end) * 0.55),
    )
    parts.push({ first, next, name, from, to })
  }
  // Identify local arrangements without storing a score, filename or audio.
  let fingerprint = 0
  for (const n of notes)
    for (const m of n.chord || [n]) {
      fingerprint = (Math.imul(31, fingerprint) + Math.round(m.t * 1000) * 128 + m.n * 6 + m.lane) >>> 0
    }
  progressKey = 'rush:sections:1:' + fingerprint + ':' + notes.length
  records = []
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey))
    if (Array.isArray(saved)) records = saved
  } catch {
    persisted = false
  }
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
  }
  try {
    localStorage.setItem(progressKey, JSON.stringify(records))
    persisted = true
  } catch {
    persisted = false
  }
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
    (persisted ? '' : ' Progress is only available until reload.')
  $('partNext').hidden = id === parts.length - 1
  $('partResult').showModal()
}
function openParts() {
  run(false)
  readParts()
  $('partSpeed').value = mode === 'learn' ? $('tempo').value : '.5'
  const done = records.filter((r) => r?.best >= 90).length
  summaryCells($('sectionTotals'), [
    [done + ' / ' + parts.length, 'Mastered'],
    [records.reduce((a, r) => a + (r?.attempts || 0), 0), 'Passes'],
    [records.reduce((a, r) => Math.max(a, r?.streak || 0), 0), 'Best streak'],
  ])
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
      clock(notes[part.first].t) + ' – ' + clock(part.to) + ' · ' + (part.next - part.first) + ' targets'
    title.append(sub)
    grade.textContent = record ? record.best + '%' : '—'
    if (record) {
      const detail = document.createElement('small')
      detail.textContent = record.attempts + '× · ' + record.streak + ' streak'
      grade.append(detail)
    }
    row.onclick = () => startPart(id)
    $('sectionList').append(row)
  })
  $('leavePart').hidden = !lesson
  $('historyHint').textContent =
    'Master a section with 90% correct on the first try. Repeat raises speed after two clean passes. ' +
    (persisted
      ? 'Bests from guitar and key practice are saved in this browser.'
      : 'Storage unavailable. Progress lasts until reload.')
  $('sections').showModal()
  $('sectionList').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}
function setupSections() {
  $('partSpeed').innerHTML = $('tempo').innerHTML
  $('sectionsBtn').onclick = openParts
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
