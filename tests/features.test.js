// Damage, currents, sea life, darkness and storms, ships on the surface, treasure, missions and the film of the last shot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub, stepSub, RULES, HULLS, HANDLING, DT } from '../shared/sim.js';
import { MISSIONS, TREASURE } from '../shared/options.js';
import { Room } from '../server/room.js';
import { Fleet, crossings } from '../server/fleet.js';
import { treasureSpots } from '../server/quests.js';

const worlds = [0, 1, 2, 3].map((i) => new World(i)), world = worlds[0], flush = () => new Promise((r) => setImmediate(r));
async function run(room, seconds, until = () => false) { for (let i = 0; i < seconds * 30 && !until(); i++) { room.step(); await null; } await flush(); }
function game(n, seats, options = {}, w = world, seed = 3, practice = false) {
  const log = [], room = new Room('NEW', w, rng(seed), practice, seats, options), p = [];
  for (let i = 0; i < n; i++) { log[i] = []; p[i] = room.join('ABCD'[i], (m) => log[i].push(m)); }
  return { room, p, log, last: (i) => log[i].findLast((m) => m.t === 's'), events: (i, e) => log[i].filter((m) => m.t === 'ev' && m.e === e) };
}
const put = (p, east, up = 0, yaw = 0) => { p.sub = newSub({ x: -440 + east, y: -100 + up, z: -262, yaw }); };
const calm = (d) => { d.room.nature.whales = []; };

test('damage: each kind of fault does what it says and is mended in time, sooner when slow', async () => {
  const d = game(2, 2); await run(d.room, 4.2); calm(d); put(d.p[0], 0); put(d.p[1], 900); const p = d.p[0], quiet = d.room.noise(p);
  d.room.random = () => 0; d.room.hurt(p, 30, null, 'enemy'); assert.equal(d.events(0, 'damage').length, 1); assert.equal(p.leak, RULES.leak); assert.ok(d.room.noise(p) > quiet + 0.2, 'a leak is loud');
  const hull = p.hull; await run(d.room, 5); assert.ok(p.hull < hull - 1 && p.hull > hull - 3); assert.ok(d.last(0).fx[0] > 0); await run(d.room, RULES.leak / 2 - 4); assert.equal(p.leak, 0); assert.equal(d.events(0, 'mended').length, 1); assert.equal(d.last(0).fx, undefined);
  p.jam = RULES.jam; p.input = { o: 4, r: 1, v: 0 }; await run(d.room, 3); assert.ok(p.sub.rd < 0.31, 'the rudder hardly moves'); assert.equal(d.last(0).me.jam, 1); assert.equal(d.events(1, 'damage').length, 0, 'the enemy is not told');
  p.hull = 10.05; p.leak = 20; p.input = { o: 1, r: 0, v: 0 }; await run(d.room, 3); assert.ok(p.hull >= 10, 'a leak alone never sinks her');
});

test('currents carry a stopped sub, silently, and page and server agree on them', () => {
  for (const w of worlds) {
    let best = null; for (let x = -900; x < 900; x += 40) for (let z = -900; z < 900; z += 40) for (const y of [-200, -160, -120]) if (w.sample(x, y, z) > 14) { const f = w.flowAt(x, y, z), v = Math.hypot(...f); if (!best || v > best.v) best = { x, y, z, v, f: [...f] }; }
    assert.ok(best.v > 1.5 && best.v < 2, `${w.map.name}: ${best.v} m/s`);
    const a = newSub({ ...best, yaw: 1 }), b = newSub({ ...best, yaw: 1 }), still = Object.assign(newSub({ ...best, yaw: 1 }), { moored: true }); for (let i = 0; i < 120; i++) { stepSub(a, { o: 1, r: 0, v: 0 }, w); stepSub(b, { o: 1, r: 0, v: 0 }, new Proxy(w, {}), DT); stepSub(still, { o: 1, r: 0, v: 0 }, w); }
    assert.ok(Math.hypot(a.x - best.x, a.z - best.z) > 4, 'she drifts'); assert.deepEqual([a.x, a.z], [b.x, b.z]); assert.equal(still.x, best.x, 'a practice target stays put');
    for (const n of [2, 3, 4]) for (const s of w.places(n)) assert.ok(Math.hypot(...w.flowAt(s.x, s.y, s.z)) < 0.2, 'start places are in still water'); assert.deepEqual(w.flowAt(1149, -150, 0), [0, 0]);
  }
  assert.ok(HANDLING.gather > 0);
});

