// The minefield mission: the rings are closed, there is always a way out, and skill makes a difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { Room } from '../server/room.js';
import { FIELDS, MOORED, minefield } from '../server/minefield.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), LEVELS = Object.keys(FIELDS);
const worlds = [0, 1, 2, 3].map((n) => new World(n));
const spots = (w, random) => () => { for (;;) { const a = random() * 6.283, r = random() * 420, x = Math.sin(a) * r, z = Math.cos(a) * r, roof = w.roofAt(x, z), y = Math.min(-16, Math.max(-60, roof + 24)); if (roof < -34 && w.sample(x, y, z) > 14) return { x, y, z }; } };

test('Every field on every map has a way out that is wide enough to steer through', () => {
  for (const w of worlds) for (const level of LEVELS) for (let seed = 1; seed <= 6; seed++) {
    const random = rng(seed), f = minefield(w, spots(w, random), FIELDS[level], random); assert.ok(f.way, `${w.map.name} ${level} ${seed}`);
    for (const p of f.way) { assert.ok(w.sample(p.x, p.y, p.z) > 8, 'clear of rock'); for (const m of f.mines) assert.ok(dist(p, m) > MOORED.trigger + 15, 'clear of mines'); }
    const end = f.way.at(-1); assert.ok(Math.hypot(end.x - f.at.x, end.z - f.at.z) > FIELDS[level].rings.at(-1) + 30, 'it goes past the last ring');
  }
});

test('No straight line leads out, at any depth or heading, except rarely through a pair of gaps', () => {
  const w = worlds[0]; let through = 0, tried = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const random = rng(seed), { at, mines } = minefield(w, spots(w, random), FIELDS.normal, random);
    for (let a = 0; a < 6.283; a += 0.1) for (const y of [-20, -45, -70]) {
      let out = true; for (let r = 0; out && r < 430; r += 4) { const p = { x: at.x + Math.sin(a) * r, y, z: at.z + Math.cos(a) * r }; if (w.sample(p.x, p.y, p.z) < 3 || mines.some((m) => dist(m, p) < MOORED.trigger)) out = false; }
      tried++; if (out) through++;
    }
  }
  assert.ok(through / tried < 0.03, `${through} of ${tried}`);
});

test('Running into the ring sets off one mine, and she lives through it', () => {
  const w = worlds[0]; let runs = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = new Room('X', w, rng(seed), false, 2, { chapter: 0, fill: 'normal' }), p = r.join('A', () => {}); for (let i = 0; i < 130; i++) r.step(); r.fleet = null; const n = r.mines.length;
    // From inside the ring, 55 m short of a mine and heading for it.
    const c = r.quest.from, back = (q, d) => { const l = Math.hypot(c.x - q.x, c.z - q.z); return { x: q.x + (c.x - q.x) / l * d, y: q.y, z: q.z + (c.z - q.z) / l * d }; };
    const m = r.mines.find((q) => q.y < -30 && [55, 40, 25].every((d) => { const b = back(q, d); return w.sample(b.x, b.y, b.z) > 10 && r.mines.every((o) => o === q || dist(o, b) > (d > 30 ? 42 : 0)); })); if (!m) continue; Object.assign(p.sub, { ...back(m, 55), yaw: Math.atan2(m.x - c.x, m.z - c.z), pitch: 0, speed: 7 });
    for (let i = 0; i < 300 && r.mines.length === n; i++) { r.handle(p, { t: 'in', o: 3, r: 0, v: 0 }); r.step(); }
    runs++; assert.equal(n - r.mines.length, 1, `seed ${seed}`); assert.ok(p.hull > 40 && p.hull < 80, `hull ${p.hull}`);
  }
  assert.ok(runs > 6);
});

test('Higher skill means more mines, and a destroyer outside from normal on', () => {
  const count = {}; for (const level of LEVELS) { const room = new Room('X', worlds[0], rng(5), false, 2, { chapter: 0, fill: level }); room.join('A', () => {}); for (let i = 0; i < 130; i++) room.step(); count[level] = room.mines.length; assert.equal(!!room.fleet, level !== 'easy'); if (room.fleet) { const s = room.fleet.ships[0], q = room.quest.from; assert.ok(Math.hypot(s.x - q.x, s.z - q.z) > 400, 'she starts well clear'); } }
  assert.ok(count.easy < count.normal && count.normal < count.hard, JSON.stringify(count));
});
