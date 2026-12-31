// Singing earns credit for time on pitch. Rests do not affect the score.
window.bandVoice = (() => {
  const panel = document.createElement('div')
  panel.id = 'vocalView'
  panel.hidden = true
  panel.innerHTML = `
    <div class="voiceHead">
      <div><small>LEAD VOCAL</small><b id="singNow"></b></div>
      <label><input id="voiceOctave" type="checkbox" checked> Allow octaves</label>
    </div>
    <canvas id="singRoll" aria-label="Vocal targets and live pitch in yellow"></canvas>
    <div class="voiceFoot">
      <span id="singHint"></span><button id="voiceInput">Connect mic</button>
    </div>`
  $('stage').append(panel)
  $('voiceInput').onclick = () => $('inputs').click()
  const octave = $('voiceOctave')
  octave.onkeydown = (e) => {
    if (e.code === 'Space') e.stopPropagation()
  }
  const chart = $('singRoll'),
    ctx = chart.getContext('2d')
  const tolerance = 0.7
  let trace, heard, phraseGood, phraseTime, lastPaint, prevTarget, feedback
  let center = 60

  function reset() {
    trace = []
    heard = prevTarget = null
    phraseGood = phraseTime = 0
    lastPaint = feedback = ''
  }
  reset()
  function switchTo(part) {
    panel.hidden = part !== 'vocals'
    reset()
  }
  const time = () => audio.currentTime - (audio.playbackRate * Number($('delay').value)) / 1000
  const endOf = (n) => n.t + (n.length || 0.25)
  function distance(p, n, fold = octave.checked) {
    const d = p - n
    return fold ? d - 12 * Math.round(d / 12) : d
  }

  // Watch advances at the onset. In scored modes a seek past the onset
  // skips that target, so never prompt for a skipped hold.
  function targetAt(t) {
    let i = index
    if (mode === 'watch') {
      while (i > 0 && endOf(notes[i - 1]) > t) i--
    }
    while (notes[i] && endOf(notes[i]) <= t) i++
    return notes[i]
  }

  function closeSample() {
    const last = trace.at(-1)
    if (last) last.until = Math.max(last.t, Math.min(last.until, time()))
  }
  audio.addEventListener('pause', closeSample)
  audio.addEventListener('waiting', closeSample)
  audio.addEventListener('emptied', closeSample)

  function listen(samples, rate) {
    const p = pitch(samples, rate, 0.0035, 65)
    heard = Number.isFinite(p) && p >= 30 && p < 95 ? p : null
    const cents = heard === null ? 0 : Math.round((heard - Math.round(heard)) * 100)
    $('tuner').textContent =
      heard === null
        ? 'Sing a note'
        : nameOf(Math.round(heard)) + ' · ' + (cents > 0 ? '+' : '') + cents + ' cents'
    $('needle').style.left = 50 + cents + '%'
    $('tuner').style.color = heard === null ? 'white' : Math.abs(cents) < 15 ? '#66f5cf' : '#ffda94'
    if (!stream || !running || audio.paused || audio.seeking) return

    const t = time()
    // Reconcile a delay or speed change without crediting the same time twice.
    while (trace.length && trace.at(-1).t >= t) trace.pop()
    closeSample()
    const target = targetAt(t)
    const ref = target && t >= target.t ? target.n : null
    // A stale mic sample must not fill an unobserved gap between animation frames.
    trace.push({ t, p: heard, ref, fold: octave.checked, until: t + 0.06 * audio.playbackRate })

    // Retain the full pending hold even if it is longer than the visible roll.
    const keep = Math.min(t - 3, notes[index]?.t ?? t)
    if (trace[0].until < keep) trace = trace.slice(trace.findIndex((f) => f.until >= keep))
  }

  function credit(n, end) {
    let good = 0
    for (const { t, until, p, fold } of trace) {
      if (t >= end) break
      if (p === null || Math.abs(distance(p, n.n, fold)) > tolerance) continue
      good += Math.max(0, Math.min(end, until) - Math.max(t, n.t))
    }
    return good
  }

  function advance(t, final = false) {
    if (mode === 'watch' || (!final && (!running || audio.paused || audio.seeking))) return
    if (!stream) {
      run(false)
      say('Microphone disconnected')
      return
    }
    feedback = ''
    const cursor = final ? t : time()
    const limit = lesson?.next ?? drill?.next ?? notes.length
    while (index < limit) {
      const n = notes[index]
      const end = Math.min(endOf(n), lesson?.to ?? Infinity, final ? t : Infinity)
      if (cursor < end || end <= n.t) break
      const duration = end - n.t
      const good = Math.min(duration, credit(n, end))
      const quality = good / duration
      phraseTime += duration
      phraseGood += good
      if (quality >= 0.55) matched(n, 0, quality)
      else {
        wrong(n, 'Try ' + nameOf(n.n))
        if (mode === 'learn') {
          index++
          total++
          if (drill) drillError()
        }
      }
      const next = notes[index]
      const boundary =
        index >= limit ||
        !next ||
        (n.phraseId != null ? next.phraseId !== n.phraseId : next.t - end > 0.65)
      if (!boundary) continue
      const percent = Math.round((100 * phraseGood) / phraseTime)
      phraseTime = phraseGood = 0
      const summary = 'Phrase · ' + percent + '% in tune'
      say(summary, percent >= 70 ? '#66f5cf' : '#ffcc92', 1450)
      // Sections, drills and loops already control their own transport.
      if (mode === 'learn' && !lesson && !drill && !loop && !final && next && next.t > t) {
        feedback = summary + ' · Play to continue'
        run(false)
        break
      }
    }
  }

  function hint(target, t) {
    if (mode === 'watch') return 'Follow the guide · Unscored'
    if (!stream) return 'Watch or connect a mic to sing'
    if (!running) return feedback || 'Press play to sing'
    if (!target) return 'End of part'
    if (t < target.t) return 'Breathe · Next note coming'
    if (heard === null) return 'Sing the highlighted note'
    const d = distance(heard, target.n)
    return Math.abs(d) <= tolerance ? 'In tune' : d > 0 ? 'Sing lower' : 'Sing higher'
  }

  function draw(t, notes, index, now, running) {
    const w = chart.clientWidth,
      h = chart.clientHeight
    if (!w || !h) return
    if (!stream) heard = null
    const signature = [
      w,
      h,
      Math.floor(t * 50),
      index,
      heard,
      running,
      !!stream,
      mode,
      octave.checked,
    ].join()
    if (signature === lastPaint) return
    lastPaint = signature
    if (prevTarget !== notes[index]) {
      const next = notes.slice(index, index + 6)
      if (next.length) center = Math.round(next.reduce((sum, n) => sum + n.n, 0) / next.length)
      prevTarget = notes[index]
    }
    const current = targetAt(t)
    const unit = Math.max(1, Math.min(2, window.devicePixelRatio || 1))
    if (chart.width !== Math.round(w * unit) || chart.height !== Math.round(h * unit)) {
      chart.width = Math.round(w * unit)
      chart.height = Math.round(h * unit)
    }
    ctx.setTransform(unit, 0, 0, unit, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const span = w < 500 ? 4 : 6
    const x = (sec) => 0.29 * w + ((sec - t) * w) / span
    const rows = Math.max(16, Math.min(32, h / 13))
    const y = (p) => h * (0.5 + (center - p) / rows)
    if (current && Math.abs(current.n - center) > rows / 2 - 1) center = current.n
    ctx.font = '700 11px Space, sans-serif'
    ctx.textBaseline = 'middle'
    for (let p = Math.max(0, center - 17); p <= center + 17; p++) {
      if (p % 2 !== 0) continue
      ctx.fillStyle = '#ffffff12'
      ctx.fillRect(36, y(p), w - 36, 1)
      ctx.fillStyle = '#aaa5c5'
      ctx.fillText(nameOf(p), 7, y(p))
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(36, 0, w - 36, h)
    ctx.clip()
    for (let j = Math.max(0, index - 22); j < notes.length; j++) {
      const v = notes[j]
      if (x(v.t) > w) break
      const lit = v === current && v.t <= t
      ctx.fillStyle = lit ? '#66f5cf' : v.t < t ? '#695997' : '#c198fe'
      const width = Math.max(5, x(endOf(v)) - x(v.t) - 2)
      ctx.beginPath()
      ctx.roundRect(x(v.t), y(v.n) - 7, width, 14, 5)
      ctx.fill()
      if (width > 27) {
        ctx.fillStyle = '#22163b'
        ctx.fillText(nameOf(v.n), x(v.t) + 4, y(v.n))
      }
    }
    ctx.fillStyle = '#87fff4'
    ctx.fillRect(x(t), 0, 1.5, h)
    ctx.strokeStyle = '#ffe388'
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'
    ctx.beginPath()
    let nextTime = Infinity
    for (let i = trace.length - 1; i >= 0; i--) {
      const f = trace[i]
      if (x(f.t) < 30) break
      if (f.p === null) {
        nextTime = Infinity
        continue
      }
      // Fold against the actual note, not the vertical midpoint of the roll.
      const ref = f.ref ?? center
      const point = ref + distance(f.p, ref, f.fold)
      ctx[f.until >= nextTime ? 'lineTo' : 'moveTo'](x(f.t), y(point))
      nextTime = f.t
    }
    ctx.stroke()
    ctx.restore()
    $('singNow').textContent =
      (current ? 'Target ' + nameOf(current.n) : 'End of part') +
      (heard === null ? '' : '  ·  Heard ' + nameOf(Math.round(heard)))
    $('voiceInput').textContent = stream ? 'Mic connected' : 'Connect mic'
    $('singHint').textContent = hint(current, t)
  }
  return { advance, listen, draw, switchTo, reset }
})()
