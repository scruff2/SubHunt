// Old shipwrecks: the lines of each hull, how she lies on the sea floor, and the solid parts to collide with.
// A ship's own frame is x to port, y up from the keel and z towards the bow, in metres.
// The page draws the same lines (public/js/gfx/ships.js), so what you see is what you hit.
import { rng } from './noise.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), ramp = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// `u` runs from the stern (0) to the bow (1).
//   top(u)      height of the ship's side      ends(y)     where stern and bow are at a height
//   wide(u, y)  half the width at a height     bulwark     how far the deck lies below the top of the side
//   houses      [half width, bottom, top, from z, to z]     spars  [from, to, radius]: masts, funnel, booms
//   parts       she may have broken up: the stretch of `u` in each piece, how far it has drifted along and aside, its turn and heel
export const SHIPS = {
  freighter: {
    long: 104, bulwark: 1.1,
    top: (u) => 10.6 + 2 * clamp((u - 0.6) / 0.4) ** 2 + 1.1 * clamp((0.25 - u) / 0.25) ** 2 + 2.3 * ramp(0.862, 0.87, u) + 1.9 * ramp(0.112, 0.104, u),
    ends: (y) => [-46 - 5 * ramp(1, 8, y), 47 + 6 * clamp(y / 11) ** 1.3],
    wide(u, y) {
      const deep = 1 - clamp(y / 9.5), fore = clamp((1 - u) / 0.25), aft = clamp(u / 0.23);
      return 7.6 * (1 - (1 - fore) ** 2.3) ** (0.95 + 0.9 * deep) * (1 - (1 - aft) ** 2.3) ** (0.5 + 2.2 * deep) * (y < 2.4 ? 1 - 0.32 * (1 - y / 2.4) ** 2 : 1);
    },
    parts: [
      { from: 0, to: 0.47, along: -13, aside: 0, turn: 0.05, heel: 0.13, houses: [[6.3, 9, 12.7, -35, -15], [5.3, 12.7, 15.6, -33, -17], [6.6, 15.6, 18.4, -23, -17.4]], spars: [[[0, 15, -28], [0.5, 23, -29.6], 1.75], [[0, 10, -41], [0.4, 24, -42.5], 0.38], [[0, 9.5, -9.5], [0.8, 17, -8], 0.42]] },
      { from: 0.47, to: 1, along: 13, aside: 3, turn: -0.2, heel: -0.24, houses: [], spars: [[[0, 9.5, 22], [0, 30, 21], 0.45], [[0, 11, 22.4], [4.5, 13.6, 36], 0.24], [[-0.4, 11.5, 21.5], [-8.6, 12.4, 9], 0.24]] },
    ],
    bury: 2.1, room: 44,
  },
  sailer: {
    long: 47, bulwark: 1.2,
    top: (u) => 8 + 2.6 * clamp((0.5 - u) / 0.5) ** 2 + 1.3 * clamp((u - 0.55) / 0.45) ** 2 + 2.3 * ramp(0.325, 0.31, u) + 2 * ramp(0.165, 0.15, u) + 1.9 * ramp(0.79, 0.805, u),
    ends: (y) => [-21 - 2.4 * clamp(y / 14), 17.5 + 6 * clamp(y / 8) ** 0.6],
    wide(u, y) {
      const deep = 1 - clamp(y / 5.5), fore = clamp((1 - u) / 0.34), run = ramp(0, 0.42, u);
      const stern = (0.72 - 0.66 * deep ** 0.8) + (0.28 + 0.66 * deep ** 0.8) * run, home = y > 5 ? Math.max(0.62, 1 - 0.042 * (y - 5)) : 1;
      return 5.9 * (1 - (1 - fore) ** 2.4) ** (0.6 + 0.8 * deep) * stern * home * (0.4 + 0.6 * Math.sin(Math.min(1, (y + 0.3) / 4.4) * Math.PI / 2));
    },
    parts: [{ from: 0, to: 1, along: 0, aside: 0, turn: 0, heel: 0.27, houses: [], spars: [[[0, 6.5, 1.5], [0.5, 18, 0.4], 0.46], [[0, 7.5, 13], [-1.2, 14.5, 13.6], 0.4], [[0, 10, -13], [0.3, 19.5, -14.4], 0.3], [[0, 9.6, 21], [0, 15, 34], 0.32], [[2, 9.6, 4], [15.5, 0.6, 11], 0.42]] }],
    bury: 1.1, room: 32,
  },
  trawler: {
    long: 28, bulwark: 0.8,
    top: (u) => 4.4 + 2.1 * clamp((u - 0.5) / 0.5) ** 1.8 + 0.7 * clamp((0.3 - u) / 0.3) ** 2 + 1.1 * ramp(0.72, 0.74, u),
    ends: (y) => [-12 - 1.6 * ramp(0.5, 4, y), 12.3 + 2.6 * clamp(y / 5.5) ** 0.9],
    wide(u, y) {
      const deep = 1 - clamp(y / 4), fore = clamp((1 - u) / 0.36), aft = clamp(u / 0.22);
      return 3.5 * (1 - (1 - fore) ** 2.3) ** (0.8 + 0.8 * deep) * (1 - (1 - aft) ** 2.4) ** (0.4 + 1.6 * deep) * (y < 1.6 ? 1 - 0.42 * (1 - y / 1.6) ** 2 : 1);
    },
    parts: [{ from: 0, to: 1, along: 0, aside: 0, turn: 0, heel: 0.34, houses: [[2.1, 3.4, 5.9, -9.5, -2.5], [1.7, 5.9, 8.2, -5.6, -2.7]], spars: [[[0, 5.9, -7.6], [0.15, 8.7, -7.9], 0.62], [[0, 3.6, 3.2], [0.2, 13, 2.6], 0.2], [[0, 5, 3.1], [3.9, 4.6, -2.2], 0.13]] }],
    bury: 0.9, room: 28,
  },
};
/** The stretch of a ship that lies at a site: all of her, or `only` one of the pieces she broke into. */
const pieces = (site) => SHIPS[site.kind].parts.map((p, n) => ({ p, n })).filter(({ n }) => (site.only ?? n) === n);
/** How much room to keep clear round a wreck, and how long she looks on the chart. */
export const roomFor = (site) => SHIPS[site.kind].room * (site.only === undefined ? 1 : 0.68);
export const lengthOf = (site) => SHIPS[site.kind].long * (site.only === undefined ? 1 : 0.5);

