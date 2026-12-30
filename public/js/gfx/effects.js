// Bubbles, silt, fire and drifting marine snow. Drawn after the water haze is applied.
import * as THREE from 'three';
import { OCEAN, U } from './water.js';

const MAX = 5000;
export const LIGHTS = { uLampPos: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uLampDir: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] }, uFlash: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uFlashCol: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 1)) } };

/** Light scattered at a point by the sub lamps (soft-edged cones) and flashes. */
export const LAMP_GLSL = /* glsl */`
uniform vec4 uLampPos[2]; uniform vec3 uLampDir[2]; uniform vec4 uFlash[4]; uniform vec3 uFlashCol[4];
vec3 lampAt(vec3 p) { vec3 s = vec3(0.);
  for (int i = 0; i < 2; i++) { if (uLampPos[i].w <= 0.) continue; vec3 d = p - uLampPos[i].xyz; float r2 = dot(d, d) + 5., r = sqrt(r2); float c = dot(d, uLampDir[i]) / r;
    s += vec3(.86, .95, 1.) * uLampPos[i].w * smoothstep(.885, .985, c) / r2 * exp(-EXT * r); }
  for (int i = 0; i < 4; i++) { if (uFlash[i].w <= 0.) continue; vec3 d = p - uFlash[i].xyz; float r2 = dot(d, d) + 12.; s += uFlashCol[i] * uFlash[i].w / r2 * exp(-EXT * sqrt(r2)); }
  return s; }
`;

const VERT = /* glsl */`
attribute vec4 aData; attribute vec4 aTint; varying vec4 vTint; varying float vKind; varying vec3 vP; varying float vDepth; uniform float uPx;
void main() { vP = position; vKind = aData.y; vTint = aTint; vec4 mv = viewMatrix * vec4(position, 1.); vDepth = -mv.z; gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aData.x * uPx / max(vDepth, .5), 1., 420.); }`;
const FRAG = /* glsl */`
precision highp float; ${OCEAN} ${LAMP_GLSL}
varying vec4 vTint; varying float vKind; varying vec3 vP; varying float vDepth; uniform sampler2D uDepth; uniform vec2 uRes, uNearFar;
float viewZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = length(q); if (r > 1.) discard;
  float behind = viewZ(texture2D(uDepth, gl_FragCoord.xy / uRes).r) - vDepth; if (behind < 0.) discard;
  float a = vTint.a * clamp(behind / 1.5, 0., 1.);
  vec3 lit = ambientLight(vP, vec3(0., 1., 0.)) * 1.3 + exp(KD * vP.y) * .35 * uAirCol + lampAt(vP) * .5; vec3 c;
  if (vKind < .5) { float rim = smoothstep(.55, .95, r) * smoothstep(1., .93, r), spec = smoothstep(.32, .05, length(q - vec2(-.32, -.36))); c = lit * (rim * 1.2 + spec * 2.2 + .12); a *= clamp(rim * .75 + spec + .1, 0., 1.); }
  else if (vKind < 1.5) { float n = texture2D(uCaustic, gl_PointCoord * .35 + vP.xz * .01).r; a *= pow(1. - r, 1.4) * (.75 + n * .6); c = vTint.rgb * lit; }
  else { a *= pow(1. - r, 1.8); c = vTint.rgb; }
  gl_FragColor = vec4(c * exp(-EXT * vDepth) * a, a * exp(-EXT.g * vDepth * .8) * (vKind > 1.5 ? 0. : 1.));
}`;

const SNOW_VERT = /* glsl */`
uniform float uPx, uTime; uniform vec3 uCamPos; attribute float aSeed; varying vec3 vP; varying float vDepth, vA;
void main() { const float B = 70.; vec3 p = position + vec3(sin(uTime * .21 + aSeed * 40.) * 1.3, -uTime * (.18 + .25 * fract(aSeed * 7.)), cos(uTime * .17 + aSeed * 31.) * 1.3);
  p = mod(p - uCamPos + B * .5, B) - B * .5; float e = 1. - smoothstep(.36, .5, length(p) / B); vP = p + uCamPos; vec4 mv = viewMatrix * vec4(vP, 1.); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
  float s = (.028 + .06 * pow(fract(aSeed * 13.7), 5.)) * uPx / max(vDepth, .3); vA = e * min(1., s * s * .5) * smoothstep(.4, 2.5, vDepth) * step(vP.y, -.4); gl_PointSize = clamp(s, 1.5, 9.); }`;
