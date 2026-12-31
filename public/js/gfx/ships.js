// Draws the old shipwrecks of shared/ships.js: rusted freighters, wooden sailing ships and small trawlers.
// Each piece is one mesh in the ship's own frame. `paint` holds a colour and, in w, how eaten away the skin is there.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, noise3 } from '../../shared/noise.js';
import { SHIPS, skinAt, deckAt } from '../../shared/ships.js';
import { underwater } from './water.js';

const FAR = 430, V3 = (a) => new THREE.Vector3(...a), rgb = (h) => new THREE.Color(h).toArray();
const HULL = rgb(0x4a2f22), KEEL = rgb(0x5a2a20), HOUSE = rgb(0x8d8070), RUST = rgb(0x6b3d24), DARK = [0.006, 0.007, 0.008], BRASS = rgb(0x8a7440), OAK = rgb(0x5c4632), TAR = rgb(0x35291f), SPAR = rgb(0x6a5238), IRON = rgb(0x3a2a22);

/** How far gone the plating is at a point of the ship, from 0 (sound) to 1 (open). */
export function decay(kind, x, y, z) {
  const n = 0.5 + 0.5 * noise3(x / 7 + 3, y / 5, z / 9, kind === 'sailer' ? 51 : 57);
  return Math.min(1, Math.max(0, (n - (kind === 'sailer' ? 0.5 : 0.6)) * 4)) * Math.min(1, Math.max(0, (y - 1.6) / 1.5));
}

/** Gathers coloured shapes into one geometry. */
export class Pile {
  constructor() { this.all = []; }
  add(g, color, wear = 0) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'paint'].includes(k)) g.deleteAttribute(k);
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (!g.attributes.paint) { const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([color[0], color[1], color[2], wear], i * 4); g.setAttribute('paint', new THREE.BufferAttribute(a, 4)); }
    this.all.push(g); return this;
  }
  /** A net of points; at(i, j) gives [x, y, z, wear, color]. */
  net(I, J, at) {
    const pos = [], paint = [], idx = [];
    for (let i = 0; i <= I; i++) for (let j = 0; j <= J; j++) { const [x, y, z, w, c] = at(i / I, j / J); pos.push(x, y, z); paint.push(c[0], c[1], c[2], w); }
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++) { const a = i * (J + 1) + j, b = a + J + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 4)); g.setIndex(idx); g.computeVertexNormals(); return this.add(g);
  }
  tube(points, r, color, n = 7, rows = points.length > 2 ? points.length * 4 : 1) { return this.add(new THREE.TubeGeometry(points.length > 2 ? new THREE.CatmullRomCurve3(points.map(V3)) : new THREE.LineCurve3(V3(points[0]), V3(points[1])), rows, r, n), color); }
  /** A round spar from a to b, thinner at the far end, closed at both. */
  spar(a, b, r0, r1, color, n = 14, open = false) {
    const A = V3(a), d = V3(b).sub(A), g = new THREE.CylinderGeometry(r1, r0, d.length(), n, 3, open);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate(...A.addScaledVector(d, 0.5).toArray()); return this.add(g, color);
  }
  box(x, y, z, w, h, l, color, turn = [0, 0, 0]) { const g = new THREE.BoxGeometry(w, h, l); g.rotateX(turn[0]); g.rotateY(turn[1]); g.rotateZ(turn[2]); g.translate(x, y, z); return this.add(g, color); }
  done() { return mergeGeometries(this.all); }
}

