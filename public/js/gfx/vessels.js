// Things that move and aren't submarines: the whale, and the ships on the surface.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HULLS } from '../../shared/sim.js';
import { underwater } from './water.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const tint = (g, hex, power = 1) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal'].includes(k)) o.deleteAttribute(k); const c = new THREE.Color(hex).multiplyScalar(power), a = new Float32Array(o.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) c.toArray(a, i); o.setAttribute('color', new THREE.BufferAttribute(a, 3)); return o; };

/** A closed skin through rings of points, each ring the same length. `ends` caps the first and last ring. */
function skin(rings, ends = true) {
  const n = rings[0].length, P = rings.flat(2), I = [];
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; I.push(a, b, a + n, b, b + n, a + n); }
  if (ends) for (const [r, flip] of [[0, 1], [rings.length - 1, 0]]) { const c = P.length / 3; P.push(...[0, 1, 2].map((k) => rings[r].reduce((s, p) => s + p[k], 0) / n)); for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; I.push(...(flip ? [c, b, a] : [c, a, b])); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}

// ---- the whale ------------------------------------------------------------------

/** A fin whale, 23 m long, nose towards +z. */
function whaleGeometry() {
  // Place along the body from the nose, half width, height above and below the middle line.
  const body = [[11.6, 0.05, 0.05, 0.1], [11.2, 0.55, 0.3, 0.45], [10.3, 1.02, 0.5, 0.95], [8.8, 1.42, 0.78, 1.4], [6.8, 1.68, 1.08, 1.72], [4.2, 1.82, 1.38, 1.86], [1.4, 1.8, 1.52, 1.78], [-1.6, 1.6, 1.5, 1.5], [-4.2, 1.26, 1.32, 1.12], [-6.4, 0.86, 1.05, 0.8], [-8.2, 0.5, 0.76, 0.55], [-9.7, 0.27, 0.5, 0.38], [-10.8, 0.17, 0.3, 0.24], [-11.4, 0.1, 0.12, 0.1]];
  const at = (z) => { let i = 1; while (i < body.length - 1 && z < body[i][0]) i++; const a = body[i - 1], b = body[i], t = clamp((a[0] - z) / (a[0] - b[0]), 0, 1), s = t * t * (3 - 2 * t) * 0.35 + t * 0.65; return [1, 2, 3].map((k) => mix(a[k], b[k], s)); };
  const rings = []; for (let i = 0; i <= 72; i++) { const z = 11.6 - 23 * (i / 72), [w, u, d] = at(z), ring = []; for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2, x = Math.sin(a), y = Math.cos(a); ring.push([x * w * (1 - 0.1 * Math.max(0, -y) ** 3), (y > 0 ? Math.sign(y) * Math.abs(y) ** 0.92 * u : y * d), z]); } rings.push(ring); }
  const parts = [skin(rings.reverse())];
  // Flat, swept fins: a root and a tip section, thick in the middle.
  const fin = (points, thick) => { const r = points.map(([lead, trail, x, y, z, t]) => Array.from({ length: 14 }, (_, k) => { const a = k / 14 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), l = lead - trail; return [x, y + s * thick * t * (0.6 + 0.4 * c), z + trail + l * (0.5 + 0.5 * c)]; })); return skin(r); };
  for (const side of [1, -1]) {
    const f = [[0.9, -0.9, 0, 0, 0, 1], [0.55, -0.85, 0.8, -0.05, -0.35, 0.8], [0.2, -0.75, 1.7, -0.12, -0.95, 0.5], [0, -0.35, 2.5, -0.16, -1.6, 0.25], [0, -0.05, 2.8, -0.17, -1.95, 0.05]].map(([l, t, x, y, z, k]) => [l, t, x * side, y, z, k]), g = fin(side > 0 ? f : f.reverse(), 0.16); g.rotateZ(-0.5 * side); g.translate(1.45 * side, -0.85, 6.6); parts.push(g);
    const t = [[0.75, -0.55, 0, 0, 0, 1], [0.5, -0.6, 0.9, 0, -0.35, 0.8], [0.25, -0.5, 1.9, 0.02, -0.9, 0.5], [0, -0.3, 2.7, 0.04, -1.45, 0.25], [0, -0.04, 3.05, 0.05, -1.75, 0.05]].map(([l, q, x, y, z, k]) => [l, q, x * side, y, z, k]), h = fin(side > 0 ? t : t.reverse(), 0.17); h.translate(0, 0, -11); parts.push(h);
  }
  const back = fin([[0.7, -0.6, 0, 0, 0, 1], [0.1, -0.65, 0.35, 0, -0.35, 0.7], [-0.35, -0.72, 0.62, 0, -0.62, 0.2]], 0.1); back.rotateZ(Math.PI / 2); back.translate(0, 1.0, -5.9); parts.push(back);
  return mergeGeometries(parts.map((g) => tint(g, 0xffffff)));
}

