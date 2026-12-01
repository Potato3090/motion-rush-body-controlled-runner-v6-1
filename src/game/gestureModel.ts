import type { GameStatus } from './types'

export type CameraCommand = 'board' | 'start' | 'restart' | 'pause' | 'resume'
export interface PoseLandmark { x: number; y: number; visibility?: number; presence?: number }

interface GestureFrame {
  command: CameraCommand | null
  engaged: boolean
}

interface Point { x: number; y: number }
const HOLD_MS = { pause: 340, resume: 340, start: 560, restart: 560 } as const
const CLAP_WINDOW = 600

function point(landmarks: readonly PoseLandmark[], index: number, aspect: number): Point | undefined {
  const pos = landmarks[index]
  if (!pos || (pos.visibility ?? 1) < 0.53 || (pos.presence ?? 1) < 0.53 ||
    !Number.isFinite(pos.x) || !Number.isFinite(pos.y) ||
    pos.x < 0 || pos.x > 1 || pos.y < 0 || pos.y > 1) return
  return { x: pos.x * aspect, y: pos.y }
}

const separation = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function sideArm(shoulder: Point, elbow: Point, wrist: Point, side: number, scale: number) {
  return (elbow.x - shoulder.x) * side > .24 * scale &&
    (wrist.x - elbow.x) * side > .20 * scale &&
    Math.abs(elbow.y - shoulder.y) < .20 * scale &&
    Math.abs(wrist.y - shoulder.y) < .22 * scale
}

export function isCalibrationPose(landmarks: readonly PoseLandmark[], aspect: number, scale: number) {
  const [left, right, le, re, lw, rw] = [11, 12, 13, 14, 15, 16].map(index => point(landmarks, index, aspect))
  if (!left || !right || !le || !re || !lw || !rw) return false
  const side = left.x > right.x ? 1 : -1
  return Math.abs(left.y - right.y) < .20 * scale &&
    sideArm(left, le, lw, side, scale) && sideArm(right, re, rw, -side, scale)
}

function verticalArm(shoulder: Point, elbow: Point, wrist: Point, scale: number) {
  return shoulder.y - elbow.y > .31 * scale && elbow.y - wrist.y > .24 * scale &&
    Math.abs(elbow.x - shoulder.x) < .23 * scale &&
    Math.abs(wrist.x - elbow.x) < .25 * scale
}

export class CameraGestures {
  private phase?: GameStatus
  private held?: keyof typeof HOLD_MS
  private heldAt = 0
  private clapOpenedAt = -Infinity
  private clapLatched = false
  private issued = false
  private restartArmed = false
  private lastFrame = 0
  private lastReliableArms = 0

  reset() {
    this.phase = undefined
    this.held = undefined
    this.clapOpenedAt = -Infinity
    this.clapLatched = false
    this.issued = false
    this.restartArmed = false
    this.lastFrame = 0
    this.lastReliableArms = 0
  }

  update(landmarks: readonly PoseLandmark[], aspect: number, scale: number, now: number, status: GameStatus): GestureFrame {
    if (this.phase !== status) this.reset()
    else if (now - this.lastFrame > 300) {
      this.held = undefined
      this.clapOpenedAt = -Infinity
    }
    this.phase = status
    this.lastFrame = now
    if (status !== 'menu' && status !== 'playing' && status !== 'paused' && status !== 'gameover') {
      return { command: null, engaged: false }
    }
    const [left, right, le, re, lw, rw] = [11, 12, 13, 14, 15, 16].map(index => point(landmarks, index, aspect))
    if (!left || !right || !le || !re || !lw || !rw) {
      if (now - this.lastReliableArms > 105) {
        this.held = undefined
        this.clapOpenedAt = -Infinity
      }
      return { command: null, engaged: false }
    }
    this.lastReliableArms = now

    const nose = point(landmarks, 0, aspect)
    const headY = nose?.y ?? Math.min(left.y, right.y) - .27 * scale
    const wristsHigh = Math.max(lw.y, rw.y) < headY - .23 * scale
    const overheadPreparation = Math.max(lw.y, rw.y) < Math.min(left.y, right.y) - .18 * scale
    const wristGap = separation(lw, rw) / scale
    const lf = point(landmarks, 19, aspect)
    const rf = point(landmarks, 20, aspect)
    const handsValid = lf && rf && separation(lw, lf) < .48 * scale && separation(rw, rf) < .48 * scale
    const fingersAbove = handsValid && Math.max(lf.y, rf.y) < headY - .245 * scale
    const aboveHead = wristsHigh || (fingersAbove && Math.max(lw.y, rw.y) < headY - .045 * scale)
    const handGap = handsValid ? separation(lf, rf) / scale : wristGap
    const armDirection = left.x > right.x ? 1 : -1
    const leftOut = sideArm(left, le, lw, armDirection, scale)
    const rightOut = sideArm(right, re, rw, -armDirection, scale)
    const leftDown = lw.y - left.y > .30 * scale && le.y - left.y > .11 * scale
    const rightDown = rw.y - right.y > .30 * scale && re.y - right.y > .11 * scale

    if (status === 'gameover' && !overheadPreparation) this.restartArmed = true
    let pose: keyof typeof HOLD_MS | undefined
    if (status === 'playing' && leftOut && rightDown) pose = 'pause'
    else if (status === 'paused' && rightOut && leftDown) pose = 'resume'
    else if ((status === 'menu' || (status === 'gameover' && this.restartArmed)) &&
      wristsHigh && wristGap > .43 && handGap > .32 &&
      verticalArm(left, le, lw, scale) && verticalArm(right, re, rw, scale)) {
      pose = status === 'menu' ? 'start' : 'restart'
    }

    if (pose !== this.held) {
      this.held = pose
      this.heldAt = now
      this.issued = false
    }
    if (pose && !this.issued && now - this.heldAt >= HOLD_MS[pose]) {
      this.issued = true
      return { command: pose, engaged: true }
    }

    if (status === 'playing') {
      if (!overheadPreparation) {
        this.clapOpenedAt = -Infinity
        this.clapLatched = false
      } else if (aboveHead && Math.max(wristGap, handGap) >= .64) {
        if (!this.clapLatched) this.clapOpenedAt = now
      } else if (aboveHead && !this.clapLatched && now - this.clapOpenedAt <= CLAP_WINDOW &&
        ((fingersAbove && handGap < .21 && wristGap < .56) || (wristsHigh && wristGap < .28))) {
        this.clapLatched = true
        return { command: 'board', engaged: true }
      }
    }

    return { command: null, engaged: Boolean(pose) || overheadPreparation }
  }
}