/** The skin of a hull between two stations, with frames inside it, decks and a rail. */
function hull(pile, kind, part, colour) {
  const ship = SHIPS[kind], wood = kind === 'sailer', small = kind === 'trawler', torn = (u, y, side) => { let v = u; if (part.to < 1) v -= Math.max(0, u - part.to + 0.03) * (0.5 + 0.9 * noise3(side * 3, y / 2.2, 4, 9)); if (part.from > 0) v += Math.max(0, part.from + 0.03 - u) * (0.5 + 0.9 * noise3(side * 3, y / 2.2, 8, 9)); return v; };
  const rows = Math.round((part.to - part.from) * 110), U = (t) => part.from + (part.to - part.from) * t;
  for (const side of [1, -1]) pile.net(rows, 34, (t, s) => {
    if (side > 0) s = 1 - s;      // both sides are wound the same way round, outside out
    const u0 = U(t), v = Math.max(0, (s - 0.12) / 0.88), y = ship.top(u0) * v, u = torn(u0, y, side), [x, , z] = skinAt(ship, u, v), across = s < 0.12 ? s / 0.12 : 1;
    const wale = wood ? 0.13 * [2.9, 4.5, 6.4].reduce((q, h) => q + Math.exp(-(((y - h) / 0.22) ** 2)), 0) : 0;
    return [side * (x * across + (x > 0.5 ? wale : 0)), y, z, decay(kind, side * x, y, z), colour(y, wale)];
  });
  const slope = (u) => 0.22 * Math.max(0, 1 - Math.abs(u - 0.5) * 1.8);      // decks are a little higher in the middle
  pile.net(rows, 14, (t, s) => { const y = deckAt(ship, U(t)), u = torn(U(t), y, 0), w = ship.wide(u, y) * 0.99, x = (s * 2 - 1) * w, [a, b] = ship.ends(y), z = a + (b - a) * u; return [x, y + slope(u) * (1 - (2 * s - 1) ** 2), z, decay(kind, x, y, z) * (wood ? 1 : 0.8), wood ? OAK : RUST]; });
  // Frames show through every hole.
  const gap = wood ? 1.25 : small ? 1.1 : 2.1, [z0, z1] = [skinAt(ship, part.from, 0.6)[2], skinAt(ship, part.to, 0.6)[2]], stretch = z1 - z0;
  for (let z = z0 + 0.6; z < z1 - 0.8; z += gap) { const u = part.from + ((z - z0) / stretch) * (part.to - part.from), line = [1, -1].map((side) => Array.from({ length: 9 }, (_, i) => { const [x, y, q] = skinAt(ship, u, 0.05 + 0.92 * (i / 8)); return [side * Math.max(0, x - (small ? 0.12 : 0.24)), y, q]; })); for (const l of line) pile.tube(l, wood ? 0.15 : small ? 0.06 : 0.1, wood ? TAR : IRON, 4, 12); }
  for (const side of [1, -1]) pile.tube(Array.from({ length: 40 }, (_, i) => { const u = U(0.004 + 0.992 * (i / 39)), [x, y, z] = skinAt(ship, u, 1); return [side * x, y, z]; }), wood ? 0.17 : 0.11, wood ? TAR : IRON, 6, 120);
}
/** Closes a hull across its width at one station. */
const bulkhead = (pile, kind, u, color, wear = 0, up = 1, face = 1) => pile.net(16, 10, (t, q) => { const [x, y, z] = skinAt(SHIPS[kind], u, t * up); return [(q * 2 - 1) * x * 0.99 * face, y, z, wear, color]; });

/** Posts and two rails along a line, with stretches missing. */
function railing(pile, line, rand) {
  for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]]; if (rand() < 0.3) continue; const lean = rand() * 0.25, up = (p, h) => [p[0] + lean * h * 0.4, p[1] + h, p[2]]; pile.spar(a, up(a, 1.05), 0.035, 0.03, IRON, 5); for (const h of [0.55, 1.03]) pile.spar(up(a, h), up(b, h), 0.026, 0.026, IRON, 4); }
}
function anchor(x, y, z, side) {
  const p = new Pile(), g = p.spar([0, 0, 0], [0, -2.6, 0], 0.13, 0.16, IRON).tube([[0, -1.7, -1.1], [0, -2.35, -0.75], [0, -2.65, 0], [0, -2.35, 0.75], [0, -1.7, 1.1]], 0.15, IRON).spar([-0.8, -0.35, 0], [0.8, -0.35, 0], 0.08, 0.08, IRON).box(0, -1.75, 1.05, 0.5, 0.6, 0.12, IRON, [0.5, 0, 0]).box(0, -1.75, -1.05, 0.5, 0.6, 0.12, IRON, [-0.5, 0, 0]).done();
  g.rotateY(side * 0.3); g.translate(x, y, z); return g;
}

