import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HALF } from '../shared/world.js';
import { MAPS } from '../shared/maps.js';
import { solidDistance } from '../shared/ruins.js';
import { SHIPS, skinAt } from '../shared/ships.js';
import { engineNoise, MAX_SPEED } from '../shared/sim.js';
import fs from 'node:fs';
import { newSub, stepSub, sinkWreck, WRECK_POINTS, forward, DT, HULL_RADIUS } from '../shared/sim.js';

const worlds = MAPS.map((_, i) => new World(i));

for (const w of worlds) {
  test(`${w.map.name}: spawns are clear, far apart and can't see each other`, () => {
    const [a, b] = w.spawns;
    for (const s of w.spawns) assert.ok(w.sample(s.x, s.y, s.z) > 12, `clearance ${w.sample(s.x, s.y, s.z)}`);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1300);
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
    const S = 12, N = (HALF * 2) / S, H = 25, seen = new Uint8Array(N * N * H);
    const id = (x, y, z) => { const i = Math.floor((x + HALF) / S), j = Math.floor((y + 300) / S), k = Math.floor((z + HALF) / S); return i < 0 || k < 0 || j < 0 || i >= N || k >= N || j >= H ? -1 : (j * N + k) * N + i; };
    const fits = (c) => { const i = c % N, k = Math.floor(c / N) % N, j = Math.floor(c / N / N); return w.sample((i + .5) * S - HALF, (j + .5) * S - 300, (k + .5) * S - HALF) > HULL_RADIUS; };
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

test('matches start out of earshot, even of a sub at flank speed in shallow water', () => {
  const heard = 640 * engineNoise({ speed: MAX_SPEED, y: -20 });      // see signal() in server/room.js
  for (const w of worlds) for (const n of [2, 3, 4]) w.places(n).forEach((a, i, all) => { for (const b of all.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > heard, `${w.map.name}, ${n} players`); });
});

test('sandbars, reefs and mountains lie inside the shore, and supplies are in open water', () => {
  const shore = (x, z) => (x ** 4 + z ** 4) ** 0.25;
  for (const w of worlds) {
    for (const [x, z] of [...w.map.sandbars.flatMap((b) => b.pts), ...[...w.map.mounts, ...w.map.shelves].map((m) => [m.x, m.z])]) assert.ok(shore(x, z) < HALF - 110, `${w.map.name}: ${x}, ${z}`);
    for (const c of w.crates) assert.ok(w.sample(c.x, c.y, c.z) > 8, `${w.map.name}: crate at ${c.x}, ${c.z}`);
  }
});

test('the drawn sea floor lies on the real one, chunk after chunk', async () => {
  const code = fs.readFileSync(new URL('../public/js/gfx/chunk.js', import.meta.url), 'utf8').replaceAll('../../shared/', new URL('../shared/', import.meta.url).href);
  const { buildChunk, SPAN } = await import('data:text/javascript,' + encodeURIComponent(code)), copy = (w) => new World(w.index, { field: w.field, top: w.top, reef: w.reef, sand: w.sand });
  for (const w of worlds) for (const [x, z] of [[0, 0], [-HALF, -HALF], [HALF - SPAN, 480], [600, -720]]) {
    const c = buildChunk(copy(w), x, z), n = c.pos.length / 3; assert.ok(n > 1500 && c.tri.length > 6000, `${n} points`);
    for (let q = 0; q < n; q++) {
      assert.ok(Math.abs(w.ground(c.pos[q * 3], c.pos[q * 3 + 1], c.pos[q * 3 + 2])) < 1.6);
      assert.ok(Math.abs(Math.hypot(c.normal[q * 4], c.normal[q * 4 + 1], c.normal[q * 4 + 2]) / 32767 - 1) < 0.001);
    }
  }
});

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
      const s = { x: (rand() * 2 - 1) * (HALF - 150), y: -8 - rand() * 180, z: (rand() * 2 - 1) * (HALF - 150), yaw: rand() * 6.28, pitch: 0, v: [0, -0.8, 0], nose: rand() < 0.5 ? -1 : 1 };
      const reach = () => { const f = forward(s.yaw, s.pitch); return Math.min(...WRECK_POINTS.map(([o, r]) => w.sample(s.x + f[0] * o, s.y + f[1] * o, s.z + f[2] * o) - r)); };
      if (reach() < 0.5) continue; made++; drops++;
      let t = 0; for (; t < 90 && !(s.rest > 1.5); t += 1 / 30) { sinkWreck(s, w, 1 / 30); worst = Math.min(worst, reach()); }
      if (t >= 90) slow++; tilt = Math.max(tilt, Math.abs(s.pitch)); assert.ok([s.x, s.y, s.z, s.yaw, s.pitch].every(Number.isFinite));
    }
  }
  if (process.env.SHOW) console.log({ worst, slow, drops, tilt });
  assert.ok(worst > -0.5, `sank ${-worst} m into the ground`); assert.ok(slow <= drops * 0.03, `${slow} of ${drops} never settled`); assert.ok(tilt > 0.2, 'tips to match slopes');
});

