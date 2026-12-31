// Draws the undersea villages of shared/village.js: the pineapple cottage, the sponge, the sleeping starfish and the diner.
// `paint` holds a colour and, in w, how clean the surface is: 0 is thick with growth, 0.95 is wet and shiny, and past 1 it glows.
import * as THREE from 'three';
import { rng, noise3 } from '../../shared/noise.js';
import { FRUIT, fruitAt, SPONGE, spongeAt, DINER, hullAt } from '../../shared/village.js';
import { Pile } from './ships.js';
import { underwater } from './water.js';

let fine = 1;      // how closely shapes are cut: 1 for near, less for the copy shown from afar
const cut = (n, least) => Math.max(least, Math.round(n * fine));
const FAR = 330, NEAR = 62, TAU = Math.PI * 2, rgb = (h) => new THREE.Color(h).toArray(), V3 = (a) => new THREE.Vector3(...a);
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), ramp = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)), tone = (c, k) => c.map((v) => v * k);
const WOOD = rgb(0x8a6a48), GREY = rgb(0x7d7264), DARKWOOD = rgb(0x4a3626), IRON = rgb(0x3c342e), BRASS = rgb(0xa88a4a), STONE = rgb(0xa79c86), BLACK = [0.008, 0.008, 0.01], WARM = [1, 0.6, 0.24], CORAL = [1, 0.27, 0.12], CREAM = rgb(0xe9dcc0);

/** A closed skin: rings of `n` points, at(v, a) gives [x, y, z, clean, color]. */
function skin(pile, rows, n, at) {
  rows = cut(rows, 6); n = cut(n, 8);
  const pos = [], paint = [], idx = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) { const [x, y, z, w, c] = at(j / rows, (i / n) * TAU); pos.push(x, y, z); paint.push(c[0], c[1], c[2], w); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n), c = a + n, d = b + n; idx.push(a, b, c, c, b, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 4)); g.setIndex(idx); g.computeVertexNormals(); return pile.add(g);
}
/** A round limb along points, r(t) thick; closed at both ends. */
function limb(pile, points, r, color, clean = 0.5, n = 16, rows = 26) {
  rows = cut(rows, 6); n = cut(n, 5); const was = fine; fine = 1;
  const curve = new THREE.CatmullRomCurve3(points.map(V3)), frames = curve.computeFrenetFrames(rows, false), at = Array.from({ length: rows + 1 }, (_, j) => curve.getPointAt(j / rows));
  skin(pile, rows, n, (v, a) => { const j = Math.round(v * rows), p = at[j], k = r(v) * Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - v * 14) ** 2 - Math.max(0, 1 - (1 - v) * 14) ** 2)), N = frames.normals[j], B = frames.binormals[j], c = Math.cos(a) * k, s = Math.sin(a) * k; return [p.x + N.x * c + B.x * s, p.y + N.y * c + B.y * s, p.z + N.z * c + B.z * s, clean, typeof color === 'function' ? color(v, a) : color]; });
  fine = was; return pile;
}
const ball = (pile, [x, y, z], [rx, ry, rz], color, clean, n = 20) => { n = cut(n, 6); const g = new THREE.SphereGeometry(1, n, Math.round(n * 0.7)); g.scale(rx, ry, rz); g.translate(x, y, z); return pile.add(g, color, clean); };
/** Puts shapes made facing +z where they belong: on a point, looking along a direction. */
function mount(pile, part, at, look, up = [0, 1, 0]) {
  const z = V3(look).normalize(), x = new THREE.Vector3().crossVectors(V3(up), z).normalize(), y = new THREE.Vector3().crossVectors(z, x), g = part.done(); g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(...at)); pile.all.push(g);
}
const slab = (pile, x, y, z, w, h, l, color, clean = 0, turn) => { const n = pile.all.length; pile.box(x, y, z, w, h, l, color, turn); const p = pile.all[n].attributes.paint; for (let i = 0; i < p.count; i++) p.setW(i, clean); return pile; };
const wheel = (pile, r, thick, z, color, clean, n = 40) => { const g = new THREE.TorusGeometry(r, thick, 10, n); g.translate(0, 0, z); return pile.add(g, color, clean); };

/** A hanging lamp: a glass globe in a brass cage under a scallop shell. */
function lantern(pile, x, y, z, size = 1) {
  ball(pile, [x, y, z], [0.3 * size, 0.36 * size, 0.3 * size], WARM, 3, 16);
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 4, c = Math.cos(a) * 0.34 * size, s = Math.sin(a) * 0.34 * size; pile.tube([[x, y - 0.42 * size, z], [x + c, y, z + s], [x, y + 0.42 * size, z], [x - c, y, z - s], [x, y - 0.42 * size, z]], 0.022 * size, BRASS, 5); }
  skin(pile, 8, 48, (v, a) => { const r = 0.66 * v * size * (1 + 0.05 * Math.cos(a * 12)); return [x + Math.sin(a) * r, y + (0.62 - 0.34 * v * v + 0.03 * Math.cos(a * 12) * v) * size, z + Math.cos(a) * r, 0.4, mix(CREAM, rgb(0xc98a72), 0.5 + 0.5 * Math.cos(v * 16))]; });
}

