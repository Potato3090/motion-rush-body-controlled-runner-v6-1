export const JUMP_INITIAL_VELOCITY = 11.6
export const JUMP_ASCENT_GRAVITY = 34.5
export const JUMP_DESCENT_GRAVITY = 45
export const MAX_FALL_SPEED = 16.5
export const JUMP_CLEARANCE_HEIGHT = 1
export const TAKEOFF_POSE_DURATION = 0.08
export const LANDING_SQUASH_DURATION = 0.075
export const LANDING_RECOVERY_DURATION = 0.135
export const LANDING_TOTAL_DURATION = LANDING_SQUASH_DURATION + LANDING_RECOVERY_DURATION

const MAX_PHYSICS_STEP = 1 / 120

export type JumpPhase = 'grounded' | 'takeoff' | 'rising' | 'apex' | 'falling'

export interface JumpMotionState {
  /** World-space height of the runner's feet at the instant of takeoff. */
  takeoffHeight: number
  /** Vertical displacement from takeoffHeight. */
  height: number
  velocity: number
  airborne: boolean
  elapsed: number
}

export interface JumpRequestResult {
  state: JumpMotionState
  started: boolean
}

export interface JumpStepResult {
  state: JumpMotionState
  landed: boolean
  landedAt?: number
}

export function createGroundedJumpMotion(): JumpMotionState {
  return { takeoffHeight: 0, height: 0, velocity: 0, airborne: false, elapsed: 0 }
}

export function tryStartJump(
  state: JumpMotionState, takeoffHeight = 0, launchVelocity = JUMP_INITIAL_VELOCITY,
): JumpRequestResult {
  if (state.airborne) return { state, started: false }
  return {
    state: {
      takeoffHeight: Number.isFinite(takeoffHeight) ? takeoffHeight : 0,
      height: 0,
      velocity: launchVelocity,
      airborne: true,
      elapsed: 0,
    },
    started: true,
  }
}

/**
 * Advances the independent game jump using small fixed substeps. The bounded
 * substeps keep the arc stable across 30/60/120 FPS and short frame stalls.
 */
export function stepJumpMotion(
  state: JumpMotionState,
  deltaSeconds: number,
  landingSurfaceHeight = 0,
  sampleSurface?: (framePosition: number) => { height: number; lane: number; kind: 'ground' | 'ramp' | 'roof' },
): JumpStepResult {
  if (!state.airborne || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return { state, landed: false }
  }

  let height = state.height
  let velocity = state.velocity
  let elapsed = state.elapsed
  const frameTime = Math.min(deltaSeconds, 0.05)
  let remaining = frameTime
  const safeLandingSurfaceHeight = Number.isFinite(landingSurfaceHeight)
    ? landingSurfaceHeight
    : 0

  const initialSurface = sampleSurface?.(0)
  let previousFloor = initialSurface?.height ?? safeLandingSurfaceHeight
  let previousLane = initialSurface?.lane
  let previousKind = initialSurface?.kind
  while (remaining > 1e-8) {
    const step = Math.min(MAX_PHYSICS_STEP, remaining)
    const gravity = velocity > 0 ? JUMP_ASCENT_GRAVITY : JUMP_DESCENT_GRAVITY
    const nextVelocity = Math.max(-MAX_FALL_SPEED, velocity - gravity * step)
    const previousWorldHeight = state.takeoffHeight + height
    const nextHeight = height + (velocity + nextVelocity) * 0.5 * step
    const nextWorldHeight = state.takeoffHeight + nextHeight
    height = nextHeight
    velocity = nextVelocity
    elapsed += step
    remaining -= step

    const framePosition = 1 - remaining / frameTime
    const surface = sampleSurface?.(framePosition)
    const floor = surface?.height ?? safeLandingSurfaceHeight
    // A continuous incline may sweep through the feet between samples. A
    // train's vertical front or a high side entry must never teleport them up.
    const continuousRamp = surface && (
      (surface.kind === 'ramp' && floor < 0.35) ||
      (surface.lane === previousLane && previousFloor > 0 && floor > 0 &&
        (surface.kind === 'ramp' || previousKind === 'ramp') &&
        Math.abs(previousFloor - floor) < 0.4)
    )
    const previousGap = previousWorldHeight - (continuousRamp ? previousFloor : floor)
    const nextGap = nextWorldHeight - floor
    // An uphill ramp can close the gap even while the runner is still rising.
    // Ground also catches a runner coming out from beneath an elevated surface.
    const crossedSurface = previousGap >= -1e-6 && nextGap <= 1e-6 &&
      (continuousRamp ? nextGap < previousGap : velocity < 0)
    const reachedGround = floor === 0 && velocity < 0 && nextWorldHeight <= 0
    if (crossedSurface || reachedGround) {
      return { state: createGroundedJumpMotion(), landed: true, landedAt: framePosition }
    }
    previousFloor = floor
    previousLane = surface?.lane
    previousKind = surface?.kind
  }

  return {
    state: { takeoffHeight: state.takeoffHeight, height, velocity, airborne: true, elapsed },
    landed: false,
  }
}

export function getJumpPhase(state: JumpMotionState): JumpPhase {
  if (!state.airborne) return 'grounded'
  if (state.elapsed <= TAKEOFF_POSE_DURATION) return 'takeoff'
  if (state.velocity > 1.8) return 'rising'
  if (state.velocity >= -2.3) return 'apex'
  return 'falling'
}

export function getLandingCompression(landingElapsed: number): number {
  if (!Number.isFinite(landingElapsed) || landingElapsed < 0 || landingElapsed >= LANDING_TOTAL_DURATION) {
    return 0
  }
  if (landingElapsed < LANDING_SQUASH_DURATION) {
    const progress = landingElapsed / LANDING_SQUASH_DURATION
    return Math.sin(progress * Math.PI * 0.5)
  }
  const recovery = (landingElapsed - LANDING_SQUASH_DURATION) / LANDING_RECOVERY_DURATION
  return Math.max(0, (1 - recovery) ** 2)
}