function freighter(n) {
  const S = SHIPS.freighter, part = S.parts[n], pile = new Pile(), rand = rng(31 + n);
  hull(pile, 'freighter', part, (y) => (y < 3.6 ? KEEL : HULL));
  bulkhead(pile, 'freighter', n ? part.from + 0.055 : part.to - 0.055, RUST, 0.25, 0.9, n ? 1 : -1);
  // Between decks: a ragged floor that sticks out where she broke.
  pile.net(12, 10, (t, q) => { const u = n ? part.from + 0.006 + 0.05 * t : part.to - 0.006 - 0.05 * t, [x, , z] = skinAt(S, u, 0.5); return [(q * 2 - 1) * x * 0.98, 5.4 - (1 - t) ** 2 * 0.7, z + (1 - t) * 0.8 * noise3(q * 6, 2, n, 4), 0.35, RUST]; });
  // Portholes along the side, and hatches on deck standing open.
  for (const side of [1, -1]) for (let z = n ? 4 : -40; z < (n ? 46 : -4); z += 2.7) { const [a, b] = S.ends(8.2), u = (z - a) / (b - a), x = S.wide(u, 8.2); if (x < 1.5) continue; const ring = new THREE.TorusGeometry(0.27, 0.07, 6, 14); ring.rotateY(Math.PI / 2); ring.translate(side * (x + 0.02), 8.2, z); pile.add(ring, BRASS); const hole = new THREE.CylinderGeometry(0.26, 0.26, 0.06, 14); hole.rotateZ(Math.PI / 2); hole.translate(side * (x + 0.02), 8.2, z); pile.add(hole, DARK); }
  for (const [z, l] of n ? [[11, 9], [30, 7]] : [[-5.6, 5.4]]) {
    const y = 9.6; for (const x of [-3.1, 3.1]) pile.box(x, y + 0.4, z, 0.16, 1.1, l, RUST); for (const q of [-l / 2, l / 2]) pile.box(0, y + 0.4, z + q, 6.3, 1.1, 0.16, RUST);
    pile.box(0, y + 0.32, z, 6.05, 0.06, l - 0.2, DARK); for (let i = 0; i < 4; i++) if (rand() < 0.75) pile.box((rand() - 0.5) * 1.2, y + 0.98 + i * 0.03, z + (i / 3 - 0.5) * (l - 1.6), 6 - rand(), 0.1, l / 6, IRON, [0, (rand() - 0.5) * 0.35, (rand() - 0.5) * 0.12]);
  }
  for (const [hx, y0, y1, a, b] of part.houses) {
    const cz = (a + b) / 2, l = b - a; pile.box(0, (y0 + y1) / 2, cz, hx * 2, y1 - y0, l, HOUSE); pile.box(0, y1 + 0.02, cz, hx * 2 + 0.7, 0.14, l + 0.7, RUST);
    const y = y1 - 1.25; for (const side of [1, -1]) for (let z = a + 1.3; z < b - 0.9; z += 1.9) { pile.box(side * hx, y, z, 0.09, 0.84, 1, IRON); pile.box(side * (hx + 0.015), y, z, 0.1, 0.66, 0.82, DARK); }
    for (let x = -hx + 1.2; x < hx - 0.6; x += 1.75) { pile.box(x, y, b, 1.2, 0.86, 0.09, IRON); pile.box(x, y, b + 0.015, 1.02, 0.68, 0.1, DARK); } pile.box(hx * 0.5, y0 + 1.15, a, 0.9, 1.9, 0.12, DARK);
    for (const side of [1, -1]) railing(pile, Array.from({ length: Math.round(l / 1.8) + 1 }, (_, i, L = Math.round(l / 1.8)) => [side * (hx + 0.2), y1 + 0.08, a + (l * i) / L]), rand);
  }
  if (!n) {
    const [a, b] = part.spars[0]; pile.spar(a, b, 1.75, 1.6, HULL, 28, true); const lip = new THREE.TorusGeometry(1.62, 0.13, 8, 28); lip.rotateX(Math.PI / 2 - 0.2); lip.translate(...b); pile.add(lip, IRON); const shade = new THREE.CircleGeometry(1.58, 24); shade.rotateX(-Math.PI / 2 - 0.2); shade.translate(b[0], b[1] - 0.5, b[2] + 0.08); pile.add(shade, DARK);
    for (const z of [-26, -23.5]) for (const side of [1, -1]) { pile.spar([side * 4.4, 12.7, z], [side * 4.4, 15, z], 0.32, 0.32, HOUSE, 12); const cowl = new THREE.SphereGeometry(0.62, 14, 8, 0, 6.3, 0, 1.75); cowl.rotateX(1.3); cowl.translate(side * 4.4, 15.2, z + 0.1); pile.add(cowl, HOUSE); }
    for (const side of [1, -1]) for (const z of [-31, -27.5]) pile.tube([[side * 6.2, 12.7, z], [side * 6.4, 14.4, z], [side * 7, 15.3, z], [side * 8, 15.4, z]], 0.1, IRON, 6);
    // Propeller and rudder.
    const zp = -48.7; pile.spar([0, 3, -46], [0, 3, zp - 0.5], 0.3, 0.34, BRASS); for (let i = 0; i < 4; i++) { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(0.62, 1.15, 0.09); g.rotateY(0.6); g.translate(0, 1.35, 0); g.rotateZ((i * Math.PI) / 2 + 0.4); g.translate(0, 3, zp); pile.add(g, BRASS); }
    pile.box(0.25, 3.7, -50.5, 0.32, 5.6, 2.2, HULL, [0, 0.25, 0]);
    pile.spar(...part.spars[1].slice(0, 2), 0.38, 0.2, RUST); pile.spar(...part.spars[2].slice(0, 2), 0.42, 0.38, RUST);
    for (const s of [1, -1]) pile.tube([[0.35, 22, -42.3], [s * 2.6, 16, -44], [s * 4.9, 11.6, -46]], 0.045, IRON, 4);
  } else {
    pile.spar([0, 9.5, 22], [0, 30, 21], 0.46, 0.22, RUST).spar([-3, 25, 21.3], [3, 25.3, 21.3], 0.14, 0.14, RUST).spar(...part.spars[1].slice(0, 2), 0.26, 0.16, RUST).spar(...part.spars[2].slice(0, 2), 0.26, 0.16, RUST);
    pile.box(0, 10.4, 22, 3.4, 1.6, 2.6, RUST); for (const x of [-2.4, 2.4]) { pile.spar([x - 0.7, 10.6, 24.4], [x + 0.7, 10.6, 24.4], 0.5, 0.5, IRON); }
    for (const [p, q] of [[[2.8, 25.2, 21.3], [4.5, 13.6, 35.8]], [[-2.8, 25, 21.3], [-8.5, 12.4, 9.2]], [[0, 29, 21], [0.4, 15, 46]], [[0, 27, 21], [6.4, 10.8, 15]], [[0, 27, 21], [-6.4, 10.8, 16]]]) pile.tube([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 1.2, (p[2] + q[2]) / 2], q], 0.045, IRON, 4, 14);
    pile.spar([-1.1, 14.3, 41], [1.1, 14.3, 41], 0.55, 0.55, IRON); pile.box(0, 13.7, 41, 2.8, 0.7, 1.4, IRON);
    for (const side of [1, -1]) { const [x, , z] = skinAt(S, 0.945, 0.62); pile.add(anchor(side * (x + 0.45), 10.6, z, side)); railing(pile, Array.from({ length: 9 }, (_, i) => { const [x, y, z] = skinAt(S, 0.875 + 0.115 * (i / 8), 1); return [side * x, y, z]; }), rand); }
  }
  return pile.done();
}

