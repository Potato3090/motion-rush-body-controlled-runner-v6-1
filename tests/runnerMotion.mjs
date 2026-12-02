import assert from 'node:assert/strict'
import {
  JUMP_ASCENT_GRAVITY,
  JUMP_CLEARANCE_HEIGHT,
  JUMP_DESCENT_GRAVITY,
  JUMP_INITIAL_VELOCITY,
  LANDING_RECOVERY_DURATION,
  LANDING_SQUASH_DURATION,
  LANDING_TOTAL_DURATION,
  MAX_FALL_SPEED,
  createGroundedJumpMotion,
  getJumpPhase,
  getLandingCompression,
  stepJumpMotion,
  tryStartJump,
} from '../.control-test-build/jumpMotion.js'
import {
  getRouteSurfaceHeight,
  ROUTE_RAMP_LENGTH,
  ROUTE_ROOF_HEIGHT,
} from '../.control-test-build/runnerRouteModel.js'

function simulateJump(fps) {
  const delta = 1 / fps
  let state = tryStartJump(createGroundedJumpMotion()).state
  let elapsed = 0
  let maxHeight = 0
  let apexTime = 0
  let safeTime = 0
  let maxFallSpeed = 0
  let sawTakeoff = false
  let sawRising = false
  let sawApex = false
  let sawFalling = false

  while (state.airborne && elapsed < 2) {
    const phase = getJumpPhase(state)
    sawTakeoff ||= phase === 'takeoff'
    sawRising ||= phase === 'rising'
    sawApex ||= phase === 'apex'
    sawFalling ||= phase === 'falling'
    if (state.height > maxHeight) {
      maxHeight = state.height
      apexTime = elapsed
    }
    if (state.height > JUMP_CLEARANCE_HEIGHT) safeTime += delta
    maxFallSpeed = Math.max(maxFallSpeed, -state.velocity)
    state = stepJumpMotion(state, delta).state
    elapsed += delta
  }

  return {
    fps,
    apexTime,
    maxHeight,
    airtime: elapsed,
    safeTime,
    maxFallSpeed,
    phases: { sawTakeoff, sawRising, sawApex, sawFalling },
  }
}

assert.equal(JUMP_INITIAL_VELOCITY, 11.6)
assert.equal(JUMP_ASCENT_GRAVITY, 34.5)
assert.equal(JUMP_DESCENT_GRAVITY, 45)
assert.ok(JUMP_DESCENT_GRAVITY > JUMP_ASCENT_GRAVITY, 'descent must be more forceful than ascent')

const grounded = createGroundedJumpMotion()
const firstRequest = tryStartJump(grounded)
assert.equal(firstRequest.started, true)
const repeatedRequest = tryStartJump(firstRequest.state)
assert.equal(repeatedRequest.started, false, 'an airborne jump cannot restart')
assert.deepEqual(repeatedRequest.state, firstRequest.state)

const elevatedTakeoff = 3.25
let elevatedState = tryStartJump(createGroundedJumpMotion(), elevatedTakeoff).state
let previousWorldHeight = elevatedTakeoff
let passedRoofEnd = false
while (elevatedState.airborne && elevatedState.elapsed < 2) {
  const surfaceBelow = elevatedState.elapsed < 0.12 ? elevatedTakeoff : 0
  const step = stepJumpMotion(elevatedState, 1 / 60, surfaceBelow)
  elevatedState = step.state
  if (elevatedState.airborne) {
    const worldHeight = elevatedState.takeoffHeight + elevatedState.height
    assert.ok(worldHeight <= previousWorldHeight + JUMP_INITIAL_VELOCITY / 60 + 0.01)
    if (surfaceBelow === 0) {
      assert.ok(
        worldHeight > elevatedState.height + 3,
        'losing an elevated support must not remove its world-space takeoff height',
      )
      passedRoofEnd = true
    }
    previousWorldHeight = worldHeight
  }
}
assert.equal(passedRoofEnd, true)
assert.equal(elevatedState.airborne, false, 'an elevated jump must eventually land on the ground')

const rampTakeoff = 1.37
let rampState = tryStartJump(createGroundedJumpMotion(), rampTakeoff).state
for (let index = 0; index < 18; index += 1) {
  rampState = stepJumpMotion(rampState, 1 / 60, 0).state
}
assert.equal(rampState.airborne, true)
assert.ok(
  rampState.takeoffHeight + rampState.height > rampTakeoff,
  'a ramp jump must preserve its exact takeoff surface height in world space',
)

let transferState = tryStartJump(createGroundedJumpMotion(), elevatedTakeoff).state
let landedOnNearbyRoof = false
while (transferState.airborne && transferState.elapsed < 2) {
  const landingSurface = transferState.elapsed < 0.5 ? 0 : 3.1
  const step = stepJumpMotion(transferState, 1 / 120, landingSurface)
  transferState = step.state
  landedOnNearbyRoof ||= step.landed
}
assert.equal(landedOnNearbyRoof, true, 'descending feet must land when they cross a nearby roof')