const city = worlds.find((w) => w.temple);

test('Atlantis: a submarine sails through the temple and the pyramid without touching', () => {
  for (const [at, yaw, half] of [[{ ...city.temple, y: city.temple.y + 13 }, 0, 95], [city.pyramid, 0.35, 110]]) {
    const s = newSub({ x: at.x - Math.sin(yaw) * half, y: at.y, z: at.z - Math.cos(yaw) * half, yaw }); let hit = 0, roofed = false;
    const along = () => (s.x - at.x) * Math.sin(yaw) + (s.z - at.z) * Math.cos(yaw);
    for (let t = 0; t < 60 / DT && along() < half * 0.8; t++) { hit = Math.max(hit, stepSub(s, { o: 4, r: 0, v: 0 }, city)); if (city.roofAt(s.x, s.z) > s.y + 5) roofed = true; }
    assert.equal(hit, 0); assert.ok(roofed, 'under a roof on the way');
    assert.ok(along() >= half * 0.8, 'came out at the far end');
  }
});

test('Atlantis: columns and roofs stop submarines, and hide them from sonar', () => {
  const T = city.temple, column = city.solids.find((s) => s.look === 'column' && Math.abs(s.x + 9.5) < 0.1 && s.z > T.z);
  const s = newSub({ x: column.x, y: T.y + 13, z: column.z + 60, yaw: Math.PI }); let hit = 0;
  for (let t = 0; t < 40 / DT; t++) { hit = Math.max(hit, stepSub(s, { o: 5, r: 0, v: 0 }, city)); assert.ok(city.sample(s.x, s.y, s.z) > 0); }
  assert.ok(hit > 1, 'ran into the column');
  const above = { x: T.x, y: -8, z: T.z - 33 }, inside = { x: T.x, y: T.y + 12, z: T.z - 33 };
  assert.equal(city.clear(above, inside), false); assert.ok(city.clear({ ...inside, z: T.z - 60 }, { ...inside, z: T.z + 30 }));
  assert.ok(city.skyAt(inside.x, inside.y, inside.z) < city.skyAt(T.x, T.y + 12, T.z + 95));
});

test('Atlantis: no wall is ever nearer than the distance given, so nothing slips through', () => {
  let seed = 5, tried = 0; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60000; i++) {
    const c = city.solids[Math.floor(rand() * city.solids.length)], p = [c.x, c.y, c.z].map((v) => v + (rand() - 0.5) * 90), d = Math.min(16, city.sample(...p)); if (d <= 0) continue; tried++;
    const a = rand() * 6.283, u = rand() * 2 - 1, h = Math.sqrt(1 - u * u), q = [p[0] + Math.sin(a) * h * d * 0.999, p[1] + u * d * 0.999, p[2] + Math.cos(a) * h * d * 0.999];
    const wall = city.solids.find((s) => Math.hypot(s.x - q[0], s.z - q[2]) < 100 && solidDistance(s, ...q) < -0.01); assert.equal(wall, undefined, `${wall?.look} near ${p.map(Math.round)}`);
  }
  assert.ok(tried > 20000);
});