function sailer() {
  const S = SHIPS.sailer, part = S.parts[0], pile = new Pile(), rand = rng(77), at = (z, y) => { const [a, b] = S.ends(y); return S.wide((z - a) / (b - a), y); };
  hull(pile, 'sailer', part, (y, wale) => (wale > 0.05 ? TAR : y < 3.4 ? TAR : OAK));
  bulkhead(pile, 'sailer', 0.002, OAK, 0.12);
  // The stern gallery: two rows of windows between carved pilasters.
  for (const [y, n] of [[7.4, 5], [10.6, 4]]) { const [z] = S.ends(y), w = S.wide(0.002, y) * 0.86; for (let i = 0; i < n; i++) { const x = ((i + 0.5) / n * 2 - 1) * w; pile.box(x, y, z - 0.06, (w * 2 / n) * 0.72, 1.5, 0.16, SPAR); pile.box(x, y, z - 0.1, (w * 2 / n) * 0.54, 1.24, 0.16, DARK); pile.box(x, y, z - 0.17, 0.07, 1.24, 0.08, SPAR); pile.box(x, y, z - 0.17, (w * 2 / n) * 0.54, 0.07, 0.08, SPAR); } pile.box(0, y - 1.05, z - 0.18, w * 2.2, 0.24, 0.5, TAR); pile.box(0, y + 1.02, z - 0.14, w * 2.15, 0.2, 0.4, TAR); }
  for (const x of [-2.2, 0, 2.2]) { pile.spar([x, 14.4, -23.3], [x, 15.3, -23.8], 0.07, 0.06, IRON, 6); const g = new THREE.CylinderGeometry(0.22, 0.14, 0.55, 6); g.translate(x, 15.6, -23.85); pile.add(g, BRASS); }
  pile.box(0, 3.6, -23.1, 0.36, 7, 1.7, TAR, [0.08, 0.2, 0]);
  // Gun ports down both sides, some lids still hanging, and a few muzzles left in them.
  for (const side of [1, -1]) for (let i = 0; i < 9; i++) {
    const z = -14 + i * 3.1, y = 5.4, x = at(z, y); if (x < 2.5) continue; pile.box(side * x, y, z, 0.5, 1.02, 1.02, TAR); pile.box(side * (x + 0.02), y, z, 0.52, 0.8, 0.8, DARK);
    if (rand() < 0.6) pile.box(side * (x + 0.6), y + 0.72, z, 0.95, 0.1, 0.95, OAK, [0, 0, side * (0.3 + rand() * 0.5)]); if (rand() < 0.45) pile.add(cannon().rotateY(side * Math.PI / 2).translate(side * (x + 0.15), y - 0.05, z));
  }
  const [main, fore, mizzen, sprit, fallen] = part.spars; for (const [q, thin] of [[main, 0.92], [fore, 0.92], [mizzen, 0.6], [sprit, 0.5]]) pile.spar(q[0], q[1], q[2], q[2] * thin, SPAR, 16);
  for (const q of [main, fore]) { const [x, y, z] = q[1]; for (let i = 0; i < 9; i++) { const a = i * 0.7, r = q[2] * 0.62; pile.spar([x + Math.cos(a) * r, y - 0.3, z + Math.sin(a) * r], [x + Math.cos(a) * r * 1.1, y + 0.4 + rand() * 1.3, z + Math.sin(a) * r * 1.1], 0.13, 0.01, SPAR, 5); } }      // splintered ends
  // The mainmast lies over the side with its yard and top.
  { const [a, b, r] = fallen, m = (t) => a.map((v, i) => v + (b[i] - v) * t); pile.spar(a, b, r, r * 0.6, SPAR, 16); const y = m(0.62); pile.spar([y[0] - 2.6, y[1] + 1.2, y[2] - 5.4], [y[0] + 2.2, y[1] - 0.8, y[2] + 5], 0.2, 0.13, SPAR, 10); const top = new THREE.CylinderGeometry(1.35, 1.1, 0.3, 18); top.rotateZ(-1); top.rotateY(-0.45); top.translate(...m(0.45)); pile.add(top, OAK); }
  // What is left of the standing rigging.
  for (const [p, q] of [[mizzen[1], [2.7, 12.6, -17.5]], [mizzen[1], [-2.7, 12.6, -17.5]], [mizzen[1], [3.2, 11.6, -13]], [main[1], [5, 8, -3]], [main[1], [4.9, 8, -1.4]], [fore[1], [0, 14.6, 33]], [fore[1], [-4.3, 10, 13]]]) pile.tube([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 0.9, (p[2] + q[2]) / 2], q], 0.05, TAR, 4, 12);
  pile.box(0, 7.4, 6, 2.9, 0.5, 3.4, TAR); pile.box(0, 7.67, 6, 2.4, 0.06, 2.9, DARK); for (let i = -2; i <= 2; i++) pile.box(i * 0.5, 7.72, 6, 0.1, 0.1, 2.9, OAK);
  for (const s of [-0.8, 0.8]) pile.box(s, 7.8, -3.2, 0.4, 1.4, 0.4, OAK); pile.spar([-1.5, 8.2, -3.2], [1.5, 8.2, -3.2], 0.42, 0.42, SPAR);
  pile.tube([[0, 7.2, 22.6], [0, 8.6, 25.4], [0, 10.6, 27.6], [0, 12, 28.6]], 0.32, TAR, 8); for (const s of [1, -1]) { pile.tube([[s * 2.3, 9.4, 20.6], [s * 1.2, 9.8, 24.4], [0, 11.2, 27.8]], 0.12, TAR, 6); pile.add(anchor(s * 4.1, 9.2, 18.2, s)); }
  return pile.done();
}
/** A small steel fishing boat: wheelhouse and funnel aft, a net gallows on each side, the winch before the mast. */
function trawler() {
  const S = SHIPS.trawler, part = S.parts[0], pile = new Pile(), rand = rng(53), [funnel, mast, boom] = part.spars;
  hull(pile, 'trawler', part, (y) => (y < 1.9 ? KEEL : HULL));
  for (const [hx, y0, y1, a, b] of part.houses) {
    const cz = (a + b) / 2, l = b - a, bridge = y0 > 5, y = y1 - (bridge ? 0.85 : 1); pile.box(0, (y0 + y1) / 2, cz, hx * 2, y1 - y0, l, HOUSE); pile.box(0, y1 + 0.02, cz, hx * 2 + 0.4, 0.1, l + 0.5, RUST);
    for (const side of [1, -1]) for (let z = a + 0.75; z < b - 0.4; z += bridge ? 0.9 : 1.7) { pile.box(side * hx, y, z, 0.07, 0.74, 0.72, IRON); pile.box(side * (hx + 0.012), y, z, 0.08, 0.6, 0.58, DARK); }
    if (bridge) for (let x = -hx + 0.55; x < hx; x += 0.77) { pile.box(x, y, b, 0.66, 0.78, 0.07, IRON); pile.box(x, y, b + 0.012, 0.54, 0.64, 0.08, DARK); }
    pile.box(hx * 0.45, y0 + 0.95, a, 0.7, 1.6, 0.1, DARK);
    for (const side of [1, -1]) railing(pile, Array.from({ length: Math.round(l / 1.2) + 1 }, (_, i) => [side * (hx + 0.1), y1 + 0.06, a + (l * i) / Math.round(l / 1.2)]), rand);
  }
  pile.spar(funnel[0], funnel[1], 0.62, 0.55, HULL, 22, true); const [fx, fy, fz] = funnel[1], lip = new THREE.TorusGeometry(0.57, 0.06, 6, 22); lip.rotateX(Math.PI / 2 - 0.1); lip.translate(fx, fy, fz); pile.add(lip, IRON); const shade = new THREE.CircleGeometry(0.54, 18); shade.rotateX(-Math.PI / 2 - 0.1); shade.translate(fx, fy - 0.25, fz); pile.add(shade, DARK);
  pile.spar(mast[0], mast[1], 0.2, 0.1, RUST, 12).spar([-1, 11, 2.7], [1.2, 11.1, 2.7], 0.06, 0.06, RUST, 6).spar(boom[0], boom[1], 0.13, 0.08, RUST, 10);
  for (const q of [[2.9, 4.6, 0.6], [-2.9, 4.6, 0.6], [0.1, 7.2, 13.9], [0, 8.2, -3]]) pile.tube([mast[1], mast[1].map((v, i) => (v + q[i]) / 2 - (i === 1 ? 0.35 : 0)), q], 0.028, IRON, 4, 10);
  for (const side of [1, -1]) for (const z of [6.4, -1.2]) { const x = side * 2.95; pile.tube([[x, 3.7, z - 0.85], [x + side * 0.12, 5.9, z - 0.45], [x + side * 0.2, 6.3, z], [x + side * 0.12, 5.9, z + 0.45], [x, 3.7, z + 0.85]], 0.11, IRON, 7); pile.spar([x, 5.9, z], [x + side * 0.6, 5.7, z], 0.16, 0.16, IRON, 10); }
  pile.spar([-1.2, 4.35, 1.3], [1.2, 4.35, 1.3], 0.42, 0.42, IRON, 16); for (const x of [-1.25, 0, 1.25]) pile.spar([x - 0.05, 4.35, 1.3], [x + 0.05, 4.35, 1.3], 0.62, 0.62, RUST, 18);
  pile.box(0, 3.95, 5.4, 1.9, 0.6, 2, RUST); pile.box(0, 4.27, 5.4, 1.65, 0.05, 1.75, DARK);
  pile.spar([0, 1.5, -12.2], [0, 1.5, -13.3], 0.12, 0.14, BRASS); for (let i = 0; i < 3; i++) { const g = new THREE.SphereGeometry(1, 12, 8); g.scale(0.3, 0.5, 0.05); g.rotateY(0.6); g.translate(0, 0.55, 0); g.rotateZ((i * Math.PI * 2) / 3 + 0.3); g.translate(0, 1.5, -13.2); pile.add(g, BRASS); } pile.box(0.06, 1.9, -13.95, 0.12, 2.6, 0.9, HULL, [0, 0.3, 0]);
  { const [x, , z] = skinAt(S, 0.93, 0.7), a = anchor(0, 0, 0, 1); a.scale(0.5, 0.5, 0.5); a.translate(x + 0.2, 5.4, z); pile.add(a, IRON); }
  return pile.done();
}
const cannon = () => { const g = new THREE.LatheGeometry([[0, -1.25], [0.12, -1.2], [0.1, -1.1], [0.25, -1.02], [0.25, -0.6], [0.22, -0.55], [0.21, 0], [0.18, 0.05], [0.15, 0.98], [0.2, 1.06], [0.18, 1.2], [0.09, 1.2], [0.08, 0.9], [0, 0.9]].map(([r, y]) => new THREE.Vector2(r, y)), 16); g.rotateX(Math.PI / 2); return new Pile().add(g, IRON).done(); };