test('a whale shows on sonar like a sub, masks one beside it, and is no target', async () => {
  const d = game(2, 2); await run(d.room, 4.2); put(d.p[0], 0); put(d.p[1], 900); const [w] = d.room.nature.whales; d.room.nature.whales = [w]; Object.assign(w, { x: -300, y: -95, z: -262, wait: 99, steer: { yaw: 0, y: -95, reach: 99 } });
  await run(d.room, 0.3); assert.ok(d.last(0).c.some((c) => c.id === w.contactId)); assert.match(w.contactId, /^S\d\d$/); assert.equal(d.last(0).wh[0][0], w.contactId, 'eyes tell what it is');
  d.room.handle(d.p[0], { t: 'ping' }); const echo = d.events(0, 'echo')[0]; assert.ok(echo.d > 100 && echo.d < 180); const s = { x: w.x + 10, y: w.y, z: w.z }, near = d.room.signal(d.p[0], s, 0.5); w.x += 300; assert.ok(d.room.signal(d.p[0], s, 0.5) > near * 1.9);
  for (const m of worlds) { const r = game(2, 2, {}, m, 8).room; await run(r, 60); for (const q of r.nature.whales) assert.ok(m.sample(q.x, q.y, q.z) > 3 && Math.abs(q.x) < 1140, `${m.map.name}: a whale in the rock`); }
});

test('fish scatter from a fast sub, and that is noticed', async () => {
  const d = game(2, 2); await run(d.room, 4.2); calm(d); const s = world.schools[0], at = { x: s.x, y: s.y, z: s.z, yaw: 0 }; const go = async (speed) => { d.p[0].sub = Object.assign(newSub(at), { speed }); d.p[1].sub = newSub({ ...at, x: s.x + 300, y: -30 }); await run(d.room, 0.4); };
  await go(3); assert.equal(d.events(1, 'fish').length, 0); await go(12); const [f] = d.events(1, 'fish'); assert.ok(Math.abs(f.b + Math.PI / 2) < 0.1); assert.equal(d.events(0, 'fish')[0].b, undefined); assert.equal(d.events(1, 'fish').length, 1, 'once');
});

test('night: a dark sub is seen from half as far as one with its lamp lit; a storm hides noise near the surface', async () => {
  const d = game(2, 2, { time: 'night' }); await run(d.room, 4.2); calm(d); d.room.world = new Proxy(world, { get: (w, k) => (k === 'clear' ? () => true : typeof w[k] === 'function' ? w[k].bind(w) : w[k]) }); put(d.p[0], 0); put(d.p[1], 150);
  d.room.handle(d.p[1], { t: 'lamp', on: true }); await run(d.room, 0.1); assert.equal(d.last(0).foes.length, 1); d.room.handle(d.p[1], { t: 'lamp', on: false }); await run(d.room, 0.1); assert.equal(d.last(0).foes.length, 0);
  const a = game(2, 2).room, b = game(2, 2, { weather: 'storm' }).room, at = (y) => ({ x: d.p[0].sub.x + 200, y, z: d.p[0].sub.z }); for (const r of [a, b]) r.nature.whales = [];
  assert.equal(b.signal(d.p[0], at(-110), 0.5), a.signal(d.p[0], at(-110), 0.5)); assert.ok(b.signal(d.p[0], at(-15), 0.5) < a.signal(d.p[0], at(-15), 0.5) * 0.5);
});

test('periscope: shallow and slow only; shows raised masts far off, and nothing deeper', async () => {
  const d = game(2, 2); await run(d.room, 4.2); calm(d); put(d.p[0], 0); d.room.handle(d.p[0], { t: 'scope' }); assert.equal(d.p[0].scopeUp, false);
  put(d.p[0], 0, 92); put(d.p[1], 700, 91); d.room.handle(d.p[0], { t: 'scope' }); await run(d.room, 0.1); assert.equal(d.p[0].scopeUp, true); assert.deepEqual(d.last(0).pv, []); d.room.handle(d.p[1], { t: 'mast' }); await run(d.room, 0.1); assert.equal(d.last(0).pv[0][0], 1); assert.equal(d.last(1).pv, undefined);
  put(d.p[0], 0); await run(d.room, 0.1); assert.equal(d.p[0].scopeUp, false); assert.equal(d.events(0, 'scope').at(-1).why, 'deep');
});

