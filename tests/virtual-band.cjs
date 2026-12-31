// Run with Playwright on NODE_PATH and Chromium installed. Optionally pass an app base URL.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

const base = new URL(process.argv[2] || 'http://127.0.0.1:8814/')
if (!base.pathname.endsWith('/')) base.pathname += '/'
const instruments = ['guitar', 'bass', 'keyboard', 'drums', 'vocals']
const names = ['Guitar', 'Bass', 'Keyboard', 'Drums', 'Vocals']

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

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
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
    await context.addInitScript(() => {
      const midi = { id: 'test', type: 'input', name: 'Test MIDI', state: 'connected' }
      Object.defineProperty(navigator, 'requestMIDIAccess', {
        value: async () => ({ inputs: new Map([[midi.id, midi]]) }),
      })
      window.testMidi = (data) => {
        if (!midi.onmidimessage) throw new Error('Test MIDI port is disconnected')
        midi.onmidimessage({ data, receivedTime: performance.now() })
      }
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const source = new AudioContext()
          const destination = source.createMediaStreamDestination()
          const tone = source.createOscillator()
          const gain = source.createGain()
          tone.frequency.value = 440
          gain.gain.value = 0
          tone.connect(gain).connect(destination)
          tone.start()
          window.testMicLevel = (level) => {
            gain.gain.value = level
          }
          await source.resume()
          return destination.stream
        },
      })
    })

    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const partPicker = page.getByRole('combobox', { name: 'Instrument part' })
    const waitReady = (part) =>
      page.waitForFunction(
        (expected) => typeof ready !== 'undefined' && ready && document.body.dataset.part === expected,
        part,
      )
    const choosePart = async (part) => {
      await partPicker.selectOption(part)
      await waitReady(part)
      await page.waitForURL((url) => url.searchParams.get('instrument') === part)
    }
    const openStudio = async () => {
      await page.getByRole('link', { name: 'Virtual Band' }).click()
      await page.waitForURL(new URL('studio.html', base).href)
    }
    const closeDialog = (selector) =>
      page
        .locator(selector)
        .getByRole('button', { name: /^Close(?: MIDI settings)?$/ })
        .click()

    await page.goto(new URL('studio.html', base).href)
    const cards = page.getByRole('group', { name: 'Choose an instrument' }).getByRole('button')
    assert.equal(await cards.count(), instruments.length)
    for (const [index, part] of instruments.entries()) {
      await cards.nth(index).click()
      assert.equal(await cards.nth(index).getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('#selected-title').textContent(), names[index])
      for (const id of ['play', 'learn', 'watch', 'practice', 'library', 'history']) {
        const href = await page.locator('#' + id).getAttribute('href')
        assert.equal(new URL(href, base).searchParams.get('instrument'), part, id)
      }
    }

    const previewButton = page.locator('#audition')
    await previewButton.click()
    await page.waitForFunction(() => preview?.currentTime > 0)
    await cards.nth(4).press('ArrowLeft')
    await page.waitForFunction(() => preview?.src.endsWith('preview/drums.mp3') && preview.currentTime > 0)
    await previewButton.click()
    assert.equal(await previewButton.getAttribute('aria-pressed'), 'false')
    await cards.first().click()
    await page.locator('#practice').click()
    await waitReady('guitar')
    assert.equal(await page.locator('#pads button').count(), 6)
    assert.deepEqual(await partPicker.locator('option').allTextContents(), names)
    await page.getByRole('button', { name: /^01\s*Intro/ }).click()
    await page.waitForFunction(() => holding)
    await page.keyboard.press('d')
    await page.locator('#partResult[open]').waitFor()
    assert.equal(await page.locator('#partGrade').textContent(), 'Section mastered')
    await closeDialog('#partResult')

    const guitarPosition = await page.evaluate(() => audio.currentTime)
    await choosePart('bass')
    assert.ok(Math.abs((await page.evaluate(() => audio.currentTime)) - guitarPosition) < 0.15)
    assert.equal(await page.locator('#pads button').count(), 4)
    await page.getByRole('button', { name: 'Sections', exact: true }).click()
    assert.match(await page.locator('#sectionTotals').textContent(), /^0 \/ \d+Mastered/)
    await page.getByRole('button', { name: /^01\s*Intro/ }).click()
    await page.waitForFunction(() => holding)
    await page.keyboard.press('a')
    await page.locator('#partResult[open]').waitFor()
    assert.equal(await page.locator('#partGrade').textContent(), 'Section mastered')
    await closeDialog('#partResult')
    await openStudio()
    assert.match(await page.locator('#progress').textContent(), /^1 of \d+ mastered/)
    await cards.nth(1).click()
    assert.match(await page.locator('#progress').textContent(), /^1 of \d+ mastered/)
    console.log('Guitar and bass score and persist independent section progress')

    await cards.nth(2).click()
    await page.locator('#library').click()
    await waitReady('keyboard')
    await page.locator('#scorePicker[open]').waitFor()
    assert.match(await page.locator('#builtin').textContent(), /5 parts/)
    assert.equal(await page.locator('#builtin progress').evaluate((meter) => meter.value), 2)
    await closeDialog('#scorePicker')
    await page.locator('#inputs').click()
    await page.getByRole('button', { name: 'Enable MIDI' }).click()
    await page.getByText('Connected. Play your device to test the input.').waitFor()
    await closeDialog('#band-midi-setup')
    await page.locator('#toggle').click()
    await page.waitForFunction(() => holding)
    await page.evaluate(() => testMidi([0x90, 52, 0]))
    assert.equal(await page.locator('#points').textContent(), '0')
    await page.evaluate(() => testMidi([0x90, 52, 100]))
    await page.waitForFunction(() => hits === 1)

    await choosePart('drums')
    await page.locator('#inputs').click()
    await page.locator('#band-midi-setup').getByRole('button', { name: /^Kick/ }).click()
    await page.evaluate(() => testMidi([0x99, 60, 100]))
    await page.getByText('Kick mapped to MIDI 60.').waitFor()
    await closeDialog('#band-midi-setup')
    await page.locator('#restart').click()
    await page.locator('#toggle').click()
    await page.waitForFunction(() => holding)
    await page.evaluate(() => testMidi([0x99, 60, 100]))
    assert.equal(await page.locator('#points').textContent(), '0')
    await page.evaluate(() => testMidi([0x99, 42, 100]))
    await page.waitForFunction(() => hits === 1)
    console.log(
      'Shared library aggregates progress, keyboard handles note-off, and drums score mapped chords',
    )

    await openStudio()
    await cards.nth(4).click()
    await page.locator('#play').click()
    await waitReady('vocals')
    assert.equal(
      await page.getByRole('button', { name: 'Perform' }).getAttribute('aria-pressed'),
      'true',
    )
    await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page.locator('#inputs').click()
    await page.locator('#setup').getByRole('button', { name: 'Connect mic', exact: true }).click()
    await page.getByRole('button', { name: 'Disconnect', exact: true }).waitFor()
    await closeDialog('#setup')
    await page.locator('#toggle').click()
    await page.waitForFunction(() => total === 1)
    assert.equal(await page.locator('#points').textContent(), '0')
    await page.evaluate(() => testMicLevel(0.25))
    await page.waitForFunction(() => total === 2 && hits === 1)
    await choosePart('guitar')
    assert.equal(await page.evaluate(() => Boolean(stream)), false)
    await page.locator('#sectionsBtn').click()
    assert.match(await page.locator('#sectionTotals').textContent(), /^1 \/ \d+Mastered/)
    await closeDialog('#sections')
    console.log('Vocals reject silence, score an isolated test tone, and disconnect on part switch')

    const track = page.getByRole('combobox', { name: 'Audio track' })
    await track.selectOption('mixer')
    await page.getByRole('button', { name: 'Solo Piano' }).click()
    await page.locator('#previewMix').click()
    await page.getByText(/^Looping /).waitFor()
    await page.locator('#applyMix').click()
    await page.waitForFunction(() => ready && selectedTrack === 'custom')
    assert.equal(await page.evaluate(() => audio.playbackRate), 0.5)
    await track.selectOption('wamintirile.mp3')
    await page.waitForFunction(() => ready && selectedTrack === 'wamintirile.mp3')

    await page.getByRole('button', { name: 'Perform' }).click()
    await page.locator('#toggle').click()
    await page.waitForFunction(
      () => index === 0 && !audio.seeking && audio.currentTime >= notes[0].t - 0.04,
    )
    await page.keyboard.press('d')
    await page.waitForFunction(() => hits === 1)
    // Fast-forward through the track tail after playing the first target in real time.
    await page.evaluate(() => {
      audio.currentTime = audio.duration - 0.25
    })
    await page.locator('#results[open]').waitFor()
    const score = Number.parseInt(await page.locator('#summary').textContent(), 10)
    assert.ok(score > 0)
    assert.match(await page.locator('#details').textContent(), /1 of 2 matched/)
    await closeDialog('#results')
    await openStudio()
    assert.match(await page.locator('#progress').textContent(), new RegExp(`Best ${score}$`))
    console.log('Mixer preview and apply preserve speed, and Perform results reach the studio')

    assert.deepEqual(errors, [], 'Uncaught browser errors')
    console.log('Virtual Band regression passed')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