function cottage() {
  const pile = new Pile(), rand = rng(5), N = 13, H = 2.7, windows = [[-0.68, 7.3, 1.2], [0.74, 9, 1], [0.02, 10.9, 0.8], [2.5, 7.6, 1.15], [-2.35, 9.4, 1]];
  const facing = (a, y) => { const e = 0.3, slope = (fruitAt(y + e) - fruitAt(y - e)) / (2 * e); return [Math.sin(a), -slope, Math.cos(a)]; };
  // The rind: a spiral of raised diamonds, each with a dry bract at its tip, golden in the middle and green in the grooves.
  skin(pile, 104, N * 12, (v, a) => {
    const y = v * FRUIT.tall, r0 = fruitAt(y), s = (a / TAU) * N, p = s + y / H, q = s - y / H, fp = p - Math.floor(p), fq = q - Math.floor(q), d = 2 * Math.min(fp, 1 - fp, fq, 1 - fq), id = noise3(((Math.floor(p) % N) + N) % N * 3.1, Math.floor(p) - Math.floor(q), 4, 6);
    let calm = 1; for (const [wa, wy, wr] of windows) { const da = Math.atan2(Math.sin(a - wa), Math.cos(a - wa)) * r0; calm = Math.min(calm, ramp(wr, wr + 0.9, Math.hypot(da, y - wy))); }
    const up = clamp((fp - fq + 1) / 2), bract = d > 0.62 ? (d - 0.62) * 1.1 * (0.4 + up) : 0, r = r0 + (0.46 * (1 - (1 - d) ** 2.4) - 0.2 + bract) * calm * Math.min(1, r0 / 3) + 0.05 * noise3(a * 9, y * 2, 1, 7);
    const ripe = clamp(0.62 + 0.42 * id - 0.35 * ramp(10.5, 15.5, y)), flesh = mix(rgb(0xb08a24), mix(rgb(0xffa226), rgb(0xe8781a), 0.5 + 0.5 * id), ripe), c = mix(mix(rgb(0x3f4a1c), flesh, ramp(0.05, 0.5, d)), rgb(0x6b4a26), ramp(0.7, 0.92, d) * 0.85);
    return [Math.sin(a) * r, y, Math.cos(a) * r, 0.42 + 0.3 * d, c];
  });
  // The crown: long stiff leaves in a spiral, the outer ones bowed down.
  const leaf = (base, dir, long, wide, bow, stand, dry) => {
    const D = [Math.sin(dir), 0, Math.cos(dir)], X = [Math.cos(dir), 0, -Math.sin(dir)];
    pile.net(14, 6, (t, s) => { const c = s * 2 - 1, w = wide * (0.72 + 0.6 * t - 1.32 * t ** 2.2) * (1 + 0.07 * Math.sin(t * 60) * Math.abs(c)), ang = stand - bow * t, out = long * (Math.sin(bow * t - stand + Math.PI / 2) - Math.sin(Math.PI / 2 - stand)) / Math.max(0.01, bow), high = long * (Math.cos(Math.PI / 2 - stand) - Math.cos(bow * t - stand + Math.PI / 2)) / Math.max(0.01, bow), fold = 0.42 * w * c * c;
      return [base[0] + D[0] * (out - fold * Math.sin(ang)) + X[0] * c * w, base[1] + high + fold * Math.cos(ang), base[2] + D[2] * (out - fold * Math.sin(ang)) + X[2] * c * w, 0.55, mix(mix(rgb(0x3f6b2a), rgb(0x7fa04a), 0.45 + 0.35 * Math.cos(c * 3) + 0.2 * noise3(s * 14, t * 2, dir, 3)), rgb(0x8a6a3a), clamp(ramp(0.72, 1, t) * dry + 0.2 * dry * Math.abs(c)))]; });
  };
  for (let i = 0; i < 54; i++) { const k = i / 53, r = 2.35 * (1 - k) ** 0.8, a = i * 2.39996; leaf([Math.sin(a) * r, FRUIT.tall - 0.55 + k * 1.3, Math.cos(a) * r], a, lerp(4.6, 8.4, k ** 0.7) * (0.9 + rand() * 0.2), lerp(0.62, 0.5, k), lerp(1.5, 0.3, k) * (0.8 + rand() * 0.45), lerp(0.75, 1.5, k ** 0.6), 0.5 + rand() * 0.7); }
  // Round windows, lit from inside.
  for (const [a, y, r] of windows) {
    const w = new Pile(), k = fruitAt(y); wheel(w, r, 0.17, 0.16, BRASS, 0.55); wheel(w, r + 0.2, 0.12, 0.02, DARKWOOD, 0.3); const glass = new THREE.SphereGeometry(r * 2.2, 26, 8, 0, TAU, 0, Math.asin(1 / 2.2)); glass.rotateX(Math.PI / 2); glass.translate(0, 0, -r * 2.2 * Math.cos(Math.asin(1 / 2.2)) + 0.1); w.add(glass, WARM, 1.75);
    slab(w, 0, 0, 0.27, 0.11, r * 2, 0.12, DARKWOOD, 0.4); slab(w, 0, 0, 0.27, r * 2, 0.11, 0.12, DARKWOOD, 0.4); mount(pile, w, [Math.sin(a) * (k + 0.06), y, Math.cos(a) * (k + 0.06)], facing(a, y));
  }
  // The porch: an arch of stones round a plank door, two worn steps, and a lamp each side.
  const door = 6.75, half = 1.35, spring = 2.6;
  for (let i = 0; i < 7; i++) { const x = ((i + 0.5) / 7 * 2 - 1) * half, top = spring + Math.sqrt(Math.max(0, half * half - x * x)); slab(pile, x, top / 2 + 0.35, door - 0.25 + rand() * 0.03, (half * 2) / 7 - 0.025, top + 0.5, 0.2, tone(mix(WOOD, rgb(0x8a4a30), 0.6), 0.9 + rand() * 0.4), 0.5); }
  for (const y of [1.25, 2.85]) slab(pile, 0, y, door - 0.12, half * 1.85, 0.2, 0.07, IRON, 0.4);
  const arch = Array.from({ length: 19 }, (_, i) => { const s = (i / 18) * (2 * spring + Math.PI * half); return s < spring ? [-half - 0.24, s, 0] : s > spring + Math.PI * half ? [half + 0.24, 2 * spring + Math.PI * half - s, 0] : [-Math.cos((s - spring) / half) * (half + 0.24), spring + Math.sin((s - spring) / half) * (half + 0.24), (s - spring) / half - Math.PI / 2]; });
  for (const [x, y, turn] of arch) { const g = new THREE.IcosahedronGeometry(0.36, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 1 + 0.12 * noise3(p.getX(i) * 3 + x, p.getY(i) * 3 + y, p.getZ(i) * 3, 5), sq = (q) => Math.sign(q) * Math.abs(q / 0.36) ** 0.55 * 0.33; p.setXYZ(i, sq(p.getX(i)) * f, sq(p.getY(i)) * f * 0.72, sq(p.getZ(i)) * f * 4.2); } g.computeVertexNormals(); g.rotateZ(-turn); g.translate(x, y + 0.45, door - 1.05); pile.add(g, tone(STONE, 0.8 + rand() * 0.4), 0.15); }
  { const w = new Pile(); wheel(w, 0.4, 0.07, 0.05, BRASS, 0.6, 26); const g = new THREE.CircleGeometry(0.38, 24); g.translate(0, 0, 0.03); w.add(g, WARM, 2.6); mount(pile, w, [0, 2.75, door - 0.14], [0, 0, 1]); ball(pile, [0.95, 1.9, door], [0.12, 0.12, 0.12], BRASS, 0.9, 12); }
  for (const [y, w, l, z] of [[0.62, 4, 1.5, 7.4], [0.12, 4.8, 2.4, 7.9]]) skin(pile, 10, 40, (v, a) => { const e = Math.sin(v * Math.PI) ** 0.35, sq = (q) => Math.sign(q) * Math.abs(q) ** 0.5; return [sq(Math.sin(a)) * w / 2 * e * (1 + 0.03 * noise3(a * 3, y, 2, 4)), y + Math.cos(v * Math.PI) * 0.26, z + sq(Math.cos(a)) * l / 2 * e, 0.1, STONE]; });
  for (const s of [-1, 1]) { pile.tube([[s * 1.75, 3.6, door - 0.4], [s * 2.1, 4.1, door + 0.3], [s * 2.35, 4.05, door + 0.7]], 0.06, IRON, 6); lantern(pile, s * 2.35, 3.25, door + 0.7, 1.05); }
  return pile.done();
}

