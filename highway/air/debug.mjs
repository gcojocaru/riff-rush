// Record only the frames the tracker actually analyzed. The camera stream is
// never handed to MediaRecorder. The painted canvas has no audio track.
const duration = 15000
const inks = ['#71edff', '#ffdc87']
const round = (n) => Math.round(n * 10000) / 10000

function paint(ctx, sample, frame, labels, colors, messages, hits) {
  const { width: w, height } = ctx.canvas
  const h = height - 100
  const { line, ready, points, ms, hands } = frame
  ctx.fillStyle = '#101427'
  ctx.fillRect(0, 0, w, height)
  ctx.save()
  ctx.translate(0, 100)
  if (hands) {
    const scale = Math.max(w / sample.width, h / sample.height)
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.scale(-scale, scale)
    ctx.drawImage(sample, -sample.width / 2, -sample.height / 2)
    ctx.restore()
  } else ctx.drawImage(sample, 0, 0, w, h)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 2
  ctx.setLineDash([8, 7])
  ctx.beginPath()
  ctx.moveTo(0, h * ready)
  ctx.lineTo(w, h * ready)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.textAlign = 'center'
  ctx.font = 'bold 19px sans-serif'
  const lane = w / labels.length
  labels.forEach((label, i) => {
    ctx.fillStyle = '#0c1222c9'
    ctx.fillRect(i * lane, h * line, lane - 2, 36)
    ctx.fillStyle = colors[i]
    ctx.fillRect(i * lane, h * line, lane - 2, 4)
    ctx.fillText(label, (i + 0.5) * lane, h * line + 26)
  })
  for (const p of points) {
    const x = p.x * w,
      y = p.y * h
    ctx.beginPath()
    ctx.arc(x, y, 15, 0, Math.PI * 2)
    ctx.lineWidth = 7
    ctx.strokeStyle = '#101427'
    ctx.stroke()
    ctx.lineWidth = 4
    ctx.strokeStyle = ctx.fillStyle = inks[p.slot]
    ctx.stroke()
    if (p.armed) ctx.fillRect(x - 4, y - 4, 8, 8)
    if (p.event)
      messages[p.slot] = { ms, text: p.pad + ' · ' + p.event + (p.outcome ? ' · ' + p.outcome : '') }
  }
  ctx.restore()
  ctx.fillStyle = '#101427'
  ctx.fillRect(0, 0, w, 100)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 20px monospace'
  ctx.fillText(
    (ms / 1000).toFixed(2) + ' s    ' + points.length + ' tracked    ' + hits + ' hits    ' + frame.mode,
    22,
    35,
  )
  for (let slot = 0; slot < 2; slot++) {
    const p = points.find((p) => p.slot === slot),
      last = messages[slot]
    const label = last && ms - last.ms < 500 ? last.text : !p ? 'untracked' : p.armed ? 'ready' : 'lift'
    ctx.fillStyle = inks[slot]
    ctx.fillText(slot + 1 + '  ' + label, 22 + (slot * w) / 2, 75, w / 2 - 40)
  }
}

