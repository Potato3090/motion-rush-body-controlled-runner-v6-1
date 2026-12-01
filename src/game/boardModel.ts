export const BOARD_COOLDOWN_MS = 90_000
export const BOARD_DURATION = 26
export const BOARD_SPEED_FACTOR = 1.12
export const BOARD_RECOVERY_SECONDS = 1.1
const STORAGE_KEY = 'motion-rush-board-ready-at'

export function loadBoardReadyAt(now = Date.now()) {
  try {
    const value = Number(localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(value) && value > now && value <= now + BOARD_COOLDOWN_MS ? value : 0
  } catch {
    return 0
  }
}

export function storeBoardReadyAt(value: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(value))
  } catch {
    // The engine still enforces the cooldown while storage is unavailable.
  }
}

export function formatBoardCooldown(readyAt: number, now: number) {
  const seconds = Math.max(0, Math.ceil((readyAt - now) / 1000))
  return seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : null
}
