// Guitar and bass input stays local. The tuner uses YIN, while strums need multiple
// peaks from a longer window. A single input cannot identify physical strings.
const guitarTools = (window.guitarTools = (() => {
  const defaultGate = Math.sqrt(0.000012)
  let gate = defaultGate,
    profileKey,
    spectrum,
    bins,
    calibration,
    attack,
    muted = false,
    selected = []
  const shapes = {
    C: 'x32010',
    D: 'xx0232',
    Dm: 'xx0231',
    E: '022100',
    Em: '022000',
    G: '320003',
    A: 'x02220',
    Am: 'x02210',
  }
  for (const name of Object.keys(shapes)) $('shape').add(new Option(name, name))
  function shape() {
    const frets = instrument === 'guitar' && shapes[$('shape').value]
    selected = []
    $('tuningMeter').hidden = !!frets
    $('checkResult').hidden = !frets
    $('stringsCheck').replaceChildren()
    $('harmony').textContent = 'Strum once and let the notes ring.'
    if (!frets) return
    ;[...frets].forEach((f, i) => {
      const chip = document.createElement('span')
      // The standalone chord checker always demonstrates standard tuning,
      // even when the selected lesson has alternate open-string pitches.
      const note = f === 'x' ? null : guitarPitches[i] + Number(f)
      chip.innerHTML = (note === null ? 'Mute' : nameOf(note)) + '<b>' + f.toUpperCase() + '</b>'
      if (note === null) chip.className = 'muted'
      else selected.push({ n: note, chip })
      $('stringsCheck').append(chip)
    })
  }
  $('shape').onchange = shape
  function summary() {
    $('calStatus').textContent =
      'Gate ' +
      Math.round(20 * Math.log10(gate)) +
      ' dB · ' +
      $('delay').value +
      ' ms delay. Mute the strings, then pick with the clicks.'
  }
  function save() {
    if (!profileKey) return
    try {
      localStorage.setItem(profileKey, JSON.stringify({ gate, delay: Number($('delay').value) }))
    } catch {}
    summary()
  }
  $('delay').addEventListener('input', save)
  function attach(track) {
    const bass = instrument === 'bass'
    $('shape').parentElement.style.display = bass ? 'none' : ''
    $('signal').setAttribute('aria-label', bass ? 'Bass signal' : 'Guitar signal')
    if (!bass) {
      spectrum = ac.createAnalyser()
      spectrum.fftSize = ac.sampleRate > 64000 ? 16384 : 8192
      spectrum.smoothingTimeConstant = 0
      bins = new Float32Array(spectrum.frequencyBinCount)
      analyser.connect(spectrum)
    }
    // Keep existing device profiles intact when switching to a lower register.
    profileKey = (bass ? 'rush:input:bass:' : 'rush:input:') + (track.getSettings().deviceId || 'default')
    try {
      const config = JSON.parse(localStorage.getItem(profileKey))
      if (config?.gate > 0 && config.gate < 1 && Number.isFinite(config.delay)) {
        gate = config.gate
        $('delay').value = config.delay
        $('delay').oninput()
      }
    } catch {}
    $('help').textContent = bass
      ? 'Wear headphones. Play one bass note at a time and mute between repeated notes. Audio stays on this device.'
      : 'Wear headphones. Pick a clean note for the tuner or choose a chord below. Audio stays on this device.'
    $('soundcheck').hidden = false
    summary()
  }
  function detach() {
    cancel()
    $('shape').value = ''
    shape()
    if (profileKey) {
      $('delay').value = 75
      $('delay').oninput()
    }
    profileKey = spectrum = bins = null
    gate = defaultGate
    $('soundcheck').hidden = true
    $('help').textContent = instrument === 'bass'
      ? 'Choose your bass input and wear headphones. Connect to tune or calibrate. Audio stays on this device.'
      : 'Choose your guitar input and wear headphones. Connect to tune, calibrate, or check a chord. Audio stays on this device.'
    resetAttack()
  }
  function resetAttack() {
    attack = null
    muted = false
  }
  function cancel() {
    if (calibration) {
      for (const pulse of calibration.pulses) pulse.disconnect()
      calibration = null
      $('shape').disabled = false
      $('calibrate').textContent = 'Calibrate'
      $('calibrate').classList.remove('active')
      summary()
    }
  }
  $('setup').addEventListener('close', () => {
    cancel()
    resetAttack()
    prior = latched = null
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel()
  })
  $('calibrate').onclick = () => {
    if (calibration) return cancel()
    if (!ac) return
    ac.resume()
    $('shape').value = ''
    shape()
    $('shape').disabled = true
    $('calibrate').textContent = 'Cancel'
    $('calStatus').textContent = 'Keep the strings quiet for two seconds…'
    calibration = { start: performance.now(), pulses: [], quiet: [], hits: [], armed: true }
    // Two count-in clicks, then six measured picks at the same interval.
    for (let i = 0; i < 8; i++) {
      const tick = ac.createOscillator(),
        amp = ac.createGain(),
        t = ac.currentTime + 2 + i * 0.85
      tick.frequency.value = i < 2 ? 650 : 950
      amp.gain.setValueAtTime(0.12, t)
      amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.037)
      tick.connect(amp).connect(ac.destination)
      tick.start(t)
      tick.stop(t + 0.04)
      calibration.pulses.push(tick)
    }
  }
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
  function calibrate(level, time) {
    const c = calibration,
      elapsed = time - c.start
    if (elapsed < 1800) {
      c.quiet.push(level)
      return
    }
    if (!c.quiet.length) {
      cancel()
      return
    }
    const floor = Math.max(0.00035, median(c.quiet) * 3.5)
    const beat = Math.floor((elapsed - 2000) / 850),
      offset = elapsed - 2000 - 850 * beat
    $('calibrate').classList.toggle('active', beat >= 0 && beat < 8 && offset < 180)
    if (beat < 2) {
      $('calStatus').textContent =
        'Count in · ' + Math.max(0, beat + 1) + ' / 2 · Get ready to pick and mute.'
      return
    }
    if (beat < 8) {
      $('calStatus').textContent = 'Pick and mute · ' + (beat - 1) + ' / 6 · ' + c.hits.length + ' heard'
      if (level < floor) {
        c.armed = true
        c.previous = null
      }
      const last = c.hits.at(-1)
      if (c.armed && level >= floor && offset < 380 && last?.beat !== beat) {
        // The low register needs more time to settle. Measure the same two
        // stable pitch reads used in play instead of assuming a fixed delay.
        if (instrument === 'bass') {
          const p = pitch(buffer, ac.sampleRate, floor, 35)
          const n = Number.isFinite(p) ? Math.round(p) : null
          const stable = n !== null && c.previous === n && c.beat === beat
          c.previous = n
          c.beat = beat
          if (!stable) return
        }
        c.hits.push({ beat, offset, peak: level })
        c.armed = false
      } else if (last?.beat === beat) last.peak = Math.max(last.peak, level)
      return
    }
    cancel()
    if (c.hits.length < 3) {
      $('calStatus').textContent =
        'Too few clear picks. Check the input level, mute between clicks and retry.'
      return
    }
    gate = Math.min(0.5, Math.max(floor, median(c.hits.map((h) => h.peak)) * 0.075))
    // Estimate the time at which the note detector responds, including the
    // player's timing, display frame cadence and the second stable pitch read.
    const timing = median(c.hits.map((h) => h.offset)) + (instrument === 'bass' ? 0 : 32)
    $('delay').value = Math.min(300, Math.round(timing / 5) * 5)
    $('delay').oninput()
    save()
    $('calStatus').textContent =
      'Calibrated · ' +
      Math.round(20 * Math.log10(gate)) +
      ' dB gate · ' +
      $('delay').value +
      ' ms estimated delay including your timing. Fine-tune in settings.'
  }
  // Interpolate the Blackman-windowed peaks in dB. Suppress likely partials
  // of lower notes unless there is strong evidence for a requested octave.
  function detect(expected) {
    spectrum.getFloatFrequencyData(bins)
    const step = ac.sampleRate / spectrum.fftSize
    const limit = Math.min(bins.length - 1, Math.ceil(1600 / step))
    let peak = -Infinity
    for (let i = Math.ceil(61 / step); i < limit; i++) peak = Math.max(peak, bins[i])
    const result = []
    for (let i = Math.ceil(61 / step); i < limit; i++) {
      const a = bins[i - 1],
        b = bins[i],
        c = bins[i + 1]
      if (!Number.isFinite(b) || b < peak - 24 || b <= a || b < c) continue
      const hz = step * (i + (0.5 * (a - c)) / (a - 2 * b + c))
      const midi = 69 + 12 * Math.log2(hz / 440),
        n = Math.round(midi)
      if (!Number.isFinite(n) || Math.abs(midi - n) > 0.45) continue
      const wanted = expected.includes(n)
      if (!wanted && b < peak - 15) continue
      if (
        result.some((lower) => {
          const ratio = hz / lower.hz,
            multiple = Math.round(ratio)
          return (
            multiple >= 2 && Math.abs(ratio / multiple - 1) < 0.018 && b < lower.db + (wanted ? -12 : 3)
          )
        })
      )
        continue
      result.push({ n, hz, db: b })
    }
    const heard = result.map((v) => v.n)
    const missing = expected.filter((n) => !heard.includes(n)),
      extra = heard.filter((n) => !expected.includes(n))
    const message = [
      missing.length ? 'Missing ' + missing.map(nameOf).join(' ') : '',
      extra.length ? 'Extra ' + extra.map(nameOf).join(' ') : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return { heard, message }
  }
  function process() {
    if (instrument === 'bass' && !$('setup').open) return false
    let power = 0
    for (const v of buffer) power += v * v
    const level = Math.sqrt(power / buffer.length),
      now = performance.now()
    if ($('setup').open) {
      $('signal').value = Math.min(1, Math.sqrt(level * 4))
      if (calibration) {
        calibrate(level, now)
        return true
      }
      if (selected.length) {
        if (level < gate) return true
        const { heard, message } = detect(selected.map((s) => s.n))
        for (const { n, chip } of selected) chip.classList.toggle('matched', heard.includes(n))
        $('harmony').textContent = message || $('shape').value + ' · All pitches matched'
        return true
      }
    }
    const target = notes[index]
    if (level < gate) {
      resetAttack()
      if (target?.chord) prior = latched = null
      return !!target?.chord && !$('setup').open
    }
    if ($('setup').open) return false
    if (muted) return true
    if (!running || mode === 'watch' || !target?.chord) return false
    if (attack?.target !== target) attack = { target, start: now }
    const age = now - attack.start
    if (age < 95) return true
    const { message } = detect([...new Set(target.chord.map((n) => n.n))])
    if (message && age < 165) return true
    if (message && mode === 'learn' && !holding) return true
    muted = true
    input(target.n, true, message)
    return true
  }
  return {
    attach,
    detach,
    process,
    resetAttack,
    get gate() {
      return gate
    },
  }
})())