/** Loose things on the sea floor, each about a metre or two across. */
function litter() {
  const plate = new THREE.PlaneGeometry(3.4, 2.2, 10, 7), p = plate.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.22 * Math.sin(p.getX(i) * 1.1) + 0.25 * noise3(p.getX(i), p.getY(i), 3, 8)); plate.rotateX(-Math.PI / 2); plate.computeVertexNormals();
  const boiler = new Pile(), shell = new THREE.CylinderGeometry(1.75, 1.75, 5.4, 34, 6); shell.rotateX(Math.PI / 2); boiler.add(shell, RUST); for (const z of [-2.5, -0.9, 0.9, 2.5]) { const t = new THREE.TorusGeometry(1.76, 0.07, 6, 36); t.translate(0, 0, z); boiler.add(t, IRON); } for (const [x, y] of [[-0.75, -0.6], [0.75, -0.6]]) { const t = new THREE.TorusGeometry(0.46, 0.08, 8, 20); t.translate(x, y, 2.72); boiler.add(t, IRON); const d = new THREE.CircleGeometry(0.44, 18); d.translate(x, y, 2.73); boiler.add(d, DARK); }
  const barrel = new THREE.LatheGeometry([[0, -0.55], [0.32, -0.55], [0.4, -0.25], [0.42, 0], [0.4, 0.25], [0.32, 0.55], [0, 0.55]].map(([r, y]) => new THREE.Vector2(r, y)), 16); barrel.rotateZ(1.5);
  return {
    plate: new Pile().add(plate, RUST).done(), girder: new Pile().box(0, 0.1, 0, 0.34, 0.06, 5, IRON).box(0, 0.28, 0, 0.06, 0.34, 5, IRON).box(0, 0.46, 0, 0.34, 0.06, 5, IRON).done(), boiler: boiler.done(),
    drum: new Pile().spar([-0.6, 0.25, 0], [0.6, 0.3, 0], 0.42, 0.42, RUST).done(), plank: new Pile().box(0, 0.05, 0, 0.34, 0.1, 4.2, OAK).box(0.5, 0, 0.4, 0.3, 0.09, 3, OAK, [0.03, 0.3, 0]).done(), barrel: new Pile().add(barrel, OAK).done(), cannon: cannon(),
  };
}