/** A barrel sponge with a family of smaller tubes growing out of its foot, and a small quiet face. */
function sponge() {
  const pile = new Pile(), GOLD = rgb(0xffa51c), PALE = rgb(0xffcf6c), DEEP = rgb(0x8f4a10), T = SPONGE.tall, INK = rgb(0x2a1408);
  /** Ribbed and finely pitted flesh, open at the top with a soft round lip. `line(t)` is the way up, `wide(t)` its radius, `calm` a smooth patch. */
  const tube = (line, wide, ribs, s, calm = () => 0, rows = 84, n = 120) => skin(pile, rows, n, (v, a) => {
    const out = clamp(v / 0.72), lip = clamp((v - 0.72) / 0.12), into = clamp((v - 0.84) / 0.16), R = wide(1), edge = Math.min(0.42, R * 0.32), C = line(out), up = V3(line(Math.min(1, out + 0.02))).sub(V3(line(Math.max(0, out - 0.02)))).normalize(), X = new THREE.Vector3(1, 0, 0).addScaledVector(up, -up.x).normalize(), Z = new THREE.Vector3().crossVectors(X, up);
    const r = wide(out) - edge * (1 - Math.cos(lip * Math.PI)) - into * R * 0.12, h = edge * Math.sin(lip * Math.PI) * 0.8 - into * R * 1.5, flat = lip > 0 ? 1 : calm(a, C[1]), q = [Math.sin(a) * r + C[0], C[1] + h, Math.cos(a) * r + C[2]];
    const rib = 0.5 + 0.5 * Math.cos(a * ribs + 0.5 * Math.sin(out * 5 + s)), pore = ramp(0.22, 0.55, noise3(q[0] * 3.4, q[1] * 3.4, q[2] * 3.4, s)), k = r + (R * 0.075 * rib - 0.05 * pore) * (1 - flat * 0.92) * Math.min(1, out * 6) + R * 0.05 * noise3(Math.sin(a) * 0.9, q[1] * 0.35, Math.cos(a) * 0.9, s + 2);
    const c = mix(mix(DEEP, GOLD, 0.35 + 0.65 * Math.max(rib, flat)), PALE, 0.45 * rib * (1 - flat) + 0.3 * lip);
    return [C[0] + (X.x * Math.sin(a) + Z.x * Math.cos(a)) * k + up.x * h, C[1] + (X.y * Math.sin(a) + Z.y * Math.cos(a)) * k + up.y * h, C[2] + (X.z * Math.sin(a) + Z.z * Math.cos(a)) * k + up.z * h, lerp(0.4, 0.75, ramp(0, 0.4, out)), into > 0 ? mix(c, tone(DEEP, 0.2), ramp(0, 0.6, into)) : mix(c, DEEP, pore * 0.4 * (1 - flat))];
  });
  const T0 = T - 0.35; tube((t) => [0, t * T0, 0], (t) => spongeAt(t * T0) - 0.08, 15, 11, (a, y) => ramp(1.5, 0.95, Math.hypot(Math.atan2(Math.sin(a), Math.cos(a)) * 1.55, (y - 4.35) * 1.05)));
  const pipe = (x, z, lean, tall, r, s) => tube((t) => [x + lean[0] * t * t, -0.4 + tall * t, z + lean[1] * t * t], (t) => r * (0.72 + 0.28 * t ** 0.7), 9, s, undefined, 44, 45);
  pipe(2.1, -0.5, [0.7, -0.2], 5.2, 0.82, 21); pipe(2.5, 0.75, [0.9, 0.5], 3, 0.62, 22); pipe(-2.05, -0.7, [-0.6, -0.4], 3.9, 0.75, 23); pipe(-2.3, 0.6, [-0.8, 0.5], 2.1, 0.55, 24); pipe(0.6, -2.2, [0.2, -0.8], 6.1, 0.85, 25);
  // The face is small and low-key: two dark bead eyes in shallow hollows, and a smile drawn in the flesh.
  const faceAt = (x, y) => Math.sqrt(Math.max(0, (spongeAt(y) - 0.08) ** 2 - x * x));
  for (const s of [-1, 1]) {
    const x = s * 0.62, y = 4.75, z = faceAt(x, y); ball(pile, [x, y, z - 0.02], [0.17, 0.23, 0.14], BLACK, 0.95, 20); ball(pile, [x + 0.05, y + 0.09, z + 0.1], [0.045, 0.045, 0.03], [1, 1, 1], 1.4, 8);
    limb(pile, [-0.24, -0.1, 0.1, 0.24].map((d) => [x + d, y + 0.34 - d * d * 1.6, faceAt(x + d, y + 0.3) + 0.02]), () => 0.055, mix(GOLD, DEEP, 0.35), 0.7, 8, 16);
  }
  limb(pile, Array.from({ length: 13 }, (_, i) => { const x = (i / 6 - 1) * 0.72, y = 3.72 + 0.62 * x * x; return [x, y, faceAt(x, y) + 0.02]; }), (t) => 0.035 + 0.04 * Math.sin(t * Math.PI), INK, 0.75, 8, 30);
  return pile.done();
}

