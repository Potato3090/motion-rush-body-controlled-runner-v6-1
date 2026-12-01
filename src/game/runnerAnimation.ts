import * as THREE from 'three'
import { JUMP_ASCENT_GRAVITY, JUMP_DESCENT_GRAVITY, JUMP_INITIAL_VELOCITY, LANDING_TOTAL_DURATION } from './jumpMotion'
import { damp } from './playerCharacterModel'
import { CRUISE_SPEED } from './runnerPace'

const clipNames = ['Idle', 'Run', 'Jump', 'Crouch', 'Land'] as const
type RunnerClip = typeof clipNames[number]

const standardJumpDuration = JUMP_INITIAL_VELOCITY / JUMP_ASCENT_GRAVITY +
  JUMP_INITIAL_VELOCITY / Math.sqrt(JUMP_ASCENT_GRAVITY * JUMP_DESCENT_GRAVITY)

export class RunnerAnimation {
  private readonly mixer: THREE.AnimationMixer
  private readonly actions: Record<RunnerClip, THREE.AnimationAction>
  private cadence = 1
  state: RunnerClip = 'Idle'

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
      Jump: getAction('Jump'),
      Crouch: getAction('Crouch'),
      Land: getAction('Land'),
    }
    this.actions.Jump.paused = true
    this.actions.Land.paused = true
    this.reset('Idle')
  }

  get phase() {
    const action = this.actions[this.state]
    return action.time / action.getClip().duration
  }

  reset(state: 'Idle' | 'Run') {
    this.state = state
    this.cadence = 1
    for (const name of clipNames) {
      this.actions[name].time = 0
      this.actions[name].setEffectiveWeight(name === state ? 1 : 0)
    }
    this.mixer.update(0)
  }

  update(delta: number, state: RunnerClip, speed: number, jumpElapsed = 0, landingElapsed = 0) {
    this.state = state
    this.cadence = damp(this.cadence, Math.min(1.37, 0.94 + (speed - CRUISE_SPEED) * 0.019), 8, delta)
    this.actions.Run.setEffectiveTimeScale(this.cadence)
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
      const target = name === state ? 1 : 0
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
