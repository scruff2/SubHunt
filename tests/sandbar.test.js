import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { newSub, stepSub, engineNoise } from '../shared/sim.js';

const w = new World(0);
const bar = w.map.sandbars[0].pts[1];
/** Drives a sub from 130 m south, straight at the bar, with its keel below the crest. */
function approach(order, seconds) {
  const x = bar[0], z = bar[1] - 130;
  const s = newSub({ x, y: Math.max(-26, w.topAt(x, z) + 8), z, yaw: 0 });
  let hurt = 0;
  for (let t = 0; t < seconds * 30; t++) { hurt = Math.max(hurt, stepSub(s, { o: order, r: 0, v: 0 }, w)); if (s.stuck > 0) break; }
  return { s, hurt };
}
const run = (s, input, seconds) => { for (let t = 0; t < seconds * 30; t++) stepSub(s, input, w); return s; };

test('sandbars rise close to the surface and are marked as sand', () => {
  for (const b of w.map.sandbars) for (const [x, z] of b.pts) {
    assert.ok(w.topAt(x, z) > -20, `crest ${w.topAt(x, z)}`);
    assert.ok(w.sandAt(x, z) > 0.9);
  }
});

test('running onto a sandbar at speed grounds the sub without hull damage', () => {
  const { s, hurt } = approach(4, 30);
  assert.ok(s.stuck > 0); assert.equal(hurt, 0);
  const at = [s.x, s.y, s.z];
  run(s, { o: 5, r: 1, v: 0 }, 20);
  assert.ok(s.stuck > 0, 'flank ahead does not help');
  assert.deepEqual([s.x, s.y, s.z], at);
  assert.ok(engineNoise(s, true) > 0.8);
});

test('astern while rising breaks free within a few seconds, and backs clear', () => {
  const { s } = approach(4, 30); const z = s.z;
  run(s, { o: 0, r: 0, v: 1 }, 7);
  assert.equal(s.stuck, 0);
  run(s, { o: 0, r: 0, v: 0 }, 3);
  assert.equal(s.stuck, 0); assert.ok(s.z < z - 6);
});

test('astern alone also works, more slowly', () => {
  const { s } = approach(4, 30);
  run(s, { o: 0, r: 0, v: 0 }, 3); assert.ok(s.stuck > 0);
  run(s, { o: 0, r: 0, v: 0 }, 12); assert.equal(s.stuck, 0);
});