const SNOW_FRAG = /* glsl */`
precision highp float; ${OCEAN} ${LAMP_GLSL} varying vec3 vP; varying float vDepth, vA; uniform sampler2D uDepth; uniform vec2 uRes, uNearFar;
float viewZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
void main() { float r = length(gl_PointCoord * 2. - 1.); if (r > 1. || viewZ(texture2D(uDepth, gl_FragCoord.xy / uRes).r) < vDepth) discard;
  vec3 lit = exp(KD * vP.y) * (.16 + .5 * skyOpen(vP)) * mix(.12, 1., skyOpen(vP)) * uAirCol + lampAt(vP) * .55; gl_FragColor = vec4(lit * exp(-EXT * vDepth) * vA * (1. - r) * .8, 0.); }`;

export class Effects {
  constructor() {
    this.scene = new THREE.Scene(); this.n = 0; this.list = [];
    this.uniforms = { ...U, ...LIGHTS, uPx: { value: 800 }, uDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.5, 900) }, uCamPos: { value: new THREE.Vector3() } };
    const g = (this.geo = new THREE.BufferGeometry());
    for (const [k, n] of [['position', 3], ['aData', 4], ['aTint', 4]]) { const a = new THREE.BufferAttribute(new Float32Array(MAX * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
    const opts = { uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, ...opts })); pts.frustumCulled = false; this.scene.add(pts);
    const s = new THREE.BufferGeometry(), S = 5200, p = new Float32Array(S * 3).map(() => Math.random() * 70), seed = new Float32Array(S).map(Math.random);
    s.setAttribute('position', new THREE.BufferAttribute(p, 3)); s.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const snow = new THREE.Points(s, new THREE.ShaderMaterial({ vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, ...opts })); snow.frustumCulled = false; this.scene.add(snow);
  }

  emit(o) { if (this.list.length < MAX) this.list.push({ age: 0, life: 2, kind: 0, size: 0.2, grow: 0, drag: 1.5, rise: 2, r: 1, g: 1, b: 1, a: 1, ...o }); }
  bubbles(x, y, z, count, spread, speed, size, vx = 0, vy = 0, vz = 0) {
    for (let i = 0; i < count; i++) this.emit({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, z: z + (Math.random() - 0.5) * spread, vx: vx + (Math.random() - 0.5) * speed, vy: vy + (Math.random() - 0.3) * speed, vz: vz + (Math.random() - 0.5) * speed, size: size * (0.12 + Math.random() ** 3 * 0.75), life: 1.2 + Math.random() * 2.8, rise: 2 + Math.random() * 3, a: 0.75 });
  }
  silt(x, y, z, count, size, speed, tint = [0.5, 0.44, 0.34]) {
    for (let i = 0; i < count; i++) this.emit({ kind: 1, x, y, z, vx: (Math.random() - 0.5) * speed, vy: (Math.random() - 0.25) * speed * 0.8, vz: (Math.random() - 0.5) * speed, size: size * (0.5 + Math.random()), grow: size * 0.5, life: 3 + Math.random() * 4, rise: 0.1, drag: 1.1, a: 0.28, r: tint[0], g: tint[1], b: tint[2] });
  }
  explosion(x, y, z, k, glow = 1) {
    for (let i = 0; i < 26; i++) { const v = 13 * k; this.emit({ kind: 2, x, y, z, vx: (Math.random() - 0.5) * v, vy: (Math.random() - 0.5) * v, vz: (Math.random() - 0.5) * v, size: (3 + Math.random() * 6) * k, grow: 9 * k, life: 0.22 + Math.random() * 0.4, rise: 1, drag: 4, a: 0.8 * Math.sqrt(glow), r: 5, g: 2.3, b: 0.8 }); }
    this.silt(x, y, z, 34, 7 * k, 26 * k, [0.42, 0.42, 0.4]); this.bubbles(x, y, z, 330, 5 * k, 46 * k, 0.55 * k); this.bubbles(x, y, z, 70, 7 * k, 20 * k, 1.7 * k);
  }

  update(dt, surface = -0.5) {
    const P = this.geo.attributes.position, D = this.geo.attributes.aData, T = this.geo.attributes.aTint; let n = 0;
    for (const p of this.list) {
      p.age += dt; if (p.age >= p.life || (p.kind === 0 && p.y > surface)) continue;
      const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.rise + (p.vy - p.rise) * k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt;
      if (p.kind === 0) p.x += Math.sin(p.age * 7 + p.life * 50) * dt * 0.6;
      const t = p.age / p.life; P.setXYZ(n, p.x, p.y, p.z); D.setXYZW(n, p.size, p.kind, 0, 0); T.setXYZW(n, p.r, p.g, p.b, p.a * Math.min(1, p.age * 14) * (1 - t) ** (p.kind === 0 ? 0.6 : 1.2)); this.list[n++] = p;
    }
    this.list.length = n; this.geo.setDrawRange(0, n);
    for (const a of [P, D, T]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = n > 0; }
  }
}
