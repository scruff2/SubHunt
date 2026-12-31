// Coral, sponges, kelp, boulders, cave glow and fish. All instanced, grouped by area so
// anything out of sight costs nothing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, noise3 } from '../../shared/noise.js';
import { underwater } from './water.js';
import { HALF } from '../../shared/world.js';
import { VILLAGE, fruitAt, hullAt } from '../../shared/village.js';
import { SHIPS, skinAt, deckAt, roomFor } from '../../shared/ships.js';
import { decay } from './ships.js';

const flat = (g) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.deleteAttribute(k); return o; };

function limb(a, b, ra, rb, sides = 6) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(rb, ra, d.length(), sides, 1, false); g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); return flat(g);
}

function staghorn(rand, far = false) {
  const out = [];
  const grow = (p, dir, len, r, n) => {
    const q = p.clone().addScaledVector(dir, len); out.push(limb(p, q, far ? r * 1.25 : r, n ? r * 0.8 : r * 0.35, far ? 3 : n > 2 ? 6 : 4)); if (!n) return;
    const k = rand() < 0.55 ? 2 : 3;
    for (let i = 0; i < k; i++) { const d = dir.clone().add(new THREE.Vector3(rand() - 0.5, rand() * 0.55, rand() - 0.5).multiplyScalar(1.5)).normalize(); grow(q, d, len * (0.68 + rand() * 0.3), r * 0.76, n - 1); }
  };
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28 + rand(); grow(new THREE.Vector3(Math.cos(a) * 0.12, -0.2, Math.sin(a) * 0.12), new THREE.Vector3(Math.cos(a) * 0.75, 0.9, Math.sin(a) * 0.75).normalize(), far ? 0.52 : 0.42, 0.085, far ? 2 : 3); }
  return mergeGeometries(out);
}

function plateCoral(rand, far = false) {
  const out = [limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, 0.75, 0), 0.32, 0.14, 9)];
  for (const [y, r] of [[0.72, 1.25], [0.45, 0.72]]) {
    const g = new THREE.CylinderGeometry(r, r * 0.55, 0.11, far ? 14 : 36, 1), p = g.attributes.position, off = rand() * 9, ox = y < 0.6 ? 0.45 : 0;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), l = Math.hypot(x, z), k = 1 + 0.17 * noise3(Math.cos(a) * 2 + off, Math.sin(a) * 2, 1, 7) + 0.06 * noise3(Math.cos(a) * 8, Math.sin(a) * 8, off, 8); p.setXYZ(i, x * k + ox, p.getY(i) + y + 0.16 * (l / r) ** 2 + 0.05 * noise3(x * 3, z * 3, off, 9), z * k); }
    g.computeVertexNormals(); out.push(flat(g));
  }
  return mergeGeometries(out);
}

function lump(rand, detail, rough, squash = 0.75) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, n = [], s = rand() * 50, v = new THREE.Vector3();
  const f = (q) => 1 + rough * noise3(q.x * 1.5 + s, q.y * 1.5, q.z * 1.5, 3) + rough * 0.5 * noise3(q.x * 3.4, q.y * 3.4 + s, q.z * 3.4, 4);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const k = f(v); p.setXYZ(i, v.x * k, v.y * k * squash, v.z * k); n.push(v.x, v.y / squash, v.z); }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.normalizeNormals(); return flat(g);
}

function tubes(rand, far = false) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const h = 0.7 + rand() * 1.1, r = 0.13 + rand() * 0.09, a = rand() * 6.28, d = i ? 0.18 + rand() * 0.28 : 0;
    const g = new THREE.LatheGeometry((far ? [[0.7, -0.2], [1.12, 0.96], [0.7, 0.9]] : [[0.6, -0.2], [0.85, 0.15], [1.02, 0.6], [1.12, 0.94], [1.02, 1], [0.8, 0.97], [0.7, 0.7], [0.55, 0.2]]).map(([x, y]) => new THREE.Vector2(x * r, y * h)), far ? 6 : 12);
    g.rotateZ((rand() - 0.5) * 0.4); g.rotateX((rand() - 0.5) * 0.4); g.translate(Math.cos(a) * d, 0, Math.sin(a) * d); out.push(flat(g));
  }
  return mergeGeometries(out);
}

