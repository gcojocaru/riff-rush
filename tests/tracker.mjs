import assert from 'node:assert/strict'
import { Strokes } from '../highway/air/tracker.mjs'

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
