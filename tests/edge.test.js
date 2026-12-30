import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIMIT } from '../shared/world.js';
import { newSub, stepSub, DT } from '../shared/sim.js';

const sea = { sample: () => 99, normal: (x, y, z, o) => { o[0] = o[2] = 0; o[1] = 1; }, sandAt: () => 0 };
/** Sails for a while; returns the boat, the fastest she went sideways to her track, and how many seconds she spent nearly stopped. */
function sail(world, from, input, seconds) {
  const s = Object.assign(newSub(from), { speed: from.speed ?? 0 }); let side = 0, slow = 0; const past = [];
  for (let t = 0; t < seconds / DT; t++) {
    past.push([s.x, s.z]); stepSub(s, input, world);
    if (past.length > 15) { const [x, z] = past.shift(), k = s.yaw - s.yr * 0.95; side = Math.max(side, 2 * Math.abs((s.x - x) * Math.cos(k) - (s.z - z) * Math.sin(k))); }
    assert.ok(Math.max(Math.abs(s.x), Math.abs(s.z)) <= LIMIT); if (Math.abs(s.speed) < 3) slow += DT;
  }
  return { s, side, slow };
}

test('the edge of the field turns a submarine back instead of sliding her along sideways', () => {
  for (const o of [2, 4, 5]) for (let a = -80; a <= 80; a += 20) {
    const r = sail(sea, { x: LIMIT - 130, y: -20, z: 100, yaw: Math.PI / 2 + a * Math.PI / 180, speed: 3 }, { o, r: 0, v: 0 }, 200);
    assert.ok(r.side < 1.2, `order ${o}, ${a}°: ${r.side} m/s sideways`); if (o > 2) assert.ok(r.slow < 20 && r.s.speed > 10, `order ${o}, ${a}°: held for ${r.slow} s`);
  }
});

test('she can steer or back away from the edge, and out of a corner', () => {
  for (const r of [1, -1]) assert.equal(sail(sea, { x: LIMIT - 100, y: -20, z: 0, yaw: Math.PI / 2, speed: 11 }, { o: 4, r, v: 0 }, 60).slow, 0);
  const at = sail(sea, { x: LIMIT - 100, y: -20, z: 0, yaw: Math.PI / 2, speed: 15 }, { o: 5, r: 0, v: 0 }, 5).s, x = at.x; assert.ok(x > LIMIT - 50);
  for (let t = 0; t < 30 / DT; t++) stepSub(at, { o: 0, r: 0, v: 0 }, sea); assert.ok(at.x < x - 15, 'backs away');
  for (let a = 0; a < 90; a += 15) { const c = sail(sea, { x: LIMIT - 90, y: -20, z: LIMIT - 90, yaw: a * Math.PI / 180, speed: 11 }, { o: 4, r: 0, v: 0 }, 150); assert.ok(c.slow < 40 && c.s.speed > 10 && c.side < 1.2, `corner ${a}°: held for ${c.slow} s, ${c.side} m/s`); }
});

test('the shallow rim of a real map does not slide her sideways', () => {
  const w = new World(0);
  for (const z of [764, -300, 500]) for (const a of [0.8, 1.5, 2.3]) assert.ok(sail(w, { x: LIMIT - 60, y: -5, z, yaw: a, speed: 10 }, { o: 5, r: 0, v: 1 }, 40).side < 2.5);
});
