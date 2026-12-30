// Nothing solid may hang in the water with nothing under it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { World, NX, NY } from '../shared/world.js';
import { MAPS } from '../shared/maps.js';
import { solidDistance, rise } from '../shared/ruins.js';

// The page is served with `shared` inside `public`; on disk it is beside it.
registerHooks({ resolve: (s, c, next) => next(c.parentURL?.includes('/public/js/gfx/') ? s.replace(/^\.\.\/\.\.\/shared\//, '../../../shared/') : s, c) });
const THREE = await import('three'), { Life } = await import('../public/js/gfx/life.js');
const worlds = MAPS.map((_, i) => new World(i));

test('every bit of rock is joined to the sea floor', () => {
  for (const w of worlds) {
    const f = w.field, up = NX * NX, seen = new Uint8Array(f.length), todo = []; let left = 0;
    const go = (c) => { if (c >= 0 && c < f.length && !seen[c] && f[c] <= 0) { seen[c] = 1; todo.push(c); } };
    for (let c = 0; c < up; c++) go(c);
    while (todo.length) { const c = todo.pop(), i = c % NX, k = Math.floor(c / NX) % NX; if (i) go(c - 1); if (i < NX - 1) go(c + 1); if (k) go(c - NX); if (k < NX - 1) go(c + NX); go(c - up); go(c + up); }
    for (let c = 0; c < f.length; c++) if (f[c] <= 0 && !seen[c]) left++;
    assert.equal(left, 0, `${w.map.name}: loose rock`);
  }
});

test('boulders, coral and kelp all touch the ground', () => {
  const point = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3();
  for (const w of worlds) {
    const life = Object.create(Life.prototype), kind = (name) => ({ g: point, m: Object.assign(new THREE.MeshBasicMaterial(), { name }), colors: [0xffffff], range: 1 }); let boulders = 0, plants = 0;
    life.kinds = Object.fromEntries(['stag', 'plate', 'brain', 'tube', 'fan', 'grass', 'kelp0', 'kelp1', 'kelp2', 'rock', 'glow'].map((k) => [k, kind(k)])); life.fishGeo = point; life.fishMaterial = new THREE.MeshBasicMaterial(); life.populate(w);
    for (const { mesh } of life.sets) for (let i = 0; mesh.material.name && i < mesh.count; i++) {
      mesh.getMatrixAt(i, M); P.setFromMatrixPosition(M); S.setFromMatrixScale(M); const d = w.sample(P.x, P.y, P.z), rock = mesh.material.name === 'rock'; if (rock) boulders++; else plants++;
      assert.ok(d < (rock ? 0.3 * S.x : 2), `${w.map.name}: ${mesh.material.name} hangs ${d.toFixed(1)} m clear at ${P.toArray().map(Math.round)}`);
    }
    assert.ok(boulders > 5000 && plants > 15000, `${boulders} boulders, ${plants} plants`);
  }
});

test('Atlantis: every stone rests on something, and beams on something at each end', () => {
  const w = worlds.find((q) => q.temple), stones = w.solids.filter((s) => !s.ship && s.look !== 'hidden'), under = new Map(), held = new Set(); let beams = 0;
  for (const s of stones) {
    const on = new Map(), hx = s.hx ?? s.r, hz = s.hz ?? s.r, y = (s.k === 'dome' ? s.y : s.y - rise(s)) - 0.4;
    for (let a = -1; a <= 1; a += 0.1) for (let b = -1; b <= 1; b += 0.1) {
      if ((s.k === 'cyl' || s.k === 'dome') && a * a + b * b > 1) continue; if (s.k === 'log' && Math.abs(a) > 0.3) continue;
      const x = s.x + a * hx * s.c + b * hz * s.s, z = s.z - a * hx * s.s + b * hz * s.c; if (w.ground(x, y, z) <= 0) held.add(s);
      for (const o of w.solids) if (o !== s && Math.abs(o.x - x) < 80 && Math.abs(o.z - z) < 80 && solidDistance(o, x, y, z) <= 0) { const e = on.get(o) ?? [0, 0]; e[0]++; e[1] += hx > hz ? a : b; on.set(o, e); }
    }
    under.set(s, on);
  }
  for (const s of w.solids) if (s.look === 'hidden') held.add(s);
  for (let more = true; more;) { more = false; for (const s of stones) if (!held.has(s) && [...under.get(s).keys()].some((o) => held.has(o))) { held.add(s); more = true; } }
  for (const s of stones) {
    assert.ok(held.has(s), `${s.look} floats at ${[s.x, s.y, s.z].map(Math.round)}`);
    if (s.k !== 'box' || Math.max(s.hx, s.hz) < 10 || s.hy > 3 || !under.get(s).size || w.ground(s.x, s.y - s.hy, s.z) < 1) continue;
    const ends = [...under.get(s).values()].map(([n, sum]) => sum / n); beams++;
    assert.ok((Math.min(...ends) < -0.2 && Math.max(...ends) > 0.2) || ends.some((e) => Math.abs(e) < 0.12), `a beam is held at one end only at ${[s.x, s.y, s.z].map(Math.round)}`);
  }
  assert.ok(beams > 20, `${beams} beams`);
});
