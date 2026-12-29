import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { MAPS } from '../shared/maps.js';
import { newSub, stepSub, sinkWreck, WRECK_POINTS, forward, DT, HULL_RADIUS } from '../shared/sim.js';

const worlds = MAPS.map((_, i) => new World(i));

for (const w of worlds) {
  test(`${w.map.name}: spawns are clear, far apart and can't see each other`, () => {
    const [a, b] = w.spawns;
    for (const s of w.spawns) assert.ok(w.sample(s.x, s.y, s.z) > 12, `clearance ${w.sample(s.x, s.y, s.z)}`);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 800);
    assert.equal(w.clear(a, b), false);
  });

  test(`${w.map.name}: every tunnel is wide enough and roofed somewhere`, () => {
    assert.ok(w.tunnels.length >= 5);
    for (const t of w.tunnels) {
      let roofed = false;
      for (let i = 1; i < t.pts.length; i++) for (let q = 0; q <= 1; q += 0.1) {
        const p = t.pts[i].map((v, a) => t.pts[i - 1][a] + (v - t.pts[i - 1][a]) * q);
        assert.ok(w.sample(...p) > HULL_RADIUS + 3, `narrow at ${p.map(Math.round)}: ${w.sample(...p)}`);
        if (w.topAt(p[0], p[2]) > p[1] + 10) roofed = true;
      }
      assert.ok(roofed);
    }
  });

  test(`${w.map.name}: cave mouths open into water connected to the spawns`, () => {
    // Flood-fill the space a sub fits in, from the first spawn.
    const S = 12, N = 100, H = 25, seen = new Uint8Array(N * N * H);
    const id = (x, y, z) => { const i = Math.floor((x + 600) / S), j = Math.floor((y + 300) / S), k = Math.floor((z + 600) / S); return i < 0 || k < 0 || j < 0 || i >= N || k >= N || j >= H ? -1 : (j * N + k) * N + i; };
    const fits = (c) => { const i = c % N, k = Math.floor(c / N) % N, j = Math.floor(c / N / N); return w.sample((i + .5) * S - 600, (j + .5) * S - 300, (k + .5) * S - 600) > HULL_RADIUS; };
    const stack = [id(w.spawns[0].x, w.spawns[0].y, w.spawns[0].z)]; seen[stack[0]] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % N, k = Math.floor(c / N) % N, j = Math.floor(c / N / N);
      for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const ni = i + a, nj = j + b, nk = k + d;
        if (ni < 0 || nj < 0 || nk < 0 || ni >= N || nk >= N || nj >= H) continue;
        const m = (nj * N + nk) * N + ni;
        if (!seen[m] && fits(m)) { seen[m] = 1; stack.push(m); }
      }
    }
    for (const c of [...w.crates, w.spawns[1]]) assert.ok(seen[id(c.x, c.y, c.z)], `unreachable ${JSON.stringify(c)}`);
  });

  test(`${w.map.name}: has shallows, deep water and coral`, () => {
    let shallow = 0, deep = 0, coral = 0;
    for (let c = 0; c < w.top.length; c++) { if (w.top[c] > -70) shallow++; if (w.top[c] < -200) deep++; if (w.reef[c] > 0.5) coral++; }
    const pct = (v) => (100 * v) / w.top.length;
    assert.ok(pct(shallow) > 8 && pct(deep) > 2 && pct(coral) > 2, `${pct(shallow)} ${pct(deep)} ${pct(coral)}`);
    assert.ok(w.coralHeads.length > 15, `${w.coralHeads.length} coral heads`);
  });
}

test('a sub driven blindly at full speed never ends up inside rock', () => {
  for (const w of worlds) {
    let seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 12; run++) {
      const s = newSub(w.spawns[run % 2]); const input = { o: 5, r: 0, v: 0 };
      for (let t = 0; t < 60 / DT; t++) {
        if (t % 60 === 0) { input.r = Math.round(rand() * 2 - 1); input.v = Math.round(rand() * 2 - 1); }
        stepSub(s, input, w);
        assert.ok(w.sample(s.x, s.y, s.z) > 0, `inside rock at ${s.x},${s.y},${s.z}`);
        assert.ok([s.x, s.y, s.z, s.yaw, s.pitch].every(Number.isFinite));
      }
    }
  }
});

test('a sinking wreck never passes through rock or sand, and comes to rest', () => {
  let worst = 0, slow = 0, drops = 0, tilt = 0;
  for (const w of worlds) {
    let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let made = 0; made < 120;) {
      const s = { x: rand() * 900 - 450, y: -8 - rand() * 180, z: rand() * 900 - 450, yaw: rand() * 6.28, pitch: 0, v: [0, -0.8, 0], nose: rand() < 0.5 ? -1 : 1 };
      const reach = () => { const f = forward(s.yaw, s.pitch); return Math.min(...WRECK_POINTS.map(([o, r]) => w.sample(s.x + f[0] * o, s.y + f[1] * o, s.z + f[2] * o) - r)); };
      if (reach() < 0.5) continue; made++; drops++;
      let t = 0; for (; t < 90 && !(s.rest > 1.5); t += 1 / 30) { sinkWreck(s, w, 1 / 30); worst = Math.min(worst, reach()); }
      if (t >= 90) slow++; tilt = Math.max(tilt, Math.abs(s.pitch)); assert.ok([s.x, s.y, s.z, s.yaw, s.pitch].every(Number.isFinite));
    }
  }
  if (process.env.SHOW) console.log({ worst, slow, drops, tilt });
  assert.ok(worst > -0.5, `sank ${-worst} m into the ground`); assert.ok(slow <= drops * 0.03, `${slow} of ${drops} never settled`); assert.ok(tilt > 0.2, 'tips to match slopes');
});