/** Thin-stemmed bulbs, like glowing tunicates. */
function glowPolyps(rand, far = false) {
  const out = [];
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, d = rand() * 0.55, h = 0.35 + rand() * 0.75, r = 0.05 + rand() * 0.07, top = new THREE.Vector3(Math.cos(a) * d * 1.5, h, Math.sin(a) * d * 1.5);
    const b = new THREE.SphereGeometry(r, far ? 4 : 8, far ? 3 : 6); b.scale(1, 1.5, 1); b.translate(top.x, top.y + r, top.z);
    out.push(limb(new THREE.Vector3(Math.cos(a) * d, -0.2, Math.sin(a) * d), top, 0.022, 0.014, 3), flat(b));
  }
  return mergeGeometries(out);
}

function cards(w, h, count, segs = 1, repeat = 1) {
  const out = [];
  for (let i = 0; i < count; i++) { const g = new THREE.PlaneGeometry(w, h, 1, segs); const uv = g.attributes.uv; for (let v = 0; v < uv.count; v++) uv.setY(v, uv.getY(v) * repeat); g.translate(0, h / 2, 0); g.rotateY((i / count) * Math.PI); out.push(flat(g)); }
  return mergeGeometries(out);
}

/**
 * Giant kelp: a few long stems from one foot, each hung with ruffled blades on gas bulbs. The current runs
 * towards +x, so plants must keep nearly the same heading. In the uv, x below 0.8 is blade and y runs to its tip.
 */
function giantKelp(rand, tall, level = 0) {      // 0 is full detail, 1 for some way off, 2 for far away
  const far = level === 2, mid = level === 1;
  const P = [], T = [], I = [], V = (x, y, z) => new THREE.Vector3(x, y, z), up = V(0, 1, 0), add = (p, u, v) => (P.push(p.x, p.y, p.z), T.push(u, v), P.length / 3 - 1);
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * 6.28 + rand(), top = tall * (s ? 0.68 + rand() * 0.27 : 1), ph = rand() * 6.28, lean = 0.1 + rand() * 0.09;
    const at = (y) => { const k = Math.min(1, y / 5); return V(Math.cos(a) * (0.12 + 0.5 * k) + lean * y + 0.004 * y * y + 0.34 * k * Math.sin(y * 0.55 + ph) + 0.1 * k * Math.sin(y * 1.4 + ph * 3), y, Math.sin(a) * (0.12 + 0.75 * k) + 0.42 * k * Math.sin(y * 0.4 + ph * 2) + 0.1 * k * Math.sin(y * 1.2 + ph)); };
    const rows = Math.ceil(top / [0.8, 1.6, 2.6][level]), sides = level ? 3 : 5; let last = null;
    for (let i = 0; i <= rows; i++) {
      const p = at(-0.3 + (top + 0.3) * i / rows), r = (far ? 0.075 : 0.042) * (1 - 0.6 * i / rows), ring = []; for (let k = 0; k < sides; k++) ring.push(add(V(p.x + Math.cos(k / sides * 6.283) * r, p.y, p.z + Math.sin(k / sides * 6.283) * r), 0.9, 0.6 * i / rows));
      if (last) for (let k = 0; k < sides; k++) { const n = (k + 1) % sides; I.push(last[k], ring[k], last[n], last[n], ring[k], ring[n]); } last = ring;
    }
    let turn = rand() * 6.28;
    for (let y = 0.7 + rand() * 0.6; y < top; y += (far ? 0.8 : 0.5) * (0.7 + rand() * 0.6) * (y > top - 2.5 ? 0.45 : 1)) {
      turn += 2.4 + (rand() - 0.5) * 0.7; const young = Math.min(1, 0.35 + (top - y) / 3.5), old = Math.min(1, 0.55 + y / 5), root = at(y);
      const long = (1.1 + rand() * 1) * young * old * (far ? 1.2 : 1), wide = (0.095 + rand() * 0.05) * (0.6 + 0.4 * young) * (far ? 2.7 : mid ? 1.15 : 1);
      const out = V(Math.cos(turn), 0.55, Math.sin(turn)).normalize(), drift = V(1, -0.42 + rand() * 0.6, (rand() - 0.5) * 0.9).normalize(), p = root.clone().addScaledVector(out, 0.05), d = out.clone();
      if (!level) {     // the bulb that floats the blade
        const c = p.clone().addScaledVector(out, 0.1), e1 = V(0, 0, 0).crossVectors(out, up).normalize(), e2 = V(0, 0, 0).crossVectors(e1, out), b = add(p, 0.9, 0.9), ring = []; p.addScaledVector(out, 0.21); const t = add(p, 0.9, 0.95);
        for (let k = 0; k < 4; k++) ring.push(add(c.clone().addScaledVector(e1, Math.cos(k * 1.571) * 0.045).addScaledVector(e2, Math.sin(k * 1.571) * 0.045), 0.9, 0.93)); for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; I.push(b, ring[k], ring[n], t, ring[n], ring[k]); }
      }
      const N = [10, 4, 2][level], roll = rand() * 6.28, twist = (rand() - 0.5) * 2.2, wave = 9 + rand() * 6, off = rand() * 6.28, side = V(0, 0, 0), face = V(0, 0, 0); let prev = null;
      for (let i = 0; i <= N; i++) {
        const u = i / N; if (i) { d.lerp(drift, [0.2, 0.42, 0.62][level]).normalize(); p.addScaledVector(d, long / N); }
        side.crossVectors(d, V(Math.cos(roll + twist * u) * 0.5, 1, Math.sin(roll + twist * u) * 0.5)).normalize(); face.crossVectors(side, d);
        const w = wide * Math.min(1, (u * 4.5 + 0.12) ** 0.7) * (1 - u ** 2.6) ** 0.8 + 0.004, ruffle = level ? 0 : w * 0.5 * Math.min(1, u * 3), row = [];
        for (const e of level ? [-1, 1] : [-1, 0, 1]) row.push(add(p.clone().addScaledVector(side, e * w).addScaledVector(face, e ? ruffle * Math.sin(u * wave + off + e * 1.3) : 0), 0.4 + e * 0.37, u));
        if (prev) for (let k = 0; k + 1 < row.length; k++) I.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]); prev = row;
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const KELP = [8, 13, 19];      // heights in metres