test('every map has ten old shipwrecks, well apart and clear of starts, supplies and caves', () => {
  for (const w of worlds) {
    assert.equal(w.ships.length, 10, w.map.name); assert.equal(new Set(w.ships.map((s) => s.kind)).size, 3);
    for (const a of w.ships) for (const b of w.ships) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 400, `${w.map.name}: wrecks too close`);
    const parts = w.solids.filter((s) => s.ship), near = (p) => Math.min(...parts.map((s) => solidDistance(s, p.x, p.y, p.z)));
    for (const c of w.crates) assert.ok(near(c) > 12, `${w.map.name}: supplies ${near(c)} m from a wreck`);
    for (const n of [2, 3, 4]) for (const p of w.places(n)) assert.ok(near(p) > 60, `${w.map.name}: start ${near(p)} m from a wreck`);
    for (const t of w.tunnels) for (const [x, y, z] of t.pts) assert.ok(near({ x, y, z }) > 12, `${w.map.name}: cave mouth blocked`);
    for (const s of w.ships) for (const p of s.parts) {
      const mid = SHIPS[s.kind], u = (mid.parts[p.part].from + mid.parts[p.part].to) / 2, [, , z] = skinAt(mid, u, 0.5), at = (y) => [0, 1, 2].map((d) => p.origin[d] + p.axes[1][d] * y + p.axes[2][d] * z);
      assert.ok(w.ground(...at(0)) < 0.5, 'she rests on the bottom'); assert.ok(w.ground(...at(mid.top(u))) > mid.top(u) * 0.45, `${w.map.name} ${s.kind}: and is not buried`);
    }
  }
});

test('the freighter lies in two halves with room to sail between; her hull stops a submarine', () => {
  for (const w of worlds) for (const s of w.ships.filter((q) => q.kind === 'freighter' && q.only === undefined)) {
    const across = s.yaw + Math.PI / 2, floor = w.topAt(s.x, s.z), F = [Math.sin(across), Math.cos(across)];
    const go = (along, order, back, high) => { const b = newSub({ x: s.x + Math.sin(s.yaw) * along - F[0] * back, y: floor + high, z: s.z + Math.cos(s.yaw) * along - F[1] * back, yaw: across }); let hit = 0; for (let t = 0; t < 30 / DT; t++) { hit = Math.max(hit, stepSub(b, { o: order, r: 0, v: 0 }, w)); assert.ok(w.sample(b.x, b.y, b.z) > 0); if ((b.x - s.x) * F[0] + (b.z - s.z) * F[1] > 30) return [hit, true]; } return [hit, false]; };
    assert.deepEqual(go(0, 4, 45, 11), [0, true], `${w.map.name}: through the gap`);
    const [hit] = go(-38, 4, 28, 7); assert.ok(hit > 1, `${w.map.name}: ran into the hull (${hit})`);
  }
});

test('the drawn hull of a wreck lies on the solid one', () => {
  for (const w of worlds) for (const s of w.ships) for (const p of s.parts) {
    const ship = SHIPS[s.kind], { from, to } = ship.parts[p.part], own = w.solids.filter((q) => q.ship); let off = 0, n = 0, worst = 0;
    for (let u = from + 0.04; u < to - 0.03; u += 0.02) for (const side of [-1, 1]) for (const v of [0.3, 0.5, 0.7, 0.9]) { const [x, y, z] = skinAt(ship, u, v), at = [0, 1, 2].map((d) => p.origin[d] + p.axes[0][d] * x * side + p.axes[1][d] * y + p.axes[2][d] * z), d = Math.abs(Math.min(...own.map((q) => solidDistance(q, ...at)))); off += d; n++; worst = Math.max(worst, d); }
    if (process.env.SHOW) console.log(w.map.id, s.kind, p.part, (off / n).toFixed(2), worst.toFixed(2)); assert.ok(off / n < 0.6 && worst < 2.2, `${w.map.name} ${s.kind}: ${off / n} on average, ${worst} at worst`);
  }
});

test('the sub behind the menu never touches the ground, on any map', () => {
  for (const w of worlds) for (let a = 0; a < 6.3; a += 0.03) {
    const { sub: s, eye } = w.stageAt(a); let room = 99; for (let d = -13; d <= 13; d += 2) room = Math.min(room, w.sample(s.x + Math.sin(s.yaw) * d, s.y, s.z + Math.cos(s.yaw) * d));
    assert.ok(room > HULL_RADIUS + 2.5, `${w.map.name}: ${room.toFixed(1)} m at ${a.toFixed(2)}`); assert.ok(s.y <= -9 && w.clear(eye, s), w.map.name);
  }
});
