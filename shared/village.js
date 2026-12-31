// Little undersea villages: a cottage in a giant pineapple, a cheerful tube sponge, a starfish asleep on a rock, and a
// diner with an upturned boat for a roof. Here are their outlines and the solid parts to collide with; the page draws the
// same outlines (public/js/gfx/village.js). Each piece has its own frame: x to its left, y up from its foot, z out of its front.

const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/** Keep this far round the middle clear of coral heads and tall weed. */
export const VILLAGE = 27;
/** Where each piece stands, seen from the middle of the village: x to the left, z towards the front, its turn, and how far its foot is dug in. */
export const PIECES = {
  cottage: { x: 13.5, z: -5, turn: -0.28, sink: 0.5, foot: 6.5 },
  diner: { x: -11.5, z: -6.5, turn: 0.3, sink: 0, foot: 10.5 },
  sponge: { x: 3.4, z: 9.5, turn: -0.12, sink: 0.35, foot: 2.6 },
  star: { x: -7.5, z: 11.5, turn: 0.35, sink: 0.7, foot: 3.6 },
};

/** The pineapple: radius of the fruit at a height, up to its crown of leaves. */
export const FRUIT = { tall: 15.5, wide: 6.6, leaves: 9 };
export const fruitAt = (y) => { const t = clamp(y / FRUIT.tall), v = 2 * t - 0.94; return FRUIT.wide * Math.sqrt(Math.max(0, 1 - Math.abs(v / 1.07) ** 2.7)); };

/** The sponge's body: radius at a height. A round barrel, drawn in a little at the mouth. */
export const SPONGE = { tall: 7.4 };
export const spongeAt = (y) => { const t = clamp(y / SPONGE.tall); return 1.45 + 0.85 * Math.sin(Math.PI * t ** 0.85) ** 0.9 + 0.12 * t; };

/** The diner: a deck on piles, plank walls, and the upturned hull; x runs along it. `hull(u, v)` goes from stern to bow and from rail to keel. */
export const DINER = { deck: 1.7, wall: 6.3, half: 9.4, deep: 5, long: 12.6, beam: 6.5, rise: 5 };
export function hullAt(u, v) {
  const e = 2 * u - 1, fine = e > 0 ? (1 - e ** 4.6) ** 0.8 : 0.62 + 0.38 * (1 - (-e) ** 2.6) ** 0.7, wide = DINER.beam * fine, rake = lerp(1, e > 0 ? 0.88 : 0.95, v);
  const curve = Math.cos((v ** 1.25 * Math.PI) / 2) ** 0.62, sheer = 0.9 * e * e * (1 - v);      // the rail dips at both ends, now that she is upside down
  return [e * DINER.long * rake, DINER.wall - 0.35 - sheer + DINER.rise * Math.sin((v * Math.PI) / 2) ** 0.85 * lerp(1, 0.86, e * e), wide * curve];
}

/** Lays the map's villages on the finished sea floor. Returns the solid parts; `world.villages` is what the page draws. */
export function layVillages(world) {
  const out = []; world.villages = [];
  for (const site of world.map.villages) {
    const yaw = site.turn * Math.PI, village = { x: site.x, z: site.z, yaw, pieces: {} };
    for (const [kind, p] of Object.entries(PIECES)) {
      const c = Math.cos(yaw), s = Math.sin(yaw), x = site.x + p.x * c + p.z * s, z = site.z - p.x * s + p.z * c, turn = yaw + p.turn, C = Math.cos(turn), S = Math.sin(turn);
      // Most stand in the ground at its lowest point, so nothing hangs; the diner's piles reach down from the highest.
      let low = 999, high = -999; for (let r = 0; r <= 1; r += 0.5) for (let a = 0; a < 6.28; a += r ? 0.5 : 9) { const y = world.topAt(x + Math.cos(a) * r * p.foot, z + Math.sin(a) * r * p.foot); low = Math.min(low, y); high = Math.max(high, y); }
      const y = kind === 'diner' ? high : Math.min(low, lerp(low, world.topAt(x, z), 0.35) - p.sink); village.pieces[kind] = { x, y, z, yaw: turn, low: low - y };
      const add = (k, lx, ly, lz, size, spin = 0) => { const q = turn + spin; out.push({ k, look: 'hidden', village: kind, x: x + lx * C + lz * S, y: y + ly, z: z - lx * S + lz * C, yaw: q, c: Math.cos(q), s: Math.sin(q), ...size }); };
      const stack = (lx, lz, from, to, n, r) => { for (let i = 0; i < n; i++) { const a = lerp(from, to, i / n), b = lerp(from, to, (i + 1) / n); add('cyl', lx, (a + b) / 2, lz, { r: r((a + b) / 2), hy: (b - a) / 2 }); } };
      if (kind === 'cottage') { stack(0, 0, 0, FRUIT.tall, 8, fruitAt); stack(0, 0, FRUIT.tall, FRUIT.tall + FRUIT.leaves * 0.8, 3, (h) => 2.6 - (h - FRUIT.tall) * 0.24); add('box', 0, 0.35, 7.1, { hx: 2.3, hy: 0.75, hz: 1.5 }); }
      if (kind === 'sponge') { stack(0, 0, 0, SPONGE.tall, 4, spongeAt); for (const [x, z, h, r] of [[2.5, -0.6, 5, 0.9], [3, 0.95, 2.8, 0.7], [-2.35, -0.9, 3.7, 0.85], [-2.7, 0.8, 1.9, 0.6], [0.7, -2.6, 5.9, 0.95]]) stack(x, z, 0, h, 1, () => r); }
      if (kind === 'star') { add('dome', 0, -0.8, -0.6, { r: 3.5 }); }
      if (kind === 'diner') {
        const { deck, wall, half, deep } = DINER, down = low - y - 1;
        add('box', 0, (down + deck) / 2, 1.2, { hx: half + 1.6, hy: (deck - down) / 2, hz: deep + 2.2 }); add('box', 0, (deck + wall) / 2, 0, { hx: half, hy: (wall - deck) / 2, hz: deep });
        for (let i = 0; i < 9; i++) for (const [a, b] of [[0, 0.45], [0.45, 1]]) { const u = (i + 0.5) / 9, v = (a + b) / 2, [hx0] = hullAt(i / 9, v), [hx1] = hullAt((i + 1) / 9, v), [, y0] = hullAt(u, a), [, y1] = hullAt(u, b), [, , w] = hullAt(u, v); if (w > 0.4) add('box', (hx0 + hx1) / 2, (y0 + y1) / 2, 0, { hx: (hx1 - hx0) / 2, hy: Math.abs(y1 - y0) / 2, hz: w }); }
        add('box', -0.5, wall + DINER.rise + 1.6, 0.6, { hx: 3.3, hy: 2, hz: 2.4 });      // the crab
      }
    }
    world.villages.push(village);
  }
  return out;
}
