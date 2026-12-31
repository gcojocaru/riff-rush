// Use test-only charts and PCM silence so this test can also run against a hosted build.
const fixtureCharts = new Map([
  [
    'tab.json',
    [
      [1, 52],
      [50, 52],
    ],
  ],
  ['highway/band/bass.json', [1, 50].map((t) => ({ t, n: 28, lane: 0, fret: 0, length: 0.5 }))],
  [
    'highway/band/drums.json',
    [1, 50].map((t) => ({ t, n: 36, length: 0.08, chord: [{ n: 36 }, { n: 42 }] })),
  ],
  ['highway/band/vocals.json', [1, 2.05, 50].map((t) => ({ t, n: 69, length: 0.45 }))],
])

function silentWav(seconds) {
  const sampleRate = 8000
  const dataSize = seconds * sampleRate * 2
  const wav = Buffer.alloc(44 + dataSize)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // Mono
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(dataSize, 40)
  return wav
}

module.exports = async function mockLesson(context, base) {
  const backing = silentWav(60)
  for (const [name, chart] of fixtureCharts) {
    await context.route(new URL(name, base).href, (route) => route.fulfill({ json: chart }))
  }
  await context.route(/\.mp3(?:\?|$)/i, (route) =>
    route.fulfill({
      contentType: 'audio/wav',
      body: backing,
    }),
  )
}
