// One short, velocity-sensitive percussion voice per strike, generated locally.
export function createKit() {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const master = ctx.createGain()
  master.gain.value = 0.7
  master.connect(ctx.destination)
  let hat
  function hit(pitch, velocity, volume) {
    if (!volume) return
    const now = ctx.currentTime
    function voice(freq, end, level, decay, type) {
      const source = type ? ctx.createBufferSource() : ctx.createOscillator()
      const env = ctx.createGain()
      env.gain.setValueAtTime(0.0001, now)
      env.gain.linearRampToValueAtTime(Math.max(0.0001, level * velocity * volume), now + 0.002)
      env.gain.exponentialRampToValueAtTime(0.0001, now + decay)
      if (type) {
        const eq = ctx.createBiquadFilter()
        eq.type = type
        eq.frequency.value = freq
        eq.Q.value = 0.7
        source.buffer = noise
        source.connect(eq).connect(env)
      } else {
        source.frequency.setValueAtTime(freq, now)
        source.frequency.exponentialRampToValueAtTime(end, now + 0.048)
        source.connect(env)
      }
      env.connect(master)
      source.start(now)
      source.stop(now + decay + 0.01)
      return source
    }
    if (pitch === 36) {
      voice(172, 49, 1, 0.56)
      voice(2500, 0, 0.34, 0.039, 'bandpass')
    } else if (pitch === 38) {
      voice(285, 163, 0.55, 0.24)
      voice(3300, 0, 1, 0.32, 'highpass')
      voice(1100, 0, 0.6, 0.15, 'bandpass')
    } else if ([45, 47, 50].includes(pitch)) {
      const f = { 45: 92, 47: 126, 50: 170 }[pitch]
      voice(f * 1.55, f, 0.88, 0.56)
      voice(f * 2.5, f * 1.68, 0.35, 0.29)
      voice(2400, 0, 0.22, 0.08, 'bandpass')
    } else {
      if (pitch === 42 || pitch === 46) hat?.stop()
      const ring = voice(
        pitch === 49 ? 3800 : 6600,
        0,
        0.68,
        pitch === 42 ? 0.14 : pitch === 46 ? 0.48 : 0.93,
        'highpass',
      )
      if (pitch === 42 || pitch === 46) hat = ring
      if (pitch === 51) voice(1890, 1800, 0.13, 0.53)
    }
  }
  return { hit, resume: () => ctx.resume(), close: () => ctx.close() }
}
