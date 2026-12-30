// The sunken city: buildings made of simple solid shapes, for the server to collide with and the page to draw.
// Every solid has a centre (x, y, z), half sizes, a turn about the vertical (yaw) and a `look` for drawing.
//   box: hx, hy, hz     cyl: r, hy (upright)     log: r, hz (lying along its own z)
//   beam: hx, hy, hz with `axes`, its own three directions: a box lying at any angle
//   dome: r (upper half of a ball)     gable: hx, hy, hz (a pitched roof, ridge along z)
import { rng } from './noise.js';

const MARBLE = 0xd9d2bf, PALE = 0xe8e2d2, STONE = 0xb7ad97, DARK = 0x8f8775, BRONZE = 0x6f9a7c;

/** The trident's outer prong, from the shaft up to its blade, in metres above the pedestal. */
export const TRIDENT = { arm: [[0.3, 23.6], [4, 23], [7.6, 24.4], [9.9, 27.8], [10.5, 31.8], [10.2, 35.4]] };

/** Distance from a point to a solid; negative inside. */
export function solidDistance(s, x, y, z) {
  if (s.k === 'beam') {
    const u = x - s.x, v = y - s.y, w = z - s.z, [p, q, r] = s.axes;
    const a = Math.abs(u * p[0] + v * p[1] + w * p[2]) - s.hx, b = Math.abs(u * q[0] + v * q[1] + w * q[2]) - s.hy, c = Math.abs(u * r[0] + v * r[1] + w * r[2]) - s.hz;
    return a > 0 || b > 0 || c > 0 ? Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) : Math.max(a, b, c);
  }
  const dx = x - s.x, dy = y - s.y, dz = z - s.z, lx = Math.abs(dx * s.c - dz * s.s), lz = Math.abs(dx * s.s + dz * s.c);
  if (s.k === 'cyl' || s.k === 'log') {
    const a = s.k === 'cyl' ? Math.hypot(dx, dz) - s.r : Math.hypot(lx, dy) - s.r, b = s.k === 'cyl' ? Math.abs(dy) - s.hy : lz - s.hz;
    return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
  }
  if (s.k === 'dome') return Math.max(Math.hypot(dx, dy, dz) - s.r, -dy);
  if (s.k === 'gable') return Math.max((lx * 2 * s.hy + (dy + s.hy) * s.hx - 2 * s.hy * s.hx) / Math.hypot(2 * s.hy, s.hx), -(dy + s.hy), lz - s.hz);
  const a = lx - s.hx, b = Math.abs(dy) - s.hy, c = lz - s.hz;
  return a > 0 || b > 0 || c > 0 ? Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) : Math.max(a, b, c);
}
/** How far a solid reaches sideways and upwards from its centre. */
export const reach = (s) => (s.k === 'beam' ? s.far : s.k === 'cyl' || s.k === 'dome' ? s.r : s.k === 'log' ? Math.hypot(s.r, s.hz) : Math.hypot(s.hx, s.hz));
export const rise = (s) => (s.k === 'beam' ? s.tall : s.k === 'dome' || s.k === 'log' ? s.r : s.hy);

