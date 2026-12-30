// Everyone for themselves: matches of three and four.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub, RULES } from '../shared/sim.js';
import { Room } from '../server/room.js';

const worlds = [0, 1, 2, 3].map((i) => new World(i)), world = worlds[0];
const flush = () => new Promise((r) => setImmediate(r));
async function run(room, seconds) { for (let i = 0; i < seconds * 30; i++) { room.step(); await null; } await flush(); }
/** A room with `seats` places and `n` players in it; the match starts by itself when they are the same. */
function melee(seats, n = seats) {
  const log = [], room = new Room('FFA', world, rng(3), false, seats), p = [];
  for (let i = 0; i < n; i++) { log[i] = []; p[i] = room.join('ABCD'[i], (m) => log[i].push(m)); }
  return { room, p, log, last: (i) => log[i].findLast((m) => m.t === 's'), events: (i, e) => log[i].filter((m) => m.t === 'ev' && m.e === e) };
}
/** Open water above the trench, along a line running east. */
const put = (p, east, yaw = 0) => { const at = { x: -440 + east, y: -100, z: -262 }; assert.ok(world.sample(at.x, at.y, at.z) > 10); p.sub = newSub({ ...at, yaw }); };
const sink = async (d, i) => { d.room.hurt(d.p[i], 999, null, 'rock'); await flush(); };

test('start places are apart, in open water, and out of reach of each other\'s sonar', async () => {
  for (const w of worlds) for (const n of [3, 4]) {
    const at = w.places(n); assert.equal(at.length, n); assert.equal(w.places(n), at);
    at.forEach((a, i) => { assert.ok(w.sample(a.x, a.y, a.z) > 14, `map ${w.index}, ${n} players, place ${i}`); at.slice(i + 1).forEach((b) => { assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 500); assert.ok(!w.clear(a, b) || Math.hypot(a.x - b.x, a.z - b.z) > 800); }); });
  }
  for (const w of worlds) for (const n of [3, 4]) {
    const log = [], room = new Room('PING', w, rng(3), false, n); for (let i = 0; i < n; i++) room.join('P' + i, (m) => log.push([i, m])); await run(room, 4.2);
    for (const p of room.players) room.handle(p, { t: 'ping' }); const echoes = log.filter(([, m]) => m.e === 'echo'); assert.equal(echoes.length, n); assert.ok(echoes.every(([, m]) => m.none), `map ${w.index}, ${n} players`);
  }
  assert.equal(world.places(2), world.spawns);
});

test('a game of four waits until it is full, or until the host starts it', async () => {
  const d = melee(4, 3); assert.equal(d.room.phase, 'waiting'); assert.deepEqual([d.room.listing().names.length, d.room.listing().seats, d.room.listing().open], [3, 4, true]);
  d.room.handle(d.p[1], { t: 'start' }); assert.equal(d.room.phase, 'waiting', 'only the host may'); d.room.join('D', () => {}); assert.equal(d.room.phase, 'countdown'); assert.equal(d.room.join('E', () => {}), null);
  const e = melee(4, 1); e.room.handle(e.p[0], { t: 'start' }); assert.equal(e.room.phase, 'waiting', 'not alone');
  const f = melee(4, 3); f.room.drop(f.p[0]); f.room.handle(f.p[1], { t: 'start' }); assert.equal(f.room.phase, 'countdown', 'the next player hosts if the first is away'); assert.equal(f.room.paused, false);
  const at = f.p.map((p) => p.sub); assert.ok(Math.hypot(at[0].x - at[1].x, at[0].z - at[1].z) > 700, 'three players use the places for three'); assert.equal(f.room.join('D', () => {}), null, 'nobody joins a running match');
});

test('someone leaving a filling game frees the seat for another', () => {
  const d = melee(4, 3); d.room.leave(d.p[1]); assert.equal(d.room.phase, 'waiting'); assert.equal(d.events(0, 'left')[0].name, 'B');
  const n = d.room.join('N', () => {}); assert.equal(n.slot, 1); d.room.leave(d.p[0]); assert.equal(d.room.host.slot, 1);
});