function star() {
  const pile = new Pile(), rand = rng(9), ORANGE = rgb(0xdd5f1e), LIGHT = rgb(0xf2a65c), RIM = rgb(0x9c3414);
  // The rock it sleeps on, with a hollow worn to fit.
  skin(pile, 30, 44, (v, a) => { const e = v * Math.PI, d = [Math.sin(a) * Math.sin(e), Math.cos(e), Math.cos(a) * Math.sin(e)], k = 1 + 0.2 * noise3(d[0] * 1.7, d[1] * 1.7, d[2] * 1.7, 3) + 0.07 * noise3(d[0] * 5, d[1] * 5, d[2] * 5, 4); return [d[0] * 4.5 * k, -0.4 + d[1] * 2.9 * k, -0.7 + d[2] * 3.7 * k, 0, tone(STONE, 0.72)]; });
  const tilt = 0.62, C = [0, 2.5, 0.95], up = [0, Math.cos(tilt), Math.sin(tilt)], along = [0, Math.sin(tilt), -Math.cos(tilt)];      // lying back, head uphill
  const arm = (a) => 1.5 + 2.6 * Math.abs(Math.cos(a * 2.5)) ** 2.1, lay = (rho, a, h) => { const which = Math.round((a / TAU) * 5), bend = [0.1, 0.2, 0.05, 0.12, 0.24][((which % 5) + 5) % 5], swing = 0.09 * rho * rho * Math.sin(which * 2.3), q = a + swing, x = Math.sin(q) * arm(a) * rho, y = Math.cos(q) * arm(a) * rho, d = h - bend * (arm(a) * rho / 2.2) ** 2.4; return [C[0] + x, C[1] + along[1] * y + up[1] * d, C[2] + along[2] * y + up[2] * d]; };
  const thick = (rho, a) => { const k = Math.abs(Math.cos(a * 2.5)); return (1.12 - 0.55 * (rho * arm(a) / 4.1) ** 2) * Math.sqrt(Math.max(0, 1 - rho ** 3.8)) * (1 - 0.12 * (1 - k) * ramp(0.4, 0.9, rho)); };
  skin(pile, 44, 150, (v, a) => { const front = v < 0.5, rho = Math.sin(v * Math.PI), h = (front ? 1 : -0.3) * thick(rho, a), n = noise3(Math.sin(a) * rho * arm(a) * 2.2, Math.cos(a) * rho * arm(a) * 2.2, 3, 12), g = front ? 0.05 * n * rho : 0; return [...lay(rho, a, h + g), 0.8, mix(mix(ORANGE, LIGHT, clamp(0.25 + 0.5 * n)), RIM, ramp(0.7, 1, rho) * 0.7)]; });
  // Pale knobs run down the middle of every arm and scatter to its sides.
  for (let i = 0; i < 5; i++) for (let k = 0; k < 24; k++) { const line = k < 9, rho = line ? 0.36 + k * 0.068 : 0.35 + rand() * 0.52, a = (i / 5) * TAU + (line ? 0 : (rand() - 0.5) * 0.62 * (1.15 - rho)), r = (line ? 0.13 : 0.075) * (1.2 - rho * 0.55), p = lay(rho, a, thick(rho, a) - r * 0.2); ball(pile, p, [r, r, r], mix(LIGHT, rgb(0xe8a070), rand()), 0.7, 7); }
  // Fast asleep: closed eyes, a small contented mouth.
  const on = (x, y, lift = 0.03) => { const rho = Math.hypot(x, y), a = Math.atan2(x, y), k = rho / arm(a); return lay(k, a, thick(k, a) + lift); }, stroke = (pts, r) => limb(pile, pts.map(([x, y]) => on(x, y)), (t) => r * (0.45 + 0.55 * Math.sin(t * Math.PI)), rgb(0x4a1a0c), 0.85, 8, 20);
  for (const s of [-1, 1]) { stroke(Array.from({ length: 7 }, (_, i) => { const t = i / 6; return [s * (0.24 + 0.52 * t), 0.5 - 0.17 * Math.sin(t * Math.PI)]; }), 0.055); for (const t of [0.25, 0.5, 0.75]) { const x = s * (0.24 + 0.52 * t), y = 0.5 - 0.17 * Math.sin(t * Math.PI); stroke([[x, y], [x + s * (t - 0.4) * 0.1, y - 0.07], [x + s * (t - 0.4) * 0.22, y - 0.13]], 0.028); } }
  stroke(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [(t * 2 - 1) * 0.5, -0.22 - 0.22 * Math.sin(t * Math.PI)]; }), 0.06);
  for (const s of [-1, 1]) ball(pile, on(s * 0.82, 0.02, -0.07), [0.2, 0.15, 0.16], mix(ORANGE, rgb(0xc23a22), 0.6), 0.8, 14);
  return pile.done();
}

// Letters for the sign, as strokes in a box one unit high.
const LETTERS = { C: [[[0.62, 0.84], [0.42, 1], [0.12, 0.86], [0, 0.5], [0.12, 0.14], [0.42, 0], [0.62, 0.16]]], R: [[[0, 0], [0, 1]], [[0, 1], [0.38, 1], [0.58, 0.78], [0.38, 0.52], [0, 0.52]], [[0.28, 0.52], [0.62, 0]]], A: [[[0, 0], [0.32, 1]], [[0.32, 1], [0.64, 0]], [[0.12, 0.34], [0.52, 0.34]]], B: [[[0, 0], [0, 1]], [[0, 1], [0.36, 1], [0.52, 0.78], [0.36, 0.53], [0, 0.53]], [[0.34, 0.53], [0.6, 0.28], [0.38, 0], [0, 0]]], D: [[[0, 0], [0, 1]], [[0, 1], [0.32, 0.98], [0.6, 0.5], [0.32, 0.02], [0, 0]]], I: [[[0.1, 0], [0.1, 1]]], N: [[[0, 0], [0, 1]], [[0, 1], [0.56, 0]], [[0.56, 0], [0.56, 1]]], E: [[[0, 0], [0, 1]], [[0, 1], [0.52, 1]], [[0, 0.52], [0.42, 0.52]], [[0, 0], [0.52, 0]]] };
function neon(pile, text, size, at) { let x = 0; const wide = [...text].reduce((a, c) => a + (c === ' ' ? 0.45 : c === 'I' ? 0.42 : 0.86), 0) - 0.22; for (const c of text) { for (const s of LETTERS[c] ?? []) pile.tube(s.map(([u, v]) => at(((x + u) - wide / 2) * size, (v - 0.5) * size)), 0.075 * size, CORAL, 7), pile.all.at(-1).attributes.paint.array.forEach((_, i, p) => { if (i % 4 === 3) p[i] = 4.6; }); x += c === ' ' ? 0.45 : c === 'I' ? 0.42 : 0.86; } }

