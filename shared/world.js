// The sea floor as a sampled distance field: positive in water, negative in rock.
// The server collides against it and the client meshes the same samples,
// so what you see is exactly what you hit.
import { MAPS } from './maps.js';
import { buildCity, solidDistance, reach, rise } from './ruins.js';
import { layShips, roomFor } from './ships.js';
import { layVillages, VILLAGE } from './village.js';
import { hash3, noise2, noise3, fbm2, rng } from './noise.js';

export const HALF = 1200;         // world spans -HALF..HALF on x and z
export const LIMIT = 1150;        // subs are held inside this
export const RING = 700;          // match starts happen this far from the middle: out of earshot of each other
export const CELL = 6;
export const NX = (HALF * 2) / CELL + 1;
export const NY = 52;
export const Y0 = -306;           // y of the lowest sample; the top sample is y = 0
export const THERMOCLINE = -105;  // sound bends here: contacts across it are fainter
export const CRUSH = -255;

/** The field is kept in whole centimetres, which halves its memory. */
export const FINE = 100; const pack = (f) => Math.round(clamp(f, -327, 327) * FINE);
const BIN = 24, BINS = (HALF * 2) / BIN, NEAR = 16;      // solids are looked up by the square they are near
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const smax = (a, b, k) => { const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1); return lerp(b, a, h) + k * h * (1 - h); };
const smin = (a, b, k) => -smax(-a, -b, k);

