const authoredHeight = 4.14
const visualScale = 0.53

export const PLAYER_CHARACTER = {
  authoredHeight,
  authoredFootLevel: 0,
  visualScale,
  visualHeight: authoredHeight * visualScale,
  visualFootOffset: 0.025,
  neutralWidth: 1.78,
  maxFrameDelta: 0.05,
  crouchBlendRate: 24,
  crouchPelvisDrop: 0.85,
  actionBlendRate: 20,
} as const

export function damp(current: number, target: number, rate: number, delta: number): number {
  const safeDelta = Math.min(PLAYER_CHARACTER.maxFrameDelta, Math.max(0, delta))
  return current + (target - current) * (1 - Math.exp(-rate * safeDelta))
}

export function getJumpShadowHeightRatio(jumpHeight: number): number {
  if (!Number.isFinite(jumpHeight)) return 0
  return Math.min(1, Math.max(0, jumpHeight / 2))
}
