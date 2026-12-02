import * as THREE from 'three'
import { CRUISE_SPEED, ENTRY_SPEED, MAX_SPEED, SPEED_STEP_DISTANCE, getRunnerSpeed } from './runnerPace'
import { applyWorldPresentation, createPresentationDepth, HORIZON_LIMIT, setStreamBand, type StreamBand } from './worldPresentation'
import { SURFACE_TILE_ATTRIBUTE, TransitModels, type TransitPlacement } from './transitModels'
import {
  getEncounterWindow,
  getTrainReservation,
  ONCOMING_EXTRA_TRAVEL,
  windowsOverlap,
} from './oncomingTrainModel'
import { JETPACK_HEIGHT, POGO_VELOCITY, POWER_UP_ORDER, PowerUps, type PowerUpKind } from './powerUpModel'
import {
  BOARD_COOLDOWN_MS,
  BOARD_DURATION,
  BOARD_RECOVERY_SECONDS,
  BOARD_SPEED_FACTOR,
} from './boardModel'
import { RunnerAnimation } from './runnerAnimation'
import type { CameraViewMode } from './presentationSettings'
import type { GameSnapshot, GameStatus, RunnerAction, RunnerLane } from './types'
import {
  JUMP_CLEARANCE_HEIGHT,
  LANDING_TOTAL_DURATION,
  createGroundedJumpMotion,
  getLandingCompression,
  stepJumpMotion,
  tryStartJump,
} from './jumpMotion'
import {
  PLAYER_CHARACTER,
  damp,
  getJumpShadowHeightRatio,
} from './playerCharacterModel'
import {
  areRoofHeightsCompatible,
  clearsTrainRoofTop,
  getRouteSurfaceHeight,
  isInsideLongitudinalRoofFootprint,
  isValidAdjacentRoofTransfer,
  resolveLandingSurfaceCandidate,
  resolveSurfaceTransition,
  ROUTE_RAMP_LENGTH,
  ROUTE_ROOF_HEIGHT,
  type SurfaceTransitionInput,
  type SurfaceTransitionKind,
  type SurfaceTransitionResult,
  type LandingSurfaceCandidate,
} from './runnerRouteModel'
import {
  RAMP_VISUAL_ANGLE_RADIANS,
  RAMP_VISUAL_SHELL,
} from './rampVisualModel'
import {
  READABILITY_PLACEMENT,
  chooseReadableCoinTrailLane,
  getCoinTrailPreferredLane,
  getCoinTrailStep,
} from './readabilityPlacement'
import {
  getTrainFormDimensions,
  PLAYER_TRAIN_SCALE,
  TRAIN_FORM,
} from './trainFormModel'
import {
  TRAIN_FRONT_SYSTEM,
  getTrainDirectionYaw,
  getTrainFrontFamily,
  getTrainWheelPlacements,
  type TrainDirection,
  type TrainFrontFamily,
} from './trainFrontModel'
import {
  TRAIN_LENGTH_SYSTEM,
  getTrainComposition,
  getTrainLongitudinalBounds,
  getTrainSpawnPreset,
  longitudinalBoundsOverlap,
  type TrainComposition,
  type TrainLengthPreset,
  type TrainModuleRole,
} from './trainLengthModel'
import {
  CITY_DEPTH,
  createCityDepthLayout,
  normalizeCitySeed,
  type CityDepthLayout,
} from './cityDepthModel'
import {
  BUILDING_FAMILIES,
  getBuildingFamilyId,
  getBuildingFamilyMetrics,
  getSkylineSilhouette,
  type BuildingFamilyId,
  type BuildingFamilyPreset,
} from './buildingMassingModel'
import {
  FACADE_FAMILIES,
  getFacadeFamily,
} from './buildingFacadeModel'
import {
  MATERIAL_FAMILIES,
  MATERIAL_ENVIRONMENT_RESPONSE_MAX,
  MATERIAL_RESPONSE_ATTRIBUTE,
} from './materialResponseModel'
import {
  EDGE_STANDARDS,
} from './geometryQualityModel.js'
import {
  TRACK_SYSTEM,
  getRailCenterlines,
  getSleeperPositions,
  getTrackDetailTileCenters,
  trackDetailIsVisible,
  trackDetailOverlapsFootprint,
} from './trackSystemModel.js'
import {
  HAZARD_VISUAL_FAMILIES,
  getHazardVisualFamily,
  hitsSlideBarrier,
} from './hazardVisualModel.js'
import {
  compositionHasTree,
  getPlantingLayout,
} from './vegetationModel.js'

type HazardKind = 'block' | 'jump' | 'slide'

interface TrainAssembly {
  group: THREE.Group
  frontModule: THREE.Mesh
  middleModules: THREE.InstancedMesh
  rearModule: THREE.Mesh
  connectors: THREE.InstancedMesh
  family: TrainFrontFamily
  preset: TrainLengthPreset
  composition: TrainComposition
  themeIndex: number
  direction: TrainDirection
  roofRoute: boolean
}

interface Hazard {
  group: THREE.Group
  visual: THREE.Mesh
  train: TrainAssembly
  kind: HazardKind
  lane: number
  hit: boolean
  variant: number
  direction: TrainDirection
  trainPreset: TrainLengthPreset
  active: boolean
  oncoming: boolean
  bounds: { minZ: number; maxZ: number }
}

interface Coin {
  mesh: THREE.Group
  lane: number
  collected: boolean
  baseY: number
  route?: RoofRoute
  localZ?: number
  magnetPull: number
  flight: boolean
}

interface RoofRoute {
  group: THREE.Group
  train: TrainAssembly
  lane: number
  theme: number
  direction: TrainDirection
  trainPreset: TrainLengthPreset
}

interface CoinBurst {
  group: THREE.Group
  velocities: THREE.Vector3[]
  age: number
}

interface ElevatedTransferSupport {
  active: boolean
  sourceLane: RunnerLane
  destinationLane: RunnerLane
  sourceSurface: number
  destinationSurface: number
  intermediateSurface: number
  startedDistance: number
}

interface RunnerEngineOptions {
  onSnapshot: (snapshot: GameSnapshot) => void
  onCrash: (snapshot: GameSnapshot) => void
  onCoin: () => void
  onPowerUp?: () => void
  onBoardBreak?: () => void
}

const LANES = [-3.15, 0, 3.15]
const TRACK_LENGTH = TRACK_SYSTEM.segmentLength
const TRACK_SEGMENTS = TRACK_SYSTEM.segmentCount
const PLAYER_Z = 5.5
const GROUND_COIN_TRAILS = 10
const GROUND_COIN_REAR_Z = 13
const AIR_COIN_COUNT = 19
const AIR_COIN_SPACING = 3.4
const AIR_COIN_HEIGHT = JETPACK_HEIGHT + 1.05
const MAGNET_RANGE = 10
const JETPACK_EXIT_GRACE = 0.65
const ROUTE_COIN_OFFSETS = [18.1, 16.4, 14.4, 10, 5, 0, -5, -10, -15, -18.2, -20.8, -22.8] as const
const TRAIN_ROOF_HEIGHT = ROUTE_ROOF_HEIGHT
const OBSTACLE_TRAIN_ROOF_HEIGHT = 3
const RAMP_LENGTH = ROUTE_RAMP_LENGTH
const ROUTE_UP_FRONT = 19
const ROUTE_UP_BACK = ROUTE_UP_FRONT - RAMP_LENGTH
const ROUTE_ROOF_BACK = -19
const ROUTE_DOWN_BACK = ROUTE_ROOF_BACK - RAMP_LENGTH
const ROUTE_RAMP_CENTERS = [
  (ROUTE_UP_FRONT + ROUTE_UP_BACK) / 2,
  (ROUTE_ROOF_BACK + ROUTE_DOWN_BACK) / 2,
] as const
const CHASE_CAMERA = {
  groundHeight: 5.85,
  positionZ: 15.1,
  lookHeight: 1.02,
  lookZ: -5.70,
  surfaceHeightFactor: 0.70,
  lateralPositionFactor: 0.51,
  portraitFov: 55,
  landscapeFov: 52,
} as const
const TRACK_RECYCLE_Z = CHASE_CAMERA.positionZ + TRACK_LENGTH / 2 + 1.5
const TRACK_DRESSING_FADE: StreamBand = [35, 75, 3]
const RUNNER_POV_CAMERA = {
  standingEyeHeight: 2.72,
  crouchingEyeHeight: 1.08,
  positionZ: PLAYER_Z - 0.04,
  lookDown: 4.45,
  lookDistance: 21,
  lateralFollowRate: 5.2,
  verticalFollowRate: 32,
} as const
const CAMERA_FAR = 180
const WORLD_WIDTH = {
  serviceOuterEdge: 16,
  buildingZoneOuterEdge: 23.5,
  outerServiceEdge: 32,
  cityGroundOuterEdge: 100,
  citySurfaceTop: 0.3,
  foundationDepth: 4.6,
  centralFoundationDepth: 3.6,
  outerWallThickness: 0.7,
  buildingFoundationPadding: 1.4,
  buildingFoundationLength: 8.2,
  buildingFoundationTop: 0.38,
} as const
const PEDESTRIAN_CORRIDOR = {
  platformInnerEdge: 5.95,
  platformOuterEdge: 8.03,
  sidewalkOuterEdge: 10.75,
  platformSlabBottom: -0.27,
  platformSurfaceTop: 0.64,
  platformCapThickness: 0.14,
  trackEdgeBandWidth: 0.22,
  safetyStripWidth: 0.3,
  cityTransitionFaceThickness: 0.04,
  sidewalkSlabBottom: 0.3,
  sidewalkSurfaceTop: 0.46,
  curbWidth: 0.24,
  curbFaceTop: 0.5,
  curbTop: 0.54,
  slabSeamSpacing: 6,
  slabSeamWidth: 0.035,
} as const
const SCENERY_SPACING = 13.5
const CITY_DEPTH_WORLD = {
  sidewalkOuterEdge: PEDESTRIAN_CORRIDOR.sidewalkOuterEdge,
  buildingZoneOuterEdge: WORLD_WIDTH.buildingZoneOuterEdge,
  outerServiceEdge: WORLD_WIDTH.outerServiceEdge,
  cityGroundOuterEdge: WORLD_WIDTH.cityGroundOuterEdge,
  segmentSpacing: SCENERY_SPACING,
  segmentCount: 24,
} as const
const OVERHEAD_GANTRY_HEIGHT = 11.85
const OVERHEAD_GANTRY_TRACK_OFFSET = -7.4
const OVERHEAD_GANTRY_COUNT = Math.floor(TRACK_SEGMENTS / 3)
const OVERHEAD_GANTRY_RECYCLE_Z = CHASE_CAMERA.positionZ + TRACK_LENGTH * 3
const ELEVATED_TRANSFER_MAX_DISTANCE = 12
const PROPORTIONS = {
  player: {
    visualScale: PLAYER_TRAIN_SCALE.visualScale,
    authoredHeight: PLAYER_TRAIN_SCALE.authoredHeight,
    shadowRadius: PLAYER_TRAIN_SCALE.contactShadowRadius,
  },
  train: {
    windowHeight: 0.84,
    doorHeight: 1.68,
  },
  building: {
    baseY: 0.34,
    floorHeight: 2.05,
    windowHeight: 1.08,
    windowDepth: 0.82,
    doorHeight: 1.95,
    roofThickness: 0.42,
    parapetHeight: 0.5,
  },
  overhead: {
    postRadiusTop: 0.18,
    postRadiusBottom: 0.25,
    postHeight: 12.2,
    beamHeight: 0.34,
    beamDepth: 0.32,
    wireThickness: 0.032,
    dropperThickness: 0.085,
  },
  bridge: {
    columnWidth: 1.05,
    columnDepth: 1.12,
    deckThickness: 1.08,
    deckDepth: 1.4,
  },
  gameplay: {
    rampWidth: RAMP_VISUAL_SHELL.width,
    rampThickness: RAMP_VISUAL_SHELL.deckThickness,
    rampEdgeHeight: RAMP_VISUAL_SHELL.edgeRailHeight,
  },
  props: {
    railingHeight: 1.78,
    railingPostWidth: 0.15,
    railingBarThickness: 0.12,
    lampHeight: 6,
    lampPostRadiusTop: 0.1,
    lampPostRadiusBottom: 0.14,
    planterHeight: 0.64,
  },
  vegetation: {
    shrubRadius: 0.82,
    flowerRadius: 0.19,
    soilPatchHeight: 0.055,
  },
  coin: {
    radius: 0.37,
    thickness: 0.1,
    rimRadius: 0.05,
    boltScale: 0.41,
  },
} as const
// Cosmetic reference height H; gameplay roots and collision surfaces remain in their original units.
const PLAYER_VISUAL_HEIGHT = PLAYER_CHARACTER.visualHeight

const TONAL_OUTPUT = {
  exposure: 0.71,
  hemisphereIntensity: 0.83,
  directionalIntensity: 3.52,
  rimIntensity: 0.20,
} as const

// A corridor-centered shadow frustum stays stable while the world recycles.
const LIGHTING_SHADOWS = {
  keyPosition: [24, 17, 15] as const,
  keyTarget: [0, 0, -10] as const,
  mobileMapSize: 1024,
  desktopMapSize: 2048,
  radius: 2.1,
  camera: {
    left: -26,
    right: 25,
    top: 25,
    bottom: -18,
    near: 1,
    far: 70,
  },
  bias: -0.00012,
  normalBias: 0.018,
  sceneryCasterNearZ: -30,
  sceneryCasterFarZ: 20,
  contactShadowOpacity: 0.29,
} as const

// Stage 6 keeps color authorship centralized while preserving the existing merged
// vertex-color and instancing paths. Semantic roles prevent background props from
// competing with rewards, hazards, traversable routes, or the runner.
const WORLD_PALETTE = {
  sky: {
    top: 0x1f82cb,
    middle: 0x55b8e7,
    horizon: 0xb1bdc8,
    skyline: [0x708ca4, 0x7894a7, 0x74899a, 0x849baa] as const,
    tunnel: 0x496c82,
  },
  neutral: {
    ink: 0x17283f,
    darkest: 0x253341,
    dark: 0x3f4a53,
    mid: 0x6d7479,
    light: 0xd4d2ca,
    cream: 0xf0eadf,
  },
  track: {
    foundation: 0x4a494e,
    ballast: 0x91887b,
    laneCenter: 0x706e72,
    laneOuter: 0x7b787a,
    railFoot: 0x454a50,
    rail: 0xcbd1d6,
    sleeper: 0x5e4a3f,
    fastener: 0x887b65,
    sideFoundationLeft: 0x59585d,
    sideFoundationRight: 0x555d62,
    platformSlab: 0xcbbca6,
    platformTop: 0xebe1cf,
    platformMarker: 0x9b8c72,
    platformEdge: 0x526977,
    sidewalkLeft: 0xd8cebc,
    sidewalkRight: 0xd0cdc1,
    serviceLeft: 0x6b6b70,
    serviceRight: 0x68757d,
    buildingGroundLeft: 0xb4a68d,
    buildingGroundRight: 0xaab49a,
    outerGroundLeft: 0x898270,
    outerGroundRight: 0x7d8877,
    cityGroundLeft: 0x958c7a,
    cityGroundRight: 0x87937f,
    crossingLeft: 0x636269,
    crossingRight: 0x5e686e,
    outerWallLeft: 0x4b535d,
    outerWallRight: 0x46545b,
  },
  infrastructure: {
    primary: 0x4d6675,
    secondary: 0x5c7280,
    cable: 0x78909d,
    railing: 0x496472,
    bridgeCool: 0x506b7c,
    bridgeWarm: 0x6b6963,
    signFace: 0xd8d3c8,
  },
  gameplay: {
    hazard: 0xe64c45,
    hazardLight: 0xf2ede3,
    hazardDark: 0x2a3947,
    warningLight: 0xff4a45,
    ramp: 0x176fce,
    rampHighlight: 0x3eb7cd,
    rampLight: 0xe9f2ed,
    rampSupport: 0x405f73,
    rampEdge: 0x104f7c,
    rampFoot: 0x314957,
  },
  reward: {
    gold: 0xf3b91f,
    rim: 0xffd455,
    face: 0xffefad,
    sparkle: 0xffdc67,
  },
  player: {
    primaryWarm: 0xf06d42,
    warmHighlight: 0xf39a62,
    darkNeutral: 0x17283f,
    lightNeutral: 0xf0eadf,
    coolTrim: 0x4db3c4,
    backpack: 0x4f4c86,
    skin: 0xb96b45,
  },
  vegetation: {
    trunk: 0x80533c,
    foliageDark: 0x3f8056,
    foliageMid: 0x5e995f,
    foliageLight: 0x8abd6d,
    blossom: 0xc98291,
    shrub: 0x579160,
  },
  props: {
    planterWarm: 0x927b70,
    planterCool: 0x697f7d,
    lamp: 0x455f6d,
    lampGlobe: 0xe3d4a7,
    bannerIndigo: 0x70658d,
    bannerTerracotta: 0xaa6c55,
  },
  effects: {
    landing: 0xbfe7e6,
    contactShadow: 0x0d0920,
  },
} as const

// Stage 24 atmosphere is tied to the real streamed-world extent: the near edge
// begins after six scenery segments, while the far edge sits just beyond the
// far-city recycle boundary and comfortably inside the 500-unit camera plane.
const ATMOSPHERE = {
  fogNear: 50,
  fogFar: 116,
} as const

const TRAIN_PALETTES = [
  {
    primary: 0xc89b35, secondary: 0x356b99, trim: 0xe9e6dc, roof: 0x405866,
    window: 0x1f465e, glass: 0x9fc6d2, undercarriage: 0x293844,
    frontWindow: 0x193e56, headlight: 0xeee0b8,
  },
  {
    primary: 0x655588, secondary: 0xdedce2, trim: 0x8c7ba5, roof: 0x425763,
    window: 0x244758, glass: 0xa9c9d0, undercarriage: 0x2d3943,
    frontWindow: 0x203d52, headlight: 0xeee2c2,
  },
  {
    primary: 0x4f7c94, secondary: 0xd7dedc, trim: 0x6c9bac, roof: 0x3f5663,
    window: 0x234758, glass: 0xa5cad3, undercarriage: 0x2b3944,
    frontWindow: 0x1d4055, headlight: 0xede0bd,
  },
  {
    primary: 0xa56d60, secondary: 0xe0d5c3, trim: 0x4e6c81, roof: 0x4b575d,
    window: 0x244556, glass: 0xa7c8cf, undercarriage: 0x303940,
    frontWindow: 0x213e50, headlight: 0xeee0b9,
  },
] as const


interface CityDepthInstance {
  x: number
  y: number
  z: number
  initialZ: number
  rotationY: number
}

interface CityDepthRuntimeLayer {
  name: 'mid' | 'far'
  familyId: BuildingFamilyId
  mesh: THREE.InstancedMesh
  instances: CityDepthInstance[]
  parallax: number
  backCullZ: number
  frontCullZ: number
  activeCount: number
}