/** Builds the city on a world whose sea floor is finished. */
export function buildCity(world) {
  const out = [], rand = rng(world.map.seed + 77), ground = (x, z) => world.topAt(x, z);
  const add = (k, look, x, y, z, size, yaw = 0, color = MARBLE) => { const s = { k, look, x, y, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw), color, ...size }; out.push(s); return s; };
  /** Shapes placed in a building's own frame: turned by `yaw` about (cx, cz). */
  const frame = (cx, cz, yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
    return {
      at,
      box: (x, y0, y1, z, hx, hz, color, turn = 0) => { const [a, b] = at(x, z); return add('box', 'box', a, (y0 + y1) / 2, b, { hx, hy: (y1 - y0) / 2, hz }, yaw + turn, color); },
      column: (x, y0, y1, z, r, color, whole = true) => { const [a, b] = at(x, z); return add('cyl', whole ? 'column' : 'stump', a, (y0 + y1) / 2, b, { r, hy: (y1 - y0) / 2 }, rand() * 6.28, color); },
      round: (x, y0, y1, z, r, color) => { const [a, b] = at(x, z); return add('cyl', 'round', a, (y0 + y1) / 2, b, { r, hy: (y1 - y0) / 2 }, yaw, color); },
      gable: (x, y0, y1, z, hx, hz, color) => { const [a, b] = at(x, z); return add('gable', 'gable', a, (y0 + y1) / 2, b, { hx, hy: (y1 - y0) / 2, hz }, yaw, color); },
      dome: (x, y, z, r, color) => { const [a, b] = at(x, z); return add('dome', 'dome', a, y, b, { r }, yaw, color); },
      // A fallen shaft has rolled until it lies along the slope, both ends on the ground.
      fallen: (x, z, r, hz, turn, color) => {
        const [a, b] = at(x, z), mid = ground(a, b), gap = (q) => Math.max(...[-1, -0.6, 0.6, 1].map((t) => Math.abs(ground(a + Math.sin(q) * hz * t, b + Math.cos(q) * hz * t) - mid)));
        let best = yaw + turn; for (let i = 1; i < 18; i++) { const q = yaw + turn + (i * Math.PI) / 18; if (gap(best) > 1 && gap(q) < gap(best)) best = q; }
        return add('log', 'log', a, mid + r * 0.6, b, { r, hz }, best, color);
      },
    };
  };

  // --- the Temple of Poseidon, open from end to end so that a submarine can pass through -------------------
  {
    const f = frame(0, -55, 0), base = Math.max(...[[-34, -52], [34, -52], [-34, 52], [34, 52], [0, 0]].map(([x, z]) => ground(...f.at(x, z)))), floor = base + 6, top = floor + 29;
    world.temple = { x: 0, y: floor, z: -55 };
    f.box(0, base - 24, base + 2, 0, 38, 60, STONE); f.box(0, base + 2, base + 4, 0, 35, 57, MARBLE); f.box(0, base + 4, floor, 0, 32, 54, PALE);
    const rows = [-47, -28.2, -9.4, 9.4, 28.2, 47];
    for (const side of [-1, 1]) rows.forEach((z, i) => { const whole = !(side > 0 && (i === 2 || i === 3)); f.column(side * 25, floor, whole ? top : floor + 9 + i * 3, z, 2.7, PALE, whole); });
    for (const z of [-47, 47]) for (const x of [-9.5, 9.5]) f.column(x, floor, top, z, 2.7, PALE);
    f.box(-25, top, top + 4.5, 0, 3.2, 50, MARBLE); f.box(25, top, top + 4.5, -33, 3.2, 17, MARBLE); f.box(25, top, top + 4.5, 37, 3.2, 13, MARBLE);
    for (const z of [-47, 47]) f.box(0, top, top + 4.5, z, 21.8, 3.2, MARBLE);
    f.gable(0, top + 4.5, top + 14, -33, 31, 19, STONE); f.gable(0, top + 4.5, top + 14, 38, 31, 14, STONE);      // the middle of the roof has fallen in
    f.fallen(44, -4, 2.6, 11, 0.5, PALE); f.fallen(48, 24, 2.6, 8, 1.9, PALE); f.box(41, base - 3, base + 4, 8, 4, 3, MARBLE, 0.6);
  }

  // --- Poseidon's trident, on the open square before the temple ----------------------------------------------
  {
    const f = frame(0, 80, 0), g = ground(0, 80), y = g + 7.5;
    const hide = (...a) => { f.box(...a).look = 'hidden'; }, [ex, ey] = TRIDENT.arm.at(-1);      // solid parts under the sculpted skin
    f.round(0, g - 12, y - 6.2, 0, 15, MARBLE).look = 'hidden'; f.round(0, y - 6.2, y - 5, 0, 12.2, MARBLE).look = 'hidden'; f.round(0, y - 5, y, 0, 7, MARBLE).look = 'pedestal';
    f.round(0, y, y + 38, 0, 1.6, BRONZE).look = 'trident'; hide(0, y + 38, y + 46.5, 0, 1.4, 0.6, BRONZE);
    for (const side of [-1, 1]) {
      for (let i = 1; i < TRIDENT.arm.length; i++) { const [[a, b], [c, d]] = [TRIDENT.arm[i - 1], TRIDENT.arm[i]]; hide(side * (a + c) / 2, y + Math.min(b, d) - 0.8, y + Math.max(b, d) + 0.8, 0, Math.abs(c - a) / 2 + 0.7, 0.9, BRONZE); }
      hide(side * ex, y + ey, y + ey + 7.2, 0, 1.4, 0.6, BRONZE);
    }
  }

  // --- bridges over both ring canals, high enough to pass under -----------------------------------------------
  for (const r of [255, 410]) for (const a of [0.5, 1, 1.5]) {
    const yaw = a * Math.PI, f = frame(Math.sin(yaw) * r, Math.cos(yaw) * r, yaw), deck = Math.max(ground(...f.at(0, -60)), ground(...f.at(0, 60))) + 3;
    if (r === 410 && a === 1) { f.box(0, deck - 4, deck, -44, 8, 22, STONE); f.box(0, deck - 4, deck, 46, 8, 20, STONE); }      // this one is broken
    else f.box(0, deck - 4, deck, 0, 8, 66, STONE);
    for (const z of [-26, 26]) f.box(0, -150, deck - 4, z, 6.5, 3.6, DARK);
    for (const z of [-58, 58]) for (const x of [-7, 7]) f.box(x, deck, deck + 9, z, 1.9, 1.9, MARBLE);
  }

  // --- the inner ring: round temples, halls, obelisks and fallen houses -----------------------------------------
  for (let i = 0; i < 16; i++) {
    if (i % 4 === 0) continue;
    const a = (i / 16) * Math.PI * 2, x = Math.sin(a) * 332, z = Math.cos(a) * 332, f = frame(x, z, a), g = ground(x, z), kind = ['', 'round', 'hall', 'obelisks', '', 'house', 'round', 'hall', '', 'obelisks', 'house', 'round', '', 'hall', 'round', 'house'][i];
    if (kind === 'round') {
      f.round(0, g - 14, g + 3, 0, 19, STONE); const n = 8, gone = i % 3;
      for (let k = 0; k < n; k++) { const q = (k / n) * Math.PI * 2, whole = k !== gone; f.column(Math.sin(q) * 15, g + 3, g + (whole ? 21 : 9), Math.cos(q) * 15, 1.8, PALE, whole); }
      f.round(0, g + 21, g + 24, 0, 18, MARBLE); f.dome(0, g + 24, 0, 13.5, STONE);
    } else if (kind === 'hall') {
      f.box(0, g - 14, g + 3, 0, 21, 28, STONE);
      for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { const whole = !(sx > 0 && k === i % 4); f.column(sx * 15, g + 3, g + (whole ? 22 : 8 + k * 2), -21 + k * 14, 2, PALE, whole); }
      f.box(-15, g + 22, g + 25.5, 0, 2.6, 24, MARBLE); f.box(15, g + 22, g + 25.5, i % 4 < 2 ? 12 : -12, 2.6, 11, MARBLE);
      f.gable(0, g + 25.5, g + 33, i % 4 < 2 ? 12 : -12, 20, 12, STONE);
    } else if (kind === 'obelisks') {
      for (const sx of [-15, 15]) { const p = ground(...f.at(sx, 0)); f.box(sx, p - 8, p + 3, 0, 5, 5, STONE); const s = f.box(sx, p + 3, p + 40, 0, 2.6, 2.6, PALE); s.look = 'obelisk'; }
    } else {      // a house open to the sky, its walls broken
      for (const [sx, sz, hx, hz] of [[-19, 0, 2.6, 22], [19, -8, 2.6, 14], [-8, -22, 11, 2.6], [10, 22, 9, 2.6]]) { const p = ground(...f.at(sx, sz)); f.box(sx, p - 10, p + 9 + rand() * 9, sz, hx, hz, DARK); }
      f.fallen(3, 2, 1.9, 7, rand() * 3, STONE);
    }
  }

  // --- the city wall, with towers and wide breaches ------------------------------------------------------------------
  for (let i = 0; i < 30; i++) {
    const a = ((i + 0.5) / 30) * Math.PI * 2, x = Math.sin(a) * 484, z = Math.cos(a) * 484, f = frame(x, z, a), g = ground(x, z);
    if (Math.abs(x) < 90 && z > 0) continue;                         // the harbour mouth
    if (i % 5 === 0) { f.round(0, g - 16, g + 27, 0, 8.5, STONE); f.round(0, g + 27, g + 30, 0, 10, MARBLE); continue; }
    if (rand() < 0.3) { f.box(0, g - 14, g + 5 + rand() * 4, 0, 16 + rand() * 14, 3.4, DARK); continue; }
    f.box(0, g - 16, g + 17, 0, 34, 3.4, STONE); for (const q of [-28, -14, 0, 14, 28]) f.box(q, g + 17, g + 20, 0, 3, 3.4, STONE);
  }

  // --- the great gate across the harbour canal ---------------------------------------------------------------------
  {
    const f = frame(0, 575, 0), g = Math.min(ground(-46, 575), ground(46, 575)), top = -26;
    for (const x of [-46, 46]) { f.box(x, g - 20, g + 8, 0, 15, 15, STONE); f.box(x, g + 8, top, 0, 10, 10, MARBLE); }
    f.box(0, top, top + 8, 0, 60, 11, STONE); f.gable(0, top + 8, top + 17, 0, 26, 9, MARBLE);
  }

  // --- the lighthouse ----------------------------------------------------------------------------------------------------
  {
    const f = frame(430, -330, 0.4), g = ground(430, -330);
    f.box(0, g - 20, g + 6, 0, 17, 17, STONE); f.round(0, g + 6, g + 34, 0, 11, MARBLE); f.round(0, g + 34, g + 52, 0, 7.5, MARBLE); f.round(0, g + 52, g + 54, 0, 9, STONE);
    f.dome(0, g + 54, 0, 6, BRONZE);
  }

  // --- a stepped pyramid with a hall straight through it --------------------------------------------------------------------
  {
    const X = 430, Z = -620, f = frame(X, Z, 0.35), H = 12;
    let g = -999; for (let q = -84; q <= 84; q += 6) for (const x of [-10, 0, 10]) g = Math.max(g, ground(...f.at(x, q)));      // the hall must stay clear of the sea floor
    for (let t = 0; t < 2; t++) { const w = 72 - t * 14, half = (w - 13) / 2; for (const side of [-1, 1]) f.box(side * (13 + half), g - (t ? 0 : 50) + t * H, g + (t + 1) * H, 0, half, w, t ? MARBLE : STONE); }
    for (let t = 2; t < 5; t++) { const w = 72 - t * 14; f.box(0, g + t * H, g + (t + 1) * H, 0, w, w, t % 2 ? MARBLE : STONE); }
    world.pyramid = { x: X, y: g + 11, z: Z };
  }

  // --- an arena -----------------------------------------------------------------------------------------------------------------
  {
    const X = 560, Z = 470; for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, f = frame(X + Math.sin(a) * 62, Z + Math.cos(a) * 62, a), g = ground(...f.at(0, 0)), tall = i % 7 !== 2, next = a + Math.PI / 9;
      f.box(0, g - 14, g + (tall ? 26 : 10), 0, 3.4, 4.5, tall ? STONE : DARK);
      if (tall && (i + 1) % 7 !== 2) { const b = a + Math.PI / 18, m = frame(X + Math.sin(b) * 61, Z + Math.cos(b) * 61, b), low = Math.min(g, ground(X + Math.sin(next) * 62, Z + Math.cos(next) * 62)); m.box(0, low + 22, low + 27, 0, 12, 4.2, MARBLE); }
    }
  }

  // --- lone columns out on the plain, where the city once went on ----------------------------------------------------------------
  for (let n = 0, made = 0; n < 200 && made < 11; n++) {
    const a = rand() * 6.283, d = 640 + rand() * 330, x = Math.sin(a) * d, z = Math.cos(a) * d, g = ground(x, z);
    if (g < -145 || g > -60 || world.sandAt(x, z) > 0.1 || out.some((s) => Math.hypot(s.x - x, s.z - z) < 130)) continue;
    if ([[40, 0], [-40, 0], [0, 40], [0, -40]].some(([u, v]) => Math.abs(ground(x + u, z + v) - g) > 16)) continue;
    const f = frame(x, z, rand() * 3.14), spots = [0, 1, 2, 3, 4, 5].map((k) => [(k % 3 - 1) * 20, k < 3 ? -13 : 13]), feet = spots.map((q) => ground(...f.at(...q))), top = Math.max(...feet) + 22, stands = []; made++;
    for (let k = 0; k < 6; k++) { const [u, v] = spots[k], p = feet[k], roll = rand(); stands.push(roll >= 0.3 && roll < 0.65); if (roll < 0.3) f.fallen(u, v, 2.2, 7 + rand() * 4, rand() * 3, STONE); else f.column(u, p - 5, roll < 0.65 ? top : p + 6 + rand() * 9, v, 2.3, MARBLE, roll < 0.65); }
    for (const k of [0, 1, 3, 4]) if (stands[k] && stands[k + 1]) f.box(spots[k][0] + 10, top, top + 3, spots[k][1], 12.6, 2.6, STONE);      // a beam needs a column under each end
  }
  return out;
}
