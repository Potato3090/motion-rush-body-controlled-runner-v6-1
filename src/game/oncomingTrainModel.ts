interface Bounds {
  minZ: number
  maxZ: number
}

export const ONCOMING_EXTRA_TRAVEL = 0.53

/** Distance the player travels before first and last contact with this vehicle. */
export function getEncounterWindow(bounds: Bounds, playerZ: number, extraTravel: number) {
  const relativeSpeed = 1 + extraTravel
  return {
    entry: (playerZ - bounds.maxZ) / relativeSpeed,
    exit: (playerZ - bounds.minZ) / relativeSpeed,
  }
}

/** Reserved range in track space, once ordinary track movement is removed. */
export function getTrainReservation(bounds: Bounds, despawnZ: number) {
  const exit = getEncounterWindow(bounds, despawnZ, ONCOMING_EXTRA_TRAVEL).exit
  return { minZ: bounds.minZ, maxZ: bounds.maxZ + Math.max(0, exit) * ONCOMING_EXTRA_TRAVEL }
}

export function windowsOverlap(
  a: ReturnType<typeof getEncounterWindow>,
  b: ReturnType<typeof getEncounterWindow>,
  clearance: number,
) {
  return a.entry <= b.exit + clearance && b.entry <= a.exit + clearance
}
