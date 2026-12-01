export const BOARD_COOLDOWN_MS = 90_000
export const BOARD_DURATION = 26
export const BOARD_SPEED_FACTOR = 1.12
export const BOARD_RECOVERY_SECONDS = 1.1

export function formatBoardCooldown(readyAt: number, now: number) {
  const seconds = Math.max(0, Math.ceil((readyAt - now) / 1000))
  return seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : null
}