export class Whale {
  constructor(tex) {
    this.phase = { value: 0 }; this.group = new THREE.Group(); this.group.rotation.order = 'YXZ'; this.beat = 0.5;
    const bend = 'float tail = clamp((4. - position.z) / 15.5, 0., 1.), wag = tail * tail * 1.35 * sin(uPhase + position.z * .16); transformed.y += wag; float flap = smoothstep(1.4, 4.3, abs(position.x)) * step(2., position.z); transformed.y += flap * .35 * sin(uPhase * .5);';
    const m = underwater(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 }), {
      uniforms: { grimeA: { value: tex.rock.a }, crustA: { value: tex.crust.a }, uPhase: this.phase }, vHead: 'uniform float uPhase;', vertex: bend, head: 'uniform sampler2D grimeA, crustA;',
      // Slate back, pale belly with long throat grooves, blotches and old scars.
      albedo: `vec3 o = vOPos; float spots = texture2D(grimeA, o.zy * .11 + o.x * .05).a, fine = texture2D(crustA, o.zy * .5).a, side = o.y + .45 * spots; vec3 top = mix(vec3(.05, .062, .072), vec3(.1, .118, .13), spots), pale = vec3(.36, .37, .36) * (.75 + .4 * spots);
        float belly = smoothstep(-.35, -1.05, side) * smoothstep(-7.5, -3., o.z), fins = smoothstep(1.9, 2.3, abs(o.x)); diffuseColor.rgb = mix(top, pale, belly * (1. - fins * .5)) * (.8 + .35 * fine);
        float groove = smoothstep(.1, -.6, o.y) * smoothstep(-1.5, 1.5, o.z) * smoothstep(10.9, 9.8, o.z) * (1. - fins), line = abs(fract(atan(o.x, -o.y) * 13.) - .5) * 2.; diffuseColor.rgb *= 1. - .55 * groove * smoothstep(.3, .0, line);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42), .5 * smoothstep(.86, .93, texture2D(crustA, o.zx * vec2(.07, .9) + .3).a)); float eye = length(vec2(o.z - 7.9, (o.y + .42) * 1.5)); diffuseColor.rgb *= 1. - .85 * smoothstep(.13, .09, eye); diffuseColor.rgb *= 1. - .5 * smoothstep(.06, .0, abs(o.y + .62 - .035 * (o.z - 8.) * (o.z - 8.) + .06 * (o.z - 8.))) * smoothstep(7.6, 8.2, o.z) * (1. - fins); roughnessFactor = .38 + .25 * spots; occlusion = .6 + .4 * smoothstep(-1.6, 1., o.y);`,
      bump: 'float gr = smoothstep(.1, -.6, vOPos.y) * smoothstep(-1.5, 1.5, vOPos.z) * smoothstep(10.9, 9.8, vOPos.z) * smoothstep(2.1, 1.8, abs(vOPos.x)); wN = normalize(wN + gr * .3 * sin(atan(vOPos.x, -vOPos.y) * 81.7) * normalize(cross(wN, vec3(0., 1., .001))));',
      emit: 'totalEmissiveRadiance += pingGlow(vWPos) * .6;',
    });
    const mesh = new THREE.Mesh(whaleGeometry(), m); mesh.frustumCulled = false; this.group.add(mesh); this.group.visible = false;
  }
  place(w, dt) { this.beat += ((w.speed ?? 2) * 0.32 + 0.25 - this.beat) * Math.min(1, dt * 2); this.phase.value += dt * this.beat * 1.6; this.group.position.set(w.x, w.y, w.z); this.group.rotation.set(-w.pitch, w.yaw, 0); this.group.visible = true; }
}