test('ships: every map has ways across deep enough for them, and the destroyer keeps to deep water', async () => {
  for (const w of worlds) {
    const ways = crossings(w); assert.ok(ways.length >= 4, `${w.map.name}: ${ways.length} ways`);
    for (const r of ways) for (let i = 1; i < r.length; i++) for (let t = 0; t <= 1; t += 0.25) assert.ok(w.roofAt(r[i - 1][0] + (r[i][0] - r[i - 1][0]) * t, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t) < -11, `${w.map.name}: shallow at ${r[i]}`);
    const room = game(2, 2, { ships: 'destroyer' }, w, 5).room; await run(room, 4.2); const [s] = room.fleet.ships; let far = 0; const from = { x: s.x, z: s.z }; for (let i = 0; i < 90 * 30; i++) { room.fleet.step(DT); far = Math.max(far, Math.hypot(s.x - from.x, s.z - from.z)); if (i % 15 === 0) assert.ok(w.roofAt(s.x, s.z) < -9); } assert.ok(far > 150, `${w.map.name}: moved ${far} m`);
  }
});

test('the destroyer finds a loud sub, drops charges on it, and can be sunk with torpedoes', async () => {
  const d = game(2, 2, { ships: 'destroyer' }); await run(d.room, 4.2); calm(d); put(d.p[0], 0, 40); put(d.p[1], 900); const [s] = d.room.fleet.ships; Object.assign(s, { x: d.p[0].sub.x, z: d.p[0].sub.z - 260, yaw: 0, ping: 0, goal: null });
  await run(d.room, 45, () => d.events(0, 'hit').length > 0); assert.ok(d.events(0, 'ping').some((e) => e.ship)); assert.ok(d.events(0, 'charges').length > 0); assert.ok(d.p[0].hull < 100, 'charges hurt'); assert.ok(d.room.fleet.ships.length === 1, 'not the ship that dropped them');
  Object.assign(s, { x: d.p[0].sub.x + 150, z: d.p[0].sub.z, hull: 30, speed: 0, yaw: 0, racks: 99, left: 0 }); s.want = { yaw: 0, speed: 0 }; d.room.fleet.hunt = () => {}; d.p[0].sub = newSub({ x: s.x - 150, y: -14, z: s.z, yaw: Math.PI / 2 }); d.p[0].hull = 100;
  await run(d.room, 0.1); d.room.handle(d.p[0], { t: 'fire' }); await run(d.room, 9); assert.equal(d.room.fleet.ships.length, 0, 'sunk'); assert.equal(d.p[0].stats.ships, 1); assert.equal(d.events(1, 'shipsunk').length, 1);
});

test('convoy: one side guards and the other attacks, turn about; sinking two decides it, so does getting across', async () => {
  const d = game(2, 2, { ships: 'convoy' }); await run(d.room, 4.2); const f = d.room.fleet, guard = f.guard, raider = 1 - guard; assert.ok([0, 1].includes(guard)); assert.equal(f.ships.length, 4);
  assert.equal(f.prey(guard).length, 0); assert.equal(f.prey(raider).length, 4); await run(d.room, 2.5); assert.ok(d.events(raider, 'radio').some((e) => e.ship)); assert.equal(d.events(guard, 'radio').length, 0);
  for (const s of f.ships.filter((q) => q.kind === 'freighter').slice(0, 2)) { s.hull = 1; d.room.explode({ x: s.x, y: -3, z: s.z }, 27, 38, raider); } assert.equal(f.sunk, 2); await run(d.room, 0.1); assert.equal(d.room.phase, 'roundEnd'); assert.deepEqual(d.room.lastRound, { winner: raider, reason: 'convoy' });
  await run(d.room, 10.5); assert.equal(d.room.round, 2); assert.notEqual(d.room.fleet.guard, guard, 'they change places'); for (const s of d.room.fleet.ships) if (s.lead !== undefined) s.lead = 99999; await run(d.room, 0.1); assert.deepEqual(d.room.lastRound, { winner: d.room.fleet.guard, reason: 'convoy' });
  const m = game(3, 3, { ships: 'convoy' }); await run(m.room, 4.2); assert.equal(m.room.fleet.guard, null); assert.equal(m.room.fleet.prey(2).length, 4);
});

