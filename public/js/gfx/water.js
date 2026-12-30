// Underwater optics shared by every material and by the post-processing passes.
import * as THREE from 'three';
import { HALF, NX } from '../../shared/world.js';

export const SUN_DIR = new THREE.Vector3(0.34, 0.9, 0.22).normalize();

export const U = {
  uTime: { value: 0 },
  uTopTex: { value: null },          // r: rock height, g: blurred rock height
  uCaustic: { value: null },
  uSunDir: { value: SUN_DIR },
  // The hour and the weather, set by sky.js: strength of the sun and of the glow from above, the sky's colours, height of the waves.
  uSunCol: { value: new THREE.Vector3(1, 1, 1) }, uAirCol: { value: new THREE.Vector3(1, 1, 1) }, uRough: { value: 1 },
  uSkyCol: { value: new THREE.Vector3(.95, 1.02, 1.05) }, uTopCol: { value: new THREE.Vector3(.32, .55, .85) }, uSunUp: { value: new THREE.Vector3(1, .85, .6) },
  uPing: { value: [new THREE.Vector4(0, 0, 0, -1), new THREE.Vector4(0, 0, 0, -1)] },   // xyz, radius
  uPingCol: { value: [new THREE.Vector3(0.35, 1, 0.75), new THREE.Vector3(1, 0.42, 0.2)] },
  uShade: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },    // sub position, strength
  uShadeDir: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] },
};

export const OCEAN = /* glsl */`
uniform float uTime; uniform sampler2D uTopTex; uniform sampler2D uCaustic; uniform vec3 uSunDir;
uniform vec3 uSunCol, uAirCol; uniform vec4 uPing[2]; uniform vec3 uPingCol[2]; uniform vec4 uShade[2]; uniform vec3 uShadeDir[2];
const vec3 KD  = vec3(.036, .0105, .0072);   // daylight lost per metre of depth
const vec3 EXT = vec3(.034, .0125, .0098);   // light lost per metre of travel
vec2 topAt(vec2 p) { return texture2D(uTopTex, (p / ${(HALF * 2).toFixed(1)} + .5) * ${((NX - 1) / NX).toFixed(6)} + ${(0.5 / NX).toFixed(6)}).rg; }
/* Is the way to the sun clear of rock? Soft-edged, softer with distance. */
float sunOpen(vec3 p) {
  vec2 s = uSunDir.xz / uSunDir.y; float o = 1.;
  for (int i = 0; i < 4; i++) {
    float h = i == 0 ? 5. : i == 1 ? 14. : i == 2 ? 34. : 75.;
    if (p.y + h > 0. && i > 0) break;
    o = min(o, smoothstep(-2. - h * .16, 1. + h * .1, p.y + h - topAt(p.xz + s * h).r));
  }
  return o;
}
/* How much of the lit water above can be seen from here; 0 deep in a cave. */
float skyOpen(vec3 p) { return smoothstep(26., -2., topAt(p.xz).g - p.y); }
float causticTex(vec2 q, float lod) {
  float a = textureLod(uCaustic, q + uTime * vec2(.011, .007), lod).r;
  float b = textureLod(uCaustic, q * 1.23 + vec2(.37, .11) - uTime * vec2(.008, .012), lod).r;
  return min(a, b);
}
float caustics(vec3 p) {
  vec2 q = (p.xz - uSunDir.xz / uSunDir.y * p.y) / 34.;
  float fade = exp(p.y * .022);
  return mix(.85, .25 + 3.4 * causticTex(q, clamp(-p.y * .035, 0., 5.)), fade);
}
float subShade(vec3 p) {
  float s = 1.;
  for (int i = 0; i < 2; i++) {
    vec3 d = uShade[i].xyz - p; float up = dot(d, uSunDir); if (up < 0. || uShade[i].w <= 0.) continue;
    vec3 off = d - uSunDir * up; vec3 ax = uShadeDir[i];
    // The hull must not shade its own skin: that is left to the light's angle.
    float own = smoothstep(2.3, 4., length(d - ax * clamp(dot(d, ax), -13., 13.)));
    off -= ax * clamp(dot(off, ax), -12., 12.);
    float w = 1.2 + up * .09;
    s *= 1. - own * uShade[i].w * .8 * smoothstep(2.1 + w, 2.1 - min(w, 1.9), length(off)) / (1. + up * .012);
  }
  return s;
}
vec3 sunlight(vec3 p) { return exp(KD * min(p.y, 0.) / uSunDir.y) * sunOpen(p) * caustics(p) * subShade(p) * uSunCol; }
vec3 ambientLight(vec3 p, vec3 n) {
  float up = n.y * .5 + .5, open = skyOpen(p + n * 3.);
  vec3 down = exp(KD * 1.15 * min(p.y, 0.)) * vec3(.34, .72, .86) * mix(.22, 1., up * up) * uAirCol;
  return down * mix(.03, 1., open) + vec3(.004, .011, .015) * mix(.55, 1., up);
}
vec3 pingGlow(vec3 p) {
  vec3 g = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float r = uPing[i].w; if (r < 0.) continue;
    float d = r - distance(p, uPing[i].xyz);
    float band = exp(-d * d * .05) + step(0., d) * exp(-d * .055) * .16 * (.5 + .5 * smoothstep(.75, .95, abs(sin(p.y * .52))));
    g += uPingCol[i] * band * exp(-r * .0026) * 3.4;
  }
  return g;
}
`;

