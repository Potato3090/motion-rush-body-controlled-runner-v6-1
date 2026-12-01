import * as THREE from 'three'
import { JUMP_ASCENT_GRAVITY, JUMP_DESCENT_GRAVITY, JUMP_INITIAL_VELOCITY, LANDING_TOTAL_DURATION } from './jumpMotion'
import { ENTRY_SPEED, MAX_SPEED } from './runnerPace'

const groundClips = ['Run', 'Sprint', 'Crouch'] as const
const clipNames = ['Idle', ...groundClips, 'Jump', 'Land', 'Ride', 'RideLow'] as const
type RunnerClip = typeof clipNames[number]
type RunnerState = Exclude<RunnerClip, 'Sprint'>

// Travel per complete two-step cycle, in track units. Longer strides absorb
// part of the pace increase before the feet have to turn over faster.
const JOG_CYCLE_DISTANCE = 7.0
const SPRINT_CYCLE_DISTANCE = 10.1

const standardJumpDuration = JUMP_INITIAL_VELOCITY / JUMP_ASCENT_GRAVITY +
  JUMP_INITIAL_VELOCITY / Math.sqrt(JUMP_ASCENT_GRAVITY * JUMP_DESCENT_GRAVITY)

export class RunnerAnimation {
  private readonly mixer: THREE.AnimationMixer
  private readonly actions: Record<RunnerClip, THREE.AnimationAction>
  private gaitPhase = 0
  state: RunnerState = 'Idle'

  constructor(private readonly root: THREE.Object3D, clips: readonly THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root)
    const getAction = (name: RunnerClip) => {
      const clip = clips.find((item) => item.name === name)
      if (!clip) throw new Error(`The Blender runner is missing its '${name}' action`)
      const action = this.mixer.clipAction(clip).play()
      action.setEffectiveWeight(0)
      return action
    }
    this.actions = {
      Idle: getAction('Idle'),
      Run: getAction('Run'),
      Sprint: getAction('Sprint'),
      Jump: getAction('Jump'),
      Crouch: getAction('Crouch'),
      Land: getAction('Land'),
      Ride: getAction('Ride'),
      RideLow: getAction('RideLow'),
    }
    for (const name of clipNames) {
      this.actions[name].paused = name !== 'Idle' && name !== 'Ride' && name !== 'RideLow'
    }
    this.reset()
  }

  get phase() {
    const action = this.actions[this.state]
    return action.time / action.getClip().duration
  }

  reset() {
    this.state = 'Idle'
    this.gaitPhase = 0
    for (const name of clipNames) {
      this.actions[name].time = 0
      this.actions[name].setEffectiveWeight(name === 'Idle' ? 1 : 0)
    }
    this.mixer.update(0)
  }

  update(delta: number, state: RunnerState, travel = 0, jumpElapsed = 0, landingElapsed = 0) {
    this.state = state
    const pace = delta > 0 ? travel / delta : 0
    const sprint = THREE.MathUtils.smoothstep(pace, ENTRY_SPEED, MAX_SPEED)
    if (state !== 'Idle' && state !== 'Jump') {
      const cycleDistance = THREE.MathUtils.lerp(JOG_CYCLE_DISTANCE, SPRINT_CYCLE_DISTANCE, sprint)
      this.gaitPhase = (this.gaitPhase + travel / cycleDistance) % 1
    }
    for (const name of groundClips) {
      const action = this.actions[name]
      action.time = this.gaitPhase * action.getClip().duration
    }
    if (state === 'Jump') {
      this.actions.Jump.time = Math.min(0.998, jumpElapsed / standardJumpDuration) *
        this.actions.Jump.getClip().duration
    } else if (state === 'Land') {
      this.actions.Land.time = Math.min(0.998, landingElapsed / LANDING_TOTAL_DURATION) *
        this.actions.Land.getClip().duration
    }

    const blend = 1 - Math.exp(-delta * (state === 'Land' ? 39 : state === 'Jump' ? 32 : 20))
    for (const name of clipNames) {
      const action = this.actions[name]
      const target = state === 'Run' && (name === 'Run' || name === 'Sprint')
        ? (name === 'Run' ? 1 - sprint : sprint)
        : Number(name === state)
      const weight = THREE.MathUtils.lerp(action.getEffectiveWeight(), target, blend)
      action.setEffectiveWeight(Math.abs(weight - target) < 0.0001 ? target : weight)
    }
    this.mixer.update(delta)
  }

  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.root)
  }
}
