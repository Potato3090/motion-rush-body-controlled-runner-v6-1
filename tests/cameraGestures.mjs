import assert from 'node:assert/strict'
import { CameraGestures, isCalibrationPose } from '../.control-test-build/gestureModel.js'
import { estimateDistanceScale, removePerspectiveScale, resolveAbsoluteLane } from '../.control-test-build/poseControlModel.js'
import { formatBoardCooldown } from '../.control-test-build/boardModel.js'

const neutral = {
  0: [.5, .42], 11: [.57, .51], 12: [.43, .51], 13: [.59, .63], 14: [.41, .63],
  15: [.60, .75], 16: [.40, .75], 23: [.55, .72], 24: [.45, .72],
}
const pose = (overrides = {}, scale = 1) => {
  const values = []
  for (const [index, [x, y]] of Object.entries({ ...neutral, ...overrides })) {
    values[index] = { x: .5 + (x - .5) * scale, y: .5 + (y - .5) * scale, visibility: .95 }
  }
  return values
}
const leftT = { 13: [.67, .51], 15: [.78, .51] }
const rightT = { 14: [.33, .51], 16: [.22, .51] }
const fullT = { ...leftT, ...rightT }
const armsUp = { 13: [.575, .419], 14: [.425, .419], 15: [.575, .306], 16: [.425, .306] }
const clapOpen = { 13: [.627, .421], 14: [.373, .421], 15: [.62, .32], 16: [.38, .32] }
const clapTouch = { 13: [.583, .432], 14: [.417, .432], 15: [.519, .336], 16: [.481, .336] }

function sequence(model, status, frames, idle = 0, scale = 1) {
  return frames.flatMap((overrides, i) => {
    const { command } = model.update(pose(overrides, scale), 1, .21 * scale, 33 * i + idle, status)
    return command ? [command] : []
  })
}

for (const scale of [.65, 1, 1.45]) {
  const gestures = new CameraGestures()
  const repeated = (position, times = 24) => Array(times).fill(position)
  assert.equal(isCalibrationPose(pose(fullT, scale), 1, .21 * scale), true)
  assert.equal(isCalibrationPose(pose(leftT, scale), 1, .21 * scale), false)
  assert.equal(isCalibrationPose(pose(armsUp, scale), 1, .21 * scale), false)
  const menuGestures = new CameraGestures()
  assert.deepEqual(sequence(menuGestures, 'menu', repeated(fullT), 10, scale), [])
  assert.deepEqual(sequence(menuGestures, 'menu', repeated(armsUp), 1000, scale), ['start'])
  assert.deepEqual(sequence(menuGestures, 'countdown', repeated(armsUp), 2000, scale), [])
  assert.deepEqual(sequence(menuGestures, 'playing', repeated(fullT), 3000, scale), [])
  assert.deepEqual(sequence(gestures, 'playing', repeated(leftT), 1000, scale), ['pause'])
  assert.deepEqual(sequence(gestures, 'paused', repeated(leftT), 2300, scale), [])
  assert.deepEqual(sequence(gestures, 'paused', repeated(rightT), 3300, scale), ['resume'])
  assert.deepEqual(sequence(gestures, 'playing', repeated(rightT), 4300, scale), [])
  assert.deepEqual(sequence(gestures, 'playing', [{}, clapOpen, clapTouch, ...repeated(clapTouch), {}, clapOpen, clapTouch], 5400, scale),
    ['board', 'board'])
  assert.deepEqual(sequence(gestures, 'playing', [{}, clapOpen, { 15: [.52,.43], 16: [.48,.43] }], 7600, scale), [],
    'clapping around the face must not activate the board')
  assert.deepEqual(sequence(gestures, 'playing', repeated(armsUp), 8000, scale), [],
    'two hands held apart are not a clap')
  assert.deepEqual(sequence(gestures, 'gameover', [...repeated(armsUp), {}, ...repeated(clapTouch)], 9300, scale), [],
    'a pose held before the end or touching hands does not restart')
  assert.deepEqual(sequence(gestures, 'gameover', [{}, ...repeated(armsUp)], 11300, scale), ['restart'])
}

const perspective = { shoulderWidth: .16, hipWidth: .12 }
let distanceScale = 1
for (const actual of [.60, .72, 1.35, 1.7, 1]) {
  for (let frame = 0; frame < 5; frame += 1) {
    distanceScale = estimateDistanceScale(.16 * actual, .12 * actual, perspective, distanceScale)
  }
  const normalizedX = (groundX) => removePerspectiveScale(.5 + (groundX - .5) * actual, distanceScale)
  const normalizedY = (groundY) => removePerspectiveScale(.5 + (groundY - .5) * actual, distanceScale)
  assert.ok(Math.abs(normalizedY(.35) - .35) < .001, 'distance change cannot appear as vertical motion')
  assert.equal(resolveAbsoluteLane(normalizedX(.58) - .58, 1), 1)
  assert.equal(resolveAbsoluteLane(normalizedX(.66) - .58, 1), 2)
  assert.equal(resolveAbsoluteLane(normalizedX(.50) - .58, 1), 0)
}
assert.ok(Math.abs(estimateDistanceScale(.16, .08, perspective, 1) - 1) < .04, 'one narrowed torso segment should not fake depth')

assert.equal(formatBoardCooldown(91000, 1000), '1:30')
assert.equal(formatBoardCooldown(91000, 90999), '0:01')
assert.equal(formatBoardCooldown(91000, 91000), null)
assert.equal(formatBoardCooldown(0, 1000), null, 'a fresh run is ready immediately')
console.log('Camera gestures, distance compensation, and board cooldown passed')