function fishGeometry() {
  const secs = [[0.5, 0.01, 0.02], [0.42, 0.045, 0.08], [0.25, 0.075, 0.15], [0.02, 0.075, 0.165], [-0.2, 0.05, 0.11], [-0.36, 0.02, 0.045], [-0.42, 0.012, 0.05]], p = [], idx = [], N = 8;
  for (const [z, w, h] of secs) for (let i = 0; i < N; i++) { const a = (i / N) * 6.283; p.push(Math.sin(a) * w, Math.cos(a) * h, z); }
  for (let s = 0; s < secs.length - 1; s++) for (let i = 0; i < N; i++) { const a = s * N + i, b = s * N + ((i + 1) % N); idx.push(a, a + N, b, b, a + N, b + N); }
  const t = p.length / 3; p.push(0, 0, -0.4, 0, 0.19, -0.62, 0, -0.19, -0.62, 0, 0, -0.52, 0, 0.15, 0.15, 0, 0.25, -0.08, 0, 0.1, -0.22);
  idx.push(t, t + 1, t + 3, t, t + 3, t + 2, t + 4, t + 5, t + 6);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

const SWAY = (k) => `{ float ph = instanceMatrix[3].x * .21 + instanceMatrix[3].z * .17; float b = position.y * position.y * ${k}; transformed.x += b * (sin(uTime * .9 + ph + position.y * .5) + .4 * sin(uTime * 1.7 + ph * 2.)); transformed.z += b * .7 * cos(uTime * .7 + ph * 1.3 + position.y * .4); }`;

// The whole plant leans with the swell, a wave running up it, while each blade flutters towards its tip.
const SWELL = `{ float ph = instanceMatrix[3].x * .06 + instanceMatrix[3].z * .045, h = max(position.y, 0.), b = .042 * pow(h, 1.25), tip = uv.x < .8 ? uv.y : 0.;
  transformed.x += b * (sin(uTime * .55 + ph - h * .12) + .35 * sin(uTime * 1.13 + ph * 2.3 - h * .2)); transformed.z += b * .5 * cos(uTime * .43 + ph * 1.4 - h * .1);
  float f = uTime * 1.5 + position.y * 1.9 + position.z * 2.7 + ph * 5. - tip * 2.6; transformed += tip * vec3(.05 * sin(f * .7), .15 * sin(f), .17 * cos(f * .83)); }`;

export class Life {
  constructor(tex, cut) {
    const rand = rng(99), std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
    const skin = (scale, extra = '') => ({
      uniforms: { crustA: { value: tex.crust.a }, crustB: { value: tex.crust.b } }, head: 'uniform sampler2D crustA, crustB;',
      albedo: `vec3 cw = abs(wN0); cw /= cw.x + cw.y + cw.z; vec3 cp = vWPos * ${scale}; float ch = texture2D(crustA, cp.zy).a * cw.x + texture2D(crustA, cp.xz).a * cw.y + texture2D(crustA, cp.xy).a * cw.z; vec3 cq = vWPos * 1.7; float c2h = texture2D(crustA, cq.zy).a * cw.x + texture2D(crustA, cq.xz).a * cw.y + texture2D(crustA, cq.xy).a * cw.z; diffuseColor.rgb *= (.12 + .85 * ch) * (.35 + 1.1 * c2h); ${extra} occlusion = clamp(.35 + vOPos.y * .55, .35, 1.);`,
      bump: `vec2 c1 = texture2D(crustB, cp.zy).xy, c2 = texture2D(crustB, cp.xz).xy, c3 = texture2D(crustB, cp.xy).xy; c1 += texture2D(crustB, cq.zy).xy * .7; c2 += texture2D(crustB, cq.xz).xy * .7; c3 += texture2D(crustB, cq.xy).xy * .7; wN = normalize(wN + .9 * (vec3(0., c1.y, c1.x) * cw.x + vec3(c2.x, 0., c2.y) * cw.y + vec3(c3.x, c3.y, 0.) * cw.z));`,
      emit: 'totalEmissiveRadiance += pingGlow(vWPos) * .6;',
    });
    const coral = underwater(std(), skin('.42')), plates = underwater(std(), skin('.42', 'float rr = length(vOPos.xz) + .06 * ch; diffuseColor.rgb *= .86 + .14 * sin(rr * 30. + c2h * 9.); diffuseColor.rgb *= vOPos.y > .3 && wN0.y > 0. ? mix(.8, 1.75, smoothstep(.7, 1.3, rr)) : .4;')), leaf = (map, sway) => underwater(std({ map, alphaTest: 0.42, side: THREE.DoubleSide }), { vertex: SWAY(sway), albedo: 'occlusion = clamp(.4 + vOPos.y * .3, .4, 1.); if (distance(vWPos, cameraPosition) < 5. + 11. * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))))) discard;', emit: 'totalEmissiveRadiance += pingGlow(vWPos) * .4 + diffuseColor.rgb * (sunlight(vWPos) * 1.1 + ambientLight(vWPos, vec3(0., 1., 0.)) * .5);' });
    const kelp = underwater(std({ map: cut.kelp, roughness: 0.5, side: THREE.DoubleSide }), {
      vertex: SWELL, albedo: 'occlusion = clamp(.4 + vOPos.y * .09, .4, 1.); if (distance(vWPos, cameraPosition) < 2.5 + 5. * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))))) discard;',
      // Blades are thin, so light from above glows through them, golden when seen from below.
      emit: 'float through = .35 + .9 * max(0., normalize(vWPos - cameraPosition).y); totalEmissiveRadiance += pingGlow(vWPos) * .4 + diffuseColor.rgb * vec3(1.1, 1., .55) * (sunlight(vWPos) * 1.5 * through + ambientLight(vWPos, vec3(0., 1., 0.)) * .45);',
    });
    const rock = underwater(std(), {
      uniforms: { rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b } }, head: 'uniform sampler2D rockA, rockB;',
      albedo: 'vec3 cw = pow(abs(wN0), vec3(4.)); cw /= cw.x + cw.y + cw.z; vec3 cp = vWPos / 9.; vec4 rr = texture2D(rockA, cp.zy) * cw.x + texture2D(rockA, cp.xz) * cw.y + texture2D(rockA, cp.xy) * cw.z; diffuseColor.rgb = rr.rgb * (.6 + rr.a); occlusion = clamp(.55 + wN0.y * .6, .3, 1.);',
      bump: 'vec2 c1 = texture2D(rockB, cp.zy).xy, c2 = texture2D(rockB, cp.xz).xy, c3 = texture2D(rockB, cp.xy).xy; wN = normalize(wN + 1.2 * (vec3(0., c1.y, c1.x) * cw.x + vec3(c2.x, 0., c2.y) * cw.y + vec3(c3.x, c3.y, 0.) * cw.z));',
      emit: 'totalEmissiveRadiance += pingGlow(vWPos);',
    });
    const glow = underwater(std({ color: 0x06302e }), { vertex: SWAY('.06'), emit: 'totalEmissiveRadiance += vec3(.08, .95, .8) * (.35 + .65 * smoothstep(.2, 1., vOPos.y)) * (.75 + .25 * sin(uTime * 1.1 + vWPos.x + vWPos.z)) * .3;' });
    this.kinds = {
      stag: { g: staghorn(rng(1)), far: staghorn(rng(1), true), m: coral, range: 170, colors: [0xe0b070, 0xd09858, 0xc0a8c0, 0xf0dcb0, 0xa8b070] },
      plate: { g: plateCoral(rng(2)), far: plateCoral(rng(2), true), m: plates, range: 200, colors: [0xd0a870, 0xb0b078, 0xe0a888, 0xc0a0a8] },
      brain: { g: lump(rng(3), 5, 0.12, 0.72), far: lump(rng(3), 2, 0.12, 0.72), m: coral, range: 200, colors: [0xc8c078, 0xe0c080, 0xb0c090, 0xd8a880] },
      tube: { g: tubes(rng(4)), far: tubes(rng(4), true), m: coral, range: 170, colors: [0xf0c060, 0xc8a0c0, 0xf09860, 0xd0d070] },
      fan: { g: cards(2.4, 2.4, 1, 5), m: leaf(cut.fan, '.02'), range: 170, colors: [0xe08a9a, 0xf0a050, 0xe8c860, 0xd8b0c8] },
      grass: { g: cards(1.5, 0.8, 4, 3), m: leaf(cut.grass, '.12'), range: 120, colors: [0xf0e0b0, 0xe0d8a0, 0xf0d090] },
      ...Object.fromEntries(KELP.map((h, i) => ['kelp' + i, { g: giantKelp(rng(20 + i), h), mid: giantKelp(rng(20 + i), h, 1), far: giantKelp(rng(20 + i), h, 2), m: kelp, range: 210, area: 16, close: 6, colors: [0xffffff, 0xf0e0b0, 0xd8c890] }])),
      rock: { g: lump(rng(6), 6, 0.42, 0.7), far: lump(rng(6), 3, 0.42, 0.7), m: rock, range: 230, colors: [0xffffff] },
      glow: { g: glowPolyps(rng(5)), far: glowPolyps(rng(5), true), m: glow, range: 170, colors: [0xffffff] },
    };
    this.fishMaterial = underwater(std({ roughness: 0.32, metalness: 0.35, side: THREE.DoubleSide }), {
      vHead: 'attribute vec4 aFish; uniform vec3 uCentre; uniform float uDir, uFear;',
      vertexNormal: `float fa = aFish.y + uTime * aFish.z * uDir; float fr = aFish.x * (1. + .16 * sin(uTime * .31 + aFish.y * 2.)) * (1. + uFear * (1.1 + fract(aFish.y * 5.7))); float fy = aFish.w + 1.6 * sin(uTime * .43 + aFish.y * 3.);
        float hd = -fa + (uDir > 0. ? 0. : 3.14159); float hs = sin(hd), hc = cos(hd); mat3 fm = mat3(hc, 0., -hs, 0., 1., 0., hs, 0., hc); objectNormal = fm * objectNormal;`,
      vertex: `transformed.x += sin(uTime * 9. * aFish.z / .12 + position.z * 5. + aFish.y * 40.) * .07 * smoothstep(.35, -.6, position.z); transformed = fm * (transformed * (.75 + .5 * fract(aFish.y * 7.3)) * 1.15) + uCentre + vec3(cos(fa) * fr, fy, sin(fa) * fr * .8);`,
      albedo: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .09, .12), smoothstep(-.02, .11, vOPos.y)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.75, .6, .1), smoothstep(.02, .0, abs(vOPos.y - .02)) * .7);',
    });
    this.fishGeo = fishGeometry();
  }

  populate(world) {
    this.clear(); this.group = new THREE.Group(); this.sets = [];
    const rand = rng(world.map.seed + 5), AREA = 60, bins = new Map(), up = new THREE.Vector3(0, 1, 0), n = [0, 0, 0], col = new THREE.Color();
    const put = (kind, x, y, z, scale, normal, lean = 0.6, sy = 1) => {
      const A = this.kinds[kind].area ?? AREA, key = kind + '|' + Math.floor(x / A) + ',' + Math.floor(z / A); if (!bins.has(key)) bins.set(key, { kind, items: [] });
      const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(normal[0] * lean, 1 + (normal[1] - 1) * lean, normal[2] * lean).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(up, kind.startsWith('kelp') ? rand() * 0.8 - 0.4 : rand() * 6.283));      // kelp all trails in one current
      const c = this.kinds[kind].colors; col.set(c[Math.floor(rand() * c.length)]).multiplyScalar(0.8 + rand() * 0.45);
      bins.get(key).items.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(scale, scale * sy * (0.85 + rand() * 0.3), scale)), c: col.clone() });
    };
    // The noted height is blurred at the lip of a cliff, so everything is let down until it meets the ground.
    const settle = (x, y, z) => { for (let i = 0, d; i < 60 && (d = world.ground(x, y, z)) > 0.1; i++) y -= Math.max(0.1, d * 0.8); return y; };
    const patch = (x, z) => 0.5 + 0.5 * noise3(x / 24, 3, z / 24, world.map.seed + 40);
    for (let i = 0; i < 240000; i++) {
      const x = (rand() * 2 - 1) * (HALF - 15), z = (rand() * 2 - 1) * (HALF - 15), y = settle(x, world.topAt(x, z), z), reef = world.reefAt(x, z), sand = world.sandAt(x, z), roll = rand();
      if (world.solids && world.sample(x, y + 1.2, z) < 0.8) continue;      // a building stands here
      const home = Math.min(99, ...(world.villages ?? []).map((v) => Math.hypot(v.x - x, v.z - z))); if (home < VILLAGE && roll < 0.93) continue;      // the villagers keep a tidy garden
      world.normal(x, y, z, n);
      if (reef > 0.4 && n[1] > 0.25) {
        const lush = reef * (0.35 + patch(x, z)); if (rand() > lush * 1.25) continue;
        // Neighbours tend to be the same species, as on a real reef.
        const zone = 0.5 + 0.5 * noise3(x / 15, 8, z / 15, 71), pick = (roll * 0.45 + zone * 0.75) % 1;
        const k = pick < 0.3 ? 'stag' : pick < 0.42 ? 'plate' : pick < 0.62 ? 'brain' : pick < 0.72 ? 'tube' : pick < 0.86 ? 'fan' : 'grass';
        const s = { stag: 1.1 + rand() * 1.7, plate: 0.8 + rand() * 1.3, brain: 0.5 + rand() ** 2 * 2.1, tube: 0.9 + rand() * 1.3, fan: 0.8 + rand() * 1.4, grass: 0.9 + rand() * 0.9 }[k];
        put(k, x, y - 0.35 * (k === 'brain' ? s * 0.5 : 0.4), z, s, n, k === 'fan' || k === 'grass' ? 0.2 : 0.75);
      } else if (sand > 0.5) { if (roll < 0.05 && patch(x, z) > 0.55) put('grass', x, y - 0.2, z, 1 + rand(), n, 0.2); }
      else if (y > -62 && y < -13 && home > VILLAGE + 9 && n[1] > 0.72 && !world.ships?.some((s) => Math.hypot(s.x - x, s.z - z) < roomFor(s) + 8) && patch(x + 300, z) > 0.64 && roll < 0.9) {      // too dark for kelp any deeper
        const s = 0.8 + rand() * 0.35, fits = KELP.filter((h) => h * s * 1.15 < -y - 1.5).length; put('kelp' + Math.max(0, fits - 1 - (rand() < 0.35 ? 1 : 0)), x, y - 0.2, z, s, n, 0.05);
      }
      else if (roll < 0.06) { const s = 0.7 + rand() ** 3 * 4.6; if (n[1] > (s > 1.2 ? 0.55 : 0.3)) put('rock', x, y - s * (0.25 + 0.4 * (1 - n[1])), z, s, n, 0.5); }      // none on a cliff face
    }
    // Ruins are gardens too: coral, fans and grass on every ledge and roof, and a glow inside the halls.
    const tops = (world.solids ?? []).filter((s) => s.k === 'box' && Math.min(s.hx, s.hz) > 2.4 && s.look === 'box');
    for (let i = 0; i < tops.length * 16; i++) {
      const s = tops[Math.floor(rand() * tops.length)], u = (rand() * 2 - 1) * s.hx * 0.95, v = (rand() * 2 - 1) * s.hz * 0.95, x = s.x + u * s.c + v * s.s, z = s.z - u * s.s + v * s.c, y = s.y + s.hy, roll = rand();
      if (y > -9 || y < -100 || world.sample(x, y + 1, z) < 0.7) continue;
      const k = roll < 0.3 ? 'fan' : roll < 0.55 ? 'stag' : roll < 0.7 ? 'brain' : roll < 0.82 ? 'tube' : 'grass'; put(k, x, y - 0.3, z, { fan: 0.8, stag: 0.9, brain: 0.5, tube: 0.8, grass: 1 }[k] * (0.8 + rand() * 1.1), [0, 1, 0]);
    }
    for (const [h, a, b, turn] of [[world.temple, 28, 48, 0], [world.pyramid, 11, 60, 0.35]]) if (h) for (let i = 0; i < 90; i++) {
      const u = (i % 2 ? 1 : -1) * (a - rand() * 3), v = (rand() * 2 - 1) * b, x = h.x + u * Math.cos(turn) + v * Math.sin(turn), z = h.z - u * Math.sin(turn) + v * Math.cos(turn), y = world.floorBelow(x, h.y + 1, z);
      for (let c = 0; c < 3; c++) put('glow', x + rand() - 0.5, y + 0.2, z + rand() - 0.5, 0.35 + rand() * 0.6, [0, 1, 0], 1);
    }
    // Wrecks are reefs in the making: sea fans, sponges and coral on deck, along the rail and down the sides.
    for (const s of world.ships ?? []) for (const p of s.parts) {
      const ship = SHIPS[s.kind], { from, to } = ship.parts[p.part], [ax, ay, az] = p.axes, count = Math.round((to - from) * ship.long * (p.origin[1] > -90 ? 3.4 : 1.7));
      for (let i = 0; i < count; i++) {
        const u = from + 0.02 + (to - from - 0.04) * rand(), side = rand() < 0.5 ? 1 : -1, on = rand(), roll = rand(), v = on < 0.45 ? 0 : on < 0.6 ? 1 : 0.35 + 0.6 * rand(), [w, h, l] = skinAt(ship, u, v || 0.9);
        const q = v ? [side * (w - 0.05), h, l] : [side * w * rand() * 0.95, deckAt(ship, u) + 0.05, l]; if (w < 0.4 || decay(s.kind, ...q) > 0.3) continue;
        const [x, y, z] = [0, 1, 2].map((d) => p.origin[d] + ax[d] * q[0] + ay[d] * q[1] + az[d] * q[2]), out = v && v < 1 ? ax.map((d) => d * side) : ay; if (y > -9 || world.ground(x, y, z) < 0.6 || (!v && world.sample(x + ay[0] * 2, y + ay[1] * 2, z + ay[2] * 2) < 0.9)) continue;
        const k = roll < 0.34 ? 'fan' : roll < 0.52 ? 'tube' : roll < 0.7 ? 'stag' : roll < 0.86 ? 'brain' : 'grass'; put(k, x, y, z, { fan: 0.55, tube: 0.5, stag: 0.6, brain: 0.3, grass: 0.6 }[k] * (0.7 + rand() * 0.9), out, 0.9);
      }
    }
    // The villages have their gardens: coral round the pineapple's foot and up its rind, and all over the diner's old hull.
    for (const v of world.villages ?? []) {
      const at = (p, [x, y, z]) => [p.x + x * Math.cos(p.yaw) + z * Math.sin(p.yaw), p.y + y, p.z - x * Math.sin(p.yaw) + z * Math.cos(p.yaw)], turned = (p, [x, y, z]) => [x * Math.cos(p.yaw) + z * Math.sin(p.yaw), y, -x * Math.sin(p.yaw) + z * Math.cos(p.yaw)], { cottage: c, diner: d, star: r } = v.pieces, size = { fan: 0.6, tube: 0.55, stag: 0.7, brain: 0.45, grass: 0.8 }, pick = (q) => (q < 0.24 ? 'fan' : q < 0.44 ? 'tube' : q < 0.66 ? 'stag' : q < 0.88 ? 'brain' : 'grass');
      for (let i = 0; i < 46; i++) { const a = 0.62 + rand() * 5.04, far = 5.6 + rand() * 2.6, [x, , z] = at(c, [Math.sin(a) * far, 0, Math.cos(a) * far]), k = pick(rand()); put(k, x, world.topAt(x, z) < c.y + 1.5 ? world.topAt(x, z) - 0.15 : c.y, z, size[k] * (0.7 + rand() * 0.9), [0, 1, 0], 0.3); }
      for (let i = 0; i < 26; i++) { const a = 0.8 + rand() * 4.7, y = 0.8 + 6 * rand() ** 1.6, w = fruitAt(y) + 0.1, k = pick(rand()); put(k, ...at(c, [Math.sin(a) * w, y, Math.cos(a) * w]), size[k] * (0.35 + rand() * 0.4), turned(c, [Math.sin(a), 0.25, Math.cos(a)]), 0.9); }
      for (let i = 0; i < 60; i++) { const side = rand() < 0.5 ? 1 : -1, u = 0.06 + rand() * 0.88, q = 0.12 + rand() * 0.8, [x, y, z] = hullAt(u, q); if (Math.abs(x) < 5.6 && q > 0.6) continue; const k = pick(rand()); put(k, ...at(d, [x, y, side * z]), size[k] * (0.45 + rand() * 0.6), turned(d, [0, q, side * (1.1 - q)]), 0.9); }
      for (let i = 0; i < 12; i++) { const a = 1.2 + rand() * 3.9, [x, , z] = at(r, [Math.sin(a) * 4.6, 0, Math.cos(a) * 4.4 - 0.7]), k = pick(rand()); put(k, x, world.topAt(x, z) - 0.15, z, size[k] * (0.5 + rand() * 0.7), [0, 1, 0], 0.3); }
    }
    // Glowing polyps light the way through caves.
    for (const t of [...world.tunnels, ...world.chambers.map((c) => ({ pts: [[c.x - 9, c.y, c.z], [c.x + 9, c.y, c.z]], r: c.r, dense: 45 }))]) for (let s = 1; s < t.pts.length; s++) {
      const [ax, ay, az] = t.pts[s - 1], [bx, by, bz] = t.pts[s], count = t.dense ?? 5;
      for (let i = 0; i < count; i++) {
        const u = rand(), px = ax + (bx - ax) * u, py = ay + (by - ay) * u, pz = az + (bz - az) * u; if (world.topAt(px, pz) < py + 8) continue;
        const a = rand() * 6.283, e = Math.asin(rand() * 1.7 - 1), d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
        const hit = world.raycast(px, py, pz, px + d[0] * 60, py + d[1] * 60, pz + d[2] * 60); if (hit === Infinity) continue;
        const cx = px + d[0] * (hit + 0.4), cy = py + d[1] * (hit + 0.4), cz = pz + d[2] * (hit + 0.4); world.normal(cx, cy, cz, n);
        for (let c = 0; c < 4; c++) put('glow', cx + (rand() - 0.5) * 2, cy + (rand() - 0.5) * 0.7, cz + (rand() - 0.5) * 2, 0.35 + rand() * 0.6, n, 1);
      }
    }
    for (const { kind, items } of bins.values()) {
      const k = this.kinds[kind], mesh = new THREE.InstancedMesh(k.g, k.m, items.length);
      items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); }); mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 3;
      this.group.add(mesh); this.sets.push({ mesh, near: k.g, mid: k.mid, far: k.far, close: k.close ?? 32, range: k.range, centre: mesh.boundingSphere.center, r: mesh.boundingSphere.radius });
    }
    // Fish schools circle above the coral heads.
    this.schools = [];
    for (const h of world.schools) {
      const count = 50 + Math.floor(rand() * 90), a = new Float32Array(count * 4), R = 9 + rand() * 9;
      for (let i = 0; i < count; i++) a.set([R * (0.7 + 0.5 * rand()), rand() * 2.4 + (rand() < 0.2 ? 3 : 0), 0.12 + rand() * 0.02, (rand() - 0.5) * 7], i * 4);
      const g = this.fishGeo.clone(); g.setAttribute('aFish', new THREE.InstancedBufferAttribute(a, 4));
      const m = this.fishMaterial.clone(), base = this.fishMaterial.onBeforeCompile, dir = rand() < 0.5 ? 1 : -1, fear = { value: 0 }; this.schools.push(fear);
      m.color.set([0xb9c4c8, 0xd0b060, 0x8fb0c0][Math.floor(rand() * 3)]); m.customProgramCacheKey = this.fishMaterial.customProgramCacheKey;
      m.onBeforeCompile = (s) => { base(s); s.uniforms.uCentre = { value: new THREE.Vector3(h.x, h.y, h.z) }; s.uniforms.uDir = { value: dir }; s.uniforms.uFear = fear; };
      const mesh = new THREE.InstancedMesh(g, m, count), id = new THREE.Matrix4(); for (let i = 0; i < count; i++) mesh.setMatrixAt(i, id);
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(h.x, h.y, h.z), R * 1.6 + 6); this.group.add(mesh); this.sets.push({ mesh, range: 150, centre: mesh.boundingSphere.center, r: 20 });
    }
    return this.group;
  }

  /** A shoal scatters, then slowly gathers again. */
  startle(i) { if (this.schools?.[i]) this.schools[i].to = 1; }
  update(dt) { for (const f of this.schools ?? []) if (f.to || f.value) { f.value += ((f.to ?? 0) - f.value) * Math.min(1, dt * (f.to ? 5 : 0.25)); if (f.to && f.value > 0.93) f.to = 0; else if (!f.to && f.value < 0.004) f.value = 0; } }

  cull(cam, detail = 1) {
    for (const s of this.sets ?? []) { const d = s.centre.distanceTo(cam) - s.r; s.mesh.visible = d < s.range * detail; if (s.far) s.mesh.geometry = d < s.close * detail ? s.near : s.mid && d < 34 * detail ? s.mid : s.far; }
  }
  clear() { this.group?.traverse((o) => o.isInstancedMesh && o.dispose()); this.group?.removeFromParent(); this.sets = []; }
}
