// Each phrase includes up to six consecutive attacks. Never split a chord.
let drill = null,
  faults = 0
function paintCoach() {
  const button = $('coach')
  button.setAttribute('aria-pressed', !!drill)
  $('coachText').textContent = drill ? 'Stop drill' : 'Smart practice'
  $('drill').hidden = !drill
  if (!drill) return
  $('passOne').classList.toggle('lit', drill.clean >= 1)
  $('passTwo').classList.toggle('lit', drill.clean === 2)
  $('drillStatus').textContent = drill.error
    ? 'Retry this phrase'
    : drill.clean === 2
      ? 'Mastered'
      : drill.clean === 1
        ? 'One more clean pass'
        : 'Play twice without mistakes'
  $('drillTime').textContent = clock(drill.from) + ' – ' + clock(drill.to)
}
function stopDrill() {
  if (drill) {
    $('tempo').value = drill.speed
    speed()
    drill = null
  }
  faults = 0
  paintCoach()
  frameKey = ''
}
function practiceAt(position) {
  exitPart()
  if (!ready || !notes.length) return
  stopDrill()
  const i = Math.max(0, Math.min(notes.length - 1, position))
  const startT = notes[i].t
  let first = i
  while (first && notes[first - 1].t === startT) first--
  let next = first,
    attacks = 0
  while (next < notes.length) {
    const t = notes[next].t
    if (attacks === 6 || t > startT + 8) break
    attacks++
    while (next < notes.length && notes[next].t === t) next++
  }
  const before = first ? notes[first - 1].t : 0
  const from = Math.max(0, startT - Math.min(0.48, (startT - before) * 0.5))
  const last = notes[next - 1].t
  const to =
    instrument === 'vocals'
      ? Math.min(audio.duration, last + (notes[next - 1].length || 0.25))
      : Math.min(last + 0.6, (last + (notes[next]?.t ?? audio.duration)) * 0.5)
  if (mode !== 'learn') setMode('learn')
  updateLoop()
  drill = { first, next, from, to, clean: 0, error: false, speed: $('tempo').value }
  paintCoach()
  seek(from)
  run(true)
}
function drillError() {
  faults++
  if (drill) {
    drill.error = true
    drill.clean = 0
    paintCoach()
  }
}
function evaluatePass() {
  if (!drill || index < drill.next || audio.currentTime < drill.to) return false
  if (!drill.error) drill.clean++
  if (drill.clean === 2) {
    const next = drill.next
    stopDrill()
    say('Mastered · 2 clean passes', '#66f5cf', 1550)
    if (next >= notes.length) finish()
    return true
  }
  if (drill.error && $('tempo').selectedIndex > 0) {
    $('tempo').selectedIndex--
    speed()
  }
  drill.error = false
  seek(drill.from, false)
  paintCoach()
  say(drill.clean ? 'Clean pass · once more' : 'Try again at ' + audio.playbackRate + '×', '#bdeeff')
  return true
}
$('coach').onclick = () => (drill ? stopDrill() : practiceAt(index))
$('stopDrill').onclick = stopDrill