function distToPath2(x, z, pts) {
  let best = 1e9;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** The map's streams as straight pieces: start, direction, length, reach to each side, and the depths they run between. */
function streams(map) {
  const out = [], add = (pts, wide, speed, top, bottom) => pts.slice(1).forEach(([bx, bz], i) => {
    const [ax, az] = pts[i], long = Math.hypot(bx - ax, bz - az) || 1;
    out.push({ ax, az, dx: (bx - ax) / long, dz: (bz - az) / long, long, wide, speed, top, bottom, x0: Math.min(ax, bx) - wide, x1: Math.max(ax, bx) + wide, z0: Math.min(az, bz) - wide, z1: Math.max(az, bz) + wide });
  });
  for (const t of map.trenches) add(t.pts, t.width * 1.1, 1.7, t.rim ?? map.base, -400);
  for (const t of map.streams ?? []) add(t.pts, t.width, t.speed, 60, t.floor);
  return out;
}

export class World {
  /** `made` holds the samples of a world already worked out elsewhere. */
  constructor(mapIndex, made = null) {
    this.index = mapIndex;
    this.map = MAPS[mapIndex];
    if (made) { Object.assign(this, made); return; }
    this.field = new Int16Array(NX * NX * NY);
    this.top = new Float32Array(NX * NX);     // highest rock in each column
    this.reef = new Float32Array(NX * NX);    // coral cover, 0..1
    this.sand = new Float32Array(NX * NX);    // soft sandbar, 0..1
    this.chambers = [];
    this.tunnels = [];
    this.#fillTerrain();
    this.#growCoralHeads();
    this.#carveCaves();
    this.#dropCrumbs();
    this.#findTops();
    this.roof = this.top;                     // like `top`, with the roofs of buildings and the decks of wrecks
    const built = [...(this.map.city ? buildCity(this) : []), ...(this.map.ships ? layShips(this) : []), ...(this.map.villages ? layVillages(this) : [])]; if (built.length) this.#raise(built);
    this.crates = this.#placeCrates();
    this.spawns = this.#findSpawns();
  }

  /** Strength of the nearest sandbar here (0..1) and the height of its crest. */
  #bar(x, z) {
    const s = this.map.seed;
    const wx = x + 14 * noise2(x / 70, z / 70, s + 31), wz = z + 14 * noise2(x / 70, z / 70, s + 32);
    let k = 0, top = 0;
    for (const b of this.map.sandbars) {
      const q = smooth(b.width, 6, distToPath2(wx, wz, b.pts));
      if (q > k) { k = q; top = b.top - 2.5 + 2.5 * noise2(x / 38, z / 38, s + 33); }
    }
    return [k, top];
  }

  /** Terrain height before caves and coral heads. */
  baseHeight(x, z) {
    const m = this.map, s = m.seed, bend = m.city ? 26 * smooth(m.city - 60, m.city + 90, Math.hypot(x, z)) : 26;      // what people built is straight
    const wx = x + bend * noise2(x / 90, z / 90, s + 1), wz = z + bend * noise2(x / 90, z / 90, s + 2);
    let h = m.base + 30 * fbm2(x / 150, z / 150, s + 3, 4);
    for (const f of m.shelves) {
      const k = smooth(f.r, f.r - 85, Math.hypot(wx - f.x, wz - f.z));
      h = lerp(h, f.top + 9 * fbm2(x / 45, z / 45, s + 4, 3), k);
    }
    for (const t of m.trenches) {
      const d = distToPath2(wx, wz, t.pts);
      h = lerp(h, t.floor + 12 * fbm2(x / 40, z / 40, s + 5, 3), smooth(t.width, t.width * 0.38, d));
    }
    for (const c of m.mounts) {
      const t = 1 - Math.hypot(wx - c.x, wz - c.z) / c.r;
      if (t <= 0) continue;
      const ridge = (1 - Math.abs(noise2(x / 34, z / 34, s + 6))) * 18 - 9;
      const p = 0.55 * t + 0.45 * t * t * (3 - 2 * t);
      h = Math.max(h, h + (c.top - h) * Math.min(1, p * 1.25) + ridge * Math.min(1, t * 4));
    }
    const [bar, crest] = this.#bar(x, z);
    if (bar > 0) h = Math.max(h, lerp(h, crest, bar));
    const edge = (x * x * x * x + z * z * z * z) ** 0.25;
    h = lerp(h, -13 + 5 * noise2(x / 30, z / 30, s + 7), smooth(HALF - 125, HALF - 33, edge));
    return clamp(h, -292, -9);
  }

  #fillTerrain() {
    const { field, map: { seed } } = this;
    const heights = new Float32Array(NX * NX);
    for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) heights[k * NX + i] = this.baseHeight(i * CELL - HALF, k * CELL - HALF);
    for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
      const c = k * NX + i, h = heights[c];
      const gx = (heights[k * NX + Math.min(NX - 1, i + 1)] - heights[k * NX + Math.max(0, i - 1)]) / (2 * CELL);
      const gz = (heights[Math.min(NX - 1, k + 1) * NX + i] - heights[Math.max(0, k - 1) * NX + i]) / (2 * CELL);
      const slope = Math.hypot(gx, gz), norm = 1 / Math.sqrt(1 + slope * slope);
      const soft = this.sand[c] = smooth(0.12, 0.4, this.#bar(i * CELL - HALF, k * CELL - HALF)[0]);
      const crag = (1 + 6 * Math.min(1, slope)) * (1 - soft);
      const x = i * CELL - HALF, z = k * CELL - HALF;
      for (let j = 0; j < NY; j++) {
        const y = Y0 + j * CELL;
        let f = (y - h) * norm;
        if (Math.abs(f) < 20 && y < -14) f += crag * noise3(x / 27, y / 27, z / 27, seed + 9);
        field[j * NX * NX + c] = pack(f);
      }
      if (h > -86) this.reef[c] = smooth(-86, -64, h) * smooth(-0.25, 0.25, fbm2(x / 60, z / 60, seed + 11, 3) + 0.12) * smooth(1.1, 0.5, slope) * (1 - soft);
    }
  }

  /** Visits every sample inside a box and lets `fn` replace its value. */
  #edit(x0, y0, z0, x1, y1, z1, fn) {
    const i0 = clamp(Math.floor((x0 + HALF) / CELL), 0, NX - 1), i1 = clamp(Math.ceil((x1 + HALF) / CELL), 0, NX - 1);
    const j0 = clamp(Math.floor((y0 - Y0) / CELL), 0, NY - 1), j1 = clamp(Math.ceil((y1 - Y0) / CELL), 0, NY - 1);
    const k0 = clamp(Math.floor((z0 + HALF) / CELL), 0, NX - 1), k1 = clamp(Math.ceil((z1 + HALF) / CELL), 0, NX - 1);
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const c = (j * NX + k) * NX + i;
      this.field[c] = pack(fn(i * CELL - HALF, Y0 + j * CELL, k * CELL - HALF, this.field[c] / FINE));
    }
  }

  #growCoralHeads() {
    const rand = rng(this.map.seed + 21);
    this.coralHeads = [];
    for (let n = 0; n < 5600 && this.coralHeads.length < 360; n++) {
      const x = (rand() * 2 - 1) * (HALF - 140), z = (rand() * 2 - 1) * (HALF - 140), r = 8 + rand() * 7, tall = 10 + rand() * 14;
      const c = Math.round((z + HALF) / CELL) * NX + Math.round((x + HALF) / CELL);
      if (this.reef[c] < 0.55 || Math.hypot(x, z) < (this.map.city ?? 0) || this.map.shelves.some((s) => Math.hypot(s.x - x, s.z - z) < r + 26)) continue;      // supplies wait there
      if (this.map.ships?.some((s) => Math.hypot(s.x - x, s.z - z) < r + roomFor(s))) continue;
      if (this.coralHeads.some((o) => Math.hypot(o.x - x, o.z - z) < 30)) continue;
      const y = this.baseHeight(x, z), t = Math.min(tall, -12 - y);
      if (t < 7) continue;
      this.coralHeads.push({ x, y, z, r, tall: t });
      if (this.map.villages?.some((s) => Math.hypot(s.x - x, s.z - z) < r + VILLAGE)) { this.coralHeads.at(-1).gone = true; continue; }      // it keeps its place, so the rest of the reef is as it was
      this.#edit(x - r - 8, y - 12, z - r - 8, x + r + 8, y + t + 8, z + r + 8, (px, py, pz, f) => {
        const q = Math.hypot((px - x) / r, (py - y) / t, (pz - z) / r);
        return smin(f, (q - 1) * Math.min(r, t) + 1.6 * noise3(px / 9, py / 9, pz / 9, 5), 3);
      });
    }
    this.coralHeads = this.coralHeads.filter((h) => !h.gone);
  }

  #carve(pts, r) {
    this.tunnels.push({ pts, r });
    for (let n = 1; n < pts.length; n++) {
      const [ax, ay, az] = pts[n - 1], [bx, by, bz] = pts[n], pad = r + 10;
      const dx = bx - ax, dy = by - ay, dz = bz - az, len2 = dx * dx + dy * dy + dz * dz;
      this.#edit(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.min(az, bz) - pad,
        Math.max(ax, bx) + pad, Math.max(ay, by) + pad, Math.max(az, bz) + pad, (x, y, z, f) => {
          const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / len2, 0, 1);
          const d = Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t);
          return d > pad ? f : smax(f, r + 2.5 * noise3(x / 15, y / 15, z / 15, 77) - d, 3);
        });
    }
  }

  #carveCaves() {
    this.map.mounts.forEach((m, mi) => {
      if (!m.cave) return;
      const { y, r, chamber, angles } = m.cave;
      this.chambers.push({ x: m.x, y, z: m.z, r: chamber });
      this.#edit(m.x - chamber - 10, y - chamber, m.z - chamber - 10, m.x + chamber + 10, y + chamber, m.z + chamber + 10, (px, py, pz, f) => {
        const d = Math.hypot(px - m.x, (py - y) * 1.45, pz - m.z);
        return smax(f, chamber + 4 * noise3(px / 18, py / 18, pz / 18, 78) - d, 4);
      });
      angles.forEach((deg, ai) => {
        const bend = (hash3(mi, ai, 3, this.map.seed) - 0.5) * 0.9;
        const pts = [[m.x, y, m.z]];
        let a = (deg * Math.PI) / 180, x = m.x, z = m.z;
        for (let step = 1; step <= 14; step++) {
          a += bend / 6;
          x += Math.sin(a) * 26; z += Math.cos(a) * 26;
          const py = y + 7 * Math.sin(step * 0.9 + ai * 2);
          pts.push([x, py, z]);
          if (step > 2 && this.baseHeight(x, z) < py - r - 2) break;   // reached open water
          if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 150) break;
        }
        this.#carve(pts, r);
      });
    });
    for (const t of this.map.tunnels) this.#carve(t.pts, t.r);
  }

  /** Clears away scraps of rock joined to nothing, which would hang in the water. */
  #dropCrumbs() {
    const f = this.field, up = NX * NX, steps = [-up, -1, 1, -NX, NX, up];
    for (let c = up; c < f.length - up; c++) {
      if (f[c] > 0 || f[c - up] <= 0) continue;      // a scrap has open water under it
      const bit = [c]; for (let q = 0; q < bit.length && bit.length < 40; q++) for (const d of steps) { const e = bit[q] + d; if (e < up || e >= f.length) continue; if (f[e] <= 0 && !bit.includes(e)) bit.push(e); }
      if (bit.length < 40) for (const e of bit) f[e] = pack(3);
    }
  }

  #findTops() {
    for (let c = 0; c < NX * NX; c++) {
      let j = NY - 1;
      while (j > 0 && this.field[j * NX * NX + c] > 0) j--;
      const a = this.field[j * NX * NX + c], b = j < NY - 1 ? this.field[(j + 1) * NX * NX + c] : 1;
      this.top[c] = Y0 + (j + clamp(a / (a - b || 1), 0, 1)) * CELL;
    }
  }

  /** Takes in buildings and wrecks: notes which squares they are near, and how high their roofs are. */
  #raise(solids) {
    this.solids = solids; this.bins = new Array(BINS * BINS); this.roof = this.top.slice();
    for (const s of this.solids) {
      const far = reach(s) + NEAR, cell = (v) => clamp(Math.floor((v + HALF) / BIN), 0, BINS - 1);
      for (let k = cell(s.z - far); k <= cell(s.z + far); k++) for (let i = cell(s.x - far); i <= cell(s.x + far); i++) (this.bins[k * BINS + i] ??= []).push(s);
      if (Math.min(s.r ?? 99, s.hx ?? 99, s.hz ?? 99) < 4) continue;      // too thin to matter for shade
      const high = s.y + rise(s), n = Math.ceil(reach(s) / CELL) + 1, ci = Math.round((s.x + HALF) / CELL), ck = Math.round((s.z + HALF) / CELL);
      for (let k = ck - n; k <= ck + n; k++) for (let i = ci - n; i <= ci + n; i++) if (i >= 0 && k >= 0 && i < NX && k < NX && solidDistance(s, i * CELL - HALF, s.y + 0.1, k * CELL - HALF) <= 0) this.roof[k * NX + i] = Math.max(this.roof[k * NX + i], high);
    }
  }

  #placeCrates() {
    const out = this.chambers.map((c) => ({ x: c.x, y: c.y, z: c.z }));
    for (const s of [this.temple, this.pyramid]) if (s) out.push({ x: s.x, y: s === this.temple ? s.y + 11 : s.y, z: s.z });
    for (const s of this.map.shelves) if (!s.bare) out.push({ x: s.x, y: Math.min(-14, this.topAt(s.x, s.z) + 13), z: s.z });
    return out;
  }

  /** Opposite starting points with matching depth and room to move. */
  #findSpawns() {
    let best = null;
    for (let n = 0; n < 60; n++) {
      const a = (n / 60) * Math.PI, pair = [a, a + Math.PI].map((q) => {
        const x = Math.sin(q) * RING, z = Math.cos(q) * RING;
        let ground = -400;
        for (let dx = -36; dx <= 36; dx += 12) for (let dz = -36; dz <= 36; dz += 12) ground = Math.max(ground, this.roofAt(x + dx, z + dz));
        return { x, z, ground, y: clamp(ground + 24, -115, -16), yaw: Math.atan2(-x, -z) };
      });
      const cost = Math.abs(pair[0].ground - pair[1].ground) + 3 * Math.max(0, pair[0].ground + 42, pair[1].ground + 42)
        + (this.clear(pair[0], pair[1]) ? 200 : 0);
      if (!best || cost < best.cost) best = { cost, pair };
    }
    return best.pair;
  }

  /** Start places for a number of players, spread evenly around the edge and all facing the middle. */
  places(n) {
    if (n <= 2) return this.spawns;
    this.rings ??= new Map(); if (this.rings.has(n)) return this.rings.get(n);
    const spot = (a) => {
      const x = Math.sin(a) * RING, z = Math.cos(a) * RING; let ground = -400;
      for (let dx = -36; dx <= 36; dx += 12) for (let dz = -36; dz <= 36; dz += 12) ground = Math.max(ground, this.roofAt(x + dx, z + dz));
      return { x, z, ground, y: clamp(ground + 24, -115, -16), yaw: Math.atan2(-x, -z) };
    };
    const all = Array.from({ length: 180 }, (_, i) => spot((i / 180) * Math.PI * 2)), step = 180 / n; let best = null;
    for (let turn = 0; turn < step; turn++) {
      // Each place may shift a little to find deeper water.
      const ring = Array.from({ length: n }, (_, i) => { let pick = null; for (let j = -6; j <= 6; j++) { const s = all[(Math.round(turn + i * step + j) + 180) % 180], cost = 3 * Math.max(0, s.ground + 42) + Math.abs(j) * 0.5; if (!pick || cost < pick.cost) pick = { s, cost }; } return pick; });
      const depths = ring.map((r) => r.s.y), sight = ring.reduce((a, r, i) => a + ring.slice(i + 1).filter((q) => this.clear(r.s, q.s)).length, 0), cost = ring.reduce((a, r) => a + r.cost, 0) + Math.max(...depths) - Math.min(...depths) + 60 * sight;
      if (!best || cost < best.cost) best = { cost, ring: ring.map((r) => r.s) };
    }
    this.rings.set(n, best.ring); return best.ring;
  }

  /** Approximate distance to anything solid at a point; negative inside it. */
  sample(x, y, z) {
    let d = this.ground(x, y, z); const near = this.bins?.[clamp(Math.floor((z + HALF) / BIN), 0, BINS - 1) * BINS + clamp(Math.floor((x + HALF) / BIN), 0, BINS - 1)];
    if (near) for (const s of near) if (Math.abs(y - s.y) - rise(s) < d) { const q = solidDistance(s, x, y, z); if (q < d) d = q; }
    return d;
  }

  /** The same for the sea floor alone, without buildings. */
  ground(x, y, z) {
    const over = y > 0 ? y : 0;
    const fx = clamp((x + HALF) / CELL, 0, NX - 1.001), fy = clamp((y - Y0) / CELL, 0, NY - 1.001), fz = clamp((z + HALF) / CELL, 0, NX - 1.001);
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k;
    const f = this.field, c = (j * NX + k) * NX + i, up = NX * NX;
    const a = lerp(lerp(f[c], f[c + 1], u), lerp(f[c + NX], f[c + NX + 1], u), w);
    const b = lerp(lerp(f[c + up], f[c + up + 1], u), lerp(f[c + up + NX], f[c + up + NX + 1], u), w);
    return lerp(a, b, v) / FINE + over;
  }

  /** Unit vector pointing away from rock. */
  normal(x, y, z, out = [0, 0, 0], e = 3) {
    const nx = this.sample(x + e, y, z) - this.sample(x - e, y, z);
    const ny = this.sample(x, y + e, z) - this.sample(x, y - e, z);
    const nz = this.sample(x, y, z + e) - this.sample(x, y, z - e);
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
    return out;
  }

  #grid2(a, x, z) {
    const fx = clamp((x + HALF) / CELL, 0, NX - 1.001), fz = clamp((z + HALF) / CELL, 0, NX - 1.001);
    const i = fx | 0, k = fz | 0, u = fx - i, w = fz - k, c = k * NX + i;
    return lerp(lerp(a[c], a[c + 1], u), lerp(a[c + NX], a[c + NX + 1], u), w);
  }
  topAt(x, z) { return this.#grid2(this.top, x, z); }
  roofAt(x, z) { return this.#grid2(this.roof, x, z); }
  sandAt(x, z) { return this.#grid2(this.sand, x, z); }
  reefAt(x, z) { return this.#grid2(this.reef, x, z); }

  /** How much coral hides something at this point, 0..1. */
  cover(x, y, z) { return this.reefAt(x, z) * smooth(42, 20, y - this.topAt(x, z)); }

  /** 1 in open water, falling to 0 under a cave roof. */
  skyAt(x, y, z) {
    let open = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) open += smooth(16, 2, this.roofAt(x + a * 9, z + b * 9) - y);
    return open / 9;
  }

  /** Distance travelled from a towards b before hitting rock, or Infinity if the way is clear. */
  raycast(ax, ay, az, bx, by, bz, margin = 0) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz) || 1e-6;
    for (let t = 0; t < len;) {
      const d = this.sample(ax + (dx * t) / len, ay + (dy * t) / len, az + (dz * t) / len) - margin;
      if (d <= 0) return t;
      t += clamp(d * 0.6, 1.2, 9);
    }
    return Infinity;
  }
  /**
   * How the water itself moves here, as [x, z] in m/s. Streams run along the trenches and canals, below their rims, and a
   * few cross the shallows. They die away towards the edge of the field.
   */
  flowAt(x, y, z, out = [0, 0]) {
    let sx = 0, sz = 0, sum = 0; out[0] = out[1] = 0;
    for (const s of (this.streams ??= streams(this.map))) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue; const deep = smooth(s.top, s.top - 22, y) * smooth(s.bottom, s.bottom + 12, y); if (deep <= 0) continue;
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.long, 0, 1), off = Math.hypot(x - s.ax - s.dx * s.long * t, z - s.az - s.dz * s.long * t), k = smooth(s.wide, s.wide * 0.4, off) * deep;
      sx += s.dx * s.speed * k; sz += s.dz * s.speed * k; sum += k;
    }
    if (sum > 0) { const k = clamp((LIMIT - 40 - Math.max(Math.abs(x), Math.abs(z))) / 80, 0, 1) / Math.max(1, sum); out[0] = sx * k; out[1] = sz * k; }
    return out;
  }

  /** Where shoals of fish live: over the coral, and round the wrecks. */
  get schools() {
    return (this.shoals ??= [...this.coralHeads.filter((_, i) => i % 3 === 0).map((h) => ({ x: h.x, y: Math.min(-9, h.y + h.tall + 5), z: h.z })),
      ...(this.ships ?? []).flatMap((s) => s.parts.flatMap((p) => [0, 1].map((i) => ({ x: p.origin[0] + (i ? 5 : -5), y: Math.min(-9, p.origin[1] + 14 + i * 7), z: p.origin[2] + (i ? -4 : 6) }))))]);
  }

  /** The place behind the menu: a sub circles a coral head at one depth, with open water round its whole length and a clear view of it. */
  get stage() {
    if (this.scene) return this.scene;
    const home = this.map.shelves[0], far = (h) => Math.hypot(h.x - home.x, h.z - home.z), set = this.map.showcase;
    let best = null;
    for (const h of set ? [{ ...set, tall: -7 }] : [...this.coralHeads].sort((a, b) => far(a) - far(b))) for (let y = Math.max(-60, h.y + h.tall + 7); y <= -9; y++) {
      const s = { x: h.x, y, z: h.z }; let room = 99;
      for (let a = 0; a < 6.28 && room > 6.5; a += 0.08) {
        const { sub, eye } = this.stageAt(a, s);
        for (let d = -15; d <= 15; d += 3) room = Math.min(room, this.sample(sub.x - Math.sin(a) * d, y, sub.z + Math.cos(a) * d));
        if (room > 6.5 && (this.sample(eye.x, eye.y, eye.z) < 3 || !this.clear(eye, sub))) room = 0;
      }
      if (room > (best?.room ?? -99)) best = { ...s, room };
      if (room > 6.5) return (this.scene = best);
    }
    return (this.scene = best);
  }
  /** The sub and the camera there, so far round the circle. */
  stageAt(a, s = this.stage) {
    const q = a + 0.42, x = s.x + Math.cos(q) * 62, z = s.z + Math.sin(q) * 62;
    return { sub: { x: s.x + Math.cos(a) * 34, y: s.y, z: s.z + Math.sin(a) * 34, yaw: -a, pitch: 0, speed: 2, yr: 0 }, eye: { x, y: Math.min(-3, Math.max(s.y - 2, this.topAt(x, z) + 5)), z } };
  }

  clear(a, b) { return this.raycast(a.x, a.y, a.z, b.x, b.y, b.z) === Infinity; }

  /** Rock directly below a point. */
  floorBelow(x, y, z) {
    for (let d = 0; d < 320; d += 3) if (this.sample(x, y - d, z) <= 0) return y - d;
    return Y0;
  }
}