// ---- ships ----------------------------------------------------------------------

const box = (w, h, l, x, y, z, hex, k = 1) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); return tint(g, hex, k); };
const rod = (r, h, x, y, z, hex, r2 = r, sides = 12) => { const g = new THREE.CylinderGeometry(r2, r, h, sides); g.translate(x, y + h / 2, z); return tint(g, hex); };
const spar = (a, b, r, hex) => { const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), g = new THREE.CylinderGeometry(r, r, d.length(), 6); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return tint(g, hex); };

/** A ship's hull with its deck; y = 0 is the waterline and the bow is towards +z. Returns the parts and the deck's height. */
function hull({ half, beam, draught }, free, sheer, colors) {
  const deck = (u) => free + sheer * Math.max(0, u - 0.1) ** 2 * 1.2 + sheer * 0.25 * Math.max(0, -u - 0.4), full = (u) => (u > 0.2 ? Math.max(0.012, (1 - ((u - 0.2) / 0.8) ** 2.3)) ** 0.85 : u < -0.6 ? 1 - 0.3 * ((-0.6 - u) / 0.4) ** 1.6 : 1), water = (u) => full(u) * (u > 0 ? 1 - 0.55 * u ** 2.2 : 1 - 0.3 * u ** 6), keel = (u) => -draught * (u > 0.86 ? 1 - ((u - 0.86) / 0.14) ** 2 * 0.75 : u < -0.72 ? 1 - ((-0.72 - u) / 0.28) ** 1.5 * 0.8 : 1);
  const M = 16, side = (u) => Array.from({ length: M + 1 }, (_, j) => { const y = mix(keel(u), deck(u), j / M), q = clamp((y - keel(u)) / -keel(u), 0, 1), x = y < 0 ? water(u) * (1 - (1 - q) ** 3.2) ** 0.62 : mix(water(u), full(u), (y / deck(u)) ** 1.4); return [x * beam / 2, y, u * half + Math.max(0, u - 0.6) ** 2 * 6.25 * (y / free) * 0.9]; });
  const rings = [], top = []; for (let i = 0; i <= 64; i++) { const u = -1 + 2 * i / 64, s = side(u); rings.push([...s, ...s.slice().reverse().map(([x, y, z]) => [-x, y, z])]); top.push(s[M]); }
  const P = [], I = []; for (const [x, y, z] of top) P.push(x * 0.985, y - 0.55, z, -x * 0.985, y - 0.55, z); for (let i = 0; i + 1 < top.length; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const floor = new THREE.BufferGeometry(); floor.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); floor.setIndex(I); floor.computeVertexNormals(); if (floor.attributes.normal.getY(0) < 0) { floor.setIndex(I.map((_, i) => I[i - i % 3 + [0, 2, 1][i % 3]])); floor.computeVertexNormals(); }
  // The skin is open at the rail, so its last strip (deck edge to deck edge) is left out.
  const g = skin(rings, false), n = rings[0].length, keep = []; const ix = g.index.array; for (let i = 0; i < ix.length; i += 6) if ((i / 6) % n !== M) keep.push(...ix.slice(i, i + 6)); g.setIndex(keep); g.computeVertexNormals();
  const h = tint(g, colors[0]), pos = h.attributes.position, col = h.attributes.color, red = new THREE.Color(0x4a1712), black = new THREE.Color(0x0b0c0d); for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); (y < -0.35 ? red : y < 0.75 ? black : new THREE.Color(colors[0])).toArray(col.array, i * 3); }
  const transom = side(-1), cap = new THREE.BufferGeometry(), C = [], K = []; for (const [x, y, z] of transom) C.push(x, y, z, -x, y, z); for (let i = 0; i < M; i++) { const a = i * 2; K.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } cap.setAttribute('position', new THREE.Float32BufferAttribute(C, 3)); cap.setIndex(K); cap.computeVertexNormals();
  return { parts: [h, tint(floor, colors[1]), tint(cap, colors[0])], deck: (z) => deck(z / half) - 0.55, wide: (z) => full(z / half) * beam / 2 };
}
/** Rails along both sides of a deck. */
function rails(h, from, to, hex) { const out = []; for (const s of [1, -1]) for (let z = from; z < to; z += 2.4) { const a = [s * (h.wide(z) - 0.1), h.deck(z) + 0.5, z], b = [s * (h.wide(z + 2.4) - 0.1), h.deck(z + 2.4) + 0.5, z + 2.4]; out.push(spar(a, [a[0], a[1] + 1.05, a[2]], 0.035, hex)); for (const k of [0.55, 1.05]) out.push(spar([a[0], a[1] + k, a[2]], [b[0], b[1] + k, b[2]], 0.03, hex)); } return out; }
/** Under the stern: shaft, propeller and rudder. */
function gear(half, draught, shafts) { const out = [box(0.35, draught * 0.62, 2.6, 0, -draught * 0.55, -half * 0.965, 0x4a1712)]; for (const x of shafts) { out.push(spar([x, -draught * 0.72, -half * 0.7], [x, -draught * 0.72, -half * 0.9], 0.22, 0x6a6a66)); for (let i = 0; i < 4; i++) { const b = new THREE.BoxGeometry(0.55, draught * 0.34, 0.1); b.translate(0, draught * 0.18, 0); b.rotateY(0.6); b.rotateZ(i * Math.PI / 2); b.translate(x, -draught * 0.72, -half * 0.91); out.push(tint(b, 0x8a6a35)); } } return out; }