test('treasure: fetched at a crawl, banked at home, dropped when sunk, and the sunk come back', async () => {
  for (const w of worlds) assert.ok(treasureSpots(w).length >= 8, `${w.map.name}: ${treasureSpots(w).length} places`);
  const d = game(2, 2, { mode: 'treasure' }); await run(d.room, 4.2); calm(d); const [a, b] = d.p, q = d.room.quest; assert.equal(q.items.length, TREASURE.wins * 2 - 1); const over = (p, at) => { p.sub = newSub({ x: at.x, y: at.y + 10, z: at.z, yaw: 0 }); };
  over(a, q.items[0]); a.sub.speed = 11; await run(d.room, 0.04); assert.equal(q.items[0].by, null, 'too fast'); over(a, q.items[0]); await run(d.room, 0.1); assert.equal(q.items[0].by, 0); assert.equal(d.last(1).ar[0][1], 0, 'nobody is told where it went');
  d.room.hurt(a, 999, b, 'enemy'); await flush(); assert.equal(d.room.phase, 'play'); assert.equal(q.items[0].by, null); assert.equal(d.last(0).gh, undefined, 'no spying meanwhile'); await run(d.room, TREASURE.back + 0.2); assert.equal(a.hull, 100); assert.ok(Math.hypot(a.sub.x - a.home.x, a.sub.z - a.home.z) < 5); assert.equal(d.events(1, 'back').length, 1);
  for (let i = 0; i < TREASURE.wins; i++) { over(b, q.items[i]); await run(d.room, 0.1); assert.equal(q.items[i].by, 1); b.sub = newSub({ ...b.home, yaw: 0 }); await run(d.room, 0.1); } assert.equal(d.room.phase, 'roundEnd'); assert.deepEqual(d.room.lastRound, { winner: 1, reason: 'treasure' });
});

test('computer captains play the treasure hunt too', async () => {
  const d = game(0, 2, { mode: 'treasure', fill: 'normal' }); d.room.addCaptains(); d.room.startMatch(); let banked = 0; const ev = d.room.event.bind(d.room); d.room.event = (m) => { if (m.e === 'banked') banked++; ev(m); }; await run(d.room, 604, () => d.room.phase === 'roundEnd'); assert.ok(banked >= 1, `${banked} artifacts brought home`);
});

