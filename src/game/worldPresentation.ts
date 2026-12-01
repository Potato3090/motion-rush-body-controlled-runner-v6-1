import * as THREE from 'three'

export const STREAM_ATTRIBUTE = 'streamBand'
export const HORIZON_LIMIT = 130
const BEND_START = 20
const BEND_STRENGTH = 0.0010
export type StreamBand = readonly [near: number, far: number, kind: 1 | 2 | 3]

export function setStreamBand(geometry: THREE.BufferGeometry, band?: StreamBand) {
  const size = geometry.getAttribute('position').count
  const values = new Uint8Array(size * 3)
  if (band) {
    for (let index = 0; index < size; index += 1) values.set(band, index * 3)
  }
  geometry.setAttribute(STREAM_ATTRIBUTE, new THREE.Uint8BufferAttribute(values, 3))
}

const drawVertex = `
  vec4 curvedWorld = vec4(transformed, 1.0);
  vec4 streamOrigin = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
    curvedWorld = instanceMatrix * curvedWorld;
    streamOrigin = instanceMatrix * streamOrigin;
  #endif
  curvedWorld = modelMatrix * curvedWorld;
  streamOrigin = modelMatrix * streamOrigin;
  float curveDistance = max(0.0, bendOriginZ - curvedWorld.z - ${BEND_START.toFixed(1)});
  curvedWorld.y -= curveDistance * curveDistance * ${BEND_STRENGTH};
  vec4 mvPosition = viewMatrix * curvedWorld;
  gl_Position = projectionMatrix * mvPosition;


  float streamDepth = bendOriginZ - (streamBand.z > 2.5 ? curvedWorld.z : streamOrigin.z);
  float streamBlend = smoothstep(streamBand.x, max(streamBand.x+1.0, streamBand.y), streamDepth);
  streamWeight = streamBand.z < 0.5 ? 2.0 : abs(streamBand.z - 2.0) < 0.5 ? -1.0-streamBlend : 1.0-streamBlend;
`

const fadeFragment = `
  // Both tiers share the same screen-space threshold.
  if (streamWeight < 1.0) {
    float threshold = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (streamWeight >= 0.0 ? threshold >= streamWeight : threshold < 2.0 + streamWeight) discard;
  }
`

/** Present the flat simulation on a descending horizon in the color and shadow passes. */
export function applyWorldPresentation(
  shader: Parameters<THREE.Material['onBeforeCompile']>[0],
  originZ: number,
) {
  shader.uniforms.bendOriginZ = { value: originZ }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      uniform float bendOriginZ;
      attribute vec3 ${STREAM_ATTRIBUTE};
      varying float streamWeight;`)
    .replace('#include <project_vertex>', drawVertex)
    .replace('#include <worldpos_vertex>', 'vec4 worldPosition = curvedWorld;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float streamWeight;')
    .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n${fadeFragment}`)
}

export function createPresentationDepth(originZ: number) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depth.onBeforeCompile = (shader) => applyWorldPresentation(shader, originZ)
  depth.customProgramCacheKey = () => 'north-quay-curved-depth-v1'
  return depth
}
