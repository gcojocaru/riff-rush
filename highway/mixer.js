// Only the mixer downloads stems. A single PCM track keeps pitch-preserving
// slowdown, looping and Learn's stop/start behavior on the same media clock.
;(() => {
  const rate = 24000
  const dialog = $('mixer')
  const colors = ['#66f5cf', '#97b7ff', '#ffcd81', '#d6a2ff', '#ff9bb6', '#c2dcef']
  let preview,
    resume,
    loading,
    job = 0,
    saved,
    solo = -1
  const channels = ['Guitar', 'Bass', 'Drums', 'Vocals', 'Piano', 'Other'].map((part, i) => {
    const row = document.createElement('div')
    row.className = 'fader'
    row.style.setProperty('--stem', colors[i])
    row.innerHTML =
      '<label for="stem' +
      i +
      '">' +
      part +
      '</label><input id="stem' +
      i +
      '" type="range" min="0" max="100" value="100"><output></output><button aria-label="Solo ' +
      part +
      '" aria-pressed="false">Solo</button>'
    $('faders').append(row)
    const range = row.querySelector('input'),
      button = row.querySelector('button')
    button.onclick = () => {
      solo = solo === i ? -1 : i
      refresh()
    }
    range.oninput = refresh
    return { part, range, button, level: row.querySelector('output') }
  })
  function refresh() {
    channels.forEach(({ range, button, level }, i) => {
      button.setAttribute('aria-pressed', solo === i)
      level.textContent = range.value + '%'
      range.setAttribute('aria-valuetext', level.textContent)
      if (preview) preview.gains[i].gain.setTargetAtTime(gain(i), preview.ctx.currentTime, 0.012)
    })
  }
  const gain = (i) => (solo < 0 || solo === i ? Number(channels[i].range.value) / 100 : 0)
  function restore(settings) {
    solo = settings?.solo ?? -1
    channels.forEach(({ range }, i) => (range.value = settings?.levels[i] ?? 100))
    refresh()
  }
  $('resetMix').onclick = () => restore()
  function busy(value, status) {
    $('mixStatus').textContent = status
    for (const el of dialog.querySelectorAll('input, button:not(form button)')) el.disabled = value
  }
  function load() {
    if (!loading) {
      const decoder = new OfflineAudioContext(1, 1, rate)
      const request = Promise.all(
        channels.map(async ({ part }) => {
          const response = await fetch('highway/mix/' + part.toLowerCase() + '.mp3')
          if (!response.ok) throw Error()
          return decoder.decodeAudioData(await response.arrayBuffer())
        }),
      )
      loading = request
      request.catch(() => {
        if (loading === request) loading = null
      })
    }
    return loading
  }
  function stop() {
    preview?.ctx.close()
    preview = null
    $('previewMix').innerHTML = icon('play') + ' Preview'
  }
  function previewLoop(buffers, ctx) {
    const end = Math.min(buffers[0].duration, audio.currentTime + 12),
      start = Math.max(0, end - 12)
    const when = ctx.currentTime + 0.05
    buffers.forEach((buffer, i) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = start
      source.loopEnd = end
      const channel = ctx.createGain()
      channel.gain.value = gain(i)
      source.connect(channel).connect(preview.master)
      preview.gains.push(channel)
      source.start(when, start)
    })
    $('previewMix').innerHTML = icon('pause') + ' Stop'
    busy(
      false,
      'Looping ' +
        clock(start) +
        ' – ' +
        clock(end) +
        (audio.muted || !audio.volume
          ? ' · Master volume muted'
          : ' · Adjust the sliders as you listen.'),
    )
  }
  // Yield between chunks so the dialog stays responsive on slower phones.
  async function combine(buffers, id) {
    const parts = buffers.map((b) => b.getChannelData(0)),
      frames = Math.min(...parts.map((p) => p.length))
    const wav = new ArrayBuffer(frames * 2 + 44),
      header = new DataView(wav)
    const label = (offset, s) => [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)))
    label(0, 'RIFF')
    label(8, 'WAVEfmt ')
    label(36, 'data')
    for (const [offset, value] of [
      [4, wav.byteLength - 8],
      [16, 16],
      [24, rate],
      [28, rate * 2],
      [40, frames * 2],
    ])
      header.setUint32(offset, value, true)
    for (const [offset, value] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      header.setUint16(offset, value, true)
    const levels = channels.map((_, i) => gain(i))
    for (let start = 0; start < frames; start += 480000) {
      if (id !== job) return
      const end = Math.min(frames, start + 480000)
      for (let j = start; j < end; j++) {
        let value = 0
        for (let i = 0; i < parts.length; i++) value += levels[i] * parts[i][j]
        header.setInt16(44 + j * 2, 32767 * Math.max(-1, Math.min(1, value)), true)
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return new Blob([wav], { type: 'audio/wav' })
  }
  async function mix(apply) {
    const id = ++job
    if (preview) {
      stop()
      if (!apply) {
        busy(false, 'Preview stopped.')
        return
      }
    }
    busy(true, loading ? 'Preparing mix…' : 'Loading six parts · 18 MB…')
    try {
      if (!apply) {
        const ctx = new AudioContext()
        const master = ctx.createGain()
        master.gain.value = audio.muted ? 0 : audio.volume
        master.connect(ctx.destination)
        preview = { ctx, master, gains: [] }
        await ctx.resume()
      }
      const buffers = await load()
      if (id !== job || !dialog.open) return
      if (!apply) return previewLoop(buffers, preview.ctx)
      if (!channels.some((_, i) => gain(i) > 0)) {
        busy(false, 'Turn up at least one part.')
        return
      }
      busy(true, 'Preparing practice audio…')
      const blob = await combine(buffers, id)
      if (id !== job || !dialog.open) return
      saved = { solo, levels: channels.map((c) => c.range.value) }
      const old = tracks.get('custom')
      tracks.set('custom', URL.createObjectURL(blob))
      if (!old) $('track').add(new Option('My mix', 'custom'))
      $('track').value = 'custom'
      dialog.close('apply')
      await changeAudio()
      if (old) URL.revokeObjectURL(old)
      if (resume && ready) run(true)
    } catch {
      if (id !== job) return
      stop()
      busy(false, 'Could not prepare the parts. Check your connection and try again.')
    }
  }
  $('applyMix').onclick = () => mix(true)
  $('previewMix').onclick = () => mix(false)
  $('track').onchange = () => {
    if ($('track').value !== 'mixer') return changeAudio()
    $('track').value = selectedTrack
    resume = running
    run(false)
    restore(saved)
    busy(false, 'Mono practice mix · Piano is very quiet. Some instrument bleed may remain.')
    dialog.returnValue = ''
    dialog.showModal()
  }
  dialog.onclose = () => {
    job++
    // Release the six decoded tracks after applying or dismissing the mix.
    loading = null
    stop()
    if (dialog.returnValue !== 'apply' && resume && !document.hidden) run(true)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dialog.open) {
      resume = false
      dialog.close()
    }
  })
})()
