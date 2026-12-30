// The hour and the weather: what they do to the sky, the waves and the light that reaches down into the water.
import * as THREE from 'three';
import { U, SUN_DIR } from './water.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z), rgb = (r, g, b) => new THREE.Color(r, g, b);
/** Shared by everything drawn above the water. `light` is the strength of the sun or moon on ships. */
export const MAST_LOOK = { uSunTo: { value: v(0, 1, 0) }, uSunCol: { value: rgb(1, 1, 1) }, uZenith: { value: rgb(0, 0, 0) }, uHorizon: { value: rgb(0, 0, 0) }, uDeep: { value: rgb(0, 0, 0) }, uFoam: { value: rgb(1, 1, 1) }, uFog: { value: 0.0004 }, uStorm: { value: 0 }, uStars: { value: 0 }, uGlint: { value: 1 }, light: 3, exposure: 1, eye: 1 };

const HOURS = {
  day: { to: [0.34, 0.62, 0.5], sun: [1, 0.95, 0.85], zenith: [0.055, 0.19, 0.55], horizon: [0.46, 0.69, 0.9], deep: [0.012, 0.045, 0.062], foam: [0.85, 0.9, 0.93], light: 3.2, exposure: 0.95, stars: 0, glint: 1, water: { sun: [1, 1, 1], air: [1, 1, 1], eye: 1 } },
  dusk: { to: [0.75, 0.085, 0.5], sun: [1.25, 0.55, 0.22], zenith: [0.055, 0.12, 0.28], horizon: [0.72, 0.36, 0.2], deep: [0.012, 0.022, 0.034], foam: [0.55, 0.42, 0.38], light: 2, exposure: 1.15, stars: 0.12, glint: 1, water: { sun: [0.36, 0.21, 0.12], air: [0.34, 0.3, 0.36], eye: 1.7 } },
  night: { to: [-0.45, 0.42, 0.55], sun: [0.3, 0.36, 0.46], zenith: [0.006, 0.01, 0.022], horizon: [0.022, 0.032, 0.05], deep: [0.0016, 0.0034, 0.0056], foam: [0.075, 0.09, 0.11], light: 0.5, exposure: 3.4, stars: 1, glint: 0.34, water: { sun: [0.028, 0.042, 0.062], air: [0.032, 0.046, 0.066], eye: 3.1 } },
};

export function setSky(time = 'day', weather = 'calm') {
  const h = HOURS[time] ?? HOURS.day, storm = weather === 'storm', L = MAST_LOOK, lum = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15, dull = (c, k, m) => { const l = lum(c); return c.map((q) => (q * (1 - k) + l * k) * m); };
  L.uSunTo.value.set(...h.to).normalize(); L.uSunCol.value.setRGB(...(storm ? dull(h.sun, 0.7, 0.12) : h.sun)); L.uZenith.value.setRGB(...(storm ? dull(h.horizon, 0.8, 0.38) : h.zenith)); L.uHorizon.value.setRGB(...(storm ? dull(h.horizon, 0.75, 0.62) : h.horizon)); L.uDeep.value.setRGB(...(storm ? dull(h.deep, 0.3, 0.9) : h.deep)); L.uFoam.value.setRGB(...(storm ? dull(h.foam, 0.4, 0.72) : h.foam));
  L.uFog.value = storm ? 0.0013 : time === 'day' ? 0.00036 : 0.0005; L.uStorm.value = storm ? 1 : 0; L.uStars.value = storm ? 0 : h.stars; L.uGlint.value = storm ? 0.05 : h.glint; L.light = h.light; L.exposure = h.exposure * (storm ? 1.25 : 1);
  // Under water: strength and colour of the direct light and of the glow from above, and how wide the eye opens for it.
  const w = h.water; U.uSunCol.value.set(...(storm ? dull(w.sun, 0.4, 0.3) : w.sun)); U.uAirCol.value.set(...(storm ? dull(w.air, 0.25, 0.62) : w.air)); U.uRough.value = storm ? 2.6 : 1; L.eye = w.eye * (storm ? 1.35 : 1);
  U.uSkyCol.value.set(...L.uHorizon.value.toArray()); U.uTopCol.value.set(...L.uZenith.value.toArray()); U.uSunUp.value.set(...(storm ? [0, 0, 0] : h.sun)).multiplyScalar(time === 'day' ? 1 : time === 'dusk' ? 0.25 : 0.05);
  SUN_DIR.set(...(time === 'dusk' ? [0.62, 0.72, 0.31] : [0.34, 0.9, 0.22])).normalize();
}

export const SKY = /* glsl */`
uniform vec3 uSunTo, uSunCol, uZenith, uHorizon, uDeep, uFoam; uniform float uFog, uStorm, uStars, uGlint; 
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
float puffs(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s; }
vec3 haze(vec3 d) { float near = pow(max(dot(normalize(vec3(d.x, 0., d.z)), normalize(vec3(uSunTo.x, 0., uSunTo.z))), 0.), 5.) * (1. - smoothstep(.1, .7, uSunTo.y)); return mix(uHorizon, uHorizon * .45 + uSunCol * .32, near * (1. - uStorm) * .8) * (1. - .25 * (1. - near)); }
vec3 sky(vec3 d, float full) {
  float up = max(d.y, 0.); vec3 c = mix(haze(d), uZenith, pow(up, .48)); float s = max(dot(d, uSunTo), 0.); vec3 disc = uSunCol * (pow(s, 6.) * .1 + pow(s, 90.) * .35 + smoothstep(.99994, .99997, s) * 40. * uGlint + smoothstep(.99989, .99994, s) * 3. * uGlint) * (1. - uStorm);
  if (full > .5 && uStars > 0. && d.y > 0.) { vec2 g = vec2(atan(d.x, d.z) * 90., asin(d.y) * 90. / max(.2, sqrt(1. - d.y * d.y))), id = floor(g); float h = hash(id); vec2 q = fract(g) - .5 - (vec2(hash(id + 3.), hash(id + 9.)) - .5) * .6; c += vec3(.75, .85, 1.) * step(.86, h) * exp(-dot(q, q) * 520.) * uStars * .9 * pow(hash(id + 5.), 4.) * smoothstep(0., .25, d.y); }
  if (d.y > .005) { vec2 p = d.xz / (d.y + .09) * mix(.75, 1.05, uStorm) + 11.; float cover = full > .5 ? puffs(p) : .5, k = smoothstep(mix(.5, .2, uStorm), mix(.8, .62, uStorm), cover) * smoothstep(.0, .12, d.y), thick = full > .5 ? puffs(p + uSunTo.xz * .22) : .5;
    vec3 lit = mix(uHorizon * 1.05 + uSunCol * .28 * (1. - uStorm), uHorizon * .5, smoothstep(.35, .8, thick)); c = mix(c, lit, k * mix(.8, .96, uStorm)); disc *= 1. - k; }
  return c + disc;
}`;