/** A big red crab in the middle of its own roof, claws up. */
function crab(pile, X, Y, Z) {
  const SHELL = rgb(0xb8351a), HOT = rgb(0xe0622c), PALE = rgb(0xeec39a), P = ([x, y, z]) => [X + x, Y + y, Z + z];
  skin(pile, 40, 72, (v, a) => { const e = v * Math.PI, s = Math.sin(e), front = Math.max(0, Math.cos(a)), side = Math.abs(Math.sin(a)), teeth = 0.13 * Math.max(0, Math.sin(a * 16)) * ramp(0.75, 1, s) * ramp(0.25, 0.7, side) * ramp(-0.25, 0.3, Math.cos(a)), r = 1 + teeth, top = Math.cos(e), x = Math.sin(a) * s * 2.55 * r, z = Math.cos(a) * s * 1.75 * r * (1 - 0.12 * front), bump = top > 0 ? 0.09 * noise3(x * 1.6, z * 1.6, 2, 7) + 0.05 * Math.abs(noise3(x * 5, z * 5, 3, 7)) - 0.08 * Math.exp(-((Math.abs(x) - 0.75) ** 2) * 14) * s : 0; return [...P([x, top * (top > 0 ? 1.12 : 0.7) + bump, z]), 0.72, top > -0.15 ? mix(mix(SHELL, HOT, clamp(0.4 + 0.7 * noise3(x * 1.1, z * 1.1, 5, 9))), PALE, ramp(0.42, 0.75, noise3(x * 2.6, z * 2.6, 6, 9)) * 0.6) : PALE]; });
  const seg = (a, b, r0, r1) => { limb(pile, [P(a), P(a.map((v, i) => (v + b[i]) / 2)), P(b)], (t) => lerp(r0, r1, t) * (1 + 0.12 * Math.sin(t * Math.PI)), (t) => mix(SHELL, HOT, ramp(0.55, 1, t)), 0.7, 12, 14); };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) { const a = 0.5 - i * 0.42, k = Math.sin(a) * 1.3, out = Math.cos(a), hip = [s * 1.9 * out, -0.15, k], knee = [s * (3.1 + 0.5 * out), 0.75 - i * 0.05, k * 2.1], shin = [s * (3.9 + 0.55 * out), -0.75, k * 2.6], toe = [s * (3.85 + 0.6 * out), -2.1 - 0.2 * Math.abs(k), k * 2.8]; seg(hip, knee, 0.3, 0.25); seg(knee, shin, 0.24, 0.18); seg(shin, toe, 0.17, 0.03); }
    seg([s * 1.7, 0, 1], [s * 3, 0.55, 1.7], 0.34, 0.38); seg([s * 3, 0.55, 1.7], [s * 3.15, 1.75, 2.1], 0.4, 0.46);
    // The claw: a swollen palm, a fixed finger and a hinged one, toothed inside.
    ball(pile, P([s * 3.05, 2.5, 2.15]), [0.74, 0.98, 0.52], mix(SHELL, HOT, 0.45), 0.75, 26);
    const finger = (pts, r) => limb(pile, pts.map((p) => P([s * p[0], p[1], p[2]])), (t) => r * (1 - 0.82 * t ** 1.4), (t) => mix(mix(SHELL, HOT, 0.5), CREAM, ramp(0.55, 0.9, t)), 0.78, 14, 24);
    finger([[3.4, 2.9, 2.15], [3.75, 3.6, 2.2], [3.6, 4.35, 2.2], [3.05, 4.75, 2.2]], 0.42); finger([[2.75, 3, 2.15], [2.35, 3.55, 2.2], [2.4, 4.1, 2.2], [2.75, 4.45, 2.2]], 0.33); for (let i = 0; i < 4; i++) ball(pile, P([s * (3.4 - i * 0.06), 3.35 + i * 0.28, 2.2]), [0.09, 0.1, 0.1], CREAM, 0.8, 8);
    limb(pile, [P([s * 0.55, 0.35, 1.45]), P([s * 0.62, 0.8, 1.72]), P([s * 0.66, 1.3, 1.78])], () => 0.13, HOT, 0.75, 10, 10); ball(pile, P([s * 0.67, 1.48, 1.8]), [0.27, 0.32, 0.27], BLACK, 0.95, 18); ball(pile, P([s * 0.67 + 0.09, 1.6, 2.02]), [0.055, 0.055, 0.04], [1, 1, 1], 1.4, 8);
    pile.tube([[X + s * 0.25, Y + 0.3, Z + 1.55], [X + s * 0.6, Y + 0.9, Z + 2.6], [X + s * 1.3, Y + 0.8, Z + 3.6]], 0.03, HOT, 5);
  }
}