function createWorldSurfaceMaterial(atlas: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.75,
  })
  material.name = 'North Quay surface materials'
  const varyings = `
    varying vec4 vMaterialResponse;
    varying vec2 vSurfaceTile;
    varying vec3 vSurfacePoint;
    varying vec3 vSurfaceNormal;
  `
  material.onBeforeCompile = (shader) => {
    applyWorldPresentation(shader, PLAYER_Z)
    shader.uniforms.surfaceAtlas = { value: atlas }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 ${MATERIAL_RESPONSE_ATTRIBUTE};
         attribute vec2 ${SURFACE_TILE_ATTRIBUTE};
         ${varyings}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vSurfacePoint = position;
         vSurfaceNormal = normal;
         vSurfaceTile = ${SURFACE_TILE_ATTRIBUTE};
         vMaterialResponse = ${MATERIAL_RESPONSE_ATTRIBUTE};
         vMaterialResponse.z *= ${MATERIAL_ENVIRONMENT_RESPONSE_MAX.toFixed(1)};`,
      )

    const familyLights = THREE.ShaderChunk.lights_fragment_maps
      .replace(
        'iblIrradiance += getIBLIrradiance( geometryNormal );',
        'iblIrradiance += getIBLIrradiance( geometryNormal ) * vMaterialResponse.z;',
      )
      .replace(
        'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
        'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * vMaterialResponse.z;',
      )

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${varyings}
        uniform sampler2D surfaceAtlas;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 axis = abs(normalize(vSurfaceNormal));
        vec2 surfaceUv = axis.y > max(axis.x, axis.z) ? vSurfacePoint.xz
          : axis.x > axis.z ? vSurfacePoint.zy : vSurfacePoint.xy;
        // Eight 128 px tiles contain an 8 px repeating gutter at each edge.
        // Explicit gradients stay continuous across the UV wrap.
        float tile = floor(vSurfaceTile.x + 0.5);
        vec2 tileOffset = vec2(mod(tile, 4.0), floor(tile * 0.25));
        vec2 atlasSize = vec2(512.0, 256.0);
        float tileFrequency = tile < 2.0 ? 1.15 : tile == 4.0 ? 2.3 : 1.65;
        vec2 rawUv = surfaceUv * tileFrequency;
        vec2 atlasScale = vec2(112.0) / atlasSize;
        vec2 atlasUv = (tileOffset * 128.0 + 8.0) / atlasSize + fract(rawUv) * atlasScale;
        vec3 detail = textureGrad(surfaceAtlas, atlasUv,
          dFdx(rawUv) * atlasScale, dFdy(rawUv) * atlasScale).rgb;
        float closeDetail = (1.0 - smoothstep(13.0, 60.0, vViewPosition.z)) * (vSurfaceTile.y / 255.0);
        float surfaceStrength = tile < 2.0 ? 0.72 : (tile == 7.0 ? 0.24 : 0.51);
        diffuseColor.rgb *= 1.0 + (detail.r - 0.5) * surfaceStrength * closeDetail;
        float surfaceLuminance = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = clamp(mix(vec3(surfaceLuminance), diffuseColor.rgb, 1.08), 0.0, 1.0);
        totalEmissiveRadiance += diffuseColor.rgb * vMaterialResponse.w;
      `)
      .replace(
        'float roughnessFactor = roughness;',
        'float roughnessFactor = clamp(vMaterialResponse.x + (detail.g - 0.5) * 0.23 * closeDetail, 0.07, 1.0);',
      )
      .replace('float metalnessFactor = metalness;', 'float metalnessFactor = vMaterialResponse.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Height changes affect reflected light without adding another texture or draw call.
        float microHeight = (detail.b - 0.5) * 0.015 * closeDetail;
        vec3 sigmaX = dFdx(-vViewPosition);
        vec3 sigmaY = dFdy(-vViewPosition);
        vec3 gradientX = cross(sigmaY, normal);
        vec3 gradientY = cross(normal, sigmaX);
        float basis = dot(sigmaX, gradientX);
        vec3 perturb = dFdx(microHeight) * gradientX + dFdy(microHeight) * gradientY;
        normal = normalize(max(abs(basis), 1e-8) * normal - sign(basis) * perturb);
      `)
      .replace('#include <lights_fragment_maps>', familyLights)
  }
  material.customProgramCacheKey = () => 'north-quay-curved-material-v1'
  return material
}

function flatMaterial(color: number, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    side: THREE.FrontSide,
  })
}

export class RunnerEngine {
  private readonly container: HTMLElement
  private readonly options: RunnerEngineOptions
  private readonly renderer: THREE.WebGLRenderer
  private readonly shadowMapSize: number
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, CAMERA_FAR)
  private readonly clock = new THREE.Clock()
  private readonly cityMaterial: THREE.MeshStandardMaterial
  private readonly curvedDepth = createPresentationDepth(PLAYER_Z)
  private readonly trainGeometryCache = new Map<string, THREE.BufferGeometry>()
  private readonly hazardGeometryCache = new Map<string, THREE.BufferGeometry>()
  private readonly rampGeometryCache = new Map<'ascending' | 'descending', THREE.BufferGeometry>()
  private readonly trackZs = new Float64Array(TRACK_SEGMENTS)
  private readonly overheadZs = new Float64Array(OVERHEAD_GANTRY_COUNT)
  private readonly trackDetailTileCenters = getTrackDetailTileCenters()
  private trackInstances?: THREE.InstancedMesh
  private detailedTrackInstances?: THREE.InstancedMesh
  private trackConnectionInstances?: THREE.InstancedMesh
  private trackFastenerInstances?: THREE.InstancedMesh
  private trackBallastInstances?: THREE.InstancedMesh
  private readonly overheadGantries: THREE.Group[] = []
  private coinInstances?: THREE.InstancedMesh
  private readonly instanceTransform = new THREE.Object3D()
  private readonly scenery: THREE.Group[] = []
  private readonly citySeed = import.meta.env.DEV
    ? normalizeCitySeed(new URLSearchParams(window.location.search).get('citySeed'))
    : CITY_DEPTH.defaultSeed
  private readonly cityDepthLayout: CityDepthLayout = createCityDepthLayout(
    CITY_DEPTH_WORLD,
    this.citySeed,
  )
  private readonly cityDepthLayers: CityDepthRuntimeLayer[] = []
  private readonly hazards: Hazard[] = []
  private readonly oncomingTrains: Hazard[] = []
  private nextTrainDispatch = 0
  private nextTrainTheme = 0
  private readonly powers = new PowerUps()
  private readonly powerModels: THREE.Mesh[] = []
  private readonly powerPickup = new THREE.Group()
  private pickupKind: PowerUpKind = 'magnet'
  private pickupSequence = 0
  private nextPickupDistance = 0
  private jetpack?: THREE.Group
  private jetExhaust?: THREE.Mesh
  private pogoGear?: THREE.Mesh
  private jetpackGrace = 0
  private airCoinFade = 0
  private flightCoinLane: RunnerLane = 1
  private nextAirCoinZ = 0
  private bonusDistance = 0
  private bonusCoinScore = 0
  private readonly coins: Coin[] = []
  private readonly roofRoutes: RoofRoute[] = []
  private readonly coinBursts: CoinBurst[] = []
  private readonly player = new THREE.Group()
  private readonly previousPlayerPosition = new THREE.Vector3()
  private readonly playerVisual = new THREE.Group()
  private boardVisual?: THREE.Mesh
  private boardBlast?: CoinBurst
  private boardPulse?: THREE.Mesh
  private boardRemaining = 0
  private boardReadyAt = 0
  private boardRecovery = 0
  private playerShadow?: THREE.Mesh
  private landingRing?: THREE.Mesh
  private characterAnimation!: RunnerAnimation
  private crouchVisualBlend = 0
  private laneVisualLean = 0

  private animationFrame = 0
  private status: GameStatus = 'menu'
  private cameraViewMode: CameraViewMode = 'third-person'
  private laneIndex: RunnerLane = 1
  private targetX = 0
  private jumpMotion = createGroundedJumpMotion()
  private landingElapsed = LANDING_TOTAL_DURATION
  private fallbackSlideTimer = 0
  private cameraCrouching = false
  private manualCrouching = false
  private elapsed = 0
  private distance = 0
  private coinCount = 0
  private recycledGroundCoinCount = 0
  private recycledGroundCoinLane = 1
  private score = 0
  private speed = ENTRY_SPEED
  private snapshotTimer = 0
  private destroyed = false
  private lastHazardLane = 1
  private lastHazardKind: HazardKind = 'jump'
  private trainSpawnSequence = 0
  private supportLaneIndex: RunnerLane = 1
  private surfaceTransitionKind: SurfaceTransitionKind = 'same-lane'
  private readonly surfaceTransitionInput: SurfaceTransitionInput = {
    sourceLane: 1,
    destinationLane: 1,
    sourceSurface: 0,
    destinationSurface: 0,
    progress: 1,
  }
  private readonly surfaceTransitionResult: SurfaceTransitionResult = {
    height: 0,
    kind: 'same-lane',
    destinationSupported: true,
  }
  private readonly landingSurfaceHeights = [0, 0, 0]
  private readonly landingSurfaceKinds: LandingSurfaceCandidate['kind'][] = ['ground', 'ground', 'ground']
  private readonly landingSurfaceCandidate: LandingSurfaceCandidate = { lane: 1, height: 0, kind: 'ground' }
  private readonly elevatedTransfer: ElevatedTransferSupport = {
    active: false,
    sourceLane: 1,
    destinationLane: 1,
    sourceSurface: 0,
    destinationSurface: 0,
    intermediateSurface: 0,
    startedDistance: 0,
  }
  private surfaceHeight = 0
  private previousSurfaceHeight = 0
  private burstCursor = 0
  private landingEffectAge = 1
  private readonly profiling = new URLSearchParams(window.location.search).has('profile')
  private readonly roofTestMode = import.meta.env.DEV && new URLSearchParams(window.location.search).has('roofTest')
  private readonly maxSpeedTestMode = import.meta.env.DEV &&
    new URLSearchParams(window.location.search).has('maxSpeedTest')
  private readonly cityPortraitTestMode = import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get('cityViewport') === 'portrait'
  private readonly geometryDiagnosticMode = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('geometryDiagnostic')
    : null
  private readonly hazardDiagnosticMode = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('hazardDiagnostic')
    : null
  private readonly trainDiagnosticMode = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('trainDiagnostic')
    : null
  private readonly trackDiagnosticMode = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('trackDiagnostic')
    : null
  private profileElapsed = 0
  private profileStateElapsed = 0
  private profileFrames = 0
  private readonly profileFrameTimes: number[] = []
  private geometryDiagnosticMaterial?: THREE.Material
  private readonly geometryBoundsDiagnostics: {
    target: THREE.Object3D
    helper: THREE.Box3Helper
  }[] = []

  constructor(container: HTMLElement, options: RunnerEngineOptions, private readonly models: TransitModels) {
    this.container = container
    this.options = options
    this.cityMaterial = createWorldSurfaceMaterial(this.models.surfaceAtlas)
    const mobileViewport = window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) <= 768
    const highDensityMobile = mobileViewport && window.devicePixelRatio > 1.4
    this.shadowMapSize = mobileViewport ? LIGHTING_SHADOWS.mobileMapSize : LIGHTING_SHADOWS.desktopMapSize
    this.renderer = new THREE.WebGLRenderer({
      antialias: !highDensityMobile,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobileViewport ? 1.25 : 1.5))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = TONAL_OUTPUT.exposure
    this.renderer.domElement.setAttribute('aria-label', 'Motion Rush game world')
    this.renderer.domElement.setAttribute('role', 'img')
    this.container.appendChild(this.renderer.domElement)

    this.createScene()
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.material !== this.cityMaterial) return
      object.customDepthMaterial = this.curvedDepth
      // The unbent GPU bounds are not suitable for camera-frustum tests.
      object.frustumCulled = false
    })
    this.resize()
    window.addEventListener('resize', this.resize)
    this.clock.start()
    this.animate()
  }

  setStatus(status: GameStatus) {
    this.status = status
    if (status === 'menu') {
      this.resetBoard()
      this.cameraCrouching = false
      this.manualCrouching = false
      this.fallbackSlideTimer = 0
      this.surfaceHeight = 0
      this.previousSurfaceHeight = 0
      this.supportLaneIndex = 1
      this.surfaceTransitionKind = 'same-lane'
      this.elevatedTransfer.active = false
      if (this.cameraViewMode === 'third-person') this.resetChaseCameraPresentation()
      else this.updateRunnerPovCamera()
    }
    if (status === 'playing') this.clock.getDelta()
  }

  setCameraViewMode(mode: CameraViewMode) {
    if (this.cameraViewMode === mode) return
    this.cameraViewMode = mode
    const runnerPov = mode === 'runner-pov'
    this.playerVisual.visible = !runnerPov
    this.updateBoardVisual()
    if (this.playerShadow) this.playerShadow.visible = !runnerPov

    if (runnerPov) this.updateRunnerPovCamera()
    else this.resetChaseCameraPresentation()
  }

  start() {
    this.distance = this.maxSpeedTestMode ? (MAX_SPEED - CRUISE_SPEED) * SPEED_STEP_DISTANCE : 0
    this.coinCount = 0
    this.score = 0
    this.bonusDistance = 0
    this.bonusCoinScore = 0
    this.speed = this.maxSpeedTestMode ? MAX_SPEED : ENTRY_SPEED
    this.elapsed = 0
    this.laneIndex = 1
    this.targetX = 0
    this.supportLaneIndex = 1
    this.surfaceTransitionKind = 'same-lane'
    this.elevatedTransfer.active = false
    this.jumpMotion = createGroundedJumpMotion()
    this.landingElapsed = LANDING_TOTAL_DURATION
    this.fallbackSlideTimer = 0
    this.cameraCrouching = false
    this.manualCrouching = false
    this.player.position.set(0, 0, PLAYER_Z)
    this.player.scale.set(1, 1, 1)
    this.player.rotation.set(0, 0, 0)
    this.playerVisual.position.set(0, PLAYER_CHARACTER.visualFootOffset, 0)
    this.playerVisual.rotation.set(0, 0, 0)
    this.playerVisual.scale.setScalar(PLAYER_CHARACTER.visualScale)
    this.crouchVisualBlend = 0
    this.laneVisualLean = 0
    this.characterAnimation.reset()
    this.surfaceHeight = 0
    this.previousSurfaceHeight = 0
    if (this.cameraViewMode === 'third-person') this.resetChaseCameraPresentation()
    else this.updateRunnerPovCamera()
    this.landingEffectAge = 1
    this.boardReadyAt = 0
    this.resetBoard()
    this.resetSceneryPlacement()
    this.resetWorldObjects()
    this.syncTrackInstances()
    this.emitSnapshot()
  }

  action(action: RunnerAction) {
    if (this.status !== 'playing') return

    if (action === 'board') {
      this.activateBoard()
      return
    }

    if (action === 'left') {
      this.setLaneTarget(Math.max(0, this.laneIndex - 1) as RunnerLane)
      return
    }
    if (action === 'right') {
      this.setLaneTarget(Math.min(2, this.laneIndex + 1) as RunnerLane)
      return
    }
    if (action === 'jump' && !this.isCrouching()) {
      const jumpRequest = tryStartJump(this.jumpMotion, this.player.position.y)
      this.jumpMotion = jumpRequest.state
      if (jumpRequest.started) this.landingElapsed = LANDING_TOTAL_DURATION
      return
    }
    if (action === 'slide' && !this.jumpMotion.airborne) {
      this.fallbackSlideTimer = 0.72
    }
  }

  /** Camera input sets an absolute destination and may replace it mid-transition. */
  setTargetLane(lane: RunnerLane) {
    if (this.status !== 'playing' && this.status !== 'countdown') return
    this.setLaneTarget(lane)
  }

  private setLaneTarget(lane: RunnerLane) {
    if (lane === this.laneIndex) return
    const sourceLane = this.supportLaneIndex
    const actualSourceSurface = this.getSupportSurfaceAtWorldZ(sourceLane, PLAYER_Z)
    const sourceSurface = Math.max(
      actualSourceSurface,
      this.elevatedTransfer.active ? this.surfaceHeight : 0,
    )
    const destinationSurface = this.getSupportSurfaceAtWorldZ(lane, PLAYER_Z)
    const intermediateSurface = Math.abs(sourceLane - lane) === 2
      ? this.getSupportSurfaceAtWorldZ(1, PLAYER_Z)
      : 0
    const adjacentRoof = Math.abs(sourceLane - lane) === 1 &&
      areRoofHeightsCompatible(sourceSurface, destinationSurface)
    const supportedTwoLanePath = Math.abs(sourceLane - lane) === 2 &&
      areRoofHeightsCompatible(sourceSurface, intermediateSurface) &&
      areRoofHeightsCompatible(intermediateSurface, destinationSurface)

    this.elevatedTransfer.active = adjacentRoof || supportedTwoLanePath
    if (this.elevatedTransfer.active) {
      this.elevatedTransfer.sourceLane = sourceLane
      this.elevatedTransfer.destinationLane = lane
      this.elevatedTransfer.sourceSurface = sourceSurface
      this.elevatedTransfer.destinationSurface = destinationSurface
      this.elevatedTransfer.intermediateSurface = intermediateSurface
      this.elevatedTransfer.startedDistance = this.distance
      if (this.profiling) {
        this.renderer.domElement.dataset.lastElevatedTransfer =
          `${sourceLane}->${lane}@${this.distance.toFixed(2)}`
      }
    }
    this.laneIndex = lane
    this.targetX = LANES[lane]
  }

  /** Camera crouching is a held state. There is intentionally no timeout. */
  setCameraCrouching(crouching: boolean) {
    if (this.status !== 'playing' && this.status !== 'countdown') return
    this.cameraCrouching = crouching
  }

  /** Pointer/keyboard hold support; swipe-down still uses the timed fallback. */
  setManualCrouching(crouching: boolean) {
    if (this.status !== 'playing') {
      this.manualCrouching = false
      return
    }
    this.manualCrouching = crouching
  }

  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.animationFrame)
    window.removeEventListener('resize', this.resize)
    this.characterAnimation.dispose()
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    this.scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose()
      if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose()
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        geometries.add(object.geometry)
        if (Array.isArray(object.material)) object.material.forEach((item) => materials.add(item))
        else materials.add(object.material)
      }
    })
    for (const cache of [this.trainGeometryCache, this.hazardGeometryCache, this.rampGeometryCache]) {
      for (const geometry of cache.values()) geometries.add(geometry)
      cache.clear()
    }
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((item) => item.dispose())
    this.curvedDepth.dispose()
    this.geometryDiagnosticMaterial?.dispose()
    this.rampGeometryCache.clear()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private createScene() {
    this.renderer.setClearColor(WORLD_PALETTE.sky.horizon, 1)
    this.scene.background = this.models.sky
    this.scene.environment = this.models.reflection
    this.scene.fog = new THREE.Fog(
      WORLD_PALETTE.sky.horizon,
      ATMOSPHERE.fogNear,
      ATMOSPHERE.fogFar,
    )

    const hemisphere = new THREE.HemisphereLight(
      0xd3e7ff,
      0x927c69,
      TONAL_OUTPUT.hemisphereIntensity,
    )
    this.scene.add(hemisphere)

    const sun = new THREE.DirectionalLight(0xffcca2, TONAL_OUTPUT.directionalIntensity)
    sun.position.set(...LIGHTING_SHADOWS.keyPosition)
    sun.target.position.set(...LIGHTING_SHADOWS.keyTarget)
    sun.castShadow = true
    sun.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize)
    sun.shadow.radius = LIGHTING_SHADOWS.radius
    sun.shadow.camera.left = LIGHTING_SHADOWS.camera.left
    sun.shadow.camera.right = LIGHTING_SHADOWS.camera.right
    sun.shadow.camera.top = LIGHTING_SHADOWS.camera.top
    sun.shadow.camera.bottom = LIGHTING_SHADOWS.camera.bottom
    sun.shadow.camera.near = LIGHTING_SHADOWS.camera.near
    sun.shadow.camera.far = LIGHTING_SHADOWS.camera.far
    sun.shadow.bias = LIGHTING_SHADOWS.bias
    sun.shadow.normalBias = LIGHTING_SHADOWS.normalBias
    sun.shadow.camera.updateProjectionMatrix()
    const rim = new THREE.DirectionalLight(0x9abefa, TONAL_OUTPUT.rimIntensity)
    rim.position.set(-11, 12, -30)
    this.scene.add(sun, sun.target, rim)

    this.camera.position.set(0, CHASE_CAMERA.groundHeight, CHASE_CAMERA.positionZ)
    this.camera.lookAt(0, CHASE_CAMERA.lookHeight, CHASE_CAMERA.lookZ)

    this.createDistantSkyline()
    this.createTrackSystem()
    for (let i = 0; i < 24; i += 1) this.createScenery(i)
    this.createCityDepthLayers()

    const firstRoute = this.createRoofRoute(1, 0)
    const secondRoute = this.createRoofRoute(0, 2)
    this.roofRoutes.push(firstRoute, secondRoute)
    this.scene.add(firstRoute.group, secondRoute.group)

    this.createPlayer()

    for (let i = 0; i < 14; i += 1) {
      const hazard = this.createHazard(i % 3 === 0 ? 'block' : i % 3 === 1 ? 'jump' : 'slide')
      this.hazards.push(hazard)
      this.scene.add(hazard.group)
    }

    for (let index = 0; index < 2; index += 1) {
      const train = this.createHazard('block', true)
      this.oncomingTrains.push(train)
      this.hazards.push(train)
      this.scene.add(train.group)
    }
    this.createPowerUpModels()
    this.createBoard()
    this.createCoinPool()
    this.createCoinInstances()

    this.createEffects()

    this.resetWorldObjects()
    if (this.trainDiagnosticMode) this.createTrainDiagnostic()
    this.createHazardDiagnostic()
    this.applyGeometryDiagnosticMode()
    this.applyTrackDiagnosticMode()
  }

  private createHazardDiagnostic() {
    if (this.hazardDiagnosticMode !== 'jump' && this.hazardDiagnosticMode !== 'slide') return
    const kind = this.hazardDiagnosticMode
    const diagnostic = new THREE.Mesh(this.getHazardGeometry(kind, 0), this.cityMaterial)
    diagnostic.name = `stage-12-hazard-diagnostic-${kind}`
    diagnostic.position.set(LANES[2], 0, -7.5)
    diagnostic.castShadow = true
    diagnostic.receiveShadow = true
    this.scene.add(diagnostic)
  }

  /** Development-only clay, normal, silhouette, wireframe, and bounds views. */
  private applyGeometryDiagnosticMode() {
    const mode = this.geometryDiagnosticMode
    if (!mode) return
    if (mode === 'wireframe') {
      this.cityMaterial.wireframe = true
      return
    }
    if (mode === 'clay') {
      this.geometryDiagnosticMaterial = new THREE.MeshStandardMaterial({
        color: 0xc8c3b7,
        roughness: 0.82,
        metalness: 0,
      })
      this.scene.overrideMaterial = this.geometryDiagnosticMaterial
      return
    }
    if (mode === 'normals') {
      this.geometryDiagnosticMaterial = new THREE.MeshNormalMaterial({ flatShading: true })
      this.scene.overrideMaterial = this.geometryDiagnosticMaterial
      return
    }
    if (mode === 'silhouette') {
      this.geometryDiagnosticMaterial = new THREE.MeshBasicMaterial({ color: 0x050505 })
      this.scene.overrideMaterial = this.geometryDiagnosticMaterial
      return
    }
    if (mode === 'bounds') {
      const targets: THREE.Object3D[] = []
      this.scene.traverse((object) => {
        if (
          object.name.startsWith('stage-12-') ||
          object.name.startsWith('stage-13-') ||
          object.name.startsWith('stage-13r-')
        ) {
          targets.push(object)
        }
      })
      for (const target of targets) {
        target.updateWorldMatrix(true, true)
        const helper = new THREE.Box3Helper(new THREE.Box3().setFromObject(target), 0x35ff78)
        this.geometryBoundsDiagnostics.push({ target, helper })
        this.scene.add(helper)
      }
    }
  }

  /** Development-only component isolation for the Stage 13 matched-view captures. */
  private applyTrackDiagnosticMode() {
    if (!this.trackDiagnosticMode) return
    const keep = new Set<THREE.Object3D>([
      ...(this.trackInstances ? [this.trackInstances] : []),
      ...(this.trackConnectionInstances ? [this.trackConnectionInstances] : []),
      ...(this.trackFastenerInstances ? [this.trackFastenerInstances] : []),
      ...(this.trackBallastInstances ? [this.trackBallastInstances] : []),
    ])
    for (const child of this.scene.children) {
      child.visible = keep.has(child) || child instanceof THREE.Light || child.type === 'Object3D'
    }
  }

  private createDistantSkyline() {
    const families = ['compact-tower', 'stepped-block', 'broad-block', 'podium-block']
    const towers: TransitPlacement[] = []
    for (let index = 0; index < 12; index += 1) {
      const side = index % 2 ? 1 : -1
      const row = Math.floor(index / 2)
      towers.push({
        asset: `building-far-${families[(index + row) % families.length]}`,
        position: [side * (18 + row * 6.3), 0, -91 - row * 3.85],
        scale: [1.18, .83 + (index % 3) * .075, 1.22],
      })
    }
    const skyline = new THREE.Mesh(this.models.compose(towers), this.cityMaterial)
    skyline.name = 'north-quay-background-silhouette'
    this.scene.add(skyline)
  }

  private createCityDepthLayers() {
    const midInstancesByFamily = new Map<BuildingFamilyId, CityDepthInstance[]>()
    const farInstancesByFamily = new Map<BuildingFamilyId, CityDepthInstance[]>()

    for (const segment of this.cityDepthLayout.segments) {
      const segmentZ = -segment.index * SCENERY_SPACING
      segment.mid.forEach((placement, placementIndex) => {
        const familyId = getBuildingFamilyId(
          'mid',
          this.cityDepthLayout.seed,
          segment.index,
          placementIndex,
          placement.side,
        )
        const instances = midInstancesByFamily.get(familyId) ?? []
        instances.push({
          x: placement.side * placement.setback,
          y: 0,
          z: segmentZ + placement.zOffset,
          initialZ: segmentZ + placement.zOffset,
          rotationY: placement.side > 0 ? Math.PI : 0,
        })
        midInstancesByFamily.set(familyId, instances)
      })
      segment.far.forEach((placement, placementIndex) => {
        const familyId = getBuildingFamilyId(
          'far',
          this.cityDepthLayout.seed,
          segment.index,
          placementIndex,
          placement.side,
        )
        const instances = farInstancesByFamily.get(familyId) ?? []
        instances.push({
          x: placement.side * placement.setback,
          y: 0,
          z: segmentZ + placement.zOffset,
          initialZ: segmentZ + placement.zOffset,
          rotationY: placement.side > 0 ? Math.PI : 0,
        })
        farInstancesByFamily.set(familyId, instances)
      })
    }

    const familyIds = Object.keys(BUILDING_FAMILIES) as BuildingFamilyId[]
    for (const familyId of familyIds) {
      const instances = midInstancesByFamily.get(familyId) ?? []
      if (instances.length === 0) continue
      const mesh = new THREE.InstancedMesh(
        this.models.compose([{ asset: `building-mid-${familyId}` }]),
        this.cityMaterial,
        instances.length,
      )
      mesh.name = `city-depth-mid-${familyId}`
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.castShadow = false
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      this.cityDepthLayers.push({
        name: 'mid',
        familyId,
        mesh,
        instances,
        parallax: CITY_DEPTH.parallax.mid,
        backCullZ: CITY_DEPTH.visibility.midBackCullZ,
        frontCullZ: CITY_DEPTH.visibility.midFrontCullZ,
        activeCount: 0,
      })
      this.scene.add(mesh)
    }

    for (const familyId of familyIds) {
      const instances = farInstancesByFamily.get(familyId) ?? []
      if (instances.length === 0) continue
      const mesh = new THREE.InstancedMesh(
        this.models.compose([{ asset: `building-far-${familyId}` }]),
        this.cityMaterial,
        instances.length,
      )
      mesh.name = `city-depth-far-${familyId}`
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.castShadow = false
      mesh.receiveShadow = false
      mesh.frustumCulled = false
      this.cityDepthLayers.push({
        name: 'far',
        familyId,
        mesh,
        instances,
        parallax: CITY_DEPTH.parallax.far,
        backCullZ: CITY_DEPTH.visibility.farBackCullZ,
        frontCullZ: CITY_DEPTH.visibility.farFrontCullZ,
        activeCount: 0,
      })
      this.scene.add(mesh)
    }
    this.syncCityDepthLayers()
  }

  private syncCityDepthLayers() {
    for (const layer of this.cityDepthLayers) {
      let activeCount = 0
      for (const instance of layer.instances) {
        if (instance.z <= Math.max(layer.backCullZ, -HORIZON_LIMIT) || instance.z >= layer.frontCullZ) continue
        this.instanceTransform.position.set(instance.x, instance.y, instance.z)
        this.instanceTransform.rotation.set(0, instance.rotationY, 0)
        this.instanceTransform.scale.set(1, 1, 1)
        this.instanceTransform.updateMatrix()
        layer.mesh.setMatrixAt(activeCount, this.instanceTransform.matrix)
        activeCount += 1
      }
      layer.activeCount = activeCount
      layer.mesh.count = activeCount
      layer.mesh.instanceMatrix.needsUpdate = true
    }
  }

  private updateCityDepthLayers(travel: number) {
    for (const layer of this.cityDepthLayers) {
      for (const instance of layer.instances) {
        instance.z += travel * layer.parallax
        if (instance.z > layer.frontCullZ + 5) {
          instance.z -= this.cityDepthLayout.cycleLength
        }
      }
    }
    this.syncCityDepthLayers()
  }

  private createTrainVisual(
    themeIndex: number,
    preset: TrainLengthPreset,
    roofRoute: boolean,
    direction: TrainDirection = 1,
  ): TrainAssembly {
    const normalizedTheme = ((themeIndex % TRAIN_PALETTES.length) + TRAIN_PALETTES.length) %
      TRAIN_PALETTES.length
    const family = getTrainFrontFamily(normalizedTheme)
    const group = new THREE.Group()
    const frontModule = new THREE.Mesh(
      this.getTrainModuleGeometry(normalizedTheme, 'front', roofRoute),
      this.cityMaterial,
    )
    frontModule.name = 'stage-15-front-wagon'
    frontModule.castShadow = true
    frontModule.receiveShadow = true
    const middleModules = new THREE.InstancedMesh(
      this.getTrainModuleGeometry(normalizedTheme, 'middle', roofRoute),
      this.cityMaterial,
      TRAIN_LENGTH_SYSTEM.maxCars - 2,
    )
    middleModules.name = 'stage-15-repeated-middle-wagons'
    middleModules.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    middleModules.castShadow = true
    middleModules.receiveShadow = true
    const rearModule = new THREE.Mesh(
      this.getTrainModuleGeometry(normalizedTheme, 'rear', roofRoute),
      this.cityMaterial,
    )
    rearModule.name = 'stage-15-rear-wagon'
    rearModule.castShadow = true
    rearModule.receiveShadow = true
    const connectorGeometry = this.getTrainConnectorGeometry(roofRoute)
    const connectors = new THREE.InstancedMesh(
      connectorGeometry,
      this.cityMaterial,
      TRAIN_LENGTH_SYSTEM.maxCars - 1,
    )
    connectors.name = 'stage-15-inter-car-connectors'
    connectors.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    connectors.castShadow = false
    connectors.receiveShadow = true
    group.add(frontModule, middleModules, rearModule, connectors)
    const assembly: TrainAssembly = {
      group,
      frontModule,
      middleModules,
      rearModule,
      connectors,
      family,
      preset,
      composition: getTrainComposition(family, preset),
      themeIndex: normalizedTheme,
      direction,
      roofRoute,
    }
    this.configureTrainAssembly(assembly, normalizedTheme, preset, direction)
    return assembly
  }

  private configureTrainAssembly(
    assembly: TrainAssembly,
    themeIndex: number,
    preset: TrainLengthPreset,
    direction: TrainDirection,
  ) {
    const normalizedTheme = ((themeIndex % TRAIN_PALETTES.length) + TRAIN_PALETTES.length) %
      TRAIN_PALETTES.length
    const family = getTrainFrontFamily(normalizedTheme)
    const composition = getTrainComposition(family, preset)
    assembly.family = family
    assembly.preset = preset
    assembly.composition = composition
    assembly.themeIndex = normalizedTheme
    assembly.direction = direction
    assembly.group.name = `stage-15-${family}-${preset}-${
      assembly.roofRoute ? 'roof-route' : 'moving'
    }`
    assembly.group.rotation.y = getTrainDirectionYaw(direction)
    assembly.frontModule.geometry = this.getTrainModuleGeometry(
      normalizedTheme,
      'front',
      assembly.roofRoute,
    )
    assembly.frontModule.position.set(0, 0, composition.moduleCenters[0])
    assembly.rearModule.geometry = this.getTrainModuleGeometry(
      normalizedTheme,
      'rear',
      assembly.roofRoute,
    )
    assembly.rearModule.position.set(
      0,
      0,
      composition.moduleCenters[composition.carCount - 1],
    )
    assembly.middleModules.geometry = this.getTrainModuleGeometry(
      normalizedTheme,
      'middle',
      assembly.roofRoute,
    )
    assembly.middleModules.count = Math.max(0, composition.carCount - 2)
    for (let index = 0; index < assembly.middleModules.count; index += 1) {
      this.instanceTransform.position.set(0, 0, composition.moduleCenters[index + 1])
      this.instanceTransform.rotation.set(0, 0, 0)
      this.instanceTransform.scale.set(1, 1, 1)
      this.instanceTransform.updateMatrix()
      assembly.middleModules.setMatrixAt(index, this.instanceTransform.matrix)
    }
    assembly.middleModules.instanceMatrix.needsUpdate = true
    assembly.middleModules.boundingBox = null
    assembly.middleModules.boundingSphere = null
    assembly.middleModules.computeBoundingBox()
    assembly.middleModules.computeBoundingSphere()
    assembly.connectors.count = composition.jointCenters.length
    for (let index = 0; index < composition.jointCenters.length; index += 1) {
      this.instanceTransform.position.set(0, 0, composition.jointCenters[index])
      this.instanceTransform.rotation.set(0, 0, 0)
      this.instanceTransform.scale.set(1, 1, 1)
      this.instanceTransform.updateMatrix()
      assembly.connectors.setMatrixAt(index, this.instanceTransform.matrix)
    }
    assembly.connectors.instanceMatrix.needsUpdate = true
    assembly.connectors.boundingBox = null
    assembly.connectors.boundingSphere = null
    assembly.connectors.computeBoundingBox()
    assembly.connectors.computeBoundingSphere()
    assembly.group.userData.stage15 = {
      preset,
      direction,
      frontFamily: family,
      carCount: composition.carCount,
      totalLength: composition.totalLength,
      moduleCenters: [...composition.moduleCenters],
      jointCenters: [...composition.jointCenters],
      roofTraversal: 'one continuous scalar proxy across the full assembly bounds',
      orientationPolicy: 'positive rotation only; no negative-scale mirroring',
    }
  }

  private getTrainModuleGeometry(
    themeIndex: number,
    role: TrainModuleRole,
    roofRoute: boolean,
  ) {
    const normalizedTheme = ((themeIndex % TRAIN_PALETTES.length) + TRAIN_PALETTES.length) %
      TRAIN_PALETTES.length
    const cacheKey = `stage15:${normalizedTheme}:${role}:${roofRoute ? 'roof' : 'obstacle'}`
    let geometry = this.trainGeometryCache.get(cacheKey)
    if (!geometry) {
      geometry = this.models.compose([{
        asset: `train-${normalizedTheme}-${role}-route`,
        scale: [1, roofRoute ? 1 : OBSTACLE_TRAIN_ROOF_HEIGHT / TRAIN_ROOF_HEIGHT, 1],
      }])
      this.trainGeometryCache.set(cacheKey, geometry)
    }
    return geometry
  }

  private getTrainConnectorGeometry(roofRoute: boolean) {
    const asset = roofRoute ? 'coupler-route' : 'coupler-traffic'
    let geometry = this.trainGeometryCache.get(asset)
    if (!geometry) {
      geometry = this.models.compose([{ asset }])
      this.trainGeometryCache.set(asset, geometry)
    }
    return geometry
  }

  private createTrainDiagnostic() {
    const mode = this.trainDiagnosticMode
    if (!mode) return
    if (mode.includes('composition')) {
      const compositionGroup = new THREE.Group()
      compositionGroup.name = 'stage-15-three-lane-mixed-composition'
      const placements: readonly {
        lane: number
        z: number
        theme: number
        preset: TrainLengthPreset
        direction: TrainDirection
      }[] = [
        { lane: 0, z: -30, theme: 1, preset: 'long', direction: -1 },
        { lane: 1, z: -13, theme: 0, preset: 'short', direction: 1 },
        { lane: 2, z: -38, theme: 0, preset: 'standard', direction: 1 },
      ]
      for (const placement of placements) {
        const diagnosticTrain = this.createTrainVisual(
          placement.theme,
          placement.preset,
          false,
          placement.direction,
        )
        diagnosticTrain.group.position.set(LANES[placement.lane], 0, placement.z)
        compositionGroup.add(diagnosticTrain.group)
      }
      this.scene.add(compositionGroup)
      return
    }
    const preset: TrainLengthPreset = mode.includes('long')
      ? 'long'
      : mode.includes('short')
        ? 'short'
        : 'standard'
    const roofRoute = mode.includes('roof') || mode.includes('ramp')
    const roofHeight = roofRoute ? TRAIN_ROOF_HEIGHT : OBSTACLE_TRAIN_ROOF_HEIGHT
    const themeIndex = mode.includes('purple') ? 1 : mode.includes('blue') ? 2 : 0
    const direction: TrainDirection = mode.includes('reverse') || mode.includes('rear') ? -1 : 1
    const angle = mode.includes('side')
      ? Math.PI / 2
      : mode.includes('three-quarter')
        ? Math.PI / 7
        : 0
    const diagnosticZ = mode.includes('close')
      ? 0.5
      : preset === 'long'
        ? -25
        : preset === 'standard'
          ? -16
          : -7.5
    const diagnosticX = mode.includes('isolated') && mode.includes('three-quarter')
      ? preset === 'long'
        ? -1.8
        : preset === 'standard'
          ? -1.1
          : -0.45
      : mode.includes('isolated')
        ? 0
        : mode.includes('close')
          ? -1.45
          : mode.includes('front')
            ? LANES[0]
            : 0
    const group = new THREE.Group()
    group.position.set(
      diagnosticX,
      0,
      diagnosticZ,
    )
    group.rotation.y = angle

    const train = this.createTrainVisual(themeIndex, preset, roofRoute, direction)
    train.group.name = `stage-15-diagnostic-${train.family}-${preset}`
    const trainMeshes = [
      train.frontModule,
      train.middleModules,
      train.rearModule,
      train.connectors,
    ]
    if (!mode.includes('color')) {
      const silhouetteMaterial = new THREE.MeshBasicMaterial({ color: 0x050505 })
      trainMeshes.forEach((mesh) => { mesh.material = silhouetteMaterial })
    }
    trainMeshes.forEach((mesh) => {
      mesh.castShadow = false
      mesh.receiveShadow = false
    })
    if (mode.includes('ramp')) {
      train.group.position.z = (ROUTE_UP_BACK + ROUTE_ROOF_BACK) / 2
      group.add(
        this.createRamp((ROUTE_UP_FRONT + ROUTE_UP_BACK) / 2, false),
        this.createRamp((ROUTE_ROOF_BACK + ROUTE_DOWN_BACK) / 2, true),
      )
    }
    group.add(train.group)

    if (mode.includes('bounds')) {
      const form = getTrainFormDimensions(roofHeight)
      const visualBounds = new THREE.Box3().setFromObject(train.group)
      group.add(new THREE.Box3Helper(visualBounds, 0x35ff78))
      const collider = new THREE.Mesh(
        this.models.compose([{
          asset: 'diagnostic-box',
          scale: [2.16, roofHeight, train.composition.totalLength],
        }]),
        new THREE.MeshBasicMaterial({ color: 0xff4f45, wireframe: true }),
      )
      collider.position.y = roofHeight / 2
      const traversal = new THREE.Mesh(
        this.models.compose([{
          asset: 'diagnostic-box',
          scale: [PROPORTIONS.gameplay.rampWidth, 0.05, train.composition.totalLength],
        }]),
        new THREE.MeshBasicMaterial({ color: 0x38c8ff, wireframe: true }),
      )
      traversal.position.y = roofHeight + 0.025
      const laneEnvelope = new THREE.Mesh(
        this.models.compose([{
          asset: 'diagnostic-box',
          scale: [LANES[1] - LANES[0], form.totalVisualHeight, train.composition.totalLength],
        }]),
        new THREE.MeshBasicMaterial({ color: 0xffd83d, wireframe: true }),
      )
      laneEnvelope.position.y = TRAIN_FORM.visualBaseY + form.totalVisualHeight / 2
      group.add(collider, traversal, laneEnvelope)
    }
    this.scene.add(group)
    if (mode.includes('isolated')) this.player.visible = false
  }

  private createRampShellGeometry(descending: boolean) {
    const direction = descending ? 'descending' : 'ascending'
    let geometry = this.rampGeometryCache.get(direction)
    if (!geometry) {
      geometry = this.models.compose([{ asset: descending ? 'ramp-down' : 'ramp-up' }])
      this.rampGeometryCache.set(direction, geometry)
    }
    return geometry
  }

  private createRamp(centerZ: number, descending: boolean) {
    const ramp = new THREE.Group()
    ramp.name = `stage-22-${descending ? 'descending' : 'ascending'}-ramp-root`
    ramp.position.z = centerZ
    const shell = new THREE.Mesh(this.createRampShellGeometry(descending), this.cityMaterial)
    shell.name = 'stage-22-ramp-visual-shell'
    shell.castShadow = true
    shell.receiveShadow = true
    shell.userData.lifecycle = 'owned-by-roof-route-root'
    ramp.add(shell)
    return ramp
  }

  private createRoofRoute(lane: number, theme: number): RoofRoute {
    const group = new THREE.Group()
    const direction: TrainDirection = lane === 0 ? -1 : 1
    const train = this.createTrainVisual(
      theme,
      'long',
      true,
      direction,
    )
    train.group.position.z = (ROUTE_UP_BACK + ROUTE_ROOF_BACK) / 2
    group.add(train.group)
    group.add(
      this.createRamp((ROUTE_UP_FRONT + ROUTE_UP_BACK) / 2, false),
      this.createRamp((ROUTE_ROOF_BACK + ROUTE_DOWN_BACK) / 2, true),
    )

    group.position.x = LANES[lane]
    return { group, train, lane, theme, direction, trainPreset: 'long' }
  }

  private createBoard() {
    const board = new THREE.Mesh(this.models.compose([{ asset: 'ride-board' }]), this.cityMaterial)
    board.name = 'cruiser-skateboard'
    board.position.y = 0.046
    board.scale.setScalar(PLAYER_CHARACTER.visualScale)
    board.visible = false
    this.player.add(board)
    this.boardVisual = board

    const group = new THREE.Group()
    group.visible = false
    const geometry = this.models.compose([{ asset: 'board-splinter' }])
    const velocities: THREE.Vector3[] = []
    for (let index = 0; index < 12; index += 1) {
      group.add(new THREE.Mesh(geometry, this.cityMaterial))
      velocities.push(new THREE.Vector3())
    }
    this.boardBlast = { group, velocities, age: 1 }
    this.scene.add(group)

    const material = flatMaterial(0x75fff1, 0)
    material.depthWrite = false
    const pulse = new THREE.Mesh(this.models.compose([{ asset: 'landing-ring' }]), material)
    pulse.rotation.x = -Math.PI / 2
    pulse.visible = false
    this.boardPulse = pulse
    this.scene.add(pulse)
  }

  private resetBoard() {
    this.boardRemaining = 0
    this.boardRecovery = 0
    if (this.boardBlast) this.boardBlast.group.visible = false
    if (this.boardPulse) this.boardPulse.visible = false
    this.updateBoardVisual()
  }

  private activateBoard() {
    const now = Date.now()
    if (now < this.boardReadyAt || this.boardRemaining > 0) return
    this.boardReadyAt = now + BOARD_COOLDOWN_MS
    this.boardRemaining = BOARD_DURATION
    this.updateBoardVisual()
    this.options.onPowerUp?.()
    this.emitSnapshot()
  }

  private isRidingBoard() {
    return this.boardRemaining > 0 && !this.powers.has('jetpack') && !this.powers.has('pogo')
  }

  private updateBoardVisual() {
    if (!this.boardVisual) return
    this.boardVisual.visible = this.isRidingBoard() && this.cameraViewMode === 'third-person'
    this.boardVisual.rotation.z = this.playerVisual.rotation.z * .85
  }

  private breakBoard(clearRoute: boolean) {
    if (this.boardRemaining <= 0) return false
    this.boardRemaining = 0
    this.boardRecovery = BOARD_RECOVERY_SECONDS
    this.updateBoardVisual()
    this.options.onBoardBreak?.()

    if (this.boardBlast) {
      const blast = this.boardBlast
      blast.group.position.copy(this.player.position)
      blast.group.position.y += .10
      blast.group.visible = true
      blast.age = 0
      blast.group.children.forEach((piece, index) => {
        const angle = index * Math.PI * 2 / blast.velocities.length
        piece.position.set(0, 0, 0)
        piece.rotation.set(angle, 0, 0)
        piece.scale.setScalar(1.05)
        blast.velocities[index].set(Math.cos(angle) * 5, 2.4 + (index % 4) * .85, Math.sin(angle) * 5)
      })
    }
    if (this.boardPulse) {
      this.boardPulse.position.copy(this.player.position)
      this.boardPulse.position.y = this.surfaceHeight + .09
      this.boardPulse.scale.setScalar(.8)
      this.boardPulse.visible = true
    }

    const blastZone = { minZ: PLAYER_Z - 15, maxZ: PLAYER_Z + 7 }
    const removed = this.hazards.filter((hazard) => hazard.active &&
      longitudinalBoundsOverlap(blastZone, this.getHazardLongitudinalBounds(hazard)))
    for (const hazard of removed) {
      hazard.active = false
      hazard.group.visible = false
    }
    for (const hazard of removed) if (!hazard.oncoming) this.recycleHazard(hazard)
    if (clearRoute) {
      for (const route of this.roofRoutes) {
        if (route.lane !== this.laneIndex) continue
        const localZ = PLAYER_Z - route.group.position.z
        if (localZ >= ROUTE_DOWN_BACK && localZ <= ROUTE_UP_FRONT) this.recycleRoofRoute(route)
      }
    }
    this.elevatedTransfer.active = false
    this.surfaceTransitionKind = 'same-lane'
    this.updateTrackActorVisibility()
    this.emitSnapshot()
    return true
  }

  private createPowerUpModels() {
    this.powerPickup.name = 'track-power-up'
    for (const kind of POWER_UP_ORDER) {
      const mesh = new THREE.Mesh(this.models.compose([{ asset: `power-${kind}` }]), this.cityMaterial)
      mesh.name = `pickup-${kind}`
      mesh.receiveShadow = true
      this.powerModels.push(mesh)
      this.powerPickup.add(mesh)
    }
    this.scene.add(this.powerPickup)

    const jetpack = new THREE.Group()
    jetpack.name = 'runner-flight-equipment'
    jetpack.position.set(0, 2.67, 0.62)
    const gear = new THREE.Mesh(this.powerModels[POWER_UP_ORDER.indexOf('jetpack')].geometry, this.cityMaterial)
    this.jetExhaust = new THREE.Mesh(this.models.compose([{ asset: 'power-exhaust' }]), this.cityMaterial)
    jetpack.add(gear, this.jetExhaust)
    jetpack.visible = false
    this.jetpack = jetpack
    this.playerVisual.add(jetpack)
    this.playerVisual.getObjectByName('Chest')?.attach(jetpack)

    const pogo = new THREE.Mesh(this.powerModels[POWER_UP_ORDER.indexOf('pogo')].geometry, this.cityMaterial)
    pogo.name = 'runner-pogo-equipment'
    pogo.position.set(0, .98, -.30)
    pogo.scale.set(.90, 1.45, .90)
    pogo.visible = false
    this.pogoGear = pogo
    this.playerVisual.add(pogo)
  }

  private resetPowerUps() {
    this.powers.reset()
    this.jetpackGrace = 0
    this.airCoinFade = 0
    if (this.jetpack) this.jetpack.visible = false
    if (this.pogoGear) this.pogoGear.visible = false
    this.pickupSequence = 0
    this.nextPickupDistance = this.distance
    this.powerPickup.visible = false
    this.powerPickup.rotation.set(0, 0, 0)
    if (!this.roofTestMode) this.placePowerPickup(-32, 1)
  }

  private placePowerPickup(initialZ: number, preferredLane: number) {
    for (let z = initialZ; z > initialZ - 30; z -= 6) {
      for (let offset = 0; offset < LANES.length; offset += 1) {
        const lane = (preferredLane + offset) % LANES.length
        if (!this.isCoinPlacementClear(lane, z)) continue
        if (this.oncomingTrains.some((train) => {
          if (!train.active || train.lane !== lane) return false
          const reserved = getTrainReservation(this.getHazardLongitudinalBounds(train), TRAIN_LENGTH_SYSTEM.despawnSafetyZ)
          return z >= reserved.minZ - 4 && z <= reserved.maxZ + 4
        })) continue
        const variant = this.pickupSequence % POWER_UP_ORDER.length
        this.pickupKind = POWER_UP_ORDER[variant]
        this.pickupSequence += 1
        this.powerModels.forEach((mesh, index) => { mesh.visible = index === variant })
        this.powerPickup.position.set(LANES[lane], 1.47, z)
        this.powerPickup.visible = true
        return true
      }
    }
    return false
  }

  private updatePowerPickup(travel: number, delta: number) {
    if (this.roofTestMode) return
    if (this.powerPickup.visible) {
      this.powerPickup.position.z += travel
      this.powerPickup.position.y = 1.47 + Math.sin(this.elapsed * 3.8) * 0.13
      this.powerPickup.rotation.y += delta * 1.8
      if (this.powerPickup.position.z > PLAYER_Z + 6) {
        this.powerPickup.visible = false
        this.nextPickupDistance = this.distance + 35
      }
    } else if (!this.powers.has('jetpack') && this.distance >= this.nextPickupDistance) {
      if (!this.placePowerPickup(-77, this.pickupSequence % LANES.length)) {
        this.nextPickupDistance = this.distance + 8
      }
    }
  }

  private updatePowerTimers(delta: number) {
    const wasFlying = this.powers.has('jetpack')
    this.powers.step(delta)
    const flying = this.powers.has('jetpack')
    if (this.jetpack) this.jetpack.visible = flying
    if (this.pogoGear) {
      this.pogoGear.visible = this.powers.has('pogo')
      if (this.pogoGear.visible) {
        this.pogoGear.scale.y = 1.30 + 0.16 * THREE.MathUtils.smoothstep(this.jumpMotion.height, 0, 0.6)
        this.pogoGear.position.y = this.pogoGear.scale.y * 0.675
      }
    }
    if (flying) {
      this.airCoinFade = Math.min(1, this.airCoinFade + delta * 3)
      if (this.jetExhaust) this.jetExhaust.scale.y = 0.92 + Math.sin(this.elapsed * 45) * 0.13
    } else if (this.airCoinFade > 0) {
      this.airCoinFade = Math.max(0, this.airCoinFade - delta * 1.95)
      if (this.airCoinFade === 0) {
        for (const coin of this.coins) if (coin.flight) coin.mesh.visible = false
      }
    }
    this.jetpackGrace = Math.max(0, this.jetpackGrace - delta)
    if (wasFlying && !flying) {
      this.jumpMotion.velocity = -2.6
      this.jetpackGrace = JETPACK_EXIT_GRACE
    }
  }

  private placeAirCoin(coin: Coin) {
    coin.lane = this.flightCoinLane
    coin.baseY = AIR_COIN_HEIGHT
    coin.collected = false
    coin.magnetPull = 0
    coin.mesh.visible = true
    coin.mesh.position.set(LANES[coin.lane], AIR_COIN_HEIGHT, this.nextAirCoinZ)
    this.nextAirCoinZ -= AIR_COIN_SPACING
  }

  private collectPowerUp() {
    if (!this.powerPickup.visible) return
    const position = this.powerPickup.position
    if (Math.abs(position.z - PLAYER_Z) > 1.24 ||
      Math.abs(position.x - this.player.position.x) > 0.91 ||
      Math.abs(position.y - this.player.position.y - 1) > 1.44) return

    const kind = this.pickupKind
    this.powerPickup.visible = false
    this.nextPickupDistance = this.distance + 51
    this.powers.activate(kind)
    this.options.onPowerUp?.()
    this.triggerCoinBurst(position)
    if (kind === 'jetpack') {
      this.flightCoinLane = this.laneIndex
      this.nextAirCoinZ = PLAYER_Z - 12
      this.airCoinFade = 0
      for (const coin of this.coins) if (coin.flight) this.placeAirCoin(coin)
    } else if (kind === 'pogo' && !this.jumpMotion.airborne) {
      this.jumpMotion = tryStartJump(this.jumpMotion, this.player.position.y, POGO_VELOCITY).state
      this.triggerLandingEffect()
    }
    this.emitSnapshot()
  }

  private updateCoinAttraction(coin: Coin, delta: number) {
    const position = coin.mesh.position
    const dz = PLAYER_Z - position.z
    const dy = this.player.position.y + 1.05 - position.y
    const active = this.powers.has('magnet') && !coin.collected &&
      (coin.flight === this.powers.has('jetpack')) &&
      dz >= -1.6 && Math.abs(dy) < 3 &&
      Math.hypot(dz, position.x - this.player.position.x, dy) < MAGNET_RANGE
    coin.magnetPull = active
      ? Math.min(1, coin.magnetPull + delta * 4.7)
      : Math.max(0, coin.magnetPull - delta * 7.5)
  }

  private createCoinPool() {
    // All trails are placed before countdown. The tail stays beyond the fog
    // even after a trail has advanced to the rear recycle boundary.
    const count = this.roofRoutes.length * ROUTE_COIN_OFFSETS.length +
      GROUND_COIN_TRAILS * READABILITY_PLACEMENT.coinTrailLength
    for (let index = 0; index < count + AIR_COIN_COUNT; index += 1) {
      this.coins.push({
        mesh: new THREE.Group(), lane: 1, collected: false, baseY: 1.1,
        flight: index >= count, magnetPull: 0,
      })
    }
  }

  private createCoinInstances() {
    const geometry = this.models.compose([{ asset: 'coin' }])
    const instances = new THREE.InstancedMesh(geometry, this.cityMaterial, this.coins.length)
    instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    instances.castShadow = false
    instances.receiveShadow = false
    instances.frustumCulled = false
    this.coinInstances = instances
    this.scene.add(instances)
  }

  private syncCoinInstances() {
    const instances = this.coinInstances
    if (!instances) return
    let activeCount = 0
    for (const coin of this.coins) {
      const z = coin.mesh.position.z
      if (coin.collected || !coin.mesh.visible || z <= -HORIZON_LIMIT ||
        z >= READABILITY_PLACEMENT.gameplayVisibleFarZ) continue
      this.instanceTransform.position.copy(coin.mesh.position)
      if (coin.magnetPull > 0) {
        this.instanceTransform.position.lerp(this.player.position, coin.magnetPull)
        this.instanceTransform.position.y += coin.magnetPull * 1.05
      }
      this.instanceTransform.rotation.copy(coin.mesh.rotation)
      this.instanceTransform.scale.setScalar(coin.flight ? this.airCoinFade : 1)
      this.instanceTransform.updateMatrix()
      instances.setMatrixAt(activeCount, this.instanceTransform.matrix)
      activeCount += 1
    }
    instances.count = activeCount
    instances.instanceMatrix.needsUpdate = true
  }

  private createEffects() {
    const ringMaterial = flatMaterial(WORLD_PALETTE.effects.landing, 0)
    ringMaterial.depthWrite = false
    const ring = new THREE.Mesh(this.models.compose([{ asset: 'landing-ring' }]), ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.visible = false
    this.landingRing = ring
    this.scene.add(ring)

    const sparkleGeometry = this.models.compose([{ asset: 'spark' }])
    for (let burstIndex = 0; burstIndex < 4; burstIndex += 1) {
      const group = new THREE.Group()
      const burstMaterial = new THREE.MeshBasicMaterial({
        color: WORLD_PALETTE.reward.sparkle,
        transparent: true,
        opacity: 0,
      })
      const velocities: THREE.Vector3[] = []
      for (let i = 0; i < 5; i += 1) {
        const sparkle = new THREE.Mesh(sparkleGeometry, burstMaterial)
        group.add(sparkle)
        velocities.push(new THREE.Vector3())
      }
      group.visible = false
      this.coinBursts.push({ group, velocities, age: 1 })
      this.scene.add(group)
    }
  }

  private createTrackSystem() {
    const rails: TransitPlacement[] = LANES.flatMap((lane) => (
      getRailCenterlines(lane).map((x) => ({
        asset: 'rail',
        position: [x, TRACK_SYSTEM.vertical.railFootBottom, 0],
      }))
    ))
    const sleepers: TransitPlacement[] = LANES.flatMap((x) => (
      getSleeperPositions(-TRACK_LENGTH / 2, TRACK_LENGTH / 2).map((z) => ({
        asset: 'sleeper',
        position: [x, (TRACK_SYSTEM.vertical.sleeperBottom + TRACK_SYSTEM.vertical.sleeperTop) / 2, z],
      }))
    ))
    const bed = [{ asset: 'track-bed' }]
    const mode = this.trackDiagnosticMode
    const base = mode === 'rails' ? rails
      : mode === 'sleepers' ? sleepers
      : mode === 'bed' || mode === 'ballast' ? bed
      : [{ asset: 'station-floor' }, { asset: 'catenary' }, ...bed,
        ...sleepers, ...rails]

    const track = this.createTransitInstances(base, TRACK_SEGMENTS, mode
      ? `stage-13r-track-isolation-${mode}`
      : 'stage-13r-track-bed-rails-sleepers-platform-system')
    this.trackInstances = track
    if (!mode) {
      this.detailedTrackInstances = this.createTransitInstances(
        [{ asset: 'station-pavement-detail' }, { asset: 'track-shoulder-services' },
          { asset: 'track-junction-hardware' }],
        TRACK_SEGMENTS,
        'stage-13r-track-foreground',
        TRACK_DRESSING_FADE,
      )
    }
    const detailCapacity = TRACK_SEGMENTS * this.trackDetailTileCenters.length * LANES.length
    if (!mode || ['full', 'plates', 'fasteners'].includes(mode)) {
      this.trackConnectionInstances = this.createTransitInstances(
        [{ asset: 'rail-plate' }], detailCapacity, 'stage-13r-track-connection-plate-tiles', [82, 110, 1],
      )
    }
    if (!mode || ['full', 'clips', 'fasteners'].includes(mode)) {
      this.trackFastenerInstances = this.createTransitInstances(
        [{ asset: 'rail-clip' }], detailCapacity, 'stage-13r-track-fastener-clip-tiles', [27, 50, 1],
      )
    }
    if (!mode || ['full', 'ballast'].includes(mode)) {
      this.trackBallastInstances = this.createTransitInstances(
        [{ asset: 'ballast' }], detailCapacity, 'stage-13r-track-macro-ballast-tiles', [50, 74, 1],
      )
    }
    const overheadGeometry = this.models.compose([{ asset: 'gantry' }])
    const signedGantryGeometry = this.models.compose([{ asset: 'gantry' }, { asset: 'station-wayfinding' }])
    for (let index = 0; index < OVERHEAD_GANTRY_COUNT; index += 1) {
      const root = new THREE.Group()
      root.name = `stage-12-overhead-gantry-root-${index}`
      const visual = new THREE.Mesh(index % 2 ? overheadGeometry : signedGantryGeometry, this.cityMaterial)
      visual.name = `stage-12-overhead-gantry-visual-${index}`
      visual.receiveShadow = true
      root.add(visual)
      this.overheadGantries.push(root)
    }
    this.scene.add(...this.overheadGantries)
    this.resetTrackPlacement()
    this.syncTrackInstances()
  }

  private resetTrackPlacement() {
    let overheadIndex = 0
    for (let index = 0; index < TRACK_SEGMENTS; index += 1) {
      this.trackZs[index] = -index * TRACK_LENGTH + 9
      if (index % 3 === READABILITY_PLACEMENT.overheadTrackPhase) {
        this.overheadZs[overheadIndex] = this.trackZs[index] + OVERHEAD_GANTRY_TRACK_OFFSET
        overheadIndex += 1
      }
    }
  }

  private resetSceneryPlacement() {
    this.resetTrackPlacement()
    for (const [index, cell] of this.scenery.entries()) {
      cell.position.z = -index * SCENERY_SPACING
      this.updateSceneryVisibility(cell)
    }
    for (const layer of this.cityDepthLayers) {
      for (const instance of layer.instances) instance.z = instance.initialZ
    }
    this.syncCityDepthLayers()
  }

  private createTransitInstances(placements: TransitPlacement[], count: number, name: string, band?: StreamBand) {
    const mesh = new THREE.InstancedMesh(this.models.compose(placements), this.cityMaterial, count)
    if (band) setStreamBand(mesh.geometry, band)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.name = name
    this.scene.add(mesh)
    return mesh
  }

  private trackDetailTileOverlapsRamp(
    laneIndex: number,
    worldCenterZ: number,
  ) {
    const tileHalfLength = TRACK_SYSTEM.ballast.tileLength / 2
    for (const route of this.roofRoutes) {
      if (route.lane !== laneIndex) continue
      for (const rampCenter of ROUTE_RAMP_CENTERS) {
        if (trackDetailOverlapsFootprint(
          worldCenterZ,
          tileHalfLength,
          route.group.position.z + rampCenter,
          RAMP_LENGTH / 2,
          TRACK_SYSTEM.exclusionRules.rampPadding,
        )) return true
      }
    }
    return false
  }

  private trackDetailTileOverlapsHazard(laneIndex: number, worldCenterZ: number) {
    const tileHalfLength = TRACK_SYSTEM.ballast.tileLength / 2
    for (const hazard of this.hazards) {
      if (hazard.lane !== laneIndex) continue
      const bounds = hazard.visual.geometry.boundingBox
      const hazardHalfLength = hazard.kind === 'block'
        ? hazard.train.composition.totalLength / 2 + TRAIN_LENGTH_SYSTEM.headTailSafetyMargin
        : bounds
          ? Math.max(0.3, (bounds.max.z - bounds.min.z) / 2)
          : 0.65
      if (trackDetailOverlapsFootprint(
        worldCenterZ,
        tileHalfLength,
        hazard.group.position.z,
        hazardHalfLength,
        TRACK_SYSTEM.exclusionRules.hazardPadding,
      )) return true
    }
    return false
  }

  private syncTrackInstances() {
    if (!this.trackInstances) return
    let distantIndex = 0
    let detailedIndex = 0
    let plateIndex = 0
    let fastenerIndex = 0
    let ballastIndex = 0
    for (let index = 0; index < TRACK_SEGMENTS; index += 1) {
      this.instanceTransform.position.set(0, 0, this.trackZs[index])
      this.instanceTransform.rotation.set(0, 0, 0)
      this.instanceTransform.scale.set(1, 1, 1)
      this.instanceTransform.updateMatrix()
      const trackZ = this.trackZs[index]
      if (this.detailedTrackInstances &&
        trackZ + TRACK_LENGTH / 2 >= PLAYER_Z - TRACK_DRESSING_FADE[1]) {
        this.detailedTrackInstances.setMatrixAt(detailedIndex, this.instanceTransform.matrix)
        detailedIndex += 1
      }
      if (trackZ > -HORIZON_LIMIT || this.trackDiagnosticMode) {
        this.trackInstances.setMatrixAt(distantIndex, this.instanceTransform.matrix)
        distantIndex += 1
      }
      for (const tileCenter of this.trackDetailTileCenters) {
        const worldTileCenter = this.trackZs[index] + tileCenter
        const plateVisible = Boolean(this.trackConnectionInstances) &&
          trackDetailIsVisible(worldTileCenter, 'plate')
        const fastenerVisible = Boolean(this.trackFastenerInstances) &&
          trackDetailIsVisible(worldTileCenter, 'fastener')
        const ballastVisible = Boolean(this.trackBallastInstances) &&
          trackDetailIsVisible(worldTileCenter, 'ballast')
        if (!plateVisible && !fastenerVisible && !ballastVisible) continue
        for (let laneIndex = 0; laneIndex < LANES.length; laneIndex += 1) {
          const rampConflict = this.trackDetailTileOverlapsRamp(laneIndex, worldTileCenter)
          const hazardConflict = fastenerVisible &&
            this.trackDetailTileOverlapsHazard(laneIndex, worldTileCenter)
          const renderPlate = plateVisible && !rampConflict
          const renderFastener = fastenerVisible && !rampConflict && !hazardConflict
          const renderBallast = ballastVisible && !rampConflict
          if (!renderPlate && !renderFastener && !renderBallast) continue
          this.instanceTransform.position.set(LANES[laneIndex], 0, worldTileCenter)
          this.instanceTransform.rotation.set(0, 0, 0)
          this.instanceTransform.scale.set(1, 1, 1)
          this.instanceTransform.updateMatrix()
          if (
            this.trackConnectionInstances &&
            renderPlate
          ) {
            this.trackConnectionInstances.setMatrixAt(plateIndex, this.instanceTransform.matrix)
            plateIndex += 1
          }
          if (
            this.trackFastenerInstances &&
            renderFastener
          ) {
            this.trackFastenerInstances.setMatrixAt(fastenerIndex, this.instanceTransform.matrix)
            fastenerIndex += 1
          }
          if (
            this.trackBallastInstances &&
            renderBallast
          ) {
            this.trackBallastInstances.setMatrixAt(ballastIndex, this.instanceTransform.matrix)
            ballastIndex += 1
          }
        }
      }
    }
    for (let overheadIndex = 0; overheadIndex < this.overheadZs.length; overheadIndex += 1) {
      const overhead = this.overheadGantries[overheadIndex]
      overhead.position.set(0, 0, this.overheadZs[overheadIndex])
      overhead.rotation.set(0, 0, 0)
      overhead.scale.setScalar(1)
      overhead.visible = overhead.position.z > -HORIZON_LIMIT
    }
    this.trackInstances.count = distantIndex
    this.trackInstances.instanceMatrix.needsUpdate = true
    if (this.detailedTrackInstances) {
      this.detailedTrackInstances.count = detailedIndex
      this.detailedTrackInstances.instanceMatrix.needsUpdate = true
    }
    if (this.trackConnectionInstances) {
      this.trackConnectionInstances.count = plateIndex
      this.trackConnectionInstances.instanceMatrix.needsUpdate = true
    }
    if (this.trackFastenerInstances) {
      this.trackFastenerInstances.count = fastenerIndex
      this.trackFastenerInstances.instanceMatrix.needsUpdate = true
    }
    if (this.trackBallastInstances) {
      this.trackBallastInstances.count = ballastIndex
      this.trackBallastInstances.instanceMatrix.needsUpdate = true
    }
  }

  private createScenery(index: number) {
    const group = new THREE.Group()
    const side = index % 2 ? 1 : -1
    const buildingSide = this.cityDepthLayout.segments[index].nearSide
    const building = getBuildingFamilyId('near', this.cityDepthLayout.seed, index, 0, buildingSide)
    const hasBridge = index % 8 === 5
    const planting = getPlantingLayout(index, buildingSide, hasBridge)
    const hasTree = compositionHasTree(planting.composition)
    const ground = PEDESTRIAN_CORRIDOR.sidewalkSurfaceTop
    const initialZ = -index * SCENERY_SPACING
    const placements: TransitPlacement[] = [
      { asset: 'railing', position: [side * 8.15, ground, 0] },
      { asset: 'bench', position: [-side * 8.8, ground, 3.13], yaw: side * Math.PI / 2 },
      { asset: 'utility', position: [side * 9.3, ground, -3.2], yaw: side * Math.PI / 2 },
    ]
    const platform = PEDESTRIAN_CORRIDOR.platformSurfaceTop
    const facing = -side * Math.PI / 3.2
    const shelterYaw = -side * Math.PI / 2
    const shelterZ = index % 4 === 0 ? -0.75 : 0.8
    const streetClusters: TransitPlacement[] = [
      { asset: 'platform-information', position: [side * 6.92, platform, 4.7], yaw: facing / 2 },
      { asset: 'street-banner', position: [-side * 8.08, ground, -3.4], yaw: -facing / 2 },
      { asset: 'street-pavement-detail', position: [side * 6.99, platform, 4], scale: [.75, 1, .75] },
      { asset: 'street-pavement-detail', position: [-side * 9.38, ground, -4.25], yaw: -facing },
    ]
    let distantCanopy: TransitPlacement | undefined
    switch (index % 4) {
      case 0:
        streetClusters.push(
          { asset: 'platform-shelter', position: [side * 7.27, platform, shelterZ], yaw: shelterYaw },
          { asset: 'street-coffee', position: [-side * 10.77, ground, -1.32], yaw: -facing },
          { asset: 'street-pocket-garden', position: [-side * 9.02, ground, 2.95], yaw: -facing },
        )
        distantCanopy = { asset: 'street-distant-canopy', position: [side * 7.27, platform, shelterZ], yaw: shelterYaw }
        break
      case 1:
        streetClusters.push(
          { asset: 'street-market', position: [side * 10.66, ground, -2.35], yaw: facing },
          { asset: 'street-newsstand', position: [-side * 7.28, platform, -1.68], yaw: -facing / 2 },
          { asset: 'street-cycles', position: [-side * 8.92, ground, 4.53], yaw: -facing },
        )
        distantCanopy = { asset: 'street-distant-canopy', position: [side * 10.66, ground, -2.35], yaw: facing }
        break
      case 2:
        streetClusters.push(
          { asset: 'street-poster', position: [side * 7.18, platform, -2.35], yaw: facing / 2 },
          { asset: 'street-cycles', position: [-side * 9.05, ground, -0.9], yaw: -facing },
          { asset: 'street-pocket-garden', position: [side * 9.52, ground, 2.04], yaw: facing },
        )
        break
      default:
        streetClusters.push(
          { asset: 'platform-shelter', position: [side * 7.31, platform, shelterZ], yaw: shelterYaw },
          { asset: 'street-service', position: [-side * 9.67, ground, 2.1], yaw: -facing / 2 },
          { asset: 'street-poster', position: [-side * 8.55, ground, -3.65], yaw: -facing / 2 },
        )
        distantCanopy = { asset: 'street-distant-canopy', position: [side * 7.31, platform, shelterZ], yaw: shelterYaw }
    }
    const infill = {
      asset: 'street-corner-house',
      position: [-buildingSide * (14.1 + (index % 3) * .63), ground, 1.65] as [number, number, number],
      yaw: buildingSide * Math.PI / 2.55,
    }
    if (!hasTree || index % 2 === 0) {
      placements.push({ asset: 'lamp-post', position: [-buildingSide * 8.55, ground, -4.7] })
    }
    if (index % 3) {
      placements.push({ asset: 'planter', position: [side * 7.54, platform, -4.8] })
    }

    const add = (name: string, models: TransitPlacement[], band?: StreamBand) => {
      const mesh = new THREE.Mesh(this.models.compose(models), this.cityMaterial)
      mesh.name = name
      mesh.receiveShadow = true
      if (band) setStreamBand(mesh.geometry, band)
      mesh.userData.streamBand = band
      group.add(mesh)
    }
    const landmark = index % 8 === 1 ? 'quay-hall'
      : index % 4 === 3 ? 'quay-terrace' : undefined
    const buildingPosition: [number, number, number] = [
      buildingSide * (landmark ? 12.7 : 12.8 + (index % 3) * 1.05), ground, 0,
    ]
    const buildingYaw = landmark ? -buildingSide * Math.PI / 3.2 : 0
    const facade: TransitPlacement[] = [{
      asset: landmark ? `${landmark}-detail` : `building-near-${building}`,
      position: buildingPosition,
      yaw: buildingYaw,
    }]
    if (landmark === 'quay-hall') {
      const yard: TransitPlacement = {
        asset: 'quay-yard-arcade',
        position: [buildingSide * 14.7, ground, 6.05],
        yaw: -buildingSide * Math.PI / 3.2,
      }
      facade.push(yard)
    }
    if (!landmark && (building === 'stepped-block' || building === 'podium-block')) {
      const roofHeight = building === 'stepped-block' ? 14.2 : 11.6
      const waterTower: TransitPlacement = {
        asset: 'quay-rooftop',
        position: [buildingPosition[0] - buildingSide * 1.25, ground + roofHeight + 0.13, 1.24],
      }
      facade.push(waterTower)
    }
    if (index % 4 === 0) {
      streetClusters.push({
        asset: 'quay-service-cab', position: [side * 9.65, ground, -3.40], yaw: facing / 2,
      })
    } else if (index % 4 === 2) {
      streetClusters.push({
        asset: 'quay-street-vendor', position: [-side * 10.1, ground, -4.18], yaw: -facing,
      })
    }
    if (index % 3 !== 2) {
      streetClusters.push({
        asset: 'quay-dispatch-totem', position: [-side * 7.63, platform, 4.95], yaw: -facing / 2,
      })
    }
    add(`stage-12-near-scenery-${index}`, [...placements, ...streetClusters], [57, 86, 1])
    if (distantCanopy) add('station-canopy-silhouette', [distantCanopy], [57, 86, 2])
    if (index % 3 !== 2 && !hasBridge) add('station-infill', [infill], [82, 110, 1])
    add('quay-perimeter-blocks', [-1, 1].map((edge) => ({
      asset: `quay-perimeter-${(index + (edge > 0 ? 1 : 0)) % 3}`,
      position: [edge * 18.8, 0.30, 0],
      yaw: edge < 0 ? Math.PI : 0,
    })))
    // Keep facade silhouettes stable all the way through the fog boundary.
    add('station-building-detail', facade)
    if (hasTree) {
      const position: [number, number, number] = [planting.side * 9.2, ground, planting.treeZ]
      add(`stage-17-tree-full-${index}`, [{ asset: `tree-${index % 3}-near`, position }], [33, 61, 1])
      add(`stage-17-tree-far-${index}`, [{ asset: `tree-${index % 3}-far`, position }], [33, 61, 2])
    }
    add(`stage-17-low-vegetation-${index}`, [
      { asset: `shrub-${index % 3}`, position: [planting.side * 9.31, ground, -3.96] },
      { asset: `shrub-${(index + 2) % 3}`, position: [planting.side * 9.54, ground, -2.86], scale: [.72, .8, .86] },
    ], [40, 76, 1])
    if (hasBridge) add('stage-12-readability-bridge', [{ asset: 'bridge' }])
    group.position.z = initialZ
    this.updateSceneryVisibility(group)
    this.scenery.push(group)
    this.scene.add(group)
  }

  private createPlayer() {
    const shadow = new THREE.Mesh(
      this.models.compose([{
        asset: 'contact-shadow',
        scale: [PROPORTIONS.player.shadowRadius, 1, PROPORTIONS.player.shadowRadius],
      }]),
      new THREE.MeshBasicMaterial({
        color: WORLD_PALETTE.effects.contactShadow,
        transparent: true,
        opacity: LIGHTING_SHADOWS.contactShadowOpacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    )
    shadow.position.set(0, 0.035, PLAYER_Z - 0.14)
    shadow.renderOrder = 1
    this.playerShadow = shadow
    this.scene.add(shadow)

    this.player.name = 'player-gameplay-root'
    this.playerVisual.name = 'player-visual-avatar-root'
    const avatar = this.models.createRunner()
    this.playerVisual.add(avatar)
    this.characterAnimation = new RunnerAnimation(avatar, this.models.runnerClips)
    this.playerVisual.scale.setScalar(PLAYER_CHARACTER.visualScale)
    this.playerVisual.position.y = PLAYER_CHARACTER.visualFootOffset
    this.player.add(this.playerVisual)
    this.player.position.set(0, 0, PLAYER_Z)
    this.scene.add(this.player)
  }

  private createHazard(kind: HazardKind, oncoming = false): Hazard {
    const group = new THREE.Group()
    const visual = new THREE.Mesh(
      this.getHazardGeometry(kind === 'block' ? 'jump' : kind, 0),
      this.cityMaterial,
    )
    visual.name = `stage-12-hazard-${kind}`
    visual.castShadow = true
    visual.receiveShadow = true
    const train = this.createTrainVisual(0, 'standard', false, 1)
    visual.visible = kind !== 'block'
    train.group.visible = kind === 'block'
    group.add(visual, train.group)
    return {
      group,
      visual,
      train,
      kind,
      lane: 1,
      hit: false,
      variant: 0,
      direction: 1,
      trainPreset: 'standard',
      active: false,
      oncoming,
      bounds: { minZ: 0, maxZ: 0 },
    }
  }

  private getHazardGeometry(kind: HazardKind, variant: number) {
    if (kind === 'block') return this.getTrainModuleGeometry(variant, 'front', false)
    let geometry = this.hazardGeometryCache.get(kind)
    if (!geometry) {
      geometry = this.models.compose([{ asset: `barrier-${kind}` }])
      this.hazardGeometryCache.set(kind, geometry)
    }
    return geometry
  }

  private getRouteSurfaceAtLocalZ(localZ: number) {
    return getRouteSurfaceHeight(
      localZ,
      ROUTE_UP_FRONT,
      ROUTE_UP_BACK,
      ROUTE_ROOF_BACK,
      ROUTE_DOWN_BACK,
      TRAIN_ROOF_HEIGHT,
    )
  }

  private getRouteSurfaceAtWorldZ(lane: number, worldZ: number, rewind = 0) {
    let height = 0
    for (const route of this.roofRoutes) {
      if (route.lane !== lane) continue
      height = Math.max(height, this.getRouteSurfaceAtLocalZ(worldZ - route.group.position.z + rewind))
    }
    return height
  }

  private getHazardLongitudinalBounds(hazard: Hazard) {
    if (hazard.kind === 'block') {
      const halfLength = hazard.train.composition.totalLength / 2
      hazard.bounds.minZ = hazard.group.position.z - halfLength - (
        hazard.direction === 1
          ? TRAIN_FRONT_SYSTEM.rearProjection
          : TRAIN_FRONT_SYSTEM.maxForwardProjection
      )
      hazard.bounds.maxZ = hazard.group.position.z + halfLength + (
        hazard.direction === 1
          ? TRAIN_FRONT_SYSTEM.maxForwardProjection
          : TRAIN_FRONT_SYSTEM.rearProjection
      )
      return hazard.bounds
    }
    const geometryBounds = hazard.visual.geometry.boundingBox
    const halfLength = geometryBounds
      ? Math.max(0.3, (geometryBounds.max.z - geometryBounds.min.z) / 2)
      : 0.65
    hazard.bounds.minZ = hazard.group.position.z - halfLength
    hazard.bounds.maxZ = hazard.group.position.z + halfLength
    return hazard.bounds
  }

  private getObstacleTrainRoofAtWorldZ(lane: number, worldZ: number, rewind = 0) {
    for (const hazard of this.hazards) {
      if (!hazard.active || hazard.kind !== 'block' || hazard.lane !== lane) continue
      const roofHalfLength = hazard.train.composition.totalLength / 2 + 0.04
      const center = hazard.group.position.z - rewind * (hazard.oncoming ? 1 + ONCOMING_EXTRA_TRAVEL : 1)
      if (isInsideLongitudinalRoofFootprint(worldZ, center, roofHalfLength)) {
        return OBSTACLE_TRAIN_ROOF_HEIGHT
      }
    }
    return 0
  }

  private getSupportSurfaceAtWorldZ(lane: number, worldZ: number) {
    return Math.max(
      this.getRouteSurfaceAtWorldZ(lane, worldZ),
      this.getObstacleTrainRoofAtWorldZ(lane, worldZ),
    )
  }

  private getLandingSurfaceAtWorldZ(worldZ: number, playerX = this.player.position.x, rewind = 0) {
    for (let lane = 0; lane < LANES.length; lane += 1) {
      const routeHeight = this.getRouteSurfaceAtWorldZ(lane, worldZ, rewind)
      const trainHeight = this.getObstacleTrainRoofAtWorldZ(lane, worldZ, rewind)
      this.landingSurfaceHeights[lane] = Math.max(routeHeight, trainHeight)
      this.landingSurfaceKinds[lane] = trainHeight >= routeHeight && trainHeight > 0
        ? 'roof'
        : routeHeight > 0 && routeHeight < TRAIN_ROOF_HEIGHT - 1e-6
          ? 'ramp'
          : routeHeight > 0
            ? 'roof'
            : 'ground'
    }
    return resolveLandingSurfaceCandidate(
      playerX,
      PROPORTIONS.gameplay.rampWidth / 2,
      LANES,
      this.landingSurfaceHeights,
      this.landingSurfaceKinds,
      this.landingSurfaceCandidate,
    )
  }

  private routeOccupies(lane: number, worldZ: number, margin = 2.5) {
    return this.roofRoutes.some((route) => {
      if (route.lane !== lane) return false
      const localZ = worldZ - route.group.position.z
      return localZ <= ROUTE_UP_FRONT + margin && localZ >= ROUTE_DOWN_BACK - margin
    })
  }

  private getRouteTrainBounds(route: RoofRoute) {
    return getTrainLongitudinalBounds(
      route.group.position.z + route.train.group.position.z,
      route.direction,
      route.train.composition,
    )
  }

  private getHazardCandidateBounds(
    kind: HazardKind,
    centerZ: number,
    variant: number,
    preset: TrainLengthPreset,
    direction: TrainDirection,
  ) {
    if (kind === 'block') {
      return getTrainLongitudinalBounds(
        centerZ,
        direction,
        getTrainComposition(getTrainFrontFamily(variant), preset),
      )
    }
    const geometryBounds = this.getHazardGeometry(kind, variant).boundingBox
    const halfLength = geometryBounds
      ? Math.max(0.3, (geometryBounds.max.z - geometryBounds.min.z) / 2)
      : 0.65
    return { minZ: centerZ - halfLength, maxZ: centerZ + halfLength }
  }

  private getOtherLongTrainBounds(ignoreHazard?: Hazard) {
    const trains: { lane: number; minZ: number; maxZ: number }[] = this.roofRoutes.map((route) => ({
      lane: route.lane,
      ...this.getRouteTrainBounds(route),
    }))
    for (const hazard of this.hazards) {
      if (
        hazard === ignoreHazard ||
        !hazard.active ||
        hazard.kind !== 'block' ||
        hazard.trainPreset !== 'long'
      ) continue
      trains.push({ lane: hazard.lane, ...this.getHazardLongitudinalBounds(hazard) })
    }
    return trains
  }

  private createsThreeLaneLongWall(
    lane: number,
    candidate: { minZ: number; maxZ: number },
    ignoreHazard?: Hazard,
  ) {
    const byOtherLane = [0, 1, 2]
      .filter((otherLane) => otherLane !== lane)
      .map((otherLane) => this.getOtherLongTrainBounds(ignoreHazard).filter((train) => (
        train.lane === otherLane && longitudinalBoundsOverlap(candidate, train)
      )))
    if (byOtherLane.length !== 2) return false
    return byOtherLane[0].some((first) => byOtherLane[1].some((second) => (
      Math.max(candidate.minZ, first.minZ, second.minZ) <=
      Math.min(candidate.maxZ, first.maxZ, second.maxZ)
    )))
  }

  private isHazardPlacementClear(
    lane: number,
    candidate: { minZ: number; maxZ: number },
    kind: HazardKind,
    preset: TrainLengthPreset,
    ignoreHazard?: Hazard,
  ) {
    const routeMargin = kind === 'block'
      ? TRAIN_LENGTH_SYSTEM.headTailSafetyMargin
      : 5
    for (const route of this.roofRoutes) {
      if (route.lane !== lane) continue
      const routeBounds = {
        minZ: route.group.position.z + ROUTE_DOWN_BACK,
        maxZ: route.group.position.z + ROUTE_UP_FRONT,
      }
      if (longitudinalBoundsOverlap(candidate, routeBounds, routeMargin)) return false
    }
    for (const other of this.hazards) {
      if (other === ignoreHazard || !other.active || other.lane !== lane) continue
      const margin = kind === 'block' || other.kind === 'block'
        ? TRAIN_LENGTH_SYSTEM.minSameLaneGap
        : 3
      const bounds = this.getHazardLongitudinalBounds(other)
      const reserved = other.oncoming ? getTrainReservation(bounds, TRAIN_LENGTH_SYSTEM.despawnSafetyZ) : bounds
      if (longitudinalBoundsOverlap(candidate, reserved, margin)) {
        return false
      }
    }
    return preset !== 'long' || !this.createsThreeLaneLongWall(lane, candidate, ignoreHazard)
  }

  private staggerTrainCenter(
    lane: number,
    centerZ: number,
    candidate: { minZ: number; maxZ: number },
    ignoreHazard?: Hazard,
  ) {
    const otherTrains = [
      ...this.roofRoutes.map((route) => ({ lane: route.lane, ...this.getRouteTrainBounds(route) })),
      ...this.hazards
        .filter((hazard) => (
          hazard !== ignoreHazard && hazard.active && hazard.kind === 'block'
        ))
        .map((hazard) => ({ lane: hazard.lane, ...this.getHazardLongitudinalBounds(hazard) })),
    ]
    const aligned = otherTrains.some((other) => other.lane !== lane && (
      Math.abs(candidate.minZ - other.minZ) < TRAIN_LENGTH_SYSTEM.crossLaneStagger ||
      Math.abs(candidate.maxZ - other.maxZ) < TRAIN_LENGTH_SYSTEM.crossLaneStagger
    ))
    return aligned ? centerZ - TRAIN_LENGTH_SYSTEM.crossLaneStagger : centerZ
  }

  private findHazardPlacement(
    preferredLane: number,
    initialZ: number,
    kind: HazardKind,
    variant: number,
    requestedPreset: TrainLengthPreset,
    direction: TrainDirection,
    ignoreHazard?: Hazard,
  ): { lane: number; z: number; preset: TrainLengthPreset } {
    let preset = requestedPreset
    let z = initialZ
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const laneOrder = preset === 'long'
        ? [preferredLane === 1 ? 0 : preferredLane, preferredLane === 2 ? 0 : 2, 1]
        : [preferredLane, (preferredLane + 1) % 3, (preferredLane + 2) % 3]
      for (const lane of [...new Set(laneOrder)]) {
        if (preset === 'long' && lane === 1) continue
        let candidate = this.getHazardCandidateBounds(kind, z, variant, preset, direction)
        const staggeredZ = kind === 'block'
          ? this.staggerTrainCenter(lane, z, candidate, ignoreHazard)
          : z
        if (staggeredZ !== z) {
          candidate = this.getHazardCandidateBounds(
            kind,
            staggeredZ,
            variant,
            preset,
            direction,
          )
        }
        if (this.isHazardPlacementClear(lane, candidate, kind, preset, ignoreHazard)) {
          return { lane, z: staggeredZ, preset }
        }
      }
      z -= 8
    }
    if (preset === 'long') {
      preset = 'standard'
      return this.findHazardPlacement(
        preferredLane,
        z,
        kind,
        variant,
        preset,
        direction,
        ignoreHazard,
      )
    }
    return { lane: preferredLane, z, preset }
  }

  private isCoinPlacementClear(lane: number, worldZ: number) {
    if (this.routeOccupies(lane, worldZ, READABILITY_PLACEMENT.routeCoinClearance)) return false
    for (const hazard of this.hazards) {
      if (!hazard.active || hazard.lane !== lane) continue
      const clearance = READABILITY_PLACEMENT.hazardCoinClearance[hazard.kind]
      const bounds = this.getHazardLongitudinalBounds(hazard)
      if (worldZ > bounds.minZ - clearance && worldZ < bounds.maxZ + clearance) return false
    }
    return true
  }

  private findReadableCoinTrailLane(preferredLane: number, frontZ: number, coinCount: number) {
    return chooseReadableCoinTrailLane(
      preferredLane,
      frontZ,
      coinCount,
      (lane, worldZ) => this.isCoinPlacementClear(lane, worldZ),
    )
  }

  private placeRoofRoute(route: RoofRoute, lane: number, z: number) {
    route.lane = lane
    route.group.position.set(LANES[lane], 0, z)
  }

  private resetWorldObjects() {
    this.placeRoofRoute(this.roofRoutes[0], 1, this.roofTestMode ? -34 : -82)
    this.placeRoofRoute(this.roofRoutes[1], this.roofTestMode ? 2 : 0, this.roofTestMode ? -34 : -232)

    this.trainSpawnSequence = 0
    this.nextTrainTheme = 0
    this.nextTrainDispatch = this.distance + 104
    this.hazards.forEach((hazard) => {
      hazard.active = false
      hazard.group.visible = false
    })
    let hazardZ = this.roofTestMode ? -190 : -36
    this.hazards.forEach((hazard, index) => {
      if (hazard.oncoming) return
      hazardZ -= 22 + (index % 3) * 4
      const kind: HazardKind = index % 3 === 0 ? 'jump' : index % 3 === 1 ? 'block' : 'slide'
      const preferredLane = (index * 2 + 1) % 3
      const variant = (index + preferredLane) % TRAIN_PALETTES.length
      const family = getTrainFrontFamily(variant)
      const direction: TrainDirection = kind === 'block' && (index + preferredLane) % 2 === 0
        ? -1
        : 1
      const requestedPreset = kind === 'block'
        ? getTrainSpawnPreset(this.trainSpawnSequence, preferredLane, family)
        : 'standard'
      const placement = this.findHazardPlacement(
        preferredLane,
        hazardZ,
        kind,
        variant,
        requestedPreset,
        direction,
        hazard,
      )
      this.updateHazard(
        hazard,
        kind,
        placement.lane,
        placement.z,
        variant,
        direction,
        placement.preset,
      )
      hazard.group.visible = true
    })
    if (this.roofTestMode) {
      const shortTransferTrain = this.hazards.find((hazard) => hazard.kind === 'block')
      if (shortTransferTrain) {
        this.updateHazard(shortTransferTrain, 'block', 0, -34, 3, 1, 'short')
      }
    }

    this.powerPickup.visible = false
    if (!this.roofTestMode) this.dispatchOncomingTrain(true)
    this.resetPowerUps()

    const routeCoinZs = ROUTE_COIN_OFFSETS
    const routeCoinCount = routeCoinZs.length * this.roofRoutes.length
    let groundCoinZ = -21.5
    let groundCoinTrailLane: number = getCoinTrailPreferredLane(0)
    this.coins.forEach((coin, index) => {
      coin.route = undefined
      coin.localZ = undefined
      coin.magnetPull = 0
      if (coin.flight) {
        coin.mesh.visible = false
        coin.collected = true
        return
      }
      if (index < routeCoinCount) {
        const route = this.roofRoutes[Math.floor(index / routeCoinZs.length)]
        const localZ = routeCoinZs[index % routeCoinZs.length]
        const roofArc = localZ < -3 && localZ > -14
          ? Math.sin(((localZ + 14) / 11) * Math.PI) * 1.45
          : 0
        coin.route = route
        coin.localZ = localZ
        coin.lane = route.lane
        coin.baseY = this.getRouteSurfaceAtLocalZ(localZ) + 1.12 + Math.max(0, roofArc)
        coin.mesh.position.set(LANES[route.lane], coin.baseY, route.group.position.z + localZ)
        coin.collected = false
        coin.mesh.visible = true
        return
      }

      const groundIndex = index - routeCoinCount
      if (groundIndex > 0) groundCoinZ -= getCoinTrailStep(groundIndex)
      const trailIndex = Math.floor(groundIndex / READABILITY_PLACEMENT.coinTrailLength)
      const trailOffset = groundIndex % READABILITY_PLACEMENT.coinTrailLength
      if (trailOffset === 0) {
        const coinsRemaining = Math.min(
          READABILITY_PLACEMENT.coinTrailLength,
          this.coins.length - AIR_COIN_COUNT - index,
        )
        groundCoinTrailLane = this.findReadableCoinTrailLane(
          getCoinTrailPreferredLane(trailIndex),
          groundCoinZ,
          coinsRemaining,
        )
      }
      const z = groundCoinZ
      const lane = groundCoinTrailLane
      coin.lane = lane
      coin.collected = false
      coin.mesh.visible = true
      coin.baseY = this.getRouteSurfaceAtWorldZ(lane, z) + 1.08
      coin.mesh.position.set(LANES[lane], coin.baseY, z)
      coin.mesh.rotation.y = 0
    })
    this.recycledGroundCoinCount = this.coins.length - AIR_COIN_COUNT - routeCoinCount
    this.recycledGroundCoinLane = groundCoinTrailLane
    this.updateTrackActorVisibility()
    this.syncCoinInstances()
  }

  private updateHazard(
    hazard: Hazard,
    kind: HazardKind,
    lane: number,
    z: number,
    variant: number,
    direction: TrainDirection = 1,
    requestedTrainPreset?: TrainLengthPreset,
  ) {
    if (kind !== 'block' && (hazard.kind !== kind || hazard.variant !== variant)) {
      hazard.visual.geometry = this.getHazardGeometry(kind, variant)
    }
    let trainPreset = hazard.trainPreset
    if (kind === 'block') {
      const family = getTrainFrontFamily(variant)
      trainPreset = requestedTrainPreset ?? getTrainSpawnPreset(
        this.trainSpawnSequence,
        lane,
        family,
      )
      this.trainSpawnSequence += 1
      this.configureTrainAssembly(hazard.train, variant, trainPreset, direction)
    }
    hazard.kind = kind
    hazard.lane = lane
    hazard.variant = variant
    hazard.direction = direction
    hazard.trainPreset = trainPreset
    hazard.active = true
    hazard.hit = false
    hazard.group.position.set(LANES[lane], 0, z)
    hazard.group.rotation.y = 0
    hazard.visual.visible = kind !== 'block'
    hazard.visual.rotation.y = 0
    hazard.train.group.visible = kind === 'block'
    if (!hazard.oncoming) {
      this.lastHazardLane = lane
      this.lastHazardKind = kind
    }
  }

  private dispatchOncomingTrain(initial = false) {
    const train = this.oncomingTrains.find((candidate) => !candidate.active)
    if (!train) return false
    const variant = this.nextTrainTheme % TRAIN_PALETTES.length
    const firstZ = initial ? -42 : -148
    const firstLane = initial ? 2 : (this.nextTrainTheme + 1) % LANES.length
    const obstacles = [
      ...this.roofRoutes.map((route) => ({
        lane: route.lane,
        oncoming: false,
        minZ: route.group.position.z + ROUTE_DOWN_BACK,
        maxZ: route.group.position.z + ROUTE_UP_FRONT,
      })),
      ...this.hazards.filter((hazard) => hazard.active).map((hazard) => ({
        lane: hazard.lane,
        oncoming: hazard.oncoming,
        ...this.getHazardLongitudinalBounds(hazard),
      })),
    ]
    const searchDepth = initial ? 38 : 112
    for (let z = firstZ; z > firstZ - searchDepth; z -= 6) {
      const bounds = this.getHazardCandidateBounds('block', z, variant, 'short', 1)
      const reservation = getTrainReservation(bounds, TRAIN_LENGTH_SYSTEM.despawnSafetyZ)
      const encounter = getEncounterWindow(bounds, PLAYER_Z, ONCOMING_EXTRA_TRAVEL)
      for (let offset = 0; offset < LANES.length; offset += 1) {
        const lane = (firstLane + offset) % LANES.length
        if (this.powerPickup.visible && this.powerPickup.position.x === LANES[lane] &&
          this.powerPickup.position.z >= reservation.minZ - 5 &&
          this.powerPickup.position.z <= reservation.maxZ + 5) continue
        if (obstacles.some((other) => other.lane === lane && (
          other.oncoming ||
          longitudinalBoundsOverlap(reservation, other, TRAIN_LENGTH_SYSTEM.minSameLaneGap)
        ))) continue
        // At least one neighboring lane stays clear around the entire pass.
        const hasExit = LANES.some((_, candidateLane) => Math.abs(candidateLane - lane) === 1 &&
          !obstacles.some((other) => other.lane === candidateLane &&
            windowsOverlap(
              encounter,
              getEncounterWindow(other, PLAYER_Z, other.oncoming ? ONCOMING_EXTRA_TRAVEL : 0),
              8,
            )))
        if (!hasExit) continue
        this.updateHazard(train, 'block', lane, z, variant, 1, 'short')
        train.group.name = 'oncoming-service'
        this.nextTrainTheme += 1
        return true
      }
    }
    return false
  }

  private nearbyOncomingLane(): RunnerLane | null {
    if (this.status !== 'playing' || this.powers.has('jetpack')) return null
    for (const train of this.oncomingTrains) {
      if (!train.active) continue
      const encounter = getEncounterWindow(this.getHazardLongitudinalBounds(train), PLAYER_Z, ONCOMING_EXTRA_TRAVEL)
      if (encounter.entry <= Math.max(27, this.speed * 1.4) && encounter.exit > 0) {
        return train.lane as RunnerLane
      }
    }
    return null
  }

  private recycleHazard(hazard: Hazard) {
    const farthestZ = Math.min(...this.hazards.filter((item) => !item.oncoming).map((item) => item.group.position.z))
    const roll = Math.random()
    let kind: HazardKind = roll < 0.36 ? 'jump' : roll < 0.68 ? 'slide' : 'block'
    if (kind === this.lastHazardKind && Math.random() < 0.54) {
      kind = kind === 'jump' ? 'slide' : kind === 'slide' ? 'block' : 'jump'
    }
    let lane = Math.floor(Math.random() * 3)
    if (lane === this.lastHazardLane && Math.random() < 0.55) lane = (lane + 1 + Math.floor(Math.random() * 2)) % 3
    const spacing = 23 + Math.random() * 14 + (this.speed > 28 ? 4 : 0)
    const z = farthestZ - spacing
    const variant = (Math.floor(this.distance / 90) + lane + Math.floor(Math.random() * 3)) % TRAIN_PALETTES.length
    const family = getTrainFrontFamily(variant)
    const direction: TrainDirection = kind === 'block' && (this.trainSpawnSequence + lane) % 2 === 1
      ? -1
      : 1
    const requestedPreset = kind === 'block'
      ? getTrainSpawnPreset(this.trainSpawnSequence, lane, family)
      : 'standard'
    const placement = this.findHazardPlacement(
      lane,
      z,
      kind,
      variant,
      requestedPreset,
      direction,
      hazard,
    )
    this.updateHazard(
      hazard,
      kind,
      placement.lane,
      placement.z,
      variant,
      direction,
      placement.preset,
    )
  }

  private recycleCoin(coin: Coin) {
    let farthestZ = Number.POSITIVE_INFINITY
    for (const item of this.coins) {
      if (!item.route && !item.flight && item !== coin) farthestZ = Math.min(farthestZ, item.mesh.position.z)
    }
    const sequenceIndex = this.recycledGroundCoinCount
    const trailOffset = sequenceIndex % READABILITY_PLACEMENT.coinTrailLength
    const z = farthestZ - getCoinTrailStep(sequenceIndex)
    if (trailOffset === 0) {
      const trailIndex = Math.floor(sequenceIndex / READABILITY_PLACEMENT.coinTrailLength)
      this.recycledGroundCoinLane = this.findReadableCoinTrailLane(
        getCoinTrailPreferredLane(trailIndex),
        z,
        READABILITY_PLACEMENT.coinTrailLength,
      )
    }
    const lane = this.recycledGroundCoinLane
    this.recycledGroundCoinCount += 1
    coin.lane = lane
    coin.collected = false
    coin.magnetPull = 0
    coin.mesh.visible = true
    coin.baseY = this.getRouteSurfaceAtWorldZ(lane, z) + 1.08
    coin.mesh.position.set(LANES[lane], coin.baseY, z)
  }

  private recycleRoofRoute(route: RoofRoute) {
    const otherRoutes = this.roofRoutes.filter((item) => item !== route)
    const farthestZ = Math.min(...otherRoutes.map((item) => item.group.position.z))
    let z = farthestZ - 148 - Math.random() * 26
    let bestLane = 0
    let bestScore = Number.POSITIVE_INFINITY
    for (let attempt = 0; attempt < 4; attempt += 1) {
      bestScore = Number.POSITIVE_INFINITY
      for (let lane = 0; lane < 3; lane += 1) {
        const candidateBounds = {
          minZ: z + ROUTE_DOWN_BACK - TRAIN_LENGTH_SYSTEM.headTailSafetyMargin,
          maxZ: z + ROUTE_UP_FRONT + TRAIN_LENGTH_SYSTEM.headTailSafetyMargin,
        }
        let score = this.hazards.filter((hazard) => (
          hazard.active && hazard.lane === lane &&
          longitudinalBoundsOverlap(
            candidateBounds,
            hazard.oncoming
              ? getTrainReservation(this.getHazardLongitudinalBounds(hazard), TRAIN_LENGTH_SYSTEM.despawnSafetyZ)
              : this.getHazardLongitudinalBounds(hazard),
            TRAIN_LENGTH_SYSTEM.minSameLaneGap,
          )
        )).length
        if (otherRoutes.some((other) => (
          other.lane === lane && longitudinalBoundsOverlap(
            candidateBounds,
            {
              minZ: other.group.position.z + ROUTE_DOWN_BACK,
              maxZ: other.group.position.z + ROUTE_UP_FRONT,
            },
            TRAIN_LENGTH_SYSTEM.minSameLaneGap,
          )
        ))) score += 4
        if (score < bestScore) {
          bestScore = score
          bestLane = lane
        }
      }
      if (bestScore === 0) break
      z -= 28
    }
    this.placeRoofRoute(route, bestLane, z)
    this.coins.forEach((coin) => {
      if (coin.route !== route || coin.localZ === undefined) return
      coin.lane = bestLane
      coin.collected = false
      coin.mesh.visible = true
      coin.mesh.position.set(LANES[bestLane], coin.baseY, z + coin.localZ)
    })
  }

  private triggerCoinBurst(position: THREE.Vector3) {
    const burst = this.coinBursts[this.burstCursor % this.coinBursts.length]
    this.burstCursor += 1
    burst.age = 0
    burst.group.visible = true
    burst.group.position.copy(position)
    burst.group.children.forEach((child, index) => {
      child.position.set(0, 0, 0)
      child.scale.setScalar(1)
      const angle = (index / burst.group.children.length) * Math.PI * 2
      const speed = 1.7 + (index % 3) * 0.35
      burst.velocities[index].set(Math.cos(angle) * speed, 1.2 + (index % 2) * 0.9, Math.sin(angle) * speed * 0.48)
    })
  }

  private triggerLandingEffect() {
    if (!this.landingRing) return
    this.landingEffectAge = 0
    this.landingRing.visible = true
    this.landingRing.position.set(this.player.position.x, this.surfaceHeight + 0.07, PLAYER_Z)
    this.landingRing.scale.setScalar(0.8)
  }

  private updateEffects(delta: number) {
    if (this.landingRing?.visible) {
      this.landingEffectAge += delta
      const progress = Math.min(1, this.landingEffectAge / 0.42)
      this.landingRing.scale.setScalar(0.8 + progress * 2.5)
      const ringMaterial = this.landingRing.material
      if (ringMaterial instanceof THREE.MeshBasicMaterial) ringMaterial.opacity = (1 - progress) * 0.46
      if (progress >= 1) this.landingRing.visible = false
    }

    const blast = this.boardBlast
    if (blast?.group.visible) {
      blast.age += delta
      const progress = Math.min(1, blast.age / .68)
      blast.group.children.forEach((piece, index) => {
        const velocity = blast.velocities[index]
        piece.position.addScaledVector(velocity, delta)
        velocity.y -= delta * 10
        piece.rotation.x += delta * (6 + index % 4)
        piece.rotation.y += delta * 8
        piece.scale.setScalar(1 - progress)
      })
      blast.group.visible = progress < 1
      if (this.boardPulse) {
        this.boardPulse.scale.setScalar(.8 + progress * 7.6)
        const material = this.boardPulse.material as THREE.MeshBasicMaterial
        material.opacity = (1 - progress) ** 2 * .7
        this.boardPulse.visible = progress < 1
      }
    }
    this.coinBursts.forEach((burst) => {
      if (!burst.group.visible) return
      burst.age += delta
      const progress = Math.min(1, burst.age / 0.46)
      burst.group.children.forEach((child, index) => {
        const velocity = burst.velocities[index]
        child.position.addScaledVector(velocity, delta)
        velocity.y -= delta * 4.2
        child.rotation.x += delta * 8
        child.rotation.y += delta * 6
        child.scale.setScalar(Math.max(0.15, 1 - progress * 0.72))
      })
      const burstMaterial = (burst.group.children[0] as THREE.Mesh).material
      if (burstMaterial instanceof THREE.MeshBasicMaterial) burstMaterial.opacity = (1 - progress) * 0.95
      if (progress >= 1) burst.group.visible = false
    })
  }

  private animate = () => {
    if (this.destroyed) return
    this.animationFrame = requestAnimationFrame(this.animate)
    const rawDelta = this.clock.getDelta()
    const delta = Math.min(rawDelta, 0.05)

    if (this.status === 'playing') this.updateGame(delta)
    else if (this.status === 'menu' || this.status === 'countdown') this.updateIdle(delta)

    if (
      this.cameraViewMode === 'runner-pov' &&
      this.status !== 'paused' &&
      this.status !== 'gameover'
    ) this.updateRunnerPovCamera(delta)

    for (const diagnostic of this.geometryBoundsDiagnostics) {
      diagnostic.helper.box.setFromObject(diagnostic.target)
    }
    if (this.trackDiagnosticMode) this.applyTrackDiagnosticMode()

    this.renderer.render(this.scene, this.camera)
    if (this.profiling) this.updateProfile(rawDelta)
  }

  private updateProfile(rawDelta: number) {
    this.profileElapsed += rawDelta
    this.profileStateElapsed += rawDelta
    this.profileFrames += 1
    this.profileFrameTimes.push(rawDelta * 1000)
    const canvas = this.renderer.domElement
    if (this.profileStateElapsed >= 0.1) {
      canvas.dataset.motionState = JSON.stringify({
        lane: this.laneIndex,
        supportLane: this.supportLaneIndex,
        surfaceHeight: this.surfaceHeight,
        surfaceTransition: this.surfaceTransitionKind,
        jumpHeight: this.jumpMotion.height,
        crouching: this.isCrouching(),
        status: this.status,
        distance: this.distance,
        speed: this.speed,
        elevatedTransfer: this.elevatedTransfer.active,
      })
      this.profileStateElapsed = 0
    }
    if (this.profileElapsed < 4) return

    const sortedFrameTimes = [...this.profileFrameTimes].sort((a, b) => a - b)
    const percentile = (ratio: number) => sortedFrameTimes[
      Math.min(sortedFrameTimes.length - 1, Math.floor(sortedFrameTimes.length * ratio))
    ] ?? 0
    let sceneObjects = 0
    let shadowCasters = 0
    let shadowReceivers = 0
    let worldMeshesMissingResponse = 0
    let instancedMeshes = 0
    let nonUniformlyScaledObjects = 0
    let negativelyScaledObjects = 0
    const renderedTrianglesByFamily: Record<string, number> = {}
    const liveMaterials = new Set<THREE.Material>()
    const liveGeometries = new Set<THREE.BufferGeometry>()
    this.scene.traverse((object) => {
      sceneObjects += 1
      const { x: scaleX, y: scaleY, z: scaleZ } = object.scale
      if (scaleX < 0 || scaleY < 0 || scaleZ < 0) negativelyScaledObjects += 1
      if (Math.abs(scaleX - scaleY) > 1e-6 || Math.abs(scaleX - scaleZ) > 1e-6) {
        nonUniformlyScaledObjects += 1
      }
      if (!(object instanceof THREE.Mesh)) return
      liveGeometries.add(object.geometry)
      if (object instanceof THREE.InstancedMesh) instancedMeshes += 1
      const geometryTriangles = (object.geometry.index
        ? object.geometry.index.count
        : object.geometry.getAttribute('position').count) / 3
      const instanceCount = object instanceof THREE.InstancedMesh ? object.count : 1
      const geometryFamily = object.name.startsWith('city-depth-mid')
        ? 'mid-buildings'
        : object.name.startsWith('city-depth-far')
          ? 'far-buildings'
          : object.name.startsWith('stage-20-building-facade')
            ? 'near-building-facades'
          : object.name.startsWith('stage-12-near-scenery')
            ? 'near-buildings-and-props'
            : object.name || 'unnamed'
      renderedTrianglesByFamily[geometryFamily] =
        (renderedTrianglesByFamily[geometryFamily] ?? 0) + geometryTriangles * instanceCount
      if (object.castShadow) shadowCasters += 1
      if (object.receiveShadow) shadowReceivers += 1
      if (Array.isArray(object.material)) object.material.forEach((item) => liveMaterials.add(item))
      else liveMaterials.add(object.material)
      if (
        object.material === this.cityMaterial &&
        !object.geometry.getAttribute(MATERIAL_RESPONSE_ATTRIBUTE)
      ) {
        worldMeshesMissingResponse += 1
      }
    })
    const materialList = [...liveMaterials]
    const geometryList = [...liveGeometries]
    const uniqueGeometryVertices = geometryList.reduce((total, geometry) => (
      total + (geometry.getAttribute('position')?.count ?? 0)
    ), 0)
    const uniqueGeometryTriangles = geometryList.reduce((total, geometry) => {
      const positionCount = geometry.getAttribute('position')?.count ?? 0
      return total + (geometry.index ? geometry.index.count : positionCount) / 3
    }, 0)
    let missingNormalGeometries = 0
    let invalidNormalVertices = 0
    for (const geometry of geometryList) {
      const normal = geometry.getAttribute('normal')
      if (!normal) {
        missingNormalGeometries += 1
        continue
      }
      for (let index = 0; index < normal.count; index += 1) {
        const lengthSquared = normal.getX(index) ** 2 +
          normal.getY(index) ** 2 + normal.getZ(index) ** 2
        if (!Number.isFinite(lengthSquared) || lengthSquared < 0.25) invalidNormalVertices += 1
      }
    }
    const routeTrain = this.roofRoutes[0].train
    const obstacleTrain = this.hazards.find((hazard) => hazard.kind === 'block')?.train ??
      this.hazards[0].train
    const trainTriangles = (train: TrainAssembly) => [
      train.frontModule,
      train.middleModules,
      train.rearModule,
      train.connectors,
    ].reduce((total, mesh) => {
      const instanceCount = mesh instanceof THREE.InstancedMesh ? mesh.count : 1
      return total + (
        mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count
      ) / 3 * instanceCount
    }, 0)
    const playerVisualBounds = new THREE.Box3().setFromObject(this.playerVisual)
    const playerVisualSize = playerVisualBounds.getSize(new THREE.Vector3())
    let playerMeshes = 0
    let playerTriangles = 0
    let playerShadowCasters = 0
    const playerMaterials = new Set<THREE.Material>()
    this.playerVisual.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      playerMeshes += 1
      playerTriangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3
      if (object.castShadow) playerShadowCasters += 1
      if (Array.isArray(object.material)) object.material.forEach((material) => playerMaterials.add(material))
      else playerMaterials.add(object.material)
    })
    const routeTrainBounds = new THREE.Box3().setFromObject(routeTrain.group)
    const obstacleTrainBounds = new THREE.Box3().setFromObject(obstacleTrain.group)
    const routeTrainSize = routeTrainBounds.getSize(new THREE.Vector3())
    const obstacleTrainSize = obstacleTrainBounds.getSize(new THREE.Vector3())
    canvas.dataset.profile = JSON.stringify({
      fps: this.profileFrames / this.profileElapsed,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99),
      maxMs: sortedFrameTimes[sortedFrameTimes.length - 1] ?? 0,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? 0,
      materialSystem: {
        liveMaterialInstances: materialList.length,
        standardMaterials: materialList.filter((item) => (
          item instanceof THREE.MeshStandardMaterial &&
          !(item instanceof THREE.MeshPhysicalMaterial)
        )).length,
        physicalMaterials: materialList.filter((item) => (
          item instanceof THREE.MeshPhysicalMaterial
        )).length,
        basicMaterials: materialList.filter((item) => item instanceof THREE.MeshBasicMaterial).length,
        transparentMaterials: materialList.filter((item) => item.transparent).length,
        doubleSidedMaterials: materialList.filter((item) => item.side === THREE.DoubleSide).length,
        worldMeshesMissingResponse,
        responseAttribute: MATERIAL_RESPONSE_ATTRIBUTE,
        responseEncoding: 'normalized Uint8 vec4',
        responseBytesPerVertex: 4,
        environmentResponseMax: MATERIAL_ENVIRONMENT_RESPONSE_MAX,
        families: Object.values(MATERIAL_FAMILIES).map((family) => ({
          id: family.id,
          tier: family.tier,
          roughness: family.roughness,
          metalness: family.metalness,
          environmentResponse: family.environmentResponse,
          emissiveIntensity: family.emissiveIntensity,
          shading: family.shading,
        })),
        environment: {
          name: this.models.reflection.name,
          width: this.models.reflection.image.width,
          height: this.models.reflection.image.height,
          colorSpace: this.models.reflection.colorSpace,
          mapping: 'EquirectangularReflectionMapping',
          visibleAsBackground: false,
        },
      },
      geometrySystem: {
        edgeStandards: Object.values(EDGE_STANDARDS),
        liveUniqueGeometries: geometryList.length,
        uniqueGeometryVertices,
        uniqueGeometryTriangles,
        instancedMeshes,
        trainCacheEntries: this.trainGeometryCache.size,
        hazardCacheEntries: this.hazardGeometryCache.size,
        nonUniformlyScaledObjects,
        negativelyScaledObjects,
        missingNormalGeometries,
        invalidNormalVertices,
        renderedTrianglesByFamily,
        mergedWorldMeshesMissingMaterialResponse: worldMeshesMissingResponse,
        runtimeGeometryCreation: 'Blender GLB, indexed and batched at startup',
        colliderPolicy: 'train proxies remain independent; Stage 21 static depth follows the visible support footprint',
      },
      hazardSystem: {
        categories: {
          jump: 'ground-mounted low construction barricade',
          slide: 'ground-mounted elevated construction gantry with clear lower opening',
          block: 'ground obstacle train with traversable supported roof',
        },
        staticFamilies: HAZARD_VISUAL_FAMILIES,
        staticRoofHazards: false,
        laneCenters: LANES,
        orientation: 'warning face perpendicular to travel and authored toward +Z',
        drawCallsPerStaticHazard: 1,
        cacheEntries: this.hazardGeometryCache.size,
        recyclingPolicy: 'pooled roots swap the two cached merged static geometries',
      },
      rampVisualShell: {
        specification: RAMP_VISUAL_SHELL,
        approvedFootprint: {
          length: RAMP_LENGTH,
          width: PROPORTIONS.gameplay.rampWidth,
          angleDegrees: THREE.MathUtils.radToDeg(RAMP_VISUAL_ANGLE_RADIANS),
        },
        geometryCacheEntries: this.rampGeometryCache.size,
        drawCallsPerRamp: 1,
        shellColliderAgreement: 'deck upper plane uses the unchanged route-height endpoints',
        mounting: 'ground feet remain above support plane; high end is flush with route roof',
        lifecycle: 'both ramp meshes are children of the recycled roof-route root',
        culling: 'one merged mesh per ramp; bounds include deck, panels, rails, feet, and supports',
      },
      sceneObjects,
      shadowCasters,
      shadowReceivers,
      bufferWidth: canvas.width,
      bufferHeight: canvas.height,
      pixelRatio: this.renderer.getPixelRatio(),
      lane: this.laneIndex,
      supportLane: this.supportLaneIndex,
      surfaceHeight: this.surfaceHeight,
      surfaceTransition: this.surfaceTransitionKind,
      status: this.status,
      distance: this.distance,
      speed: this.speed,
      rampLength: RAMP_LENGTH,
      rampAngleDegrees: THREE.MathUtils.radToDeg(Math.atan(TRAIN_ROOF_HEIGHT / RAMP_LENGTH)),
      cameraY: this.camera.position.y,
      cameraZ: this.camera.position.z,
      cameraFov: this.camera.fov,
      cameraLookHeight: this.cameraViewMode === 'runner-pov'
        ? this.camera.position.y - RUNNER_POV_CAMERA.lookDown
        : this.camera.position.y + CHASE_CAMERA.lookHeight - CHASE_CAMERA.groundHeight,
      cameraLookZ: CHASE_CAMERA.lookZ,
      worldOuterEdge: WORLD_WIDTH.cityGroundOuterEdge,
      foundationDepth: WORLD_WIDTH.foundationDepth,
      scenerySpacing: SCENERY_SPACING,
      playerVisualScale: PLAYER_CHARACTER.visualScale,
      playerVisualHeight: PLAYER_VISUAL_HEIGHT,
      playerVisualBounds: {
        width: playerVisualSize.x,
        height: playerVisualSize.y,
        depth: playerVisualSize.z,
        minY: playerVisualBounds.min.y,
        maxY: playerVisualBounds.max.y,
      },
      playerCharacterSystem: {
        architecture: 'Blender armature, weighted skin and glTF actions',
        gameplayRoot: this.player.name,
        visualRoot: this.playerVisual.name,
        authoredHeight: PLAYER_CHARACTER.authoredHeight,
        authoredFootLevel: PLAYER_CHARACTER.authoredFootLevel,
        neutralWidth: PLAYER_CHARACTER.neutralWidth,
        meshCount: playerMeshes,
        materialCount: playerMaterials.size,
        triangles: playerTriangles,
        shadowCasters: playerShadowCasters,
        clip: this.characterAnimation.state,
        phase: this.characterAnimation.phase,
        semanticReferences: ['Hips', 'Chest', 'Head', 'HandL', 'HandR', 'FootL', 'FootR'],
      },
      playerTrainScaleReference: {
        ...PLAYER_TRAIN_SCALE,
        neutralVisualWidth: PLAYER_TRAIN_SCALE.authoredNeutralWidth *
          PLAYER_TRAIN_SCALE.visualScale,
        neutralPlayerRoofShare: (
          PLAYER_TRAIN_SCALE.authoredNeutralWidth * PLAYER_TRAIN_SCALE.visualScale
        ) / TRAIN_FORM.roofDeckWidth,
      },
      trainBodyWidth: TRAIN_FORM.maxBodyWidth,
      trainRoofWidth: TRAIN_FORM.roofDeckWidth,
      trainLaneClearance: LANES[1] - LANES[0] -
        getTrainFormDimensions(TRAIN_ROOF_HEIGHT).maxVisualWidth,
      trainForm: {
        route: getTrainFormDimensions(TRAIN_ROOF_HEIGHT),
        obstacle: getTrainFormDimensions(OBSTACLE_TRAIN_ROOF_HEIGHT),
      },
      trainFrontSystem: {
        specification: TRAIN_FRONT_SYSTEM,
        themeFamilies: TRAIN_PALETTES.map((_, themeIndex) => getTrainFrontFamily(themeIndex)),
        wagonWheels: getTrainWheelPlacements(TRAIN_LENGTH_SYSTEM.wagonLength),
        orientationPolicy: 'front geometry authors toward +Z; reverse trains rotate +PI around Y',
        mirroringPolicy: 'no negative-scale mirroring',
        visualOnly: true,
      },
      trainLengthSystem: TRAIN_LENGTH_SYSTEM,
      trainGeometryCacheSize: this.trainGeometryCache.size,
      routeTrainTriangles: trainTriangles(routeTrain),
      obstacleTrainTriangles: trainTriangles(obstacleTrain),
      routeTrainGeometryBounds: {
        width: routeTrainSize.x,
        height: routeTrainSize.y,
        length: routeTrainSize.z,
        minY: routeTrainBounds.min.y,
        maxY: routeTrainBounds.max.y,
      },
      obstacleTrainGeometryBounds: {
        width: obstacleTrainSize.x,
        height: obstacleTrainSize.y,
        length: obstacleTrainSize.z,
        minY: obstacleTrainBounds.min.y,
        maxY: obstacleTrainBounds.max.y,
      },
      gameplayTrainProxies: {
        frontColliderWidth: 2.16,
        obstacleColliderLength: 'full preset assembly bounds',
        obstacleRoofHeight: OBSTACLE_TRAIN_ROOF_HEIGHT,
        routeRoofHeight: TRAIN_ROOF_HEIGHT,
        traversalWidth: PROPORTIONS.gameplay.rampWidth,
        jointPolicy: 'continuous scalar roof surface across every inter-car joint',
        laneCenterSpacing: LANES[1] - LANES[0],
      },
      trackSystem: {
        profile: TRACK_SYSTEM,
        laneCenters: LANES,
        railCenterlines: LANES.map((trackCenter) => getRailCenterlines(trackCenter)),
        sleeperPositionsPerSegment: getSleeperPositions(-TRACK_LENGTH / 2, TRACK_LENGTH / 2),
        baseSegmentVertices: this.trackInstances?.geometry.getAttribute('position')?.count ?? 0,
        baseSegmentTriangles: (
          this.trackInstances?.geometry.index?.count ??
          this.trackInstances?.geometry.getAttribute('position')?.count ??
          0
        ) / 3,
        plateTileVertices:
          this.trackConnectionInstances?.geometry.getAttribute('position')?.count ?? 0,
        plateTileTriangles: (
          this.trackConnectionInstances?.geometry.index?.count ??
          this.trackConnectionInstances?.geometry.getAttribute('position')?.count ??
          0
        ) / 3,
        fastenerTileVertices:
          this.trackFastenerInstances?.geometry.getAttribute('position')?.count ?? 0,
        fastenerTileTriangles: (
          this.trackFastenerInstances?.geometry.index?.count ??
          this.trackFastenerInstances?.geometry.getAttribute('position')?.count ??
          0
        ) / 3,
        ballastTileVertices:
          this.trackBallastInstances?.geometry.getAttribute('position')?.count ?? 0,
        ballastTileTriangles: (
          this.trackBallastInstances?.geometry.index?.count ??
          this.trackBallastInstances?.geometry.getAttribute('position')?.count ??
          0
        ) / 3,
        baseSegmentInstances: this.trackInstances?.count ?? 0,
        activePlateTileInstances: this.trackConnectionInstances?.count ?? 0,
        activeFastenerTileInstances: this.trackFastenerInstances?.count ?? 0,
        activeBallastTileInstances: this.trackBallastInstances?.count ?? 0,
        sleeperPhasePolicy: 'logical world phase; half-open intervals; exact 1.5 m cadence',
        railContinuityPolicy: 'open-ended profile; exact 18 m segment contract; no overlap',
        pedestrianCorridor: PEDESTRIAN_CORRIDOR,
        pedestrianContinuityPolicy:
          'open-ended merged profiles; exact 18 m segment contract; deterministic 6 m half-open seam phase',
        pedestrianCollisionPolicy: 'visual-only; no new surface colliders or gameplay proxies',
        fastenerPolicy: 'one instanced tile batch; two readable clamp wedges per rail contact',
        detailPolicy: 'plates to -108 m; ballast tiles to -72 m; clips to -48 m',
        exclusionPolicy: '4.5 m tiles suppress ballast/plates at ramps and clips at ramps/barriers',
        collisionPolicy: 'all Stage 13R geometry is visual-only',
        diagnosticMode: this.trackDiagnosticMode,
      },
      railGauge: TRACK_SYSTEM.gauge,
      sleeperLength: TRACK_SYSTEM.sleeper.length,
      platformTop: PEDESTRIAN_CORRIDOR.platformSurfaceTop,
      buildingFloorHeight: PROPORTIONS.building.floorHeight,
      coinDiameter: PROPORTIONS.coin.radius * 2,
      overheadHeight: OVERHEAD_GANTRY_HEIGHT,
      shadowMapType: 'PCFSoftShadowMap',
      shadowMapSize: this.shadowMapSize,
      keyPosition: LIGHTING_SHADOWS.keyPosition,
      keyTarget: LIGHTING_SHADOWS.keyTarget,
      shadowCamera: LIGHTING_SHADOWS.camera,
      shadowBias: LIGHTING_SHADOWS.bias,
      shadowNormalBias: LIGHTING_SHADOWS.normalBias,
      elevatedTransfer: this.elevatedTransfer.active,
      trainHazards: this.hazards
        .filter((hazard) => hazard.kind === 'block')
        .map((hazard) => ({
          lane: hazard.lane,
          z: hazard.group.position.z,
          variant: hazard.variant,
          direction: hazard.direction,
          preset: hazard.trainPreset,
          carCount: hazard.train.composition.carCount,
          totalLength: hazard.train.composition.totalLength,
          bounds: this.getHazardLongitudinalBounds(hazard),
          groupScale: hazard.group.scale.toArray(),
          visualScale: hazard.train.group.scale.toArray(),
          geometryWidth: getTrainFormDimensions(OBSTACLE_TRAIN_ROOF_HEIGHT).maxVisualWidth,
        })),
      routePositions: this.roofRoutes.map((route) => ({
        lane: route.lane,
        z: route.group.position.z,
        direction: route.direction,
        preset: route.trainPreset,
        carCount: route.train.composition.carCount,
        totalLength: route.train.composition.totalLength,
        bounds: this.getRouteTrainBounds(route),
        groupScale: route.group.scale.toArray(),
      })),
      cityDepth: {
        seed: this.cityDepthLayout.seed,
        cycleLength: this.cityDepthLayout.cycleLength,
        setbacks: this.cityDepthLayout.setbacks,
        skylineCount: CITY_DEPTH.skylineCount,
        densitySegments: {
          open: this.cityDepthLayout.segments.filter((segment) => segment.density === 'open').length,
          medium: this.cityDepthLayout.segments.filter((segment) => segment.density === 'medium').length,
          dense: this.cityDepthLayout.segments.filter((segment) => segment.density === 'dense').length,
        },
        layers: this.cityDepthLayers.map((layer) => ({
          name: layer.name,
          familyId: layer.familyId,
          instances: layer.instances.length,
          active: layer.activeCount,
          parallax: layer.parallax,
          backCullZ: layer.backCullZ,
          frontCullZ: layer.frontCullZ,
        })),
      },
      buildingMassing: {
        nearFamilies: (Object.keys(BUILDING_FAMILIES) as BuildingFamilyId[]).map((familyId) => ({
          familyId,
          instances: this.cityDepthLayout.segments.filter((segment) => (
            getBuildingFamilyId(
              'near',
              this.cityDepthLayout.seed,
              segment.index,
              0,
              segment.nearSide,
            ) === familyId
          )).length,
        })),
        midFamilies: this.cityDepthLayers
          .filter((layer) => layer.name === 'mid')
          .map((layer) => ({ familyId: layer.familyId, instances: layer.instances.length })),
        farFamilies: this.cityDepthLayers
          .filter((layer) => layer.name === 'far')
          .map((layer) => ({ familyId: layer.familyId, instances: layer.instances.length })),
        skylineRoles: ['filler', 'supporting', 'dominant'].map((heightRole) => ({
          heightRole,
          instances: Array.from({ length: CITY_DEPTH.skylineCount }, (_, index) => (
            getSkylineSilhouette(index, this.cityDepthLayout.seed)
          )).filter((preset) => preset.heightRole === heightRole).length,
        })),
        presets: (Object.values(BUILDING_FAMILIES) as BuildingFamilyPreset[]).map((preset) => ({
          ...getBuildingFamilyMetrics(preset, PROPORTIONS.building.floorHeight),
          label: preset.label,
          heightRole: preset.heightRole,
          roofProfile: preset.roofProfile,
          massCount: preset.masses.length,
        })),
        transformedNonUniformly: 0,
      },
      buildingFacades: {
        families: Object.values(FACADE_FAMILIES),
        mapping: (Object.keys(BUILDING_FAMILIES) as BuildingFamilyId[]).map((familyId) => ({
          buildingFamilyId: familyId,
          facadeFamilyId: getFacadeFamily(familyId).id,
        })),
        corridorOrientation: 'side-sign selects the inward X face; no negative scale mirroring',
        geometryReuse: 'one merged static detail mesh per near segment; one instanced mesh per mid family',
        detailShadowPolicy: 'near detail meshes and all mid/far facade meshes do not cast shadows',
      },
      readabilityPlacement: READABILITY_PLACEMENT,
    })
    this.profileElapsed = 0
    this.profileFrames = 0
    this.profileFrameTimes.length = 0
  }

  private updateGame(delta: number) {
    this.elapsed += delta
    const baseSpeed = this.maxSpeedTestMode ? MAX_SPEED : getRunnerSpeed(this.elapsed, this.distance)
    this.boardRemaining = Math.max(0, this.boardRemaining - delta)
    this.boardRecovery = Math.max(0, this.boardRecovery - delta)
    this.speed = baseSpeed * (this.isRidingBoard() ? BOARD_SPEED_FACTOR : 1)
    const travel = this.speed * delta
    this.distance += travel
    if (this.powers.has('double')) this.bonusDistance += travel
    this.score = Math.floor((this.distance + this.bonusDistance) * 4.5) + this.coinCount * 25 + this.bonusCoinScore
    this.updatePowerTimers(delta)

    this.previousPlayerPosition.copy(this.player.position)
    this.updateWorld(travel, delta)
    this.updatePlayer(delta, travel)
    this.checkCollisions(this.previousPlayerPosition, travel)

    this.snapshotTimer += delta
    if (this.snapshotTimer > 0.09) {
      this.snapshotTimer = 0
      this.emitSnapshot()
    }
  }

  private updateIdle(delta: number) {
    if (this.status === 'menu') this.elapsed += delta * 0.42
    this.player.position.y = 0
    this.player.scale.set(1, 1, 1)
    this.player.rotation.set(0, 0, 0)
    this.playerVisual.rotation.set(0, 0, 0)
    this.characterAnimation.update(delta, 'Idle')
    this.updatePlayerShadow(0, 0)
    this.coins.forEach((coin) => {
      coin.mesh.rotation.y += delta * 2.1
      coin.mesh.rotation.z = Math.sin(this.elapsed * 2 + coin.mesh.position.z) * 0.12
    })
    this.syncCoinInstances()
  }

  private updateSceneryVisibility(item: THREE.Group) {
    const z = item.position.z
    const distance = PLAYER_Z - z
    item.visible = distance < HORIZON_LIMIT && z < READABILITY_PLACEMENT.sceneryVisibleFarZ
    const casts = item.visible && z > LIGHTING_SHADOWS.sceneryCasterNearZ &&
      z < LIGHTING_SHADOWS.sceneryCasterFarZ
    for (const child of item.children) {
      if (!(child instanceof THREE.Mesh)) continue
      const band = child.userData.streamBand as StreamBand | undefined
      child.visible = item.visible && (!band || (band[2] === 1 ? distance < band[1] : distance >= band[0]))
      child.castShadow = child.visible && casts && band?.[2] !== 2 &&
        !child.name.startsWith('stage-17-low-vegetation') && child.name !== 'quay-perimeter-blocks'
    }
  }

  private updateTrackActorVisibility() {
    const isolated = this.trainDiagnosticMode?.includes('isolated') ||
      this.trainDiagnosticMode?.includes('composition')
    for (const route of this.roofRoutes) {
      route.group.visible = !isolated &&
        route.group.position.z + ROUTE_UP_FRONT > -HORIZON_LIMIT &&
        route.group.position.z + ROUTE_DOWN_BACK < READABILITY_PLACEMENT.routeVisibleFarZ
    }
    for (const hazard of this.hazards) {
      const bounds = this.getHazardLongitudinalBounds(hazard)
      hazard.group.visible = hazard.active && !isolated && bounds.maxZ > -HORIZON_LIMIT - TRAIN_LENGTH_SYSTEM.cullSafetyMargin &&
        bounds.minZ < READABILITY_PLACEMENT.gameplayVisibleFarZ + TRAIN_LENGTH_SYSTEM.cullSafetyMargin
    }
  }

  private updateWorld(travel: number, delta: number) {
    const totalTrackLength = TRACK_LENGTH * TRACK_SEGMENTS
    for (let index = 0; index < this.trackZs.length; index += 1) {
      this.trackZs[index] += travel
      if (this.trackZs[index] > TRACK_RECYCLE_Z) this.trackZs[index] -= totalTrackLength
    }
    for (let index = 0; index < this.overheadZs.length; index += 1) {
      this.overheadZs[index] += travel
      if (this.overheadZs[index] > OVERHEAD_GANTRY_RECYCLE_Z) {
        this.overheadZs[index] -= totalTrackLength
      }
    }
    this.syncTrackInstances()

    this.scenery.forEach((item) => {
      item.position.z += travel * CITY_DEPTH.parallax.foreground
      if (item.position.z > 34) item.position.z -= this.scenery.length * SCENERY_SPACING
      this.updateSceneryVisibility(item)
    })
    this.updateCityDepthLayers(travel)

    this.roofRoutes.forEach((route) => {
      route.group.position.z += travel
      if (route.group.position.z > PLAYER_Z - ROUTE_DOWN_BACK + 7) this.recycleRoofRoute(route)
    })
    this.hazards.forEach((hazard) => {
      if (!hazard.active) return
      hazard.group.position.z += travel * (hazard.oncoming ? 1 + ONCOMING_EXTRA_TRAVEL : 1)
      if (this.getHazardLongitudinalBounds(hazard).minZ > TRAIN_LENGTH_SYSTEM.despawnSafetyZ) {
        if (hazard.oncoming) hazard.active = false
        else this.recycleHazard(hazard)
      }
    })
    if (!this.roofTestMode && this.distance >= this.nextTrainDispatch) {
      this.nextTrainDispatch = this.distance + (this.dispatchOncomingTrain() ? 86 : 10)
    }
    this.updatePowerPickup(travel, delta)
    this.updateTrackActorVisibility()

    this.coins.forEach((coin) => {
      if (coin.flight && !coin.mesh.visible) return
      if (coin.route && coin.localZ !== undefined) {
        coin.lane = coin.route.lane
        coin.mesh.position.x = LANES[coin.route.lane]
        coin.mesh.position.z = coin.route.group.position.z + coin.localZ
      } else {
        coin.mesh.position.z += travel
      }
      this.updateCoinAttraction(coin, delta)
      coin.mesh.rotation.y += delta * 5.6
      coin.mesh.rotation.z = Math.sin(this.elapsed * 2.2 + coin.mesh.position.z) * 0.08
      coin.mesh.position.y = coin.baseY + Math.sin(this.elapsed * 5.5 + coin.mesh.position.z * 0.16) * 0.08
    })
    // Advance the full pool first. Appending a trail behind positions that
    // have not advanced yet would shorten the buffer on long frames.
    const expired = this.coins.filter((coin) => !coin.route && !coin.flight &&
      coin.mesh.position.z > GROUND_COIN_REAR_Z)
    if (expired.length > 1) expired.sort((a, b) => b.mesh.position.z - a.mesh.position.z)
    for (const coin of expired) this.recycleCoin(coin)
    if (this.powers.has('jetpack')) {
      this.nextAirCoinZ += travel
      for (const coin of this.coins) {
        if (coin.flight && coin.mesh.position.z > GROUND_COIN_REAR_Z) this.placeAirCoin(coin)
      }
    }
    this.syncCoinInstances()

    this.updateEffects(delta)
  }

  private updatePlayer(delta: number, travel: number) {
    const previousPlayerX = this.player.position.x
    const xDelta = this.targetX - previousPlayerX
    this.player.position.x += xDelta * Math.min(1, delta * 17.5)
    this.laneVisualLean = damp(
      this.laneVisualLean,
      THREE.MathUtils.clamp(xDelta / (LANES[1] - LANES[0]), -1, 1),
      18,
      delta,
    )
    this.player.rotation.set(0, 0, 0)

    this.previousSurfaceHeight = this.surfaceHeight
    const sourceLane = this.supportLaneIndex
    let sourceSurface = this.getSupportSurfaceAtWorldZ(sourceLane, PLAYER_Z)
    const destinationRouteSurface = this.getRouteSurfaceAtWorldZ(this.laneIndex, PLAYER_Z)
    const destinationTrainSurface = this.getObstacleTrainRoofAtWorldZ(this.laneIndex, PLAYER_Z)
    let destinationSurface = Math.max(destinationRouteSurface, destinationTrainSurface)
    let intermediateSurface = Math.abs(sourceLane - this.laneIndex) === 2
      ? this.getSupportSurfaceAtWorldZ(1, PLAYER_Z)
      : 0
    const transferIsCurrent = this.elevatedTransfer.active &&
      this.elevatedTransfer.sourceLane === sourceLane &&
      this.elevatedTransfer.destinationLane === this.laneIndex &&
      this.distance - this.elevatedTransfer.startedDistance <= ELEVATED_TRANSFER_MAX_DISTANCE
    if (transferIsCurrent) {
      sourceSurface = Math.max(sourceSurface, this.elevatedTransfer.sourceSurface)
      destinationSurface = Math.max(destinationSurface, this.elevatedTransfer.destinationSurface)
      intermediateSurface = Math.max(intermediateSurface, this.elevatedTransfer.intermediateSurface)
    } else if (this.elevatedTransfer.active) {
      this.elevatedTransfer.active = false
    }
    const transitionDistance = Math.abs(LANES[this.laneIndex] - LANES[sourceLane])
    const transitionProgress = transitionDistance < 0.01
      ? 1
      : 1 - Math.abs(LANES[this.laneIndex] - this.player.position.x) / transitionDistance
    const transitionInput = this.surfaceTransitionInput
    transitionInput.sourceLane = sourceLane
    transitionInput.destinationLane = this.laneIndex
    transitionInput.sourceSurface = sourceSurface
    transitionInput.destinationSurface = destinationSurface
    transitionInput.intermediateSurface = Math.abs(sourceLane - this.laneIndex) === 2
      ? intermediateSurface
      : undefined
    transitionInput.progress = transitionProgress
    const transition = resolveSurfaceTransition(transitionInput, this.surfaceTransitionResult)
    if (
      sourceLane === this.laneIndex &&
      destinationTrainSurface > 0 &&
      destinationRouteSurface <= 0 &&
      this.previousSurfaceHeight < destinationTrainSurface - 0.4
    ) {
      transition.height = this.previousSurfaceHeight
      transition.kind = 'unsupported'
      transition.destinationSupported = false
    }
    this.surfaceTransitionKind = transition.kind
    if (transition.kind === 'same-lane' && destinationSurface <= 0 && this.surfaceHeight >= 0.035) {
      this.surfaceHeight = THREE.MathUtils.lerp(this.surfaceHeight, 0, 1 - Math.exp(-delta * 8.5))
      if (this.surfaceHeight < 0.018) this.surfaceHeight = 0
    } else {
      this.surfaceHeight = Math.max(0, transition.height)
    }
    if (
      Math.abs(this.player.position.x - LANES[this.laneIndex]) < 0.18 &&
      transition.destinationSupported
    ) {
      this.supportLaneIndex = this.laneIndex
      if (transferIsCurrent) this.elevatedTransfer.active = false
    }
    if (this.previousSurfaceHeight < TRAIN_ROOF_HEIGHT - 0.08 && this.surfaceHeight >= TRAIN_ROOF_HEIGHT - 0.02) {
      this.triggerLandingEffect()
    }

    if (this.powers.has('jetpack')) {
      this.surfaceHeight = 0
      this.jumpMotion.height = damp(this.player.position.y, JETPACK_HEIGHT, 8, delta)
      this.jumpMotion.takeoffHeight = 0
      this.jumpMotion.elapsed = 0.29
      this.jumpMotion.airborne = true
      this.landingElapsed = LANDING_TOTAL_DURATION
    } else {
      this.updatePlayerLanding(delta, travel, previousPlayerX)
    }

    this.fallbackSlideTimer = Math.max(0, this.fallbackSlideTimer - delta)
    const sliding = this.isCrouching() && !this.jumpMotion.airborne
    const landingCompression = getLandingCompression(this.landingElapsed)
    this.crouchVisualBlend = damp(
      this.crouchVisualBlend,
      sliding ? 1 : 0,
      PLAYER_CHARACTER.crouchBlendRate,
      delta,
    )
    this.player.position.y = this.jumpMotion.airborne
      ? this.jumpMotion.takeoffHeight + this.jumpMotion.height
      : this.surfaceHeight
    const rampLean = this.surfaceHeight > 0 && this.surfaceHeight < TRAIN_ROOF_HEIGHT - 0.04
      ? THREE.MathUtils.clamp(
        (this.surfaceHeight - this.previousSurfaceHeight) / Math.max(delta, 1 / 120) * 0.012,
        -0.025,
        0.075,
      )
      : 0
    const riding = this.isRidingBoard()
    const clip = this.jumpMotion.airborne ? 'Jump'
      : riding ? (sliding ? 'RideLow' : 'Ride')
      : sliding ? 'Crouch'
      : this.landingElapsed < LANDING_TOTAL_DURATION ? 'Land' : 'Run'
    this.characterAnimation.update(delta, clip, travel, this.jumpMotion.elapsed, this.landingElapsed)
    this.playerVisual.rotation.z = damp(
      this.playerVisual.rotation.z,
      -this.laneVisualLean * 0.1,
      PLAYER_CHARACTER.actionBlendRate,
      delta,
    )
    this.playerVisual.rotation.x = damp(
      this.playerVisual.rotation.x,
      rampLean * 0.48,
      PLAYER_CHARACTER.actionBlendRate,
      delta,
    )
    this.playerVisual.scale.setScalar(PLAYER_CHARACTER.visualScale)
    this.playerVisual.position.y = damp(
      this.playerVisual.position.y,
      PLAYER_CHARACTER.visualFootOffset + (riding ? 0.112 : 0),
      28,
      delta,
    )
    this.updateBoardVisual()
    this.updatePlayerShadow(this.jumpMotion.height, landingCompression)

    if (this.cameraViewMode === 'runner-pov') return
    const flightHeight = this.powers.has('jetpack') || this.jetpackGrace > 0 ? this.player.position.y * 0.71 : 0
    const targetY = CHASE_CAMERA.groundHeight + this.surfaceHeight * CHASE_CAMERA.surfaceHeightFactor + flightHeight
    const targetX = this.player.position.x * CHASE_CAMERA.lateralPositionFactor
    const followX = damp(this.camera.position.x, targetX, 4.9, delta)
    const horizontalHalfWidth = (CHASE_CAMERA.positionZ - PLAYER_Z) * this.camera.aspect *
      Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
    const framingMargin = Math.max(0.4, horizontalHalfWidth - 0.66)
    this.camera.position.x = THREE.MathUtils.clamp(
      followX,
      this.player.position.x - framingMargin,
      this.player.position.x + framingMargin,
    )
    this.camera.position.y = damp(this.camera.position.y, targetY, 3.8, delta)
    this.camera.position.z = CHASE_CAMERA.positionZ
    this.aimChaseCamera()
  }

  private updatePlayerLanding(delta: number, travel: number, previousPlayerX: number) {
    if (!this.jumpMotion.airborne) {
      this.landingElapsed = Math.min(LANDING_TOTAL_DURATION, this.landingElapsed + delta)
      return
    }

    const playerX = this.player.position.x
    const sampleSurface = (framePosition: number) => this.getLandingSurfaceAtWorldZ(
      PLAYER_Z,
      THREE.MathUtils.lerp(previousPlayerX, playerX, framePosition),
      travel * (1 - framePosition),
    )
    const jumpStep = stepJumpMotion(this.jumpMotion, delta, 0, sampleSurface)
    this.jumpMotion = jumpStep.state
    if (!jumpStep.landed) return

    const impact = sampleSurface(jumpStep.landedAt ?? 1)
    const impactLane = impact.lane as RunnerLane
    const impactHeight = impact.height
    const endSurface = sampleSurface(1)
    // The ramp keeps moving during the remainder of the frame after impact.
    const height = endSurface.lane === impactLane ? endSurface.height : impactHeight
    this.surfaceHeight = height
    this.previousSurfaceHeight = height
    if (height > 0) {
      this.supportLaneIndex = impactLane
      this.surfaceTransitionKind = impactLane === this.laneIndex ? 'same-lane' : 'roof-to-roof'
      this.elevatedTransfer.active = false
    }
    this.landingElapsed = 0
    this.triggerLandingEffect()
    if (this.powers.has('pogo')) {
      this.jumpMotion = tryStartJump(this.jumpMotion, height, POGO_VELOCITY).state
    }
  }

  private aimChaseCamera() {
    // Translation communicates a lane change without yawing or pitching the horizon.
    this.camera.lookAt(
      this.camera.position.x,
      this.camera.position.y + CHASE_CAMERA.lookHeight - CHASE_CAMERA.groundHeight,
      CHASE_CAMERA.lookZ,
    )
  }

  private resetChaseCameraPresentation() {
    this.camera.position.set(0, CHASE_CAMERA.groundHeight, CHASE_CAMERA.positionZ)
    this.aimChaseCamera()
  }

  private updateRunnerPovCamera(delta?: number) {
    const playing = this.status === 'playing'
    const crouchBlend = playing ? this.crouchVisualBlend : 0
    const eyeHeight = THREE.MathUtils.lerp(
      RUNNER_POV_CAMERA.standingEyeHeight, RUNNER_POV_CAMERA.crouchingEyeHeight, crouchBlend,
    )
    // Physics already resolves feet height through takeoff, ramp contact and landing.
    const targetY = (playing ? this.player.position.y : 0) + eyeHeight
    const targetX = playing ? this.player.position.x : 0
    this.camera.position.set(
      delta === undefined ? targetX : damp(this.camera.position.x, targetX, RUNNER_POV_CAMERA.lateralFollowRate, delta),
      delta === undefined ? targetY : damp(this.camera.position.y, targetY, RUNNER_POV_CAMERA.verticalFollowRate, delta),
      RUNNER_POV_CAMERA.positionZ,
    )
    this.camera.lookAt(
      this.camera.position.x,
      this.camera.position.y - RUNNER_POV_CAMERA.lookDown,
      RUNNER_POV_CAMERA.positionZ - RUNNER_POV_CAMERA.lookDistance,
    )
  }

  private updatePlayerShadow(jumpHeight: number, landingCompression: number) {
    const shadow = this.playerShadow
    if (!shadow) return
    shadow.position.x = this.player.position.x
    shadow.position.y = this.surfaceHeight + 0.035
    shadow.position.z = PLAYER_Z - 0.14
    const heightRatio = getJumpShadowHeightRatio(jumpHeight)
    const width = 0.82 - heightRatio * 0.16 + landingCompression * 0.035
    const depth = 0.42 - heightRatio * 0.1 + landingCompression * 0.025
    shadow.scale.set(width, depth, 1)
    const material = shadow.material
    if (material instanceof THREE.MeshBasicMaterial) {
      material.opacity = LIGHTING_SHADOWS.contactShadowOpacity -
        heightRatio * 0.09 + landingCompression * 0.025
    }
  }

  private checkCollisions(previousFeet = this.player.position, travel = 0) {
    if (this.trainDiagnosticMode?.includes('isolated') ||
      this.trainDiagnosticMode?.includes('composition')) return
    const feet = this.player.position
    const playerX = feet.x
    this.collectPowerUp()
    const protectedFromImpact = this.powers.has('jetpack') || this.jetpackGrace > 0 || this.boardRecovery > 0
    if (!protectedFromImpact) for (const hazard of this.hazards) {
      if (!hazard.active || hazard.hit) continue
      if (hazard.kind === 'slide') {
        const { centerY, height } = getHazardVisualFamily('slide').panel
        const top = hazard.visual.geometry.boundingBox?.max.y ?? centerY + height / 2
        if (!hitsSlideBarrier(previousFeet, feet, hazard.group.position, travel, top,
          this.isCrouching() && !this.jumpMotion.airborne)) continue
      } else {
        const halfDepth = hazard.kind === 'block'
          ? hazard.train.composition.totalLength / 2 - 0.05
          : getHazardVisualFamily('jump').colliderHalfDepth
        const halfWidth = hazard.kind === 'block' ? 1.08 : getHazardVisualFamily('jump').colliderHalfWidth
        if (Math.abs(hazard.group.position.z - PLAYER_Z) >= halfDepth ||
          Math.abs(LANES[hazard.lane] - playerX) >= halfWidth) continue
        const clearsObstacle = hazard.kind === 'jump'
          ? this.jumpMotion.height > JUMP_CLEARANCE_HEIGHT
          : clearsTrainRoofTop(feet.y, OBSTACLE_TRAIN_ROOF_HEIGHT) ||
            isValidAdjacentRoofTransfer(this.jumpMotion.airborne, this.surfaceTransitionKind)
        if (clearsObstacle) continue
      }
      if (this.breakBoard(false)) break
      hazard.hit = true
      this.crash()
      return
    }

    if (!protectedFromImpact && this.boardRecovery === 0 && this.surfaceTransitionKind === 'unsupported') {
      const targetRouteSurface = this.getRouteSurfaceAtWorldZ(this.laneIndex, PLAYER_Z)
      if (
        targetRouteSurface > 0.62 &&
        Math.abs(LANES[this.laneIndex] - playerX) < 1.08 &&
        !clearsTrainRoofTop(this.player.position.y, targetRouteSurface)
      ) {
        if (!this.breakBoard(true)) {
          this.crash()
          return
        }
      }
    }

    for (const coin of this.coins) {
      if (coin.collected || !coin.mesh.visible || (coin.flight && !this.powers.has('jetpack'))) continue
      if (coin.magnetPull > 0.88 || (
        Math.abs(coin.mesh.position.z - PLAYER_Z) < 1.18 &&
        Math.abs(coin.mesh.position.x - playerX) < 0.92 &&
        Math.abs(coin.mesh.position.y - (this.player.position.y + 1.05)) < 1.45
      )) {
        this.triggerCoinBurst(coin.magnetPull > 0.88 ? this.player.position : coin.mesh.position)
        coin.collected = true
        coin.mesh.visible = false
        this.coinCount += 1
        const boosted = this.powers.has('double')
        if (boosted) this.bonusCoinScore += 25
        this.score += boosted ? 50 : 25
        this.options.onCoin()
      }
    }
  }

  private crash() {
    this.elevatedTransfer.active = false
    this.status = 'gameover'
    this.player.rotation.z = this.player.position.x < 0 ? 0.38 : -0.38
    this.options.onCrash(this.getSnapshot())
  }

  private getSnapshot(): GameSnapshot {
    return {
      score: this.score,
      coins: this.coinCount,
      distance: Math.floor(this.distance),
      speed: this.speed,
      multiplier: Math.min(5, 1 + Math.floor(this.distance / 300)) * (this.powers.has('double') ? 2 : 1),
      powerUps: this.powers.snapshot(),
      oncomingLane: this.nearbyOncomingLane(),
      boardRemaining: this.boardRemaining,
      boardReadyAt: this.boardReadyAt,
    }
  }

  private emitSnapshot() {
    this.options.onSnapshot(this.getSnapshot())
  }

  private isCrouching() {
    return this.cameraCrouching || this.manualCrouching || this.fallbackSlideTimer > 0
  }

  private resize = () => {
    const width = this.cityPortraitTestMode ? 390 : Math.max(1, this.container.clientWidth)
    const height = this.cityPortraitTestMode ? 844 : Math.max(1, this.container.clientHeight)
    this.renderer.setSize(width, height, this.cityPortraitTestMode)
    this.camera.aspect = width / height
    this.camera.fov = width / height < 0.7
      ? CHASE_CAMERA.portraitFov
      : CHASE_CAMERA.landscapeFov
    this.camera.updateProjectionMatrix()
  }
}