const DIR = 'getDirectionalLightInfo( directionalLight, directLight );';
const SPOT = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
const POINT = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
const AMB = 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );';

function swap(src, find, add) {
  if (!src.includes(find)) throw new Error('Three.js shader changed: ' + find);
  return src.replace(find, add);
}

/**
 * Puts a standard physically based material under water. Hooks add GLSL:
 *   head / vHead   declarations, vertex   edits `transformed` / `objectNormal`,
 *   albedo         edits diffuseColor.rgb and roughnessFactor (world position is vWPos),
 *   sunAt          where the way to the sun is looked up (a wall must not shade itself),
 *   bump           edits `wN`, the world-space normal, emit   edits totalEmissiveRadiance
 */
export function underwater(material, { uniforms = {}, head = '', vHead = '', vertexNormal = '', vertex = '', albedo = '', bump = '', emit = '', sunAt = 'vWPos' } = {}) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('void main() {', `varying vec3 vWPos; varying vec3 vWNorm; varying vec3 vOPos; uniform float uTime;\n${vHead}\nvoid main() {`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${vertexNormal}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOPos = position;\n${vertex}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 wp = vec4(transformed, 1.); vec3 wn = objectNormal;
          #ifdef USE_INSTANCING
          wp = instanceMatrix * wp; wn = mat3(instanceMatrix) * wn;
          #endif
          vWPos = (modelMatrix * wp).xyz; vWNorm = normalize(mat3(modelMatrix) * wn); }`);
    let lights = THREE.ShaderChunk.lights_fragment_begin;
    lights = swap(lights, DIR, `${DIR}\ndirectLight.color *= sunlight(${sunAt});`);
    lights = swap(lights, SPOT, `${SPOT}\ndirectLight.color *= exp(-EXT * distance(spotLight.position, geometryPosition));`);
    lights = swap(lights, POINT, `${POINT}\ndirectLight.color *= exp(-EXT * distance(pointLight.position, geometryPosition));`);
    lights = swap(lights, AMB, 'vec3 irradiance = ambientLight(vWPos, inverseTransformDirection(normal, viewMatrix)) * 2.2 * occlusion;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `varying vec3 vWPos; varying vec3 vWNorm; varying vec3 vOPos;\n${OCEAN}\n${head}\nvoid main() { float occlusion = 1.;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n vec3 wN0 = normalize(vWNorm) * (gl_FrontFacing ? 1. : -1.);\n${albedo}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n { vec3 wN = inverseTransformDirection(normal, viewMatrix);\n${bump}\n normal = normalize((viewMatrix * vec4(wN, 0.)).xyz); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emit}`)
      .replace('#include <lights_fragment_begin>', lights);
  };
  material.customProgramCacheKey = () => vHead + vertex + head + albedo + bump + emit + sunAt;
  return material;
}
