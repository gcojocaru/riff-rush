export const setup = `
 <div class="air-cover">
   <form method="dialog"><button aria-label="Close air drums">${icon('x')}</button></form>
   <small>RIFF RUSH &nbsp; / &nbsp; CAMERA KIT</small>
   <h2 id="air-title">Air drums<span>.</span></h2>
   <div class="air-instructions desktop-kit">
     <b>Play in the air</b>
     <p>Raise your sticks above the dashed line, then swing down through the colored pads. Leave room for each stroke.</p>
   </div>
 </div>
 <div class="air-info">
 <h3 class="desktop-kit">Choose your tracker</h3>
 <p class="air-small-help">Lift above the dashed line and strike through the colored pads. Leave room to swing.</p>
 <label><input type="radio" name="tracker" value="blue" checked><i class="air-sticks"></i><span><b>Matching tips</b>Blue or cyan caps. Use Pick color for a different pair.</span></label>
 <label><input type="radio" name="tracker" value="hands"><i class="air-hand">${icon('audio-lines')}</i><span><b>Hands</b>Play barehanded or hold sticks. Tracking follows your knuckles.</span></label>
 <label><input type="radio" name="tracker" value="tips"><i class="air-sticks duo"></i><span><b>Two colors</b>Mark one tip green and the other pink.</span></label>
 <p id="air-message" role="status">Camera only. Tracking runs on your device. Recording stays off unless you start it in Debug.</p>
 <button id="air-start" class="primary">Start camera</button>
 </div>`

export const controls = `
 <div class="air-tools">
 <div class="air-monitor desktop-kit">
   <div><strong>Tracking</strong><span id="air-fps">– fps</span></div>
   <div id="air-slots"><span>Searching</span><span>Searching</span></div>
   <div class="air-signal" title="Percentage of analyzed frames with both markers in view over the last two seconds"><span id="air-coverage">Both tips</span><meter id="air-meter" min="0" max="100" low="50" high="80" optimum="100" value="0" aria-label="Both markers visible"></meter><output id="air-quality">–</output></div>
   <button id="air-fit">${icon('target')} Soundcheck</button>
 </div>
 <div id="air-color-tools"><button id="air-pick"><span></span>Pick color</button><button id="air-reset" hidden title="Reset to blue tips" aria-label="Reset to blue tips">↺</button></div>
 <label>Height <output class="desktop-kit" id="air-percent"></output><input id="air-line" type="range" min="35" max="78" value="64" aria-label="Strike line height"></label>
 <select id="air-lift" aria-label="Stroke size"><option value=".044">Small strokes</option><option value=".085" selected>Normal strokes</option><option value=".145">Big strokes</option></select>
 <select id="air-layout" aria-label="Drum layout"><option value="3">3 pads</option><option value="5">5 pads</option><option value="6">6 pads</option><option value="9">9 pads</option></select>
 </div>
 <div class="air-strip desktop-kit">
 <label>${icon('audio-waveform')} <select id="air-preset" aria-label="Kit sound"><option value="studio">Studio</option><option value="tight">Tight funk</option><option value="sub">Deep bass</option></select></label>
 <div id="air-timing" hidden><div><i></i></div><output>Play on the beat</output></div>
 <div class="air-metro">
 <button id="air-click" aria-label="Metronome" title="Free play metronome" aria-pressed="false">${icon('timer')} Click</button>
 <div id="air-beats" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
 <label><input id="air-tempo" type="number" min="40" max="220" aria-label="Beats per minute" value="100"> BPM</label><button id="air-tap" title="Tap along to set the tempo">Tap</button>
 </div>
 </div>`

export function createConsole(surface, button, view) {
  const focus = document.createElement('button')
  focus.className = 'desktop-kit'
  focus.id = 'air-focus'
  focus.innerHTML = icon('expand') + 'Focus'
  focus.setAttribute('aria-pressed', 'false')
  button.before(focus)
  focus.onclick = () => {
    const on = surface.classList.toggle('air-focused')
    focus.innerHTML = on ? icon('minimize') + 'Controls' : icon('expand') + 'Focus'
    focus.setAttribute('aria-pressed', String(on))
  }
  const preview = document.createElement('button')
  preview.className = 'desktop-kit'
  preview.id = 'air-backdrop'
  preview.textContent = 'Hide video'
  preview.title = 'Switch the background. Camera tracking stays on.'
  preview.setAttribute('aria-pressed', 'false')
  focus.before(preview)
  preview.onclick = () => {
    const on = view.classList.toggle('no-preview')
    preview.textContent = on ? 'Show video' : 'Hide video'
    preview.setAttribute('aria-pressed', String(on))
  }
  const slots = [...$('air-slots').children]
  const recent = [{}, {}]
  const coverage = []
  let lastUpdate = 0
  let start = 0,
    frames = 0
  function update(points, stamp, hands) {
    coverage.push({ stamp, both: points.length === 2 })
    if (stamp - lastUpdate > 225) {
      while (coverage.length && stamp - coverage[0].stamp > 2000) coverage.shift()
      const pct = Math.round((100 * coverage.filter((f) => f.both).length) / coverage.length)
      $('air-meter').value = pct
      $('air-quality').textContent = pct + '%'
      $('air-coverage').textContent = hands ? 'Both hands' : 'Both tips'
      lastUpdate = stamp
    }
    if (!start) start = stamp
    if (stamp - start >= 1000) {
      $('air-fps').textContent = Math.round((frames * 1000) / (stamp - start)) + ' fps'
      frames = 0
      start = stamp
    }
    frames++
    for (const [i, slot] of slots.entries()) {
      const point = points.find((p) => p.slot === i)
      if (point?.event && point.event !== 'started low') recent[i] = { text: point.event, time: stamp }
      const label =
        stamp - recent[i].time < 300
          ? recent[i].text
          : !point
            ? 'Searching'
            : point.armed
              ? 'Ready'
              : 'Lift'
      if (slot.textContent !== label) slot.textContent = label
      slot.classList.toggle('seen', !!point)
    }
  }
  function reset() {
    if (surface.classList.contains('air-focused')) focus.click()
    if (view.classList.contains('no-preview')) preview.click()
    coverage.length = 0
    lastUpdate = start = frames = 0
    $('air-meter').value = 0
    $('air-quality').textContent = '–'
    $('air-fps').textContent = '– fps'
    slots.forEach((el, i) => {
      el.textContent = 'Searching'
      el.classList.remove('seen')
      recent[i] = {}
    })
  }
  return { reset, update }
}