export function createDebug({ button, view, sample, settings, lock }) {
  const trigger = document.createElement('button')
  trigger.id = 'air-debug'
  trigger.textContent = 'Debug'
  button.before(trigger)
  const dialog = document.createElement('dialog')
  dialog.id = 'air-debug-dialog'
  dialog.setAttribute('aria-labelledby', 'air-debug-title')
  dialog.innerHTML = `
    <div class="air-cover"><form method="dialog"><button aria-label="Close debug window">${icon('x')}</button></form>
    <small>AIR DRUMS</small><h2 id="air-debug-title">Hit diagnostics</h2></div>
    <div class="air-info">
    <div id="air-consent">
      <p>Play a few slow hits, then alternate sticks at your usual speed. Lift above the dashed line and strike through the colored pads.</p>
      <p id="air-privacy"></p>
      <button id="air-record" class="primary"></button>
    </div>
    <div id="air-results" hidden>
      <video controls playsinline muted></video>
      <p id="air-summary"></p>
      <p id="air-report"></p>
      <div class="air-downloads"><a id="air-clip">Save video</a><a id="air-log">Save log</a><button id="air-discard">Discard</button></div>
    </div>
    </div>`
  document.body.append(dialog)
  const review = $('air-results'),
    preview = review.querySelector('video'),
    clip = $('air-clip'),
    log = $('air-log')
  const supported = !!(window.MediaRecorder && sample.captureStream)
  $('air-privacy').textContent = supported
    ? 'The silent clip shows your camera view, including your face and room. The log contains tracking and timing data. Both stay in this tab until you save or discard them. Nothing is uploaded.'
    : 'Video recording is unavailable in this browser. Save a local tracking and timing log instead. Nothing is uploaded.'
  $('air-record').textContent = supported ? 'Record 15 seconds' : 'Log 15 seconds'
  let take = null
  function show() {
    if (
      dialog.open ||
      document.hidden ||
      document.querySelector('dialog[open]') ||
      instrument !== 'drums'
    )
      return
    run(false)
    dialog.showModal()
  }
  trigger.onclick = () => (take ? stop() : show())
  dialog.onclose = () => preview.pause()
  $('air-discard').onclick = () => {
    preview.removeAttribute('src')
    preview.load()
    for (const link of [clip, log]) {
      if (link.href) URL.revokeObjectURL(link.href)
      link.removeAttribute('href')
    }
    review.hidden = true
    $('air-consent').hidden = false
    trigger.textContent = 'Debug'
    delete trigger.dataset.review
    dialog.close()
  }

  function finish(t) {
    t.stream?.getTracks().forEach((track) => track.stop())
    const type = t.chunks[0]?.type || t.recorder?.mimeType || 'video/webm'
    const blob = new Blob(t.data.frames.length ? t.chunks : [], { type })
    clip.hidden = preview.hidden = !blob.size
    if (blob.size) {
      preview.src = clip.href = URL.createObjectURL(blob)
      clip.download = 'air-drums.' + (type.includes('mp4') ? 'mp4' : 'webm')
    }
    const { frames, elapsedMs } = t.data
    const fps = (frames.length * 1000) / Math.max(1, elapsedMs)
    const missing = frames.filter((f) => !f.points.length).length
    const both = frames.filter((f) => f.points.length === 2).length
    const single = frames.length - both - missing
    const rejected = frames
      .flatMap((f) => f.points)
      .filter((p) => p.crossingMs != null && p.event !== 'hit')
    const counts = {}
    for (const p of rejected) counts[p.event] = (counts[p.event] || 0) + 1
    t.data.summary = {
      hits: t.hits,
      rejected: counts,
      emptyFrames: missing,
      singleFrames: single,
      bothFrames: both,
      trackingFps: round(fps),
    }
    log.href = URL.createObjectURL(new Blob([JSON.stringify(t.data)], { type: 'application/json' }))
    log.download = 'air-drums.json'
    $('air-summary').textContent =
      t.hits +
      (t.hits === 1 ? ' camera hit' : ' camera hits') +
      ' · ' +
      rejected.length +
      ' rejected · ' +
      Math.round(fps) +
      ' fps'
    const reasons = {
      'lift higher': 'Lift above the dashed line before each hit',
      'too slow': 'Swing faster through the pads',
      'too soon': 'Leave a little more time between hits',
    }
    $('air-report').textContent = [
      !blob.size ? 'Video unavailable. The log is ready.' : '',
      ...Object.entries(counts).map(([key, value]) => reasons[key] + ' (' + value + ').'),
      frames.length
        ? 'Both ' +
          (t.data.hands ? 'hands' : 'tips') +
          ' tracked in ' +
          Math.round((100 * both) / frames.length) +
          '% of frames.'
        : '',
      single ? 'One tracked in ' + single + ' frames.' : '',
      missing ? 'None tracked in ' + missing + ' frames.' : '',
      'Save before leaving this page.',
    ]
      .filter(Boolean)
      .join(' ')
    $('air-consent').hidden = true
    review.hidden = false
    trigger.textContent = 'Review'
    trigger.dataset.review = ''
    trigger.disabled = false
    take = null
    show()
  }
  function stop() {
    const t = take
    if (!t || t.done) return
    t.done = true
    clearInterval(t.timer)
    t.data.elapsedMs = Math.round(performance.now() - t.start)
    lock(false)
    trigger.disabled = true
    trigger.textContent = 'Saving…'
    delete trigger.dataset.recording
    if (t.recorder) {
      if (t.recorder.state !== 'inactive') t.recorder.stop()
    } else finish(t)
  }
  $('air-record').onclick = () => {
    if (take || !window.airDrums.live()) return
    dialog.close()
    const config = settings()
    const t = {
      start: performance.now(),
      chunks: [],
      messages: [],
      hits: 0,
      data: { version: 1, ...config, frames: [] },
    }
    take = t
    if (supported && view.clientWidth && view.clientHeight) {
      const canvas = document.createElement('canvas')
      canvas.width = 896
      canvas.height = 100 + 2 * Math.round((448 * view.clientHeight) / view.clientWidth)
      try {
        t.ctx = canvas.getContext('2d', { alpha: false })
        t.stream = canvas.captureStream(30)
        const mimeType = ['video/webm;codecs=vp8', 'video/mp4'].find((type) =>
          MediaRecorder.isTypeSupported(type),
        )
        const recorder = new MediaRecorder(t.stream, mimeType ? { mimeType } : {})
        recorder.ondataavailable = (e) => {
          if (e.data.size) t.chunks.push(e.data)
        }
        recorder.onstop = () => {
          if (!t.done) stop()
          finish(t)
        }
        recorder.start()
        t.recorder = recorder
      } catch {
        t.stream?.getTracks().forEach((track) => track.stop())
        t.ctx = null
      }
    }
    lock(true)
    trigger.dataset.recording = ''
    const tick = () => {
      const remaining = Math.ceil((duration - (performance.now() - t.start)) / 1000)
      if (remaining <= 0 || document.querySelector('dialog[open]')) return stop()
      trigger.textContent = (t.recorder ? '■ Stop ' : '■ Log ') + remaining + 's'
    }
    t.timer = setInterval(tick, 100)
    tick()
  }
  function frame(stamp, points) {
    const t = take
    if (!t || t.done || stamp < t.start) return
    const { line, ready, labels, colors, hands } = t.data
    const f = {
      ms: Math.round(stamp - t.start),
      processingMs: Math.max(0, Math.round(performance.now() - stamp)),
      sample: [sample.width, sample.height],
      line,
      ready,
      hands,
      mode: running ? mode : 'free play',
      songMs: Math.round(audio.currentTime * 1000),
      points: points.map((p) => {
        if (p.hit) t.hits++
        return {
          slot: p.slot,
          assisted: !!p.assisted,
          x: round(p.x),
          y: round(p.y),
          contactY: round(p.contact),
          span: p.span && round(p.span),
          armed: p.armed,
          velocity: round(p.velocity),
          event: p.event,
          outcome: p.outcome,
          pad: labels[Math.floor((p.xAtLine ?? p.x) * labels.length)],
          crossingMs: p.crossing != null ? Math.round(p.crossing - t.start) : undefined,
        }
      }),
    }
    t.data.frames.push(f)
    if (t.ctx) paint(t.ctx, sample, f, labels, colors, t.messages, t.hits)
  }
  return { stop, frame, trigger, dialog }
}