const descending = {
  takeoffHeight: 0, height: 2.49, velocity: -0.5, airborne: true, elapsed: 0.39,
}
const rampToRoof = (fraction) => {
  const height = Math.min(2.5, 2.44 + fraction * 0.12)
  return { height, lane: 1, kind: height < 2.5 ? 'ramp' : 'roof' }
}
assert.equal(stepJumpMotion(descending, 0.05, 2.5).landed, false, 'a final-frame roof sample misses the ramp')
const sweptLanding = stepJumpMotion(descending, 0.05, 0, rampToRoof)
assert.ok(sweptLanding.landed && sweptLanding.landedAt < 1, 'land during the sweep that reaches the roof')
assert.equal(stepJumpMotion({ ...descending, velocity: 4 }, 0.05, 0, rampToRoof).landed, false)
const trainFront = (fraction) => fraction < 0.5
  ? { height: 0, lane: 1, kind: 'ground' }
  : { height: 3, lane: 1, kind: 'roof' }
assert.equal(stepJumpMotion(descending, 0.05, 0, trainFront).landed, false,
  'a vertical train front cannot lift descending feet from below the roof')
const rampSide = (fraction) => fraction < 0.5
  ? { height: 0, lane: 0, kind: 'ground' }
  : { height: 2.2, lane: 1, kind: 'ramp' }
assert.equal(stepJumpMotion({ ...descending, height: 1.3 }, 0.05, 0, rampSide).landed, false,
  'a ramp entered from the side above the feet remains a side contact')

for (const [speed, takeoffGap] of [[15.25, 1.3], [19, 3], [35, 1], [35, 9]]) {
  for (const fps of [20, 30, 60, 120]) {
    const delta = 1 / fps
    let jump = tryStartJump(grounded).state
    let landing
    for (let frame = 0; frame < fps && jump.airborne; frame += 1) {
      const sampleRamp = (fraction) => {
        const distanceToRamp = takeoffGap - speed * (frame + fraction) * delta
        const height = getRouteSurfaceHeight(
          distanceToRamp, 0, -ROUTE_RAMP_LENGTH, -38, -38 - ROUTE_RAMP_LENGTH, ROUTE_ROOF_HEIGHT,
        )
        return { height, lane: 1, kind: height === 0 ? 'ground' : height === ROUTE_ROOF_HEIGHT ? 'roof' : 'ramp' }
      }
      const step = stepJumpMotion(jump, delta, 0, sampleRamp)
      jump = step.state
      if (step.landed) landing = sampleRamp(step.landedAt)
      else assert.ok(jump.height >= sampleRamp(1).height - 1e-6, 'the runner stays above the ramp')
    }
    assert.equal(landing?.kind, 'ramp', `lands on the incline at ${speed} m/s and ${fps} FPS`)
  }
}

const belowGround = { ...descending, height: -0.02 }
assert.equal(stepJumpMotion(belowGround, 1 / 60).landed, true, 'exposed ground catches a missed landing')

const simulations = [30, 60, 120].map(simulateJump)
for (const simulation of simulations) {
  assert.ok(simulation.apexTime >= 0.31 && simulation.apexTime <= 0.37, `apex timing at ${simulation.fps} FPS`)
  assert.ok(simulation.maxHeight >= 1.88 && simulation.maxHeight <= 2.02, `peak height at ${simulation.fps} FPS`)
  assert.ok(simulation.airtime >= 0.6 && simulation.airtime <= 0.68, `airtime at ${simulation.fps} FPS`)
  assert.ok(simulation.safeTime >= 0.4, `obstacle-clearance window at ${simulation.fps} FPS`)
  assert.ok(simulation.maxFallSpeed <= MAX_FALL_SPEED + 1e-9)
  assert.deepEqual(simulation.phases, {
    sawTakeoff: true,
    sawRising: true,
    sawApex: true,
    sawFalling: true,
  })
}
assert.ok(Math.max(...simulations.map((item) => item.maxHeight)) - Math.min(...simulations.map((item) => item.maxHeight)) < 0.02)
assert.ok(Math.max(...simulations.map((item) => item.airtime)) - Math.min(...simulations.map((item) => item.airtime)) < 0.04)

let landedState = firstRequest.state
while (landedState.airborne) landedState = stepJumpMotion(landedState, 1 / 60).state
assert.equal(tryStartJump(landedState).started, true, 'landing must allow a new jump')

assert.equal(getLandingCompression(-0.01), 0)
assert.ok(getLandingCompression(LANDING_SQUASH_DURATION * 0.9) > 0.9)
assert.ok(getLandingCompression(LANDING_SQUASH_DURATION + LANDING_RECOVERY_DURATION * 0.5) < 0.3)
assert.equal(getLandingCompression(LANDING_TOTAL_DURATION), 0)

console.log('Runner jump motion: all acceptance checks passed.')
console.log(JSON.stringify(simulations))