test('the last sub afloat wins the round, and two rounds win the match', async () => {
  const d = melee(4);
  for (let round = 1; round <= 2; round++) {
    await run(d.room, 4.2); assert.equal(d.room.phase, 'play'); assert.ok(d.p.every((p) => p.hull === 100));
    await sink(d, 0); assert.equal(d.room.phase, 'play'); await sink(d, 3); assert.equal(d.room.phase, 'play'); assert.deepEqual(d.log[1].findLast((m) => m.t === 'room').players.map((p) => p.afloat), [false, true, true, false]);
    await sink(d, 1); assert.equal(d.room.phase, 'roundEnd'); assert.equal(d.room.lastRound.winner, 2); assert.equal(d.p[2].wins, round); await run(d.room, 6.5);
  }
  assert.equal(d.room.phase, 'matchEnd'); assert.equal(d.room.result.winner, 2);
  for (const i of [0, 1, 2]) { d.room.handle(d.p[i], { t: 'rematch' }); assert.equal(d.room.phase, 'matchEnd'); }
  d.room.leave(d.p[3]); assert.equal(d.room.phase, 'countdown', 'the ones who stayed all agreed'); assert.ok(d.p.slice(0, 3).every((p) => p.wins === 0));
});

test('the last two sinking together is a draw; three-way ties after five rounds too', async () => {
  const d = melee(3); await run(d.room, 4.2); await sink(d, 0); d.room.hurt(d.p[1], 999, null, 'ram'); d.room.hurt(d.p[2], 999, null, 'ram'); await flush();
  assert.equal(d.room.phase, 'roundEnd'); assert.equal(d.room.lastRound.winner, null); assert.ok(d.p.every((p) => p.wins === 0));
  assert.equal(d.room.leader((p) => p.wins), null); d.p[1].wins = 1; assert.equal(d.room.leader((p) => p.wins), 1);
});

test('time up: the strongest hull wins, unless it is shared', async () => {
  const d = melee(3); await run(d.room, 4.2); d.p[0].hull = 60; d.p[1].hull = 80; d.p[2].hull = 80; d.room.timer = 0.1; await run(d.room, 0.3); assert.deepEqual(d.room.lastRound, { winner: null, reason: 'time' });
  const e = melee(3); await run(e.room, 4.2); e.p[0].hull = 60; e.p[2].hull = 70; e.room.timer = 0.1; await run(e.room, 0.3); assert.deepEqual(e.room.lastRound, { winner: 1, reason: 'time' });
});

test('a ping reports every sub it finds, nearest first, and gives the pinger away to all', async () => {
  const d = melee(4); await run(d.room, 4.2); put(d.p[0], 0); put(d.p[1], 170); put(d.p[2], 100); d.room.nature.whales = []; d.room.handle(d.p[0], { t: 'ping' }); await run(d.room, 0.2);
  const [e] = d.events(0, 'echo'); assert.equal(d.events(0, 'echo').length, 1); assert.equal(e.d, 100); assert.deepEqual(e.more.map((c) => c.d), [170]);
  assert.equal(d.last(0).c.filter((c) => c.x !== undefined).length, 2); for (const i of [1, 2, 3]) assert.equal(d.events(i, 'ping').length, 1);
  assert.ok(!d.last(1).c.some((c) => c.id === d.p[2].contactId && c.x !== undefined && d.p[2].exposed > 0), 'one player\'s ping does not light up the others for everyone');
  assert.ok(d.p[0].exposed > 0 && d.p[1].exposed === 0 && d.p[2].exposed === 0);
});

test('torpedoes and mines threaten everyone but their owner, and credit the right player', async () => {
  const d = melee(3); await run(d.room, 4.2); put(d.p[0], 0, Math.PI / 2); put(d.p[1], 110); d.p[1].hull = 10; d.room.handle(d.p[0], { t: 'fire' }); await run(d.room, 7);
  assert.equal(d.p[1].hull, 0); const [s] = d.events(2, 'sunk'); assert.deepEqual([s.slot, s.by, s.why], [1, 0, 'enemy']); assert.equal(d.p[0].stats.hits, 1); assert.equal(d.room.phase, 'play');
  put(d.p[2], 170); d.room.mines.push({ id: 900, owner: 0, x: d.p[2].sub.x, y: -112, z: -262, age: 9 }); await run(d.room, 0.2); assert.ok(d.p[2].hull < 100); assert.equal(d.p[0].hull, 100);
});