const HEAD = `uniform sampler2D rockA, rockB, crustA, crustB; uniform vec3 uCoat; uniform float uSound; varying vec4 vPaint; vec3 mW; float mGrow;
  float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1)), f.x), f.y), f.z); }
  vec4 tri3(sampler2D t, vec3 p) { return texture2D(t, p.zy) * mW.x + texture2D(t, p.xz) * mW.y + texture2D(t, p.xy) * mW.z; }
  vec3 bump3(sampler2D t, vec3 p) { vec2 a = texture2D(t, p.zy).xy, b = texture2D(t, p.xz).xy, c = texture2D(t, p.xy).xy; return vec3(0., a.y, a.x) * mW.x + vec3(b.x, 0., b.y) * mW.y + vec3(c.x, c.y, 0.) * mW.z; }`;
// Steel goes in ragged bites with thin bright edges; wood goes plank by plank.
const STEEL = `float eaten = vPaint.w - uSound - .5 - .5 * vn(vOPos * vec3(.9, .8, .9)) - .22 * (vn(vOPos * 4.) - .5); if (eaten > 0.) discard;
  float rust = tri3(rockA, vWPos / 5.).a, big = vn(vOPos * .35), run = texture2D(rockA, vec2((vOPos.x + vOPos.z) / 3.1, vOPos.y / 40.)).a;
  base = mix(vPaint.rgb * uCoat, mix(vec3(.1, .045, .025), vec3(.42, .18, .07), rust), smoothstep(.25, .7, big * .6 + run * .6)) * (.95 + 1.3 * rust); base *= 1. - .45 * smoothstep(.45, .8, run);
  float seam = max(smoothstep(.475, .495, abs(fract(vOPos.z / 5.6) - .5)), smoothstep(.46, .49, abs(fract(vOPos.y / 1.75) - .5))); base *= 1. - .4 * seam * step(.001, vPaint.w + .001) * (1. - abs(wN0.y)); base = mix(base, vec3(.5, .26, .12), smoothstep(-.09, -.01, eaten) * .6);`;
