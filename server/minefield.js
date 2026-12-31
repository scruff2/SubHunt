// The minefield mission: rings of moored mines round the start, closed from the surface to the sea floor, each with one
// gap. The gaps face different ways, so the way out has to be looked for. It is laid anew for every game.
import { LIMIT } from '../shared/world.js';

/** By skill: radius of each ring, half the width of a gap, stray mines between the rings, the longest way out in metres, and whether a destroyer listens. */
export const FIELDS = {
  easy: { rings: [190, 340], gap: 72, strays: 6, longest: 1100, destroyer: false },
  normal: { rings: [150, 265, 380], gap: 60, strays: 14, longest: 1300, destroyer: true },
  hard: { rings: [140, 240, 340, 440], gap: 52, strays: 24, longest: 1600, destroyer: true },
};
/** These are heavier than the mines a submarine lays: how near sets one off, how far it reaches, and what it does there. */
export const MOORED = { trigger: 27, blast: 38, damage: 60 };
// Every other column hangs half a step lower. With these spaces no point of a ring is out of reach of a mine, and one mine
// going off leaves its neighbours alone: a blast has to be within `trigger` of a moored mine to set it off.
const TAU = Math.PI * 2, ACROSS = 44, UP = 40, DEEPEST = -200, STEP = 14, ROOM = 44;      // the way out keeps this far from every mine, so there is space to turn
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function lay(world, at, plan, random) {
  const mines = [], put = (x, y, z) => { if (Math.max(Math.abs(x), Math.abs(z)) < LIMIT && world.sample(x, y, z) > 3) mines.push({ x, y, z, ...MOORED }); }; let gap = random() * TAU;
  for (const r of plan.rings) {
    const n = Math.round((TAU * r) / ACROSS), half = plan.gap / r;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, off = Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))); if (off < half) continue;
      const x = at.x + Math.sin(a) * r + (random() - 0.5) * 3, z = at.z + Math.cos(a) * r + (random() - 0.5) * 3, floor = Math.max(DEEPEST, world.topAt(x, z)); for (let y = -12 - (i % 2) * UP * 0.45; y > floor - 6; y -= UP) put(x, Math.max(y, floor + 5), z);
    }
    gap += (random() < 0.5 ? -1 : 1) * (1.7 + random() * 1.2);      // 100 to 165 degrees further round
  }
  for (let n = 0, k = 0; k < plan.strays && n < 400; n++) { const a = random() * TAU, r = 85 + random() * (plan.rings.at(-1) - 85), x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r, y = Math.max(world.topAt(x, z) + 8, at.y + (random() - 0.5) * 50); if (y > -12 || mines.some((q) => dist(q, { x, y, z }) < 62)) continue; put(x, y, z); k++; }
  return mines;
}

/** A way out that keeps clear of rock and mines, as a list of points, or null when there is none. */
export function wayOut(world, at, mines, far) {
  const cells = new Map(), key = (i, j, k) => (i + 60) * 14400 + (j + 60) * 120 + k + 60, near = new Map(), B = ROOM, bin = (x, y, z) => key(Math.floor(x / B), Math.floor(y / B), Math.floor(z / B));
  for (const m of mines) { const b = bin(m.x - at.x, m.y - at.y, m.z - at.z); if (near.has(b)) near.get(b).push(m); else near.set(b, [m]); }
  const open = (i, j, k) => {
    const id = key(i, j, k); let v = cells.get(id); if (v !== undefined) return v; const x = at.x + i * STEP, y = at.y + j * STEP, z = at.z + k * STEP; v = y < -12 && y > -230 && Math.max(Math.abs(x), Math.abs(z)) < LIMIT - 20 && world.sample(x, y, z) > 9;
    if (v) { const a = Math.floor((i * STEP) / B), b = Math.floor((j * STEP) / B), c = Math.floor((k * STEP) / B); for (let u = -1; v && u < 2; u++) for (let w = -1; v && w < 2; w++) for (let t = -1; v && t < 2; t++) for (const m of near.get(key(a + u, b + w, c + t)) ?? []) if (dist(m, { x, y, z }) < ROOM) { v = false; break; } }
    cells.set(id, v); return v;
  };
  const from = new Map([[key(0, 0, 0), null]]), line = [[0, 0, 0]];
  for (let n = 0; n < line.length; n++) {
    const c = line[n], [i, j, k] = c;
    if (Math.hypot(i, k) * STEP > far) { const path = []; for (let q = c; q; q = from.get(key(...q))) path.unshift({ x: at.x + q[0] * STEP, y: at.y + q[1] * STEP, z: at.z + q[2] * STEP }); return path; }
    for (const [u, w, t] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) { const q = [i + u, j + w, k + t], id = key(...q); if (from.has(id) || !open(...q)) continue; from.set(id, c); line.push(q); }
  }
  return null;
}

/** Picks the place and lays the field. `spot()` offers starting places; the best of a few is one where the rings need the fewest mines. */
export function minefield(world, spot, plan, random) {
  const cost = (at) => { let sum = 0; for (const r of plan.rings) for (let a = 0; a < TAU; a += 0.4) { const x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r; sum += Math.max(Math.abs(x), Math.abs(z)) > LIMIT ? 200 : Math.min(200, -world.topAt(x, z)) + 60 * (world.topAt(x, z) > -26); } return sum; };
  const places = Array.from({ length: 10 }, spot).sort((a, b) => cost(a) - cost(b)); let mines = [], best = null;
  for (let n = 0; n < 30 && !(best && n > 9); n++) { const at = places[n % 10]; mines = lay(world, at, plan, random); const way = wayOut(world, at, mines, plan.rings.at(-1) + 45); if (way && !(best?.way.length <= way.length)) best = { at, mines, way }; if (best && best.way.length * STEP < plan.longest) break; }
  if (best) return best;
  // Never seen, but nobody may be shut in: without the rings there is always a way.
  return { at: places[9], mines: mines.filter((_, i) => i % 3 === 0), way: null };
}