function destroyerGeometry() {
  const H = HULLS.destroyer, grey = 0x747c80, dark = 0x3d4346, h = hull(H, 3.1, 3.4, [grey, 0x3a3f41]), D = h.deck, g = [...h.parts, ...gear(H.half, H.draught, [1.8, -1.8]), ...rails(h, -36, 34, 0xa9aeb0)];
  const window = (w, x, y, z) => box(w, 0.62, 0.06, x, y, z, 0x0a1216);
  g.push(box(6.6, 2.5, 17, 0, D(6) + 1.25, 6.5, grey), box(6, 2.4, 9.5, 0, D(6) + 3.7, 9.2, grey), box(7.6, 0.25, 10.5, 0, D(6) + 4.95, 9.2, dark), box(5.2, 2.4, 6.2, 0, D(6) + 6.2, 10, grey), box(5.8, 0.18, 7, 0, D(6) + 7.45, 10, dark), window(4.8, 0, D(6) + 6.6, 13.13), window(5.4, 0, D(6) + 4.2, 13.98));
  for (const s of [1, -1]) { const w = box(0.06, 0.62, 4.4, s * 2.63, D(6) + 6.6, 10.4, 0x0a1216); g.push(w); for (let z = 0; z < 6; z++) g.push(box(0.05, 0.5, 0.5, s * 3.33, D(6) + 1.5, 0 + z * 2.3, 0x0a1216)); }
  // Two funnels, raked, with dark caps; a lattice mast with yards and a radar.
  for (const z of [-2.5, -11.5]) { const f = new THREE.CylinderGeometry(1.35, 1.6, 6.6, 24); f.scale(0.8, 1, 1.25); f.rotateX(-0.08); f.translate(0, D(0) + 4.6, z); const c = new THREE.CylinderGeometry(1.42, 1.42, 0.9, 24); c.scale(0.82, 1, 1.27); c.rotateX(-0.08); c.translate(0, D(0) + 7.7, z - 0.27); g.push(tint(f, grey), tint(c, 0x141617), box(4.6, 1.7, 5, 0, D(0) + 0.85, z, grey)); }
  const m = D(6) + 7.5; for (const [x, z] of [[1.1, 5], [-1.1, 5], [0, 7]]) g.push(spar([x, m - 2.3, z], [0, m + 8.5, 6], 0.09, dark)); for (const y of [2, 4, 6]) g.push(spar([-0.7, m + y - 1.4, 5.6], [0.7, m + y - 1.4, 5.6], 0.05, dark)); g.push(spar([-3, m + 6, 6], [3, m + 6, 6], 0.07, dark), spar([-1.9, m + 7.4, 6], [1.9, m + 7.4, 6], 0.06, dark), rod(0.06, 5, 0, m + 8, 6, dark), box(3, 1.1, 0.25, 0, m + 8.9, 6.2, 0x565e61));
  // Guns fore and aft, a boat each side, and the racks of depth charges at the stern.
  for (const [z, lift, way] of [[23.5, 0, 1], [-19.5, 1.7, -1], [-26, 0, -1]]) { const y = D(z) + lift, t = new THREE.SphereGeometry(2, 20, 12, 0, 6.3, 0, 1.6); t.scale(1, 0.95, 1.2); t.translate(0, y + 0.9, z); g.push(tint(t, grey), rod(2.05, 0.95, 0, y, z, grey, 2.05, 24), spar([0, y + 1.7, z + way * 1.6], [0, y + 2.6, z + way * 7.2], 0.16, dark)); if (lift) g.push(box(4.4, lift, 6, 0, D(z) + lift / 2, z, grey)); }
  for (const s of [1, -1]) { const b = new THREE.CapsuleGeometry(0.75, 4.6, 4, 12); b.rotateX(Math.PI / 2); b.scale(1, 0.8, 1); b.translate(s * 3.5, D(0) + 3, -6.6); g.push(tint(b, 0xc7c6bd), spar([s * 3, D(0), -4.6], [s * 3.6, D(0) + 4.4, -4.6], 0.09, dark), spar([s * 3, D(0), -8.6], [s * 3.6, D(0) + 4.4, -8.6], 0.09, dark)); for (let i = 0; i < 6; i++) { const c = new THREE.CylinderGeometry(0.34, 0.34, 1.1, 14); c.rotateZ(Math.PI / 2); c.translate(s * 1.6, D(-34) + 1.2 + i * 0.04, -31.5 - i * 0.78); g.push(tint(c, 0x2b2f30)); } g.push(box(1.5, 0.14, 5.4, s * 1.6, D(-34) + 0.75, -33.4, dark)); }
  g.push(rod(0.05, 3.2, 0, D(-36), -36.4, 0xa9aeb0), rod(0.06, 3, 0, D(35), 35, 0xa9aeb0)); return mergeGeometries(g);
}