function diner(drop = 7) {
  const pile = new Pile(), rand = rng(14), { deck, wall, half, deep, long } = DINER, front = deep + 3.4, back = 1 - deep - 1.8, wide = half + 1.6, board = (c = GREY) => tone(c, 0.72 + rand() * 0.5);
  // Piles and deck, a rail with a gap for the steps.
  for (const x of [-wide + 0.6, -wide / 3, wide / 3, wide - 0.6]) for (const z of [back + 0.5, 1.5, front - 0.5]) pile.spar([x, -drop, z], [x + (rand() - 0.5) * 0.3, deck, z], 0.36, 0.31, DARKWOOD, 12);
  for (let z = back + 0.28, i = 0; z < front; z += 0.56, i++) { const cut = (rand() - 0.5) * 8; slab(pile, (-wide + cut) / 2, deck - 0.1 + rand() * 0.04, z, wide + cut - 0.03, 0.2, 0.5, board(), 0.12); slab(pile, (wide + cut) / 2, deck - 0.1 + rand() * 0.04, z, wide - cut - 0.03, 0.2, 0.5, board(), 0.12); }
  for (const z of [back + 0.3, front - 0.3]) slab(pile, 0, deck - 0.42, z, wide * 2, 0.45, 0.32, DARKWOOD, 0.1);
  const posts = [[-wide + 0.3, front - 0.3], [-6.7, front - 0.3], [-2.3, front - 0.3], [2.3, front - 0.3], [6.7, front - 0.3], [wide - 0.3, front - 0.3], [wide - 0.3, 2], [-wide + 0.3, 2]];
  for (const [x, z] of posts) { pile.spar([x, deck - 0.3, z], [x, deck + 1.45, z], 0.16, 0.14, WOOD, 10); ball(pile, [x, deck + 1.52, z], [0.2, 0.15, 0.2], WOOD, 0.2, 12); }
  for (const [a, b] of [[0, 1], [1, 2], [3, 4], [4, 5], [5, 6], [7, 0]]) for (const h of [1.25, 0.68]) { const [p, q] = [posts[a], posts[b]]; pile.tube([[p[0], deck + h, p[1]], [(p[0] + q[0]) / 2, deck + h - 0.3, (p[1] + q[1]) / 2], [q[0], deck + h, q[1]]], 0.07, rgb(0xa8946a), 6); }
  for (let i = 0; i < 5; i++) slab(pile, 0, deck - 0.35 - i * 0.5, front + 0.25 + i * 0.55, 4.1, 0.14, 0.6, board(WOOD), 0.15); for (const s of [-1, 1]) pile.spar([s * 2, deck - 0.2, front], [s * 2, deck - 3, front + 3.1], 0.14, 0.14, DARKWOOD, 8);
  // Plank walls: painted once, a faded sea green.
  const paint = () => tone(mix(rgb(0x5f9a92), GREY, 0.15 + rand() * 0.55), 0.8 + rand() * 0.35), tall = wall - deck, holes = [[-5.6, 1.35, 3.6, 2.3], [5.6, 1.35, 3.6, 2.3], [0, 0, 3, 3.5]];
  for (let x = -half + 0.27; x < half; x += 0.54) for (const face of [1, -1]) { let [y0, y1] = [0, tall]; const h = face > 0 && holes.find((q) => Math.abs(x - q[0]) < q[2] / 2), c = paint(), z = face * deep + (rand() - 0.5) * 0.05; if (!h) slab(pile, x, deck + (y0 + y1) / 2, z, 0.5, y1 - y0, 0.18, c, 0.3); else { if (h[1] > 0) slab(pile, x, deck + h[1] / 2, z, 0.5, h[1], 0.18, c, 0.3); y0 = h[1] + h[3]; slab(pile, x, deck + (y0 + y1) / 2, z, 0.5, y1 - y0, 0.18, c, 0.3); } }
  for (let z = -deep + 0.27; z < deep; z += 0.54) for (const s of [-1, 1]) slab(pile, s * half, deck + tall / 2, z, 0.18, tall, 0.5, paint(), 0.3);
  for (const x of [-half, half]) for (const z of [-deep, deep]) pile.spar([x, deck - 0.2, z], [x, wall, z], 0.26, 0.26, DARKWOOD, 10);
  // Windows with a warm room behind them, striped awnings above.
  for (const [x, y, w, h] of holes.slice(0, 2)) {
    slab(pile, x, deck + y + h / 2, deep - 0.12, w, h, 0.05, WARM, 1.6); for (const q of [-1, 1]) { slab(pile, x + q * w / 2, deck + y + h / 2, deep + 0.08, 0.2, h + 0.3, 0.26, CREAM, 0.35); slab(pile, x, deck + y + h / 2 + q * h / 2, deep + 0.08, w + 0.3, 0.2, 0.26, CREAM, 0.35); slab(pile, x + q * w / 6, deck + y + h / 2, deep, 0.09, h, 0.12, CREAM, 0.35); }
    // Someone's supper: bottles and a bowl against the light.
    for (const [u, r, t] of [[-1.2, 0.12, 0.8], [-0.85, 0.13, 0.6], [0.2, 0.42, 0.3], [1.1, 0.1, 0.9]]) pile.spar([x + u, deck + y + 0.05, deep - 0.02], [x + u, deck + y + t, deep - 0.02], r, r * 0.6, BLACK, 10);
    pile.net(36, 8, (t, s) => { const stripe = Math.floor(t * 9) % 2, u = (t * 2 - 1) * (w / 2 + 0.45); return [x + u, deck + y + h + 0.75 - s * 0.95 - 0.1 * Math.sin(s * Math.PI) - (s > 0.85 ? 0.12 * Math.abs(Math.sin(t * 9 * Math.PI)) : 0), deep + 0.1 + s * 1.5, 0.45, stripe ? CREAM : rgb(0xb0402c)]; });
  }
  for (const s of [-1, 1]) { const w = new Pile(); wheel(w, 1.05, 0.15, 0.1, BRASS, 0.5); const g = new THREE.CircleGeometry(1, 30); w.add(g, WARM, 1.7); slab(w, 0, 0, 0.12, 0.1, 2, 0.1, DARKWOOD, 0.4); mount(pile, w, [s * (half + 0.12), deck + 2.4, 0.4], [s, 0, 0]); }
  // Swing doors with a porthole each.
  for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) slab(pile, s * (0.27 + i * 0.47), deck + 1.7, deep - 0.05, 0.44, 3.35, 0.14, tone(rgb(0x9a4a2c), 0.8 + rand() * 0.4), 0.45); const w = new Pile(); wheel(w, 0.36, 0.07, 0.03, BRASS, 0.6, 24); w.add(new THREE.CircleGeometry(0.35, 22), WARM, 2.4); mount(pile, w, [s * 0.74, deck + 2.35, deep + 0.05], [0, 0, 1]); slab(pile, s * 1.6, deck + 1.75, deep + 0.08, 0.24, 3.7, 0.3, CREAM, 0.35); slab(pile, s * 0.14, deck + 1.4, deep + 0.08, 0.06, 0.7, 0.08, BRASS, 0.7); } slab(pile, 0, deck + 3.6, deep + 0.08, 3.5, 0.26, 0.32, CREAM, 0.35);
  // The roof: a clinker-built boat, keel to the sky.
  const RED = rgb(0x8f3a28), WHITE = rgb(0xc9c0a8), strakes = 9;
  for (const side of [-1, 1]) pile.net(cut(56, 12), strakes * (fine < 1 ? 2 : 5), (t, v) => { const f = (v * strakes) % 1, lap = 0.13 * (1 - f), [x, y, z] = hullAt(clamp(t, 0.002, 0.998), v), flat = Math.min(1, z / 1.2), id = Math.floor(Math.min(v, 0.999) * strakes), c = tone(id < 2 ? WHITE : RED, 0.78 + 0.35 * (0.5 + 0.5 * noise3(id * 7, Math.floor(t * 5 + id * 0.37), 3, 5))); return [x, y + lap * 0.4 * v, side * (z + lap * flat), 0.18, f < 0.06 ? tone(c, 0.4) : c]; });
  pile.net(8, 14, (t, v) => { const [x, y, z] = hullAt(0.002, v); return [x, y, (t * 2 - 1) * z, 0.18, tone(v < 0.22 ? WHITE : RED, 0.85)]; });      // her transom
  slab(pile, 0, wall - 0.06, 0, half * 2 + 0.3, 0.16, deep * 2 + 0.6, DARKWOOD, 0.2);
  limb(pile, Array.from({ length: 12 }, (_, i) => { const [x, y] = hullAt(0.01 + 0.98 * (i / 11), 1); return [x, y + 0.16, 0]; }), () => 0.27, DARKWOOD, 0.1, 10, 40);
  { const a = hullAt(0.999, 0), b = hullAt(0.999, 1); limb(pile, [[a[0], a[1] - 0.3, 0], [(a[0] + b[0]) / 2 + 0.15, (a[1] + b[1]) / 2, 0], [b[0], b[1], 0]], () => 0.24, DARKWOOD, 0.1, 10, 16); }
  { const [x, y] = hullAt(0.004, 0.45); slab(pile, x - 0.85, y + 0.5, 0, 1.5, 3.6, 0.2, DARKWOOD, 0.1); pile.spar([x + 1.4, y + 2, 0], [x - 0.5, y + 1.9, 0], 0.13, 0.13, BRASS, 10); for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + 0.4; const g = new THREE.SphereGeometry(1, 14, 8); g.scale(0.07, 0.62, 0.3); g.rotateY(0.5); g.translate(0, 0.62, 0); g.rotateX(a); g.translate(x - 0.45, y + 1.9, 0); pile.add(g, BRASS, 0.5); } }
  { const big = new Pile(); crab(big, 0, 0, 0); const g = big.done(); g.scale(1.3, 1.3, 1.3); g.translate(-0.5, hullAt(0.48, 1)[1] + 1.7, 0.6); pile.all.push(g); }
  // The sign stands on two posts at the edge of the deck, ringed with bulbs.
  const Z = front - 0.9, Y = 8.15, W = 4.9; for (const s of [-1, 1]) pile.spar([s * (W - 0.5), deck - 0.2, Z - 0.25], [s * (W - 0.5), Y + 0.7, Z - 0.25], 0.2, 0.17, WOOD, 12);
  const crest = (x) => 0.55 * Math.cos((x / W) * Math.PI / 2); for (let i = 0; i < 4; i++) pile.net(30, 1, (t, s) => { const x = (t * 2 - 1) * (W + 0.12 * noise3(i * 3, t > 0.5 ? 1 : 0, 2, 8)), y = Y - 1.05 + (i + s * 0.97) * 0.52; return [x, y + crest(x), Z, 0.4, tone(rgb(0x2f4a52), 0.85 + 0.12 * i)]; }), pile.net(30, 1, (t, s) => { const x = (t * 2 - 1) * W, y = Y - 1.05 + (i + s * 0.97) * 0.52; return [x, y + crest(x), Z - 0.16, 0.2, DARKWOOD]; });
  for (const q of [-1.12, 1.1]) limb(pile, Array.from({ length: 11 }, (_, i) => { const x = (i / 5 - 1) * W; return [x, Y + q + crest(x), Z - 0.06]; }), () => 0.13, CREAM, 0.4, 8, 30); for (const s of [-1, 1]) pile.spar([s * W, Y - 1.12, Z - 0.06], [s * W, Y + 1.1, Z - 0.06], 0.13, 0.13, CREAM, 8);
  neon(pile, 'CRAB DINER', 1.12, (x, y) => [x, Y - 0.02 + y + crest(x), Z + 0.14]);
  for (let i = 0; i <= 18; i++) for (const q of [-1.12, 1.1]) { const x = (i / 9 - 1) * W; ball(pile, [x, Y + q + crest(x), Z + 0.12], [0.1, 0.1, 0.1], WARM, 3.6, 8); }
  for (const s of [-1, 1]) { pile.tube([[s * 2.3, deck + 4, deep + 0.1], [s * 2.35, deck + 4.2, deep + 0.7], [s * 2.35, deck + 3.8, deep + 0.95]], 0.05, IRON, 6); lantern(pile, s * 2.35, deck + 3.1, deep + 0.95, 0.95); }
  // On the deck: a barrel, crates, a coil of rope and pots.
  const barrel = new THREE.LatheGeometry([[0, 0], [0.5, 0], [0.62, 0.45], [0.64, 0.75], [0.62, 1.05], [0.5, 1.5], [0.42, 1.44], [0, 1.44]].map(([r, y]) => new THREE.Vector2(r, y)), 20); barrel.translate(-8.6, deck, 6.6); pile.add(barrel, WOOD, 0.15); for (const y of [0.35, 1.15]) { const g = new THREE.TorusGeometry(0.63, 0.04, 6, 24); g.rotateX(Math.PI / 2); g.translate(-8.6, deck + y, 6.6); pile.add(g, IRON, 0.2); }
  for (const [x, z, s] of [[8.8, 6.4, 1.2], [8.7, 6.5, 0.85]]) { const y = deck + (s > 1 ? 0.6 : 1.62); for (const q of [-0.36, 0, 0.36]) for (const f of [-1, 1]) { slab(pile, x, y + q * s, z + f * s / 2, s, 0.29 * s, 0.06, board(WOOD), 0.15); slab(pile, x + f * s / 2, y + q * s, z, 0.06, 0.29 * s, s, board(WOOD), 0.15); } slab(pile, x, y + s / 2, z, s, 0.06, s, board(WOOD), 0.15); }
  for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(0.55 - i * 0.04, 0.085, 7, 26); g.rotateX(Math.PI / 2); g.translate(-6.6, deck + 0.09 + i * 0.15, 7); pile.add(g, rgb(0xa8946a), 0.2); }
  return pile.done();
}

