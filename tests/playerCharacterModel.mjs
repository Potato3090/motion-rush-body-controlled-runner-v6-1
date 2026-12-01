import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  PLAYER_CHARACTER,
  damp,
  getJumpShadowHeightRatio,
} from '../.control-test-build/playerCharacterModel.js'

assert.equal(PLAYER_CHARACTER.visualHeight, PLAYER_CHARACTER.authoredHeight * PLAYER_CHARACTER.visualScale)

let at30 = 0
for (let index = 0; index < 30; index += 1) at30 = damp(at30, 1, 20, 1 / 30)
let at60 = 0
for (let index = 0; index < 60; index += 1) at60 = damp(at60, 1, 20, 1 / 60)
assert.ok(Math.abs(at30 - at60) < 1e-9, 'exponential blends agree at 30 and 60 FPS')
assert.ok(damp(0, 1, 20, 1) < 0.64, 'resume spikes are capped to the maximum frame delta')
assert.equal(getJumpShadowHeightRatio(-0.5), 0)
assert.equal(getJumpShadowHeightRatio(Number.NaN), 0)
assert.equal(getJumpShadowHeightRatio(4), 1)

const asset = await readFile(new URL('../public/assets/motion-rush-runner.glb', import.meta.url))
const model = await new GLTFLoader().parseAsync(Uint8Array.from(asset).buffer, '')
const skins = []
model.scene.traverse((node) => {
  if (node.isSkinnedMesh) skins.push(node)
})
assert.ok(skins.length > 0, 'the runtime model keeps its Blender skin')
const { skeleton } = skins[0]
for (const name of ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'HandL', 'HandR', 'FootL', 'FootR']) {
  assert.ok(skeleton.getBoneByName(name), name)
}
const blendWeights = skins.some((skin) => [...skin.geometry.attributes.skinWeight.array]
  .some((value) => value > 0.05 && value < 0.95))
assert.ok(blendWeights, 'at least one vertex interpolates between bones')

assert.deepEqual(model.animations.map((clip) => clip.name).sort(), ['Crouch', 'Idle', 'Jump', 'Land', 'Ride', 'RideLow', 'Run', 'Sprint'])
const mixer = new AnimationMixer(model.scene)
const foot = skeleton.getBoneByName('FootL')
const head = skeleton.getBoneByName('Head')
const root = skeleton.getBoneByName('Root')
function sample(name, fraction) {
  mixer.stopAllAction()
  const clip = model.animations.find((item) => item.name === name)
  mixer.clipAction(clip).play()
  mixer.setTime(clip.duration * fraction)
  model.scene.updateMatrixWorld(true)
  return [head, foot, root].map((bone) => bone.getWorldPosition(new Vector3()))
}
const [headIdle, , rootIdle] = sample('Idle', 0)
const [headCrouch, , rootCrouch] = sample('Crouch', 0.35)
assert.ok(headCrouch.y < headIdle.y - 0.7, 'crouch brings down the rig')
assert.ok(rootIdle.distanceTo(rootCrouch) < 1e-5, 'gameplay owns world translation')
const [, plant] = sample('Run', 0.15)
const [, swing] = sample('Run', 0.74)
assert.ok(swing.y > plant.y + 0.35, 'the recovery foot lifts after push-off')
const [, crouchPlant] = sample('Crouch', 0.15)
const [, crouchSwing] = sample('Crouch', 0.74)
assert.ok(crouchSwing.y > crouchPlant.y + 0.22, 'the low run keeps stepping through the same contact phase')
const [, jogContact] = sample('Run', 0)
const [, sprintContact] = sample('Sprint', 0)
assert.ok(sprintContact.z < jogContact.z - 0.06, 'faster running reaches further forward')
for (const name of ['Run', 'Sprint', 'Crouch']) {
  const [, startFoot] = sample(name, 0)
  const [, endFoot] = sample(name, 0.999)
  assert.ok(startFoot.distanceTo(endFoot) < 0.025, `${name} loops without a foot position jump`)
}
const [rideHead, rideFoot] = sample('Ride', .1)
const [lowRideHead, lowRideFoot] = sample('RideLow', .55)
assert.ok(rideFoot.distanceTo(lowRideFoot) < .08, 'the board supports stationary feet through a duck')
assert.ok(lowRideHead.y < rideHead.y - .5, 'the rider can crouch on the deck')
const [headLand] = sample('Land', 0.32)
assert.ok(headLand.y < headIdle.y - 0.2, 'the runner absorbs the landing')
console.log('player rig, clips, foot recovery and character model tests passed')