test('missions: each can be won and lost, and tried again', async () => {
  for (const [id, m] of Object.entries(MISSIONS)) for (const w of [worlds[0], worlds[3]]) {
    const start = async (seed) => { const d = game(1, 2, { mission: id, fill: 'easy', solo: true }, w, seed); await run(d.room, 4.2); assert.equal(d.room.phase, 'play', id); assert.equal(d.room.here.length, 1 + m.rivals); assert.ok(d.last(0).ms.id === id); assert.ok(w.sample(d.p[0].sub.x, d.p[0].sub.y, d.p[0].sub.z) > 8, `${id} starts in open water`); assert.equal(d.p[0].hull, 100); return d; };
    const d = await start(4), q = d.room.quest, s = d.p[0].sub; for (const r of d.room.here.slice(1)) { r.captain.step = () => {}; r.sub = newSub({ x: 1000, y: -100, z: 1000, yaw: 0 }); } if (d.room.fleet) d.room.fleet.hunt = () => {};
    if (id === 'gauntlet') { assert.ok(Math.hypot(q.goal.x - s.x, q.goal.z - s.z) > 1500); Object.assign(s, q.goal); } if (id === 'minefield') { assert.ok(d.room.mines.length > 50, `${d.room.mines.length} mines`); const m = d.room.mines[0]; Object.assign(s, { x: m.x, y: m.y + 6, z: m.z }); await run(d.room, 0.3); assert.ok(d.p[0].hull < 100, 'a mine goes off beside her'); assert.equal(d.last(0).mn.find((k) => k[4] === 1), undefined, 'none of them is ours'); d.room.mines = []; d.p[0].hull = 100; Object.assign(s, { x: q.from.x + (q.from.x > 0 ? -520 : 520), z: q.from.z }); }
    if (id === 'rescue') { await run(d.room, 5); assert.ok(d.events(0, 'tapping').length > 0); assert.equal(d.last(0).ms.lost, undefined); Object.assign(s, q.lost, { y: q.lost.y + 14 }); } if (id === 'duel') d.room.hurt(d.room.here[1], 999, d.p[0], 'enemy'); if (id === 'wolfpack') for (const f of d.room.fleet.ships.filter((o) => o.kind === 'freighter').slice(0, 2)) { f.hull = 1; d.room.explode({ x: f.x, y: -3, z: f.z }, 27, 38, 0); }
    await run(d.room, 12, () => d.room.phase === 'roundEnd'); assert.equal(d.room.phase, 'roundEnd', id); assert.equal(d.room.lastRound.winner, 0); await run(d.room, 7); assert.equal(d.room.phase, 'matchEnd'); d.room.handle(d.p[0], { t: 'rematch' }); assert.equal(d.room.phase, 'countdown');
    const e = await start(9); e.room.hurt(e.p[0], 999, null, 'rock'); await run(e.room, 0.1); assert.equal(e.room.phase, 'roundEnd'); assert.notEqual(e.room.lastRound.winner, 0); await run(e.room, 8); assert.equal(e.room.phase, 'matchEnd'); e.room.handle(e.p[0], { t: 'rematch' }); assert.equal(e.room.phase, 'countdown', id);
  }
});

test('the last shot is filmed, and shown only when the round is over', async () => {
  const d = game(2, 2); await run(d.room, 4.2); calm(d); put(d.p[0], 0, 0, Math.PI / 2); put(d.p[1], 110); d.p[1].hull = 10; d.room.handle(d.p[0], { t: 'fire' }); await run(d.room, 8, () => d.room.phase === 'roundEnd'); assert.equal(d.events(1, 'replay').length, 0); await run(d.room, 2);
  const [r] = d.events(1, 'replay'); assert.equal(r.slot, 1); assert.equal(r.by, 0); assert.ok(r.frames.length > 20); assert.ok(r.frames[0][2].some((t) => t[0] === r.id)); assert.ok(JSON.stringify(r).length < 60000); assert.ok(d.room.timer > 3, 'and there is time to watch it'); assert.equal(d.p[0].stats.sunk, 1); assert.ok(d.p[0].stats.longest > 60);
  assert.equal(HULLS.destroyer.half, 38);
});

test('a ship that is hit burns where it was hit, and only the side that hit her is shown it', async () => {
  const d = game(2, 2, { ships: 'destroyer' }); await run(d.room, 4.2); calm(d); const [s] = d.room.fleet.ships; d.room.fleet.hunt = () => { s.want = { yaw: s.yaw, speed: 0 }; }; s.speed = 0; put(d.p[1], 900); d.p[0].sub = newSub({ x: s.x + 100, y: -40, z: s.z, yaw: 0 });
  const f = [Math.sin(s.yaw), Math.cos(s.yaw)], hit = (o, side) => d.room.explode({ x: s.x + f[0] * o + f[1] * side * 5, y: -3, z: s.z + f[1] * o - f[0] * side * 5 }, 27, 30, 0);
  hit(20, 1); await run(d.room, 0.2); const [e] = d.events(0, 'shiphit'); assert.deepEqual(e.fires, [[20, 1]]); assert.equal(e.side, 1); assert.equal(d.events(1, 'shiphit').length, 0); assert.deepEqual(d.last(0).sh[0][8], [[20, 1]]);
  hit(-15, -1); hit(-15, -1); hit(-15, -1); await run(d.room, 0.2); const [sunk] = d.events(1, 'shipsunk'); assert.equal(sunk.by, 0); assert.deepEqual(sunk.fires, [[20, 1], [-15, -1]]);
});
