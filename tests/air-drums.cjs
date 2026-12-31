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
            else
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
    await click('[value="tips"]')
    await click('#air-start')
    await wait(() => $('air-detected').textContent.includes('2 tips'))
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
    await p.setViewportSize({ width: 390, height: 812 })
    await p.waitForTimeout(250)
    await snap('airMobile')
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
    await p.selectOption('#instrument', 'bass')
    await wait(() => ready && instrument === 'bass')
    assert.equal(await p.evaluate(() => cam.active), false)
    assert.equal(await p.locator('#air-open').isVisible(), false)
    assert.deepEqual(errors, [])
    console.log('Manual stop, denial, hand model startup and stream release on switch passed')
  } finally {
    await b.close()
  }
})()
