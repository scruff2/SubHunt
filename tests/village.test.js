import test from 'node:test'; import assert from 'node:assert/strict';
import { World } from '../shared/world.js'; import { PIECES, VILLAGE, FRUIT, fruitAt } from '../shared/village.js';
const worlds = [0, 1, 2, 3].map((i) => new World(i)), gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('every map has three complete villages, well apart and clear of starts, wrecks and crates', () => {
  for (const w of worlds) {
    assert.equal(w.villages.length, 3, w.map.name);
    for (const [i, v] of w.villages.entries()) {
      assert.deepEqual(Object.keys(v.pieces).sort(), Object.keys(PIECES).sort());
      for (const p of Object.values(v.pieces)) assert.ok(gap(p, v) < 25, 'the four stand close together');
      for (const o of w.villages.slice(i + 1)) assert.ok(gap(v, o) > 300);
      for (const s of w.ships) assert.ok(gap(v, s) > 100, `${w.map.name} ${i} wreck`);
      for (const c of w.crates) assert.ok(gap(v, c) > 40, `${w.map.name} ${i} crate`);
      for (const n of [2, 3, 4]) for (const s of w.places(n)) assert.ok(gap(v, s) > 90, `${w.map.name} ${i} start`);
      for (const h of w.coralHeads) assert.ok(gap(v, h) >= h.r + VILLAGE);
    }
  }
});

test('the buildings are solid, stand on the ground and are the same for everybody', () => {
  for (const w of worlds) for (const { pieces: { cottage: c, diner: d, sponge: s, star: r } } of w.villages) {
    for (const [p, up] of [[c, 8], [d, 4], [d, 8], [s, 4], [r, 1.5]]) assert.ok(w.sample(p.x, p.y + up, p.z) < 0, w.map.name);
    for (const p of [c, s, r]) assert.ok(w.ground(p.x, p.y, p.z) < 0.6, 'its foot is in the ground');
    assert.ok(w.roofAt(c.x, c.z) > c.y + 12, 'it casts its shade'); assert.ok(w.sample(c.x, c.y + FRUIT.tall + 2, c.z) < 0, 'the crown is solid too');
    // Straight at the pineapple, a ping or a torpedo stops where the rind is drawn.
    const y = c.y + 8, from = 14, hit = w.raycast(c.x + Math.sin(c.yaw) * from, y, c.z + Math.cos(c.yaw) * from, c.x, y, c.z); assert.ok(Math.abs(hit - (from - fruitAt(8))) < 1.5, `hit ${hit}`);
  }
  const again = new World(2); assert.deepEqual(again.villages, worlds[2].villages);
});