/** Bits of the garden: flat stones for the path, and lamps on driftwood posts. */
function garden() {
  const stone = new Pile(); skin(stone, 10, 22, (v, a) => { const e = v * Math.PI, k = 1 + 0.16 * noise3(Math.sin(a) * 1.4, Math.cos(a) * 1.4, 2, 6); return [Math.sin(a) * Math.sin(e) ** 0.6 * 0.95 * k, Math.cos(e) * 0.2, Math.cos(a) * Math.sin(e) ** 0.6 * 0.72 * k, 0.25, STONE]; });
  const lamp = new Pile(); limb(lamp, [[0, -1, 0], [0.1, 1.2, 0.04], [-0.06, 2.8, 0], [0.3, 3.9, 0], [0.95, 4.15, 0]], (t) => lerp(0.2, 0.09, t), GREY, 0.1, 10, 26); lamp.tube([[0.92, 4.15, 0], [0.95, 3.85, 0]], 0.025, IRON, 5); lantern(lamp, 0.95, 3.2, 0, 1);
  return { stone: stone.done(), lamp: lamp.done() };
}
/** Where the lamps hang, in each piece's own frame. */
const LAMPS = { cottage: [[0, 4, 9.5, 1.2]], diner: [[-4.5, 7, 10.5, 1.1], [4.5, 7, 10.5, 1.1]], sponge: [], star: [] };

