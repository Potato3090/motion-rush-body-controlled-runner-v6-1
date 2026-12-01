import * as THREE from 'three'
import cityModelUrl from '../assets/motion-rush-transit.glb?url'
import runnerModelUrl from '../assets/motion-rush-runner.glb?url'
import equipmentModelUrl from '../assets/motion-rush-equipment.glb?url'
import surfaceTextureUrl from '../assets/transit-surface.png?url'
import skyTextureUrl from '../assets/transit-sky.png?url'
import reflectionTextureUrl from '../assets/transit-reflection.png?url'
import { setStreamBand } from './worldPresentation'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  MATERIAL_ENVIRONMENT_RESPONSE_MAX,
  MATERIAL_RESPONSE_ATTRIBUTE,
} from './materialResponseModel'

export const SURFACE_TILE_ATTRIBUTE = 'surfaceTile'

type Axes = [number, number, number]

export interface TransitPlacement {
  asset: string
  position?: Axes
  scale?: Axes
  yaw?: number
}

function merge(parts: THREE.BufferGeometry[]) {
  const mesh = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  if (!mesh) throw new Error('Unable to combine the Blender model primitives')
  return mesh
}

function floatVectors(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const values = new Float32Array(attribute.count * 3)
  for (let vertex = 0; vertex < attribute.count; vertex += 1) {
    values[vertex * 3] = attribute.getX(vertex)
    values[vertex * 3 + 1] = attribute.getY(vertex)
    values[vertex * 3 + 2] = attribute.getZ(vertex)
  }
  return new THREE.BufferAttribute(values, 3)
}

/** One draw call per assembled model. Bake the Blender material parameters into
 * the city shader's existing per-vertex inputs without expanding indexed meshes. */
function flatten(root: THREE.Object3D) {
  const meshes: THREE.BufferGeometry[] = []
  const inverse = root.matrixWorld.clone().invert()
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return
    const source = node.geometry
    const geometry = new THREE.BufferGeometry()
    const position = source.getAttribute('position')
    geometry.setAttribute('position', floatVectors(position))
    geometry.setAttribute('normal', floatVectors(source.getAttribute('normal')))
    geometry.setIndex(source.index?.clone() ?? new THREE.Uint32BufferAttribute(
      Array.from({ length: position.count }, (_, index) => index),
      1,
    ))
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld))
    const { color, metalness, roughness, emissiveIntensity, emissive } = node.material
    const rgb = new Uint8Array(position.count * 3)
    const pbr = new Uint8Array(position.count * 4)
    const surfaceTiles = new Uint8Array(position.count * 2)
    const surfaceTile = node.material.userData.surfaceTile
    if (!Number.isInteger(surfaceTile) || surfaceTile < 0 || surfaceTile > 7) {
      throw new Error(`Invalid or missing surface tile for Blender material '${node.material.name}'`)
    }
    const detailStrength = node.material.userData.surfaceDetailStrength ?? 1
    const colorBytes = [color.r, color.g, color.b].map((value) => Math.round(value * 255))
    const materialBytes = [
      Math.round(roughness * 255),
      Math.round(metalness * 255),
      Math.round((0.65 + metalness * 0.6) / MATERIAL_ENVIRONMENT_RESPONSE_MAX * 255),
      emissive.getHex() ? Math.round(Math.min(1, emissiveIntensity) * 255) : 0,
    ]
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      surfaceTiles[vertex * 2] = surfaceTile
      surfaceTiles[vertex * 2 + 1] = Math.round(detailStrength * 255)
      rgb.set(colorBytes, vertex * 3)
      pbr.set(materialBytes, vertex * 4)
    }
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(rgb, 3, true))
    geometry.setAttribute(MATERIAL_RESPONSE_ATTRIBUTE, new THREE.Uint8BufferAttribute(pbr, 4, true))
    geometry.setAttribute(SURFACE_TILE_ATTRIBUTE, new THREE.Uint8BufferAttribute(surfaceTiles, 2))
    meshes.push(geometry)
  })
  const geometry = merge(meshes)
  geometry.name = root.name
  return geometry
}

export class TransitModels {
  private readonly models = new Map<string, THREE.BufferGeometry>()

  constructor(
    scenes: readonly THREE.Group[],
    readonly surfaceAtlas: THREE.Texture,
    readonly sky: THREE.Texture,
    readonly reflection: THREE.Texture,
    private readonly runner: THREE.Group,
    readonly runnerClips: readonly THREE.AnimationClip[],
  ) {
    for (const scene of scenes) {
      scene.updateMatrixWorld(true)
      for (const root of scene.children) {
        if (!root.name.startsWith('avatar-')) this.models.set(root.name, flatten(root))
      }
    }
  }

  createRunner() {
    const runner = cloneSkeleton(this.runner)
    runner.traverse((node) => {
      if (!(node instanceof THREE.SkinnedMesh)) return
      node.geometry = node.geometry.clone()
      node.material = Array.isArray(node.material)
        ? node.material.map((material) => material.clone())
        : node.material.clone()
      node.castShadow = true
      node.receiveShadow = true
      // The sampled action poses can extend beyond the neutral pose's bounds.
      node.frustumCulled = false
    })
    return runner
  }

  compose(placements: readonly TransitPlacement[]) {
    const transform = new THREE.Object3D()
    const meshes = placements.map(({ asset, position, yaw, scale }) => {
      const geometry = this.models.get(asset)?.clone()
      if (!geometry) throw new Error(`Blender model '${asset}' is missing`)
      transform.position.set(...(position ?? [0, 0, 0]))
      transform.rotation.y = yaw ?? 0
      transform.scale.set(...(scale ?? [1, 1, 1]))
      transform.updateMatrix()
      return geometry.applyMatrix4(transform.matrix)
    })
    const geometry = meshes.length === 1 ? meshes[0] : merge(meshes)
    setStreamBand(geometry)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }
}

let library: Promise<TransitModels> | undefined

export function loadTransitModels() {
  const textures = new THREE.TextureLoader()
  library ??= Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(cityModelUrl),
    new GLTFLoader().loadAsync(runnerModelUrl),
    new GLTFLoader().loadAsync(equipmentModelUrl),
    textures.loadAsync(surfaceTextureUrl),
    textures.loadAsync(skyTextureUrl),
    textures.loadAsync(reflectionTextureUrl),
  ]).then(([{ scene }, runner, equipment, surfaceAtlas, sky, reflection]) => {
    surfaceAtlas.anisotropy = 4
    for (const texture of [sky, reflection]) {
      texture.mapping = THREE.EquirectangularReflectionMapping
      texture.colorSpace = THREE.LinearSRGBColorSpace
      texture.minFilter = THREE.LinearFilter
      texture.generateMipmaps = false
    }
    return new TransitModels([scene, equipment.scene], surfaceAtlas, sky, reflection, runner.scene, runner.animations)
  })
    .catch((error: unknown) => {
      library = undefined
      throw error
    })
  return library
}
