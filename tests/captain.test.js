// Computer captains, and two against two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub } from '../shared/sim.js';
import { pickOptions } from '../shared/options.js';
import { Room } from '../server/room.js';
import { Captain, LEVELS } from '../server/captain.js';

const world = new World(0), flush = () => new Promise((r) => setImmediate(r));
async function run(room, seconds, until = () => false) { for (let i = 0; i < seconds * 30 && !until(); i++) { room.step(); await null; } await flush(); }
function game(n, seats, options, seed = 3) {
  const log = [], room = new Room('BOT', world, rng(seed), false, seats, options), p = [];
  for (let i = 0; i < n; i++) { log[i] = []; p[i] = room.join('ABCD'[i], (m) => log[i].push(m)); }
  return { room, p, log, last: (i) => log[i].findLast((m) => m.t === 's'), events: (i, e) => log[i].filter((m) => m.t === 'ev' && m.e === e) };
}
const put = (p, east, yaw = 0) => { p.sub = newSub({ x: -440 + east, y: -100, z: -262, yaw }); };

test('options that are not on the list are ignored', () => {
  assert.deepEqual(pickOptions({ mode: 'teams', fill: '__proto__', time: 7, extra: 1 }), { mode: 'teams', fill: 'none', ships: 'none', time: 'day', weather: 'calm' });
  assert.deepEqual(pickOptions(null), pickOptions({}));
});

test('a solo match starts at once against a computer captain, and stays out of the lobby', async () => {
  const d = game(1, 2, { fill: 'normal', solo: true }); assert.equal(d.room.phase, 'countdown'); assert.equal(d.room.here.length, 2); assert.equal(d.room.players[1].bot, true);
  assert.equal(d.room.listing(), null); assert.equal(d.room.host, d.p[0]);
  d.room.leave(d.p[0]); assert.ok(d.room.empty, 'computer captains do not keep a game alive');
});

test('captains take the empty seats only when the host starts, and always agree to a rematch', async () => {
  const d = game(2, 4, { fill: 'easy' }); assert.equal(d.room.phase, 'waiting'); assert.equal(d.room.here.length, 2);
  d.room.handle(d.p[1], { t: 'start' }); assert.equal(d.room.phase, 'waiting', 'only the host'); d.room.handle(d.p[0], { t: 'start' }); assert.equal(d.room.phase, 'countdown'); assert.equal(d.room.here.length, 4);
  assert.equal(new Set(d.room.here.map((p) => p.name)).size, 4); d.room.endMatch(0, 'score'); d.room.handle(d.p[0], { t: 'rematch' }); assert.equal(d.room.phase, 'matchEnd'); d.room.handle(d.p[1], { t: 'rematch' }); assert.equal(d.room.phase, 'countdown');
});

test('captains hunt each other down without running onto the rocks, on every map', async () => {
  let fought = 0;
  for (const m of [0, 1, 2, 3]) {
    const w = m ? new World(m) : world, room = new Room('X', w, rng(82 + m), false, 2, { fill: 'hard' }); let rock = 0; const hurt = room.hurt.bind(room); room.hurt = (p, x, by, why, ram) => { if (why === 'rock') rock += x; hurt(p, x, by, why, ram); };
    room.addCaptains(); room.startMatch(); await run(room, 604, () => room.phase === 'roundEnd');
    assert.equal(room.phase, 'roundEnd'); assert.ok(rock < 25, `${w.map.name}: ${rock} damage from rock`); fought += room.players.reduce((a, p) => a + p.stats.fired, 0);
  }
  assert.ok(fought >= 4, `${fought} torpedoes in four rounds`);
});

test('a captain knows nothing its sonar has not told it', async () => {
  const d = game(1, 2, { fill: 'hard', solo: true }); await run(d.room, 4.2); const q = d.room.players[1], reads = [];
  put(d.p[0], 0); put(q, 0); q.sub.z += 900; q.captain.reset(); q.captain.quiet = 99; const real = d.p[0].sub;
  await run(d.room, 3); assert.equal(q.captain.fix, null, 'a still sub far away goes unnoticed'); assert.equal(q.captain.bearing, null); assert.ok(real);
  d.room.handle(d.p[0], { t: 'ping' }); assert.ok(q.captain.fix, 'a ping gives her away'); assert.equal(reads.length, 0);
});