/** Where the skin of a hull is: `v` runs from the keel (0) to the top of the side (1). */
export function skinAt(ship, u, v) { const y = ship.top(u) * v, [a, b] = ship.ends(y); return [ship.wide(u, y), y, a + (b - a) * u]; }
export const deckAt = (ship, u) => ship.top(u) - ship.bulwark;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/** Lays the map's ships on the finished sea floor. Returns the solid parts; `world.ships` is what the page draws. */
export function layShips(world) {
  const out = []; world.ships = [];
  const solid = (at, axes, hx, hy, hz) => {
    const [a, b, c] = axes, span = (i) => Math.abs(a[i]) * hx + Math.abs(b[i]) * hy + Math.abs(c[i]) * hz;
    out.push({ k: 'beam', look: 'hidden', ship: true, x: at[0], y: at[1], z: at[2], axes, hx, hy, hz, tall: span(1), far: Math.hypot(span(0), span(2)) });
  };
  for (const [index, site] of world.map.ships.entries()) {
    const ship = SHIPS[site.kind], yaw = site.turn * Math.PI, rand = rng(world.map.seed + 311 + index), wreck = { kind: site.kind, only: site.only, x: site.x, z: site.z, yaw, look: rand(), parts: [], debris: [] };
    // Some lie on their other side, and none leans quite like another.
    const flip = site.flip ? -1 : 1, lean = index < 2 ? 0 : (rand() - 0.5) * 0.16;
    for (const { n, p } of pieces(site)) {
      const alone = site.only !== undefined, turn = yaw + (alone ? 0 : p.turn * flip), s = Math.sin(turn), c = Math.cos(turn), z0 = skinAt(ship, p.from, 0.8)[2], z1 = skinAt(ship, p.to, 0.8)[2], pivot = (z0 + z1) / 2, half = (z1 - z0) / 2, run = alone ? 0 : pivot + p.along, aside = alone ? 0 : p.aside * flip;
      const x = site.x + Math.sin(yaw) * run + Math.cos(yaw) * aside, z = site.z + Math.cos(yaw) * run - Math.sin(yaw) * aside;
      // She settles to the slope of the ground under her.
      let mean = 0, su = 0, sv = 0, uu = 0, vv = 0, count = 0;
      for (let i = -4; i <= 4; i++) for (let j = -1; j <= 1; j++) { const a = (i / 4) * half * 0.9, b = j * 5, y = world.topAt(x + s * a + c * b, z + c * a - s * b); mean += y; su += a * y; sv += b * y; uu += a * a; vv += b * b; count++; }
      const pitch = Math.atan(su / uu), roll = Math.atan(sv / vv) + (p.heel + lean) * flip, F = [s * Math.cos(pitch), Math.sin(pitch), c * Math.cos(pitch)], X = [c, 0, -s], Y = cross(F, X);
      const ax = X.map((v, i) => (v * Math.cos(roll) + Y[i] * Math.sin(roll)) * flip), ay = Y.map((v, i) => v * Math.cos(roll) - X[i] * Math.sin(roll)), axes = [ax, ay, F];
      const keel = [x, mean / count - ship.bury, z].map((v, i) => v - F[i] * pivot), place = (q) => keel.map((v, i) => v + ax[i] * q[0] + ay[i] * q[1] + F[i] * q[2]);
      wreck.parts.push({ part: n, origin: keel, axes });
      // The hull, in slices with a narrower half below and a wider one above.
      const slices = Math.max(9, Math.round((half * 2) / 4.5));
      for (let i = 0; i < slices; i++) for (const [low, high] of [[0, 0.5], [0.5, 1]]) {
        const a = p.from + ((p.to - p.from) * i) / slices, b = p.from + ((p.to - p.from) * (i + 1)) / slices, u = (a + b) / 2, side = deckAt(ship, u) + 0.4, y = side * (low + (high - low) * 0.6), hx = ship.wide(u, y), [e0, e1] = ship.ends(y); if (hx < 0.35) continue;
        solid(place([0, (side * (low + high)) / 2, e0 + (e1 - e0) * u]), axes, hx, (side * (high - low)) / 2, ((e1 - e0) * (b - a)) / 2);
      }
      for (const [hx, y0, y1, from, to] of p.houses) solid(place([0, (y0 + y1) / 2, (from + to) / 2]), axes, hx, (y1 - y0) / 2, (to - from) / 2);
      for (const [a, b, r] of p.spars) { const A = place(a), B = place(b), d = B.map((v, i) => v - A[i]), w = unit(d), q = unit(cross(Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], w)); solid(A.map((v, i) => (v + B[i]) / 2), [q, cross(w, q), w], r, r, Math.hypot(...d) / 2); }
    }
    // What spilled out of her, lying around.
    const spill = (kind, along, aside, size, sink) => {
      const x = site.x + Math.sin(yaw) * along + Math.cos(yaw) * aside, z = site.z + Math.cos(yaw) * along - Math.sin(yaw) * aside, y = world.topAt(x, z) + sink, turn = rand() * 6.283;
      if (world.ground(x, y + 2, z) < 0.5) return;
      wreck.debris.push({ kind, x, y, z, yaw: turn, size, tilt: (rand() - 0.5) * 0.5 });
      if (kind === 'boiler') solid([x, y, z], [[Math.cos(turn), 0, -Math.sin(turn)], [0, 1, 0], [Math.sin(turn), 0, Math.cos(turn)]], 1.75, 1.75, 2.7);
    };
    if (site.kind === 'trawler') for (let i = 0; i < 14; i++) spill(['drum', 'plate', 'girder'][i % 3], (rand() - 0.5) * 30, (rand() < 0.5 ? -1 : 1) * (5 + rand() * 8), 0.5 + rand() * 0.5, 0.1);
    else if (site.kind === 'freighter') {
      if (site.only === undefined) { spill('boiler', 1.5, -7.5, 1, 1.4); spill('boiler', -4, 13, 1, 0.9); }
      for (let i = 0; i < 26; i++) spill(['plate', 'girder', 'plate', 'drum'][i % 4], (rand() - 0.5) * 34, (rand() - 0.5) * 44, 0.7 + rand() * 0.8, 0.12);
    } else for (let i = 0; i < 30; i++) spill(['plank', 'cannon', 'plank', 'barrel', 'plank'][i % 5], (rand() - 0.5) * 40, (rand() < 0.5 ? -1 : 1) * (8 + rand() * 11), 0.8 + rand() * 0.5, 0.2);
    world.ships.push(wreck);
  }
  return out;
}