const WOOD = `float strake = abs(wN0.y) > .75 ? vOPos.x / .46 : vOPos.y / .4, row = floor(strake), butt = vOPos.z / 4.6 + h31(vec3(row, 3., 7.)) * 5.;
  float eaten = vPaint.w - uSound - .42 - .62 * h31(vec3(row, floor(butt), 5.)) - .12 * (vn(vOPos * 5.) - .5); if (eaten > 0.) discard;
  float grain = texture2D(rockA, vec2(vOPos.z / 14., strake * .19 + row * .37)).a, big = vn(vOPos * .4); base = vPaint.rgb * uCoat * (.8 + 1.3 * grain) * (.7 + .5 * h31(vec3(row, floor(butt), 9.))) * (.75 + .5 * big);
  float seam = max(smoothstep(.4, .48, abs(fract(strake) - .5)), smoothstep(.488, .496, abs(fract(butt) - .5))); base *= 1. - .62 * seam * (vPaint.w > 0. ? 1. : .35);`;
// What is left of her paint, and how much sounder her plating is than the worst.
const STEELS = [[[1, 1, 1], 0], [[0.62, 0.8, 0.95], 0.12], [[1.35, 0.72, 0.55], 0.2], [[0.55, 0.95, 0.72], 0.05]], WOODS = [[[1, 1, 1], 0], [[1.25, 1.12, 0.95], 0.1], [[0.72, 0.74, 0.76], 0.05]];
const material = (tex, skin, growth, [coat, sound]) => underwater(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide }), {
  uniforms: { uCoat: { value: new THREE.Vector3(...coat) }, uSound: { value: sound }, rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b }, crustA: { value: tex.crust.a }, crustB: { value: tex.crust.b } }, vHead: 'attribute vec4 paint; varying vec4 vPaint;', vertex: 'vPaint = paint;', head: HEAD,
  albedo: `mW = pow(abs(wN0), vec3(4.)); mW /= mW.x + mW.y + mW.z; vec3 base; ${skin}
    float cr = tri3(crustA, vWPos / 4.3).a, blot = vn(vWPos * .23), lit = step(.02, vPaint.r + vPaint.g);
    mGrow = lit * smoothstep(.45, .8, blot * .62 + cr * .4 + ${growth} * max(wN0.y, 0.) - .05) * smoothstep(-.7, 0., wN0.y) * (gl_FrontFacing ? 1. : .3);
    vec3 weed = mix(mix(vec3(.07, .1, .04), vec3(.26, .22, .1), cr), mix(vec3(.3, .16, .12), vec3(.42, .36, .24), cr), smoothstep(.55, .75, vn(vWPos * .6 + 9.)));
    diffuseColor.rgb = mix(base, weed, mGrow * .85); occlusion = (gl_FrontFacing ? 1. : .45) * clamp(.6 + .4 * wN0.y + .3 * cr, .4, 1.); roughnessFactor = mix(.8, .97, mGrow);`,
  bump: 'wN = normalize(wN + mix(.55 * bump3(rockB, vWPos / 5.), 1.2 * bump3(crustB, vWPos / 4.3), mGrow));',
  // Pale sand throws light back up under her.
  emit: 'totalEmissiveRadiance += pingGlow(vWPos) + diffuseColor.rgb * exp(KD * 1.6 * min(vWPos.y, 0.)) * vec3(.5, .85, .85) * (.6 + .8 * max(0., -wN0.y)) * (gl_FrontFacing ? 1. : .25);',
  sunAt: 'vWPos + wN0 * 8.5',      // the shade map is coarse, so look from clear of our own side
});