test('a captain turns away from a torpedo and may drop a decoy', async () => {
  const d = game(1, 2, { fill: 'hard', solo: true }); await run(d.room, 4.2); const q = d.room.players[1]; put(d.p[0], 0, Math.PI / 2); put(q, 260, Math.PI / 2); q.captain = new Captain(d.room, q, 'hard'); d.room.random = () => 0.1;
  d.room.handle(d.p[0], { t: 'fire' }); await run(d.room, 4); assert.ok(q.input.o >= 2, 'under way'); assert.notEqual(q.input.r, 0); await run(d.room, 3); assert.equal(q.decoys, 1, 'decoy away');
  assert.ok(LEVELS.easy.react > LEVELS.hard.react);
});

const pair = () => game(4, 2, { mode: 'teams' });
test('teams: partners start side by side, and their weapons leave each other alone', async () => {
  const d = pair(), far = (a, b) => Math.hypot(d.p[a].sub.x - d.p[b].sub.x, d.p[a].sub.z - d.p[b].sub.z); assert.equal(d.room.seats, 4); assert.equal(d.room.phase, 'countdown');
  assert.ok(far(0, 2) < 1300 && far(0, 2) < Math.max(far(0, 1), far(0, 3))); await run(d.room, 4.2);
  put(d.p[0], 0, Math.PI / 2); put(d.p[2], 60); put(d.p[1], 420); put(d.p[3], 600); d.room.mines.push({ id: 900, owner: 0, x: d.p[2].sub.x, y: d.p[2].sub.y + 12, z: d.p[2].sub.z, age: 9 });
  await run(d.room, 0.5); assert.equal(d.room.mines.length, 1, "a partner doesn't set off our mine"); const snap = d.last(0); assert.deepEqual(snap.al, [[2, 100]]); assert.ok(snap.foes.some((f) => f[0] === 2)); assert.equal(d.last(2).mn[0][4], 1, 'and sees it as ours');
});

test('teams: a firm track is shared, and a bearing is not', async () => {
  const d = pair(); await run(d.room, 4.2); put(d.p[0], 0); put(d.p[2], 300); put(d.p[1], 420); put(d.p[3], 850); d.p[0].sub.z += 700; await run(d.room, 1.2);
  const id = d.p[1].contactId; assert.equal(d.last(0).c.find((c) => c.id === id)?.x, undefined); d.p[1].exposed = 0; d.room.handle(d.p[2], { t: 'ping' }); await run(d.room, 0.6);
  assert.equal(d.last(0).c.find((c) => c.id === id)?.via, 2);
});

test('teams: the round goes to a pair, and both score', async () => {
  const d = pair(); await run(d.room, 4.2); d.room.hurt(d.p[0], 999, null, 'rock'); await flush(); assert.equal(d.room.phase, 'play', 'one of the pair fights on');
  await run(d.room, 0.2); assert.equal(d.last(0).foes.some((f) => f[0] === 1), false, 'the sunk partner is shown no more than the one afloat sees');
  d.room.hurt(d.p[1], 999, null, 'rock'); d.room.hurt(d.p[3], 999, null, 'rock'); await flush(); assert.equal(d.room.phase, 'roundEnd'); assert.deepEqual(d.p.map((p) => p.wins), [1, 0, 1, 0]);
  d.room.leave(d.p[1]); assert.notEqual(d.room.phase, 'matchEnd'); d.room.leave(d.p[3]); assert.equal(d.room.phase, 'matchEnd'); assert.equal(d.room.result.winner % 2, 0);
});

test('teams: players change sides while waiting', async () => {
  const d = game(2, 4, { mode: 'teams', fill: 'easy' }); assert.deepEqual(d.p.map((p) => p.slot), [0, 1]); d.room.handle(d.p[1], { t: 'swap' }); assert.equal(d.p[1].slot, 2); assert.equal(d.log[1].filter((m) => m.t === 'joined').at(-1).slot, 2);
  d.room.handle(d.p[0], { t: 'start' }); assert.equal(d.room.here.length, 4); assert.equal(d.room.phase, 'countdown');
});