function freighterGeometry() {
  const H = HULLS.freighter, paint = 0x2c3a38, cream = 0xbdb49c, buff = 0x9b7d48, h = hull(H, 4.6, 4.2, [paint, 0x54382a]), D = h.deck, g = [...h.parts, ...gear(H.half, H.draught, [0]), ...rails(h, -42, 40, 0xb9b3a2)];
  const y = D(0); g.push(box(11.5, 2.7, 17, 0, y + 1.35, -2, cream), box(10.5, 2.6, 13.5, 0, y + 4, -1.5, cream), box(12.6, 0.2, 15, 0, y + 5.35, -1.5, 0x5a4a38), box(8.6, 2.6, 8, 0, y + 6.7, 0.6, cream), box(9.4, 0.2, 9, 0, y + 8.1, 0.6, 0x5a4a38), box(8, 0.75, 0.06, 0, y + 7.1, 4.63, 0x0a1216));
  for (const s of [1, -1]) for (let i = 0; i < 6; i++) for (const [w, u, n] of [[5.78, 1.5, 7], [5.28, 4.1, 6]]) if (i < n) { const c = new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12); c.rotateZ(Math.PI / 2); c.translate(s * w, y + u, -8.5 + i * 2.5); g.push(tint(c, 0x0a1216)); }
  const f = new THREE.CylinderGeometry(1.6, 1.75, 7.6, 26); f.scale(0.85, 1, 1.15); f.translate(0, y + 8.6, -5.2); const band = new THREE.CylinderGeometry(1.66, 1.68, 1.5, 26); band.scale(0.86, 1, 1.16); band.translate(0, y + 10.6, -5.2); const lip = new THREE.CylinderGeometry(1.66, 1.62, 0.8, 26); lip.scale(0.86, 1, 1.16); lip.translate(0, y + 12.2, -5.2); g.push(tint(f, 0x20211f), tint(band, 0x8c2a1c), tint(lip, 0x0c0c0c));
  for (const s of [1, -1]) for (const z of [-7.4, 1.8]) { const b = new THREE.CapsuleGeometry(0.95, 5, 4, 12); b.rotateX(Math.PI / 2); b.scale(1, 0.8, 1); b.translate(s * 5.6, y + 6.7, z); g.push(tint(b, 0xd8d4c6)); }
  // Hatches with covers, and king posts with their derricks.
  for (const z of [30, 16.5, -17, -30]) { const w = Math.min(6.4, h.wide(z) * 1.35), l = 8.4; g.push(box(w, 1.3, l, 0, D(z) + 0.65, z, 0x46403a), box(w + 0.3, 0.22, l + 0.3, 0, D(z) + 1.4, z, 0x6d6654)); }
  for (const [z, n] of [[23.2, [1, -1]], [-23.5, [1, -1]]]) { g.push(rod(0.42, 14, 0, D(z), z, buff, 0.26, 16), rod(0.05, 3, 0, D(z) + 14, z, buff), box(5.4, 0.2, 1.6, 0, D(z) + 9.6, z, buff), box(3, 2, 2.6, 0, D(z) + 1, z, cream)); for (const s of [1, -1]) for (const way of n) { g.push(spar([s * 0.9, D(z) + 2.2, z + way * 0.6], [s * 2, D(z) + 9.8, z + way * 9.4], 0.13, buff), spar([s * 0.3, D(z) + 13.4, z], [s * 2, D(z) + 9.8, z + way * 9.4], 0.025, 0x1a1a18)); } }
  g.push(box(7, 2.4, 6, 0, D(-39) + 1.2, -38.5, cream), box(1.4, 1.2, 2, 0, D(38) + 0.6, 37, 0x30322f)); return mergeGeometries(g);
}

