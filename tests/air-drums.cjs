const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const mockLesson = require('./lesson.cjs')
const base = new URL(process.argv[2] || 'http://localhost:8793/')
const fs = require('node:fs')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } })
    await mockLesson(p.context(), base)
    const errors = []
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    p.on('console', (msg) => {
      if (msg.type() === 'error') console.log(msg.text().slice(0, 140))
    })
    p.setDefaultTimeout(12000)
    const click = (sel) => p.click(sel)
    const wait = (fn) => p.waitForFunction(fn)
    const snap = async (name) => {
      if (process.env.AIR_SHOTS) await p.screenshot({ path: process.env.AIR_SHOTS + name + '.png' })
    }
    await p.addInitScript(() => {
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (to, ...args) {
        if (to instanceof AudioDestinationNode) {
          const meter = this.context.createAnalyser()
          connect.call(this, meter)
          const check = () => {
            const data = new Float32Array(meter.fftSize)
            meter.getFloatTimeDomainData(data)
            if (data.some((v) => Math.abs(v) > 0.01)) window.heardDrums = true
            else if (this.context.state !== 'closed') requestAnimationFrame(check)
          }
          check()
        }
        return connect.call(this, to, ...args)
      }
      window.requests = []
      window.drumHits = []
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async (options) => {
          window.requests.push(options)
          if (window.deny) throw new DOMException('Denied', 'NotAllowedError')
          const frame = document.createElement('canvas')
          frame.width = 640
          frame.height = 360
          const ctx = frame.getContext('2d')
          window.cam = frame.captureStream(30)
          const track = cam.getVideoTracks()[0]
          let level = 0.4
          window.moveSticks = (y) => (level = y)
          window.onTestImage = async (src) => {
            const img = new Image()
            img.src = src
            await img.decode()
            window.photo = img
          }
          function paint() {
            if (track.readyState === 'ended') return
            ctx.fillStyle = '#292943'
            ctx.fillRect(0, 0, 640, 360)
            if (window.photo) ctx.drawImage(photo, 72, (level - 0.4) * 360, 496, 240)
            else if (window.pair) {
              // Two cyan caps, smaller grip accents, and a distracting pink print.
              ctx.fillStyle = '#ff40bc'
              ctx.fillRect(300, 234, 55, 50)
              for (const [x, y] of [
                [0.413, pair.left],
                [pair.x ?? 0.59, pair.right],
              ]) {
                if (!y) continue
                ctx.fillStyle = '#0e1422'
                ctx.fillRect(x * 640 - 14, y * 360, 28, 124)
                ctx.fillStyle = pair.color || '#137ec0'
                ctx.fillRect(x * 640 + 4, y * 360 + 23, 7, 25)
                ctx.fillRect(x * 640 - 7, y * 360 + 50, 6, 33)
                const gradient = ctx.createLinearGradient(0, y * 360 - 10, 0, y * 360 + 10)
                gradient.addColorStop(0, pair.color || '#65d6e2')
                gradient.addColorStop(1, pair.color || '#0092de')
                ctx.fillStyle = gradient
                ctx.beginPath()
                ctx.ellipse(x * 640, y * 360, 15, 11, 0, 0, Math.PI * 2)
                ctx.fill()
              }
            } else
              for (const [x, color] of [
                [0.25, '#00ff32'],
                [0.75, '#ff00bb'],
              ]) {
                ctx.fillStyle = '#dbad78'
                ctx.fillRect(x * 640 - 4, level * 360, 8, 140)
                ctx.fillStyle = color
                ctx.fillRect(x * 640 - 8, level * 360 - 12, 16, 24)
              }
            requestAnimationFrame(paint)
          }
          paint()
          return cam
        },
      })
    })
    await p.goto(new URL('studio.html?instrument=drums', base).href)
    await click('#air-link')
    await wait(() => document.getElementById('air-setup')?.open)
    assert.equal(await p.evaluate(() => requests.length), 0)
    await snap('airIntro')
    await p.evaluate(() => {
      const strike = bandMidi.attack
      bandMidi.attack = (n, ...args) => {
        drumHits.push(n)
        return strike(n, ...args)
      }
    })
    await p.evaluate(() => (window.pair = { left: 0.46, right: 0.46 }))
    await click('#air-start')
    await wait(() => $('air-detected').textContent === '2 tips tracked')
    assert.equal(await p.locator('#air-pads button').count(), 6)
    await snap('airBlue')
    await click('#air-backdrop')
    await p.selectOption('#air-preset', 'sub')
    await click('#air-click')
    await wait(() => document.querySelector('#air-beats .on'))
    await p.keyboard.press('d')
    await wait(
      () => !$('air-timing').hidden && !$('air-timing').textContent.includes('Play on the beat'),
    )
    await p.evaluate(() => {
      drumHits.length = 0
    })
    await snap('airStudio')
    await click('#air-tap')
    await p.waitForTimeout(460)
    await click('#air-tap')
    assert.ok(await p.evaluate(() => Number($('air-tempo').value) > 40))
    await click('#air-click')
    await click('#air-report-open')
    assert.match(await p.textContent('#air-timed'), /of 1 hit within/)
    assert.match(await p.textContent('#air-by-pad'), /Snare/)
    await click('#air-clear')
    await wait(() => $('air-counter').textContent.includes('0 hits'))
    await click('#air-focus')
    assert.equal(await p.locator('#air-fit').isVisible(), false)
    await click('#air-focus')
    await click('#air-backdrop')
    await click('#air-fit')
    await wait(() => $('air-detected').dataset.armed === '2')
    for (let i = 0; i < 4; i++) {
      await p.waitForTimeout(90)
      await p.evaluate(() => (pair.right = 0.618))
      await p.waitForTimeout(110)
      await p.evaluate(() => (pair.right = 0.46))
      await p.waitForFunction(
        (n) => $('air-guide').textContent.startsWith(n),
        i === 3 ? 'Kit fitted' : String(i + 1),
      )
    }
    assert.deepEqual(await p.evaluate(() => drumHits), [])
    assert.ok(await p.evaluate(() => Number($('air-line').value) < 64))
    await p.evaluate(() => {
      for (const [id, value] of [
        ['air-lift', '.085'],
        ['air-line', '64'],
      ]) {
        $(id).value = value
        $(id).dispatchEvent(new Event('input'))
        $(id).dispatchEvent(new Event('change'))
      }
    })
    await click('#air-fit')
    await click('#air-fit')
    assert.equal(await p.isVisible('#air-guide'), false)
    console.log('Focus, video toggle, tap tempo, metronome and four-stroke soundcheck passed')
    if (process.env.AIR_SHOTS) {
      for (const [width, height] of [
        [1024, 690],
        [1600, 960],
        [1280, 800],
      ]) {
        await p.setViewportSize({ width, height })
        await p.waitForTimeout(300)
        await snap('kit' + width)
        assert.ok(await p.evaluate(() => $('air-panel').scrollWidth <= $('air-panel').clientWidth))
      }
    }
    await click('#air-debug')
    await snap('airConsent')
    await click('#air-record')
    await wait(
      () => $('air-debug').hasAttribute('data-recording') && $('air-detected').dataset.armed === '2',
    )
    assert.ok(await p.isDisabled('#air-pick'))
    await p.waitForTimeout(350)
    await p.evaluate(() => (pair.right = null))
    await wait(() => $('air-detected').textContent === '1 tip tracked')
    await p.evaluate(() => (pair.right = 0.46))
    await wait(() => $('air-detected').textContent === '2 tips tracked')
    assert.deepEqual(await p.evaluate(() => drumHits), [])
    await p.evaluate(() => (pair.left = 0.71))
    await wait(() => drumHits.length === 1)
    await p.evaluate(() => (pair.right = 0.71))
    await wait(() => drumHits.length === 2)
    assert.deepEqual(await p.evaluate(() => drumHits), [36, 38])
    // A shallow rebound crosses the strike line without reaching the ready guide.
    await p.evaluate(() => {
      // Fix the cap center at 60% of the mirrored view, accounting for cover cropping.
      const { clientHeight: h, clientWidth: w } = $('air-view')
      pair.right = 0.5 + (0.1 * h) / Math.max(h, (w * 360) / 640)
    })
    await p.waitForTimeout(230)
    await p.evaluate(() => (pair.right = 0.71))
    await p.waitForTimeout(230)
    await p.evaluate(() => (window.pair = { left: 0.46, right: 0.46, color: '#ae44ff' }))
    await wait(() => $('air-detected').textContent === 'Show blue tips')
    await p.waitForTimeout(300)
    await click('#air-debug')
    await wait(() => $('air-results').querySelector('video').readyState >= 2)
    await snap('airReview')
    const download = async (id) => {
      const [file] = await Promise.all([p.waitForEvent('download'), click(id)])
      return file.path()
    }
    const videoFile = await download('#air-clip')
    assert.ok(fs.statSync(videoFile).size > 2000)
    if (process.env.AIR_SHOTS) fs.copyFileSync(videoFile, process.env.AIR_SHOTS + 'camera.webm')
    const report = JSON.parse(fs.readFileSync(await download('#air-log'), 'utf8'))
    assert.equal(report.summary.hits, 2)
    assert.equal(report.summary.rejected['lift higher'], 1)
    for (const [size, key] of ['emptyFrames', 'singleFrames', 'bothFrames'].entries()) {
      assert.ok(report.summary[key] > 0)
      assert.equal(report.summary[key], report.frames.filter((f) => f.points.length === size).length)
    }
    assert.ok(report.frames.some((f) => f.points.some((p) => p.contactY > p.y)))
    assert.deepEqual(
      report.frames
        .flatMap((f) => f.points)
        .filter((pt) => pt.event === 'hit')
        .map((pt) => [pt.pad, pt.outcome]),
      [
        ['Kick', 'free play'],
        ['Snare', 'free play'],
      ],
    )
    await click('#air-discard')
    assert.equal(await p.locator('#air-clip').getAttribute('href'), null)
    console.log('Diagnostic video replay, log, download and discard passed')
    await click('#air-pick')
    const frozen = p.locator('#air-frozen')
    const box = await frozen.boundingBox()
    await frozen.click({ position: { x: box.width * 0.3, y: box.height * 0.2 } })
    assert.match(await p.locator('#air-hint').textContent(), /brighter/)
    await frozen.click({ position: { x: box.width * 0.41, y: box.height * 0.45 } })
    await wait(() => $('air-detected').textContent === '2 tips tracked')
    await p.evaluate(() => (pair.left = pair.right = 0.72))
    await wait(() => drumHits.length === 4)
    await click('#air-reset')
    await wait(() => $('air-detected').textContent === 'Show blue tips')
    if (!process.env.DESKTOP_ONLY) await p.setViewportSize({ width: 390, height: 812 })
    await p.evaluate(() => (window.pair = { left: 0.46, right: 0.46 }))
    await wait(() => $('air-detected').textContent === '2 tips tracked')
    if (!process.env.DESKTOP_ONLY) await snap('airBlueMobile')
    if (process.env.AIR_TIMER) {
      await click('#air-debug')
      await click('#air-record')
      await p.waitForFunction(() => $('air-debug-dialog').open, null, { timeout: 20000 })
      const timed = JSON.parse(fs.readFileSync(await download('#air-log'), 'utf8'))
      assert.ok(timed.elapsedMs >= 15000 && timed.elapsedMs < 17000)
      await snap('airReviewMobile')
      await click('#air-discard')
      console.log('Mobile auto-stop passed', timed.elapsedMs)
    }
    await p.evaluate(() => (pair.x = 0.75))
    await p.setViewportSize({ width: 1280, height: 800 })
    await p.waitForTimeout(250)
    await p.evaluate(() => {
      drumHits.length = 0
    })
    await click('#air-debug')
    await click('#air-record')
    await wait(() => $('air-detected').dataset.armed === '2')
    await click('#toggle')
    await wait(() => holding)
    await p.evaluate(() => {
      pair.left = 0.71
      pair.right = 0.71
    })
    await wait(() => drumHits.length === 2 && hits === 1)
    await click('#toggle')
    await click('#restart')
    await click('#air-open')
    await wait(() => $('air-debug-dialog').open)
    assert.equal(await p.evaluate(() => cam.active), false)
    const songReport = JSON.parse(fs.readFileSync(await download('#air-log'), 'utf8'))
    const scored = songReport.frames
      .flatMap((f) => f.points)
      .filter((pt) => pt.event === 'hit')
      .map((pt) => pt.outcome)
    assert.deepEqual(scored, ['partial chord', 'matched'])
    await click('#air-discard')
    console.log('Scoring diagnostics and stopping the camera during recording passed')
    await p.setViewportSize({ width: 1280, height: 800 })
    await p.evaluate(() => {
      window.pair = null
      drumHits.length = 0
    })
    await click('#air-open')
    console.log('Matching caps, six pads, shirt rejection, one-stick grip, pick color and reset passed')
    await click('[value="tips"]')
    await click('#air-start')
    await wait(
      () => $('air-detected').textContent.includes('2 tips') && $('air-detected').dataset.armed === '2',
    )
    assert.equal(await p.evaluate(() => requests[0].audio), false)
    await snap('airPlaying')
    await p.evaluate(() => moveSticks(0.72))
    await wait(() => drumHits.length === 2)
    await wait(() => window.heardDrums)
    assert.deepEqual(await p.evaluate(() => drumHits.slice().sort()), [36, 42])
    assert.equal(await p.evaluate(() => hits), 0)
    await p.waitForTimeout(300)
    assert.equal(await p.evaluate(() => drumHits.length), 2)
    await p.evaluate(() => moveSticks(0.41))
    await click('#toggle')
    await wait(() => holding)
    await p.evaluate(() => moveSticks(0.71))
    await wait(() => hits === 1)
    assert.equal(await p.evaluate(() => playedWith.has('camera')), true)
    await click('#toggle')
    console.log('Two independent strikes, no retriggers, free play and Learn scoring passed')
    await p.selectOption('#air-layout', '5')
    assert.equal(await p.locator('#air-pads button').count(), 5)
    if (!process.env.DESKTOP_ONLY) await p.setViewportSize({ width: 390, height: 812 })
    await p.waitForTimeout(250)
    if (!process.env.DESKTOP_ONLY) await snap('airMobile')
    await p.selectOption('#air-layout', '9')
    await p.click('#air-pads button[data-pitch="38"]')
    assert.equal(await p.evaluate(() => drumHits.at(-1)), 38)
    await click('#air-open')
    assert.equal(await p.evaluate(() => cam.active), false)
    await click('#air-open')
    await p.evaluate(() => (window.deny = true))
    await click('#air-start')
    await wait(() => $('air-message').textContent.includes('denied'))
    await snap('airDenied')
    await p.evaluate(() => (window.deny = false))
    await click('[value="hands"]')
    await click('#air-start')
    await wait(() => $('air-detected').textContent === 'Show your hands')
    await p.setViewportSize({ width: 1280, height: 800 })
    if (process.env.TEST_HANDS) {
      await p.selectOption('#air-layout', '3')
      await p.evaluate(() => {
        $('air-line').value = '55'
        $('air-line').dispatchEvent(new Event('input'))
        drumHits.length = 0
      })
      await p.evaluate(
        (src) => onTestImage(src),
        'data:image/jpeg;base64,' + fs.readFileSync(process.env.TEST_HANDS).toString('base64'),
      )
      await wait(() => $('air-detected').textContent === '2 hands tracked')
      await p.waitForTimeout(400)
      assert.equal(await p.evaluate(() => drumHits.length), 0)
      for (const y of [0.46, 0.52, 0.58, 0.64, 0.7, 0.73]) {
        await p.evaluate((level) => moveSticks(level), y)
        await p.waitForTimeout(45)
      }
      await wait(() => drumHits.length >= 2)
      assert.deepEqual(await p.evaluate(() => drumHits.slice().sort()), [36, 42])
      console.log('Hand model tracked two moving hands and triggered both pads')
    }
    await p.addInitScript(() => {
      window.MediaRecorder = undefined
    })
    await p.selectOption('#instrument', 'bass')
    await wait(() => ready && instrument === 'bass')
    assert.equal(await p.evaluate(() => cam.active), false)
    assert.equal(await p.locator('#air-open').isVisible(), false)
    await p.goto(new URL('highway.html?instrument=drums&panel=camera', base).href)
    await click('#air-start')
    await click('#air-debug')
    assert.match(await p.textContent('#air-record'), /Log/)
    await click('#air-record')
    await p.waitForTimeout(300)
    await click('#air-debug')
    assert.equal(await p.isVisible('#air-clip'), false)
    assert.ok(await p.isVisible('#air-log'))
    await click('#air-discard')
    await click('#air-open')
    console.log('Log fallback without MediaRecorder passed')
    assert.deepEqual(errors, [])
    console.log('Manual stop, denial, hand model startup and stream release on switch passed')
  } finally {
    await b.close()
  }
})()
