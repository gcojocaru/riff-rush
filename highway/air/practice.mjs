// Schedule clicks on the audio clock, rather than timing the audio with UI frames.
export function practiceClock(ctx, volume, flash) {
  let timer, beat, next, period
  const active = new Set()
  function stop() {
    clearInterval(timer)
    timer = null
    for (const voice of active) voice.stop()
    active.clear()
  }
  function tick() {
    const now = ctx.currentTime
    if (next < now - 0.05) next = now
    while (next <= now + 0.09) {
      const click = ctx.createOscillator(),
        gain = ctx.createGain()
      click.frequency.value = beat === 0 ? 1520 : 990
      gain.gain.setValueAtTime(Math.max(0.0001, 0.18 * volume()), next)
      gain.gain.exponentialRampToValueAtTime(0.0001, next + 0.045)
      click.connect(gain).connect(ctx.destination)
      const index = beat
      click.onended = () => {
        if (active.delete(click)) flash(index)
      }
      active.add(click)
      click.start(next)
      click.stop(next + 0.05)
      beat = (beat + 1) % 4
      next += period
    }
  }
  function start(bpm) {
    stop()
    period = 60 / bpm
    next = ctx.currentTime + 0.025
    beat = 0
    tick()
    timer = setInterval(tick, 25)
  }
  // Relate the estimated line crossing to the audible beat, including
  // the output device delay if the browser exposes it.
  function offset(stamp) {
    const output = ctx.getOutputTimestamp?.()
    const at = output?.performanceTime
      ? output.contextTime + (stamp - output.performanceTime) / 1000
      : ctx.currentTime + (stamp - performance.now()) / 1000 - (ctx.outputLatency || 0)
    const phase = at - next
    return Math.round(1000 * (phase - Math.round(phase / period) * period))
  }
  return { start, stop, offset }
}