let shapes;
/** Weathered paint: grime, streaks of rust from the rail, and weed at the waterline. */
const WEAR = `vec3 o = vOPos; float ga = texture2D(grimeA, o.zy * .06 + o.x * .04).a, gb = texture2D(grimeA, o.zy * vec2(.33, .035)).a, gc = texture2D(crustA, o.zy * .3 + o.x * .1).a; diffuseColor.rgb *= .62 + .55 * ga;
  float run = smoothstep(.62, .8, gb) * smoothstep(-.6, .8, o.y) * smoothstep(9., 2., o.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21, .085, .035) * (.6 + gc), run * .75); float weed = smoothstep(.55, -.1, o.y) * smoothstep(.35, .7, gc + ga * .3); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .075, .035), weed * .7); roughnessFactor = .55 + .35 * ga;`;
/** The same paint for the view above the waves, where the plain material does the lighting. */
function dry(material, tex) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { grimeA: { value: tex.rock.a }, crustA: { value: tex.crust.a } });
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vOPos;\nvoid main() { vOPos = position;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vOPos; uniform sampler2D grimeA, crustA;\nvoid main() {').replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WEAR}`);
  };
  material.customProgramCacheKey = () => 'dry'; return material;
}
export class ShipModel {
  constructor(tex, kind, above = false) {
    shapes ??= {}; const g = (shapes[kind] ??= (kind === 'destroyer' ? destroyerGeometry : freighterGeometry)()), base = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide });
    shapes.dry ??= dry(base(), tex); shapes.wet ??= underwater(base(), { uniforms: { grimeA: { value: tex.rock.a }, crustA: { value: tex.crust.a } }, head: 'uniform sampler2D grimeA, crustA;', albedo: WEAR, emit: 'totalEmissiveRadiance += pingGlow(vWPos);' });
    this.kind = kind; this.mesh = new THREE.Mesh(g, above ? shapes.dry : shapes.wet); this.mesh.rotation.order = 'YXZ'; this.mesh.frustumCulled = false;
  }
}
