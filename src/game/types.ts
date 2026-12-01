import type { BodyPerspective } from './poseControlModel'
import type { PowerUpSnapshot } from './powerUpModel'

export type GameStatus = 'menu' | 'countdown' | 'playing' | 'paused' | 'gameover'

export type RunnerAction = 'left' | 'right' | 'jump' | 'slide' | 'board'

export type RunnerLane = 0 | 1 | 2

export type ControlMode = 'touch' | 'camera'

export interface GameSnapshot {
  score: number
  coins: number
  distance: number
  speed: number
  multiplier: number
  powerUps: PowerUpSnapshot[]
  oncomingLane: RunnerLane | null
  boardRemaining: number
  boardReadyAt: number
}

export interface PoseSignal {
  x: number
  y: number
  confidence: number
  lane: RunnerLane
  crouching: boolean
  jumpTriggered: boolean
}

export interface CalibrationBaseline extends BodyPerspective {
  centerX: number
  shoulderY: number
  torsoSize: number
}
