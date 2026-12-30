function pitch(samples, rate, threshold = Math.sqrt(0.000012)) {
  let power = 0
  for (const v of samples) power += v * v
  if (power / samples.length < threshold * threshold) return null
  const limit = Math.min(samples.length >> 1, Math.ceil(rate / 70)),
    d = new Float32Array(limit + 1)
  let sum = 0
  for (let lag = 1; lag <= limit; lag++) {
    let diff = 0
    for (let i = 0; i < limit; i++) {
      const v = samples[i] - samples[i + lag]
      diff += v * v
    }
    sum += diff
    d[lag] = (diff * lag) / (sum || 1)
    if (lag > rate / 1200 && d[lag - 1] < 0.16 && d[lag] > d[lag - 1]) {
      const a = d[lag - 2],
        b = d[lag - 1],
        c = d[lag]
      return 69 + 12 * Math.log2(rate / (lag - 1 + (0.5 * (a - c)) / (a - 2 * b + c)) / 440)
    }
  }
  return null
}
