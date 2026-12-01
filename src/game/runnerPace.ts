export const ENTRY_SPEED = 15.25
export const CRUISE_SPEED = 19
export const MAX_SPEED = 35
export const SPEED_STEP_DISTANCE = 430
const ENTRY_SECONDS = 7.5

export function getRunnerSpeed(seconds: number, distance: number) {
  const phase = Math.min(1, Math.max(0, seconds / ENTRY_SECONDS))
  const ease = phase * phase * (3 - 2 * phase)
  const base = ENTRY_SPEED + (CRUISE_SPEED - ENTRY_SPEED) * ease
  return Math.min(MAX_SPEED, base + distance / SPEED_STEP_DISTANCE)
}