const material = (tex, lamps) => underwater(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), {
  uniforms: { uLamps: { value: lamps }, rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b }, crustA: { value: tex.crust.a }, crustB: { value: tex.crust.b } },
  vHead: 'attribute vec4 paint; varying vec4 vPaint;', vertex: 'vPaint = paint;',
  head: `uniform sampler2D rockA, rockB, crustA, crustB; uniform vec4 uLamps[8]; varying vec4 vPaint; vec3 mW; float mGrow;
    vec4 tri3(sampler2D t, vec3 p) { return texture2D(t, p.zy) * mW.x + texture2D(t, p.xz) * mW.y + texture2D(t, p.xy) * mW.z; }
    vec3 bump3(sampler2D t, vec3 p) { vec2 a = texture2D(t, p.zy).xy, b = texture2D(t, p.xz).xy, c = texture2D(t, p.xy).xy; return vec3(0., a.y, a.x) * mW.x + vec3(b.x, 0., b.y) * mW.y + vec3(c.x, c.y, 0.) * mW.z; }`,
  albedo: `mW = pow(abs(wN0), vec3(4.)); mW /= mW.x + mW.y + mW.z; float clean = min(vPaint.w, 1.), wet = smoothstep(.85, .95, clean);
    float st = tri3(rockA, vWPos / 4.7).a, big = tri3(rockA, vWPos / 19. + .3).a, cr = tri3(crustA, vWPos / 4.1).a;
    vec3 base = vPaint.rgb * mix(.62 + .85 * st, 1., .35 + .65 * wet);
    mGrow = (1. - smoothstep(.0, .85, clean)) * smoothstep(.5, .82, big * .5 + cr * .45 + .3 * max(wN0.y, 0.) + .06);
    vec3 weed = mix(mix(vec3(.07, .1, .04), vec3(.27, .23, .1), cr), vec3(.42, .35, .26), smoothstep(.62, .8, big));
    diffuseColor.rgb = mix(base, weed, mGrow * .85); occlusion = clamp(.62 + .38 * wN0.y + .3 * st, .4, 1.); roughnessFactor = mix(mix(.82, .97, mGrow), .16, wet);`,
  bump: 'wN = normalize(wN + (1. - smoothstep(.7, .95, vPaint.w)) * mix(.4 * bump3(rockB, vWPos / 4.7), 1.1 * bump3(crustB, vWPos / 4.1), mGrow));',
  // Its own lamps light it warmly; pale sand throws light back up from below.
  emit: `{ vec3 wN = inverseTransformDirection(normal, viewMatrix), warm = vec3(0.); for (int i = 0; i < 8; i++) { vec3 d = uLamps[i].xyz - vWPos; float l = dot(d, d); warm += uLamps[i].w * vec3(1., .62, .32) * max(0., .3 + .7 * dot(wN, d / sqrt(l + .01))) / (1. + l * .07); }
    float glow = max(0., vPaint.w - 1.); totalEmissiveRadiance += pingGlow(vWPos) + diffuseColor.rgb * (warm * .55 + exp(KD * 1.6 * min(vWPos.y, 0.)) * vec3(.85, .85, .72) * (.55 + .7 * max(0., -wN0.y))) + vPaint.rgb * glow * .55; }`,
  sunAt: 'vWPos + wN0 * vec3(8.5, 4., 8.5) + vec3(0., 6., 0.)',      // the shade map is coarse, so look from clear of our own walls
});

export class Villages {
  constructor(tex) { this.tex = tex; this.sets = []; }

  build(world) {
    this.clear(); if (!world.villages?.length) return null;
    const all = () => ({ cottage: cottage(), sponge: sponge(), star: star(), diner: diner(), ...garden() }); if (!this.shapes) { this.shapes = all(); fine = 0.42; this.plain = all(); fine = 1; for (const g of [...Object.values(this.shapes), ...Object.values(this.plain)]) g.computeBoundingSphere(); }
    this.group = new THREE.Group(); const o = new THREE.Object3D(); this.homes = [];
    for (const [n, v] of world.villages.entries()) {
      const rand = rng(n + 40), lamps = Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)), skinned = material(this.tex, lamps), at = ([x, z], yaw = v.yaw, X = v.x, Z = v.z) => [X + x * Math.cos(yaw) + z * Math.sin(yaw), Z - x * Math.sin(yaw) + z * Math.cos(yaw)]; let used = 0;
      const show = (mesh, ball, near = FAR) => { this.group.add(mesh); this.sets.push({ mesh, ball, near }); };
      for (const [kind, p] of Object.entries(v.pieces)) {
        const mesh = new THREE.Mesh(this.plain[kind], skinned); mesh.userData = { close: this.shapes[kind], plain: this.plain[kind] }; mesh.position.set(p.x, p.y, p.z); mesh.rotation.y = p.yaw; mesh.updateMatrixWorld(true); show(mesh, this.shapes[kind].boundingSphere.clone().applyMatrix4(mesh.matrixWorld));
        for (const [x, y, z, k] of LAMPS[kind]) { const [X, Z] = at([x, z], p.yaw, p.x, p.z); lamps[used++].set(X, p.y + y, Z, k); }
      }
      const many = (shape, spots) => { const mesh = new THREE.InstancedMesh(this.shapes[shape], skinned, spots.length); spots.forEach((s, i) => { o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.yaw, 0); o.scale.setScalar(s.size ?? 1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.computeBoundingSphere(); show(mesh, mesh.boundingSphere, shape === 'stone' ? 140 : 240); };
      // Stepping stones lead from the open middle to each door and to the two friends.
      const stones = []; for (const [a, b] of [[[1, 3], [11, 5]], [[1, 3], [-7.5, 6]], [[1, 3], [2, 24]]]) { const long = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0; d < long; d += 1.75) { const t = d / long, [x, z] = at([lerp(a[0], b[0], t) + Math.sin(t * 5) * 0.6 + (rand() - 0.5) * 0.7, lerp(a[1], b[1], t) + (rand() - 0.5) * 0.7]); if (world.sample(x, world.topAt(x, z) + 1, z) < 0.7) continue; stones.push({ x, y: world.topAt(x, z) + 0.03, z, yaw: rand() * TAU, size: 0.75 + rand() * 0.5}); } }
      many('stone', stones);
      const posts = [[6.4, 6.4, 2.6], [-1.6, 5, 0.4], [9.6, 15.5, 3.4], [-1.6, 20, 0.6]].map(([x, z, turn]) => { const [X, Z] = at([x, z]), y = world.topAt(X, Z); return { x: X, y, z: Z, yaw: v.yaw + turn, size: 0.95 + rand() * 0.2 }; });
      many('lamp', posts); for (const p of posts) lamps[used++]?.set(p.x + Math.cos(p.yaw) * 0.95, p.y + 3.2 * p.size, p.z - Math.sin(p.yaw) * 0.95, 0.9);
      const [cx, cz] = at([0, 3]), s = v.pieces.star, c = v.pieces.cottage; this.homes.push({ lamp: new THREE.Vector3(cx, world.topAt(cx, cz) + 10, cz), snore: [...at([0.2, 1.8], s.yaw, s.x, s.z), s.y + 3.6], wait: 0 });
    }
    return this.group;
  }

  /** The nearest village's lamplight, and a sleeper's bubbles. */
  near(cam) { let best = null, far = 150; for (const h of this.homes ?? []) { const d = h.lamp.distanceTo(cam); if (d < far) { far = d; best = h; } } return best; }
  cull(cam) { for (const { mesh, ball, near } of this.sets) { const d = ball.center.distanceTo(cam) - ball.radius, { close, plain } = mesh.userData; mesh.visible = d < near; if (close) mesh.geometry = d < NEAR ? close : plain; } }
  clear() { for (const s of this.sets) { s.mesh.dispose?.(); s.mesh.material.dispose(); } this.group?.removeFromParent(); this.group = null; this.sets = []; this.homes = []; }
}