export function metronome(getKit, save) {
  const click = $('air-click'),
    bpm = $('air-tempo'),
    tap = $('air-tap')
  const timing = $('air-timing')
  const beats = [...$('air-beats').children]
  let taps = [],
    playing = false
  function flash(i) {
    beats.forEach((beat, n) => beat.classList.toggle('on', n === i))
  }
  function toggle(on) {
    const kit = getKit()
    playing = !!(on && kit && !running)
    if (playing) kit.clock.start(Number(bpm.value) || 100)
    else {
      kit?.clock.stop()
      flash(-1)
    }
    click.setAttribute('aria-pressed', String(playing))
    timing.hidden = !playing
    timing.querySelector('output').textContent = 'Play on the beat'
    timing.style.setProperty('--offset', '50%')
  }
  click.onclick = () => toggle(!playing)
  bpm.onchange = () => {
    bpm.value = Math.max(40, Math.min(220, Math.round(Number(bpm.value) || 100)))
    save()
    if (playing) toggle(true)
  }
  tap.onclick = () => {
    const t = performance.now()
    if (t - taps.at(-1) > 1600) taps = []
    taps = [...taps.slice(-4), t]
    if (taps.length > 1) {
      bpm.value = Math.round((60000 * (taps.length - 1)) / (t - taps[0]))
      bpm.onchange()
    }
  }
  function measure(stamp) {
    if (!playing) return
    const delta = getKit().clock.offset(stamp)
    const onBeat = Math.abs(delta) < 35
    timing.style.setProperty('--offset', Math.max(2, Math.min(98, 50 + delta / 4)) + '%')
    timing.style.color = onBeat ? 'var(--mint)' : '#ffca84'
    timing.querySelector('output').textContent = onBeat
      ? 'On beat'
      : Math.abs(delta) + ' ms ' + (delta < 0 ? 'early' : 'late')
    return delta
  }
  return {
    flash,
    measure,
    stop: () => {
      toggle(false)
      taps = []
    },
    sync: (busy) => {
      const blocked = busy || running || !!document.querySelector('dialog[open]')
      if (blocked && playing) toggle(false)
      if (click.disabled !== blocked) click.disabled = blocked
    },
  }
}

// Session statistics are aggregate counts only. No camera frames are kept.
export function sessionReport(names, colors, resetCount) {
  const button = document.createElement('button')
  button.id = 'air-report-open'
  button.className = 'desktop-kit'
  button.innerHTML = icon('audio-lines') + 'Session'
  $('air-debug').before(button)
  const dialog = document.createElement('dialog')
  dialog.id = 'air-session'
  dialog.setAttribute('aria-labelledby', 'air-session-title')
  dialog.innerHTML = `
    <form method="dialog"><button aria-label="Close session">${icon('x')}</button></form>
    <h2 id="air-session-title">Session</h2>
    <p id="air-totals"></p>
    <div id="air-by-pad"></div>
    <p id="air-timed"></p>
    <div class="air-actions"><button id="air-clear">Reset stats</button><button id="air-return" class="primary">Back to kit</button></div>`
  document.body.append(dialog)
  const counts = new Map()
  let total = 0,
    timed = 0,
    onTime = 0,
    error = 0
  function add(pitch, delta) {
    counts.set(pitch, (counts.get(pitch) || 0) + 1)
    total++
    if (Number.isFinite(delta)) {
      timed++
      error += Math.abs(delta)
      if (Math.abs(delta) < 35) onTime++
    }
  }
  function reset() {
    counts.clear()
    total = timed = onTime = error = 0
    resetCount()
    dialog.close()
  }
  button.onclick = () => {
    run(false)
    $('air-clear').disabled = !total
    $('air-totals').textContent = total
      ? total +
        (total === 1 ? ' hit' : ' hits') +
        ' across ' +
        counts.size +
        (counts.size === 1 ? ' pad' : ' pads')
      : 'Play a few hits to see your pad breakdown.'
    $('air-by-pad').replaceChildren(
      ...[...counts]
        .sort((a, b) => b[1] - a[1])
        .map(([pitch, n]) => {
          const row = document.createElement('div')
          row.innerHTML = '<b></b><div><i></i></div><output></output>'
          row.querySelector('b').textContent = names[pitch] || 'Other'
          row.style.setProperty('--glow', colors[pitch] || '#fff')
          row.querySelector('i').style.width = (100 * n) / total + '%'
          row.querySelector('output').textContent = n
          return row
        }),
    )
    $('air-timed').textContent = timed
      ? onTime +
        ' of ' +
        timed +
        (timed === 1 ? ' hit' : ' hits') +
        ' within 35 ms of the click. Average distance from the beat was ' +
        Math.round(error / timed) +
        ' ms.'
      : 'Turn on Click in free play to measure hits against each beat.'
    dialog.showModal()
  }
  $('air-clear').onclick = reset
  $('air-return').onclick = () => dialog.close()
  return { add, reset, button }
}
