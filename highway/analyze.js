// This worker receives only PCM from the file selected in the browser.
// Follow the dominant pitch near attacks. A full mix can include other voices.
self.onmessage = ({ data: { samples, rate } }) => {
  const hop = Math.round(rate * 0.04),
    size = Math.round(rate * 0.085)
  const frame = new Float32Array(size)
  const window = Float32Array.from(frame, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  // Goertzel bins for guitar fundamentals and their first few partials.
  const coefficients = Float64Array.from(
    { length: 69 },
    (_, i) => 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((i + 40 - 69) / 12)) / rate),
  )
  const bins = new Float32Array(coefficients.length),
    last = new Float32Array(45)
  const frames = [],
    wave = new Array(1400).fill(0)
  let max = 0,
    peak = 0
  for (let i = 0; i < samples.length; i++) {
    const k = Math.floor((i * wave.length) / samples.length)
    const level = Math.abs(samples[i])
    if (level > wave[k]) wave[k] = level
    if (level > max) max = level
  }
  for (let i = 0; i < wave.length; i++) wave[i] = Math.round((wave[i] * 100) / (max || 1))
  for (let start = 0; start + size < samples.length; start += hop) {
    for (let i = 0; i < size; i++) frame[i] = samples[start + i] * window[i]
    for (let k = 0; k < bins.length; k++) {
      const c = coefficients[k]
      let a = 0,
        b = 0
      for (let i = 0; i < size; i++) {
        const next = frame[i] + c * a - b
        b = a
        a = next
      }
      bins[k] = Math.sqrt(Math.max(0, a * a + b * b - a * b * c))
    }
    let best = 0,
      n = 0,
      attack = 0
    for (let k = 0; k < last.length; k++) {
      const level = bins[k] + 0.45 * bins[k + 12] + 0.29 * bins[k + 19] + 0.12 * bins[k + 24]
      const rise = Math.max(0, level - last[k])
      if (level + 0.65 * rise > best) {
        n = k + 40
        best = level + 0.65 * rise
      }
      attack += rise
      last[k] = level
    }
    peak = Math.max(peak, best)
    frames.push({ t: start / rate + 0.036, n, best, attack })
  }
  const candidates = []
  let mean = 0
  for (let i = 0; i < frames.length - 2; i++) {
    const f = frames[i]
    mean = 0.89 * mean + 0.11 * f.attack
    if (
      f.best < Math.max(0.04, peak * 0.045) ||
      f.attack < mean * 1.28 ||
      f.attack < (frames[i - 1]?.attack || 0) ||
      f.attack < frames[i + 1].attack
    )
      continue
    const prev = candidates.at(-1)
    if (prev && f.t - prev.t < 0.26) {
      if (prev.attack >= f.attack) continue
      candidates.pop()
    }
    // Prefer a pitch that remains after the pick transient.
    const n = frames[i + 1].n === frames[i + 2].n ? frames[i + 1].n : f.n
    candidates.push({ t: f.t, n, attack: f.attack })
  }
  self.postMessage({ wave, targets: candidates.map(({ t, n }) => [t, n]) })
}
