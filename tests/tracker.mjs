import assert from 'node:assert/strict'
import { Strokes, TipDetector } from '../highway/air/tracker.mjs'

function play(frames, lift = 0.085) {
  const tracker = new Strokes()
  return frames.map(
    ([ms, y]) => tracker.update(y == null ? [] : [{ x: 0.5, y, color: 3 }], ms, 0.64, lift)[0],
  )
}

const rolls = play([
  [0, 0.46],
  [40, 0.67],
  [95, 0.58],
  [151, 0.68],
])
assert.equal(rolls.filter((p) => p.hit).length, 2, 'short rebound')
assert.ok(rolls[3].crossing > 95 && rolls[3].crossing < 151)
const braking = play([
  [0, 0.45],
  [33, 0.6],
  [66, 0.63],
  [99, 0.638],
  [132, 0.641],
])
assert.ok(braking.at(-1).hit, 'braking before the line')
assert.equal(
  play([
    [0, 0.53],
    [100, 0.55],
    [200, 0.57],
    [300, 0.59],
    [400, 0.61],
    [500, 0.63],
    [600, 0.65],
  ]).at(-1).event,
  'too slow',
)
assert.equal(
  play([
    [0, 0.45],
    [40, 0.68],
    [70, 0.57],
    [99, 0.69],
  ]).at(-1).event,
  'too soon',
)
assert.equal(
  play([
    [0, 0.43],
    [45, 0.71],
    [135, 0.63],
    [185, 0.65],
    [220, 0.68],
  ]).filter((p) => p.hit).length,
  1,
)
assert.equal(
  play([
    [0, 0.61],
    [50, 0.69],
  ]).at(-1).event,
  'lift higher',
)
assert.ok(
  play(
    [
      [0, 0.61],
      [50, 0.69],
    ],
    0.044,
  ).at(-1).hit,
)
assert.ok(
  play([
    [0, 0.4],
    [50, null],
    [100, 0.7],
  ]).at(-1).hit,
)
assert.equal(
  play([
    [0, 0.4],
    [50, null],
    [250, 0.7],
  ]).at(-1).event,
  'started low',
)
assert.equal(
  play(
    [
      [0, 0.4],
      [50, 0.67],
      [90, 0.56],
      [150, 0.71],
    ],
    0.145,
  ).at(-1).event,
  'lift higher',
)
console.log('Rebounds, short strokes, slowing swings, jitter, cooldown and tracking gaps passed')
const pair = new Strokes()
const tips = (l, r) => [
  { x: 0.42, y: l, color: 3 },
  { x: 0.58, y: r, color: 3 },
]
pair.update(tips(0.25, 0.68), 0, 0.64, 0.085)
assert.ok(pair.update(tips(0.68, 0.25).reverse(), 50, 0.64, 0.085)[1].hit, 'alternating identical tips')

// A bright stationary tip should not crowd out a small, warm-lit moving one.
const width = 448,
  height = 201
const data = new Uint8ClampedArray(width * height * 4)
function patch(x, y, w, h, rgb) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set(rgb, 4 * (j * width + i))
}
patch(0, 0, width, height, [190, 164, 85])
patch(300, 60, 14, 12, [45, 166, 217])
patch(288, 79, 5, 8, [37, 123, 190])
patch(55, 93, 6, 4, [85, 124, 109])
patch(208, 77, 15, 12, [159, 172, 175])
patch(129, 98, 16, 12, [44, 151, 49])
const detector = new TipDetector()
for (const profile of [195, 'blue']) {
  const tips = detector.detect({ data, width, height }, profile)
  assert.equal(tips.length, 2)
  assert.ok(tips.some((p) => p.x < 0.15 && p.y < 0.5))
  assert.ok(tips.some((p) => p.x > 0.65))
}
assert.equal(detector.detect({ data, width, height }, 285).length, 0)

const cap = (x, y, span = 0.025) => ({ x, y, span, color: 3 })
function twoFrames(from, to, delay) {
  const s = new Strokes()
  s.update([from], 0, 0.64, 0.085)
  s.update([], 60, 0.64, 0.085)
  return s.update([to], delay, 0.64, 0.085)[0]
}
assert.ok(twoFrames(cap(0.8, 0.3), cap(0.81, 0.626), 100).hit, 'edge touched without crossing center')
assert.ok(!twoFrames(cap(0.8, 0.3), cap(0.81, 0.6), 100).hit, 'swing stopped short')
assert.ok(twoFrames(cap(0.55, 0.34, 0.018), cap(0.6, 0.7, 0.046), 100).hit, 'width changed with blur')
assert.ok(twoFrames(cap(0.11, 0.49), cap(0.09, 0.69), 185).hit, 'brief loss on a vertical stroke')
assert.ok(!twoFrames(cap(0.11, 0.49), cap(0.29, 0.69), 185).hit, 'unrelated tip after a gap')
assert.ok(!twoFrames(cap(0.11, 0.49), cap(0.09, 0.69), 240).hit, 'expired tip after a gap')
console.log('Warm light, grip rejection, cap edges, blur and occlusion passed')

// Check occlusion assistance separately from the normal color detector.
const { MotionAssist } = await import('../highway/air/tracker.mjs')
const { Soundcheck } = await import('../highway/air/soundcheck.mjs')
const assist = new MotionAssist()
const motion = new Strokes()
const image = { data, width, height }
patch(0, 0, width, height, [180, 140, 78])
patch(92, 99, 14, 10, [100, 119, 108])
const observed = [cap(0.22, 0.37)]
assist.recover(image, observed, [], 0)
motion.update(observed, 0, 0.64, 0.085)
assert.deepEqual(assist.recover(image, [], motion.tracks, 33), [], 'stationary teal background')
patch(92, 115, 14, 10, [100, 119, 108])
assert.deepEqual(detector.detect(image, 195), [])
const faded = assist.recover(image, [], motion.tracks, 60)
assert.equal(faded.length, 1)
assert.ok(faded[0].assisted)
motion.update(faded, 60, 0.64, 0.085)
const next = motion.update([cap(0.22, 0.72)], 100, 0.64, 0.085)
assert.ok(next[0].hit)
assert.deepEqual(assist.recover(image, [], motion.tracks, 301), [], 'expired weak track')
assert.deepEqual(assist.recover(image, [], [], 320), [], 'weak signal cannot start a track')

const fit = new Soundcheck()
let result
for (let i = 0; i < 4; i++) {
  const t = i * 400
  const sample = (y, dt) => fit.sample([{ slot: 0, x: 0.35, y }], t + dt)
  sample(0.4, 0)
  sample(0.42, 45)
  sample(i === 0 ? 0.89 : 0.64, 100)
  result = sample(0.42, 175)
}
assert.equal(result.height, 59)
assert.equal(result.lift, '.085')
assert.equal(fit.swings.length, 4)
console.log('Motion recovery, static background and natural reach calibration passed')