export class Ships {
  constructor(tex) { this.tex = tex; this.sets = []; }

  build(world) {
    this.clear(); if (!world.ships?.length) return null;
    this.shapes ??= { freighter: [freighter(0), freighter(1)], sailer: [sailer()], trawler: [trawler()], litter: litter() }; this.steel ??= STEELS.map((c) => material(this.tex, STEEL, '.34', c)); this.wood ??= WOODS.map((c) => material(this.tex, WOOD, '.42', c));
    this.group = new THREE.Group(); const o = new THREE.Object3D();
    for (const [i, s] of world.ships.entries()) {
      const skins = s.kind === 'sailer' ? this.wood : this.steel, skin = skins[(i < 2 ? 0 : i + Math.floor(s.look * 2)) % skins.length], loose = new Map();
      for (const p of s.parts) {
        const mesh = new THREE.Mesh(this.shapes[s.kind][p.part], skin); mesh.matrixAutoUpdate = false; mesh.matrix.makeBasis(...p.axes.map(V3)).setPosition(...p.origin); mesh.updateMatrixWorld(true);
        mesh.geometry.computeBoundingSphere(); this.group.add(mesh); this.sets.push({ mesh, ball: mesh.geometry.boundingSphere.clone().applyMatrix4(mesh.matrix) });
      }
      for (const d of s.debris) { if (!loose.has(d.kind)) loose.set(d.kind, []); o.position.set(d.x, d.y, d.z); o.rotation.set(d.tilt * 0.5, d.yaw, d.tilt * 0.5, 'YXZ'); o.scale.setScalar(d.size); o.updateMatrix(); loose.get(d.kind).push(o.matrix.clone()); }
      for (const [kind, all] of loose) { const mesh = new THREE.InstancedMesh(this.shapes.litter[kind], skin, all.length); all.forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.computeBoundingSphere(); this.group.add(mesh); this.sets.push({ mesh, ball: mesh.boundingSphere, near: 170 }); }
    }
    return this.group;
  }

  cull(cam) { for (const s of this.sets) s.mesh.visible = s.ball.center.distanceTo(cam) - s.ball.radius < (s.near ?? FAR); }
  clear() { for (const s of this.sets) s.mesh.dispose?.(); this.group?.removeFromParent(); this.group = null; this.sets = []; }
}