test('sunk players watch and cannot act; those still fighting learn nothing extra', async () => {
  const d = melee(4); await run(d.room, 4.2); await sink(d, 0); await run(d.room, 0.2);
  assert.equal(d.last(0).gh, 1); assert.deepEqual(d.last(0).foes.map((f) => f[0]).sort(), [1, 2, 3]); assert.deepEqual(d.last(0).c, []);
  for (const i of [1, 2, 3]) { assert.equal(d.last(i).gh, undefined); assert.deepEqual(d.last(i).foes, []); }
  for (const t of ['fire', 'mine', 'decoy', 'ping', 'mast']) d.room.handle(d.p[0], { t }); await run(d.room, 0.2);
  assert.equal(d.room.torpedoes.length + d.room.mines.length + d.room.decoys.length, 0); assert.equal(d.events(1, 'ping').length, 0);
});

test('a lost connection: the others play on, the sub drifts, and its captain can come back', async () => {
  const d = melee(3); await run(d.room, 5); d.room.handle(d.p[1], { t: 'in', s: 1, o: 5, r: 0, v: 0 }); const clock = d.room.timer; d.room.drop(d.p[1]); assert.equal(d.room.paused, false); assert.equal(d.p[1].input.o, 1);
  await run(d.room, 3); assert.ok(clock - d.room.timer > 2.9); const p = d.room.resume(d.p[1].token, () => {}); assert.equal(p, d.p[1]); assert.equal(d.room.phase, 'play');
  d.room.drop(d.p[1]); await run(d.room, 46); assert.equal(d.room.players[1], null, 'gone for good after 45 s'); assert.equal(d.room.phase, 'play'); assert.equal(d.events(0, 'left').length, 1);
  d.room.drop(d.p[2]); assert.equal(d.room.paused, true, 'with two left it pauses, as in a duel'); assert.ok(d.room.resume(d.p[2].token, () => {})); assert.equal(d.room.paused, false);
  await run(d.room, 3.2); d.room.leave(d.p[2]); assert.equal(d.room.phase, 'matchEnd'); assert.deepEqual(d.room.result, { winner: 0, reason: 'left' });
});

test('leaving with only one sub still afloat ends the round for the rest', async () => {
  const d = melee(3); await run(d.room, 4.2); await sink(d, 0); d.room.leave(d.p[1]); assert.equal(d.room.phase, 'roundEnd'); assert.equal(d.room.lastRound.winner, 2); assert.equal(d.p[2].wins, 1);
  await run(d.room, 6.2); assert.equal(d.room.phase, 'countdown'); assert.equal(d.room.round, 2);
});

test('the radio reports the nearest enemy, and all of them hear the mast', async () => {
  const d = melee(3); await run(d.room, 4.2); const [a, b, c] = d.p, s = world.places(3)[0]; a.sub = newSub({ ...s, y: -9 }); const gap = (q) => Math.hypot(q.sub.x - a.sub.x, q.sub.z - a.sub.z);
  d.room.handle(a, { t: 'mast' }); assert.equal(d.events(1, 'enemymast').length + d.events(2, 'enemymast').length, 2); a.input.o = 1; await run(d.room, RULES.mastTime + 0.5);
  const [r] = d.events(0, 'radio'), near = gap(b) < gap(c) ? b : c; assert.ok(Math.hypot(r.x - near.sub.x, r.z - near.sub.z) <= RULES.radioError + 5);
});

test('sonar labels are never shared', async () => { const d = melee(4); for (let i = 0; i < 200; i++) { d.p[i % 4].contactId = d.room.contactName(); assert.equal(new Set(d.p.map((p) => p.contactId)).size, 4); } });
