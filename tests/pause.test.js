// Opening the menu stops a game that one person plays alone, and only such a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { Room } from '../server/room.js';

const world = new World(0);
const run = (room, seconds) => { for (let i = 0; i < Math.round(seconds * 30); i++) room.step(); };
function game(options = {}, { people = 1, seats = 2, practice = false } = {}) {
  const log = [], room = new Room('STOP', world, rng(5), practice, seats, options), p = [];
  for (let i = 0; i < people; i++) { p[i] = room.join('ABC'[i], (m) => i || log.push(m), !practice); if (practice) room.handle(p[i], { t: 'ready' }); }
  return { room, p, log, me: p[0], last: () => log.findLast((m) => m.t === 'room') };
}
/** Everything in the sea, as text; ticks go on counting. */
const sea = (r) => JSON.stringify([r.timer, r.time, r.phase, r.here.map((p) => [p.sub, p.hull, p.tubes, p.pingWait, p.captain?.now]), r.torpedoes, r.mines, r.decoys, r.nature.whales, r.fleet?.ships, r.fleet?.charges, r.film.length]);

test('the menu freezes a solo match completely, and a countdown takes it up again', () => {
  const { room, me, last } = game({ solo: true, fill: 'hard', ships: 'convoy' }); assert.equal(room.phase, 'countdown'); run(room, 4.2); assert.equal(room.phase, 'play'); assert.equal(last().alone, true);
  room.handle(me, { t: 'in', s: 1, o: 4, r: 1, v: 0 }); run(room, 3); room.handle(me, { t: 'fire' }); run(room, 1); assert.equal(room.torpedoes.length, 1);
  room.handle(me, { t: 'hold', on: true }); assert.equal(last().held, true); const then = sea(room); room.handle(me, { t: 'fire' }); room.handle(me, { t: 'ping' }); room.handle(me, { t: 'decoy' }); run(room, 90); assert.equal(sea(room), then, 'nothing moves, ages or fires');
  const clock = room.timer; room.handle(me, { t: 'hold', on: false }); assert.equal(last().held, false); assert.equal(room.phase, 'countdown'); assert.ok(Math.abs(room.timer - 3) < 0.01); run(room, 2.9); assert.equal(room.phase, 'countdown'); run(room, 0.3); assert.equal(room.phase, 'play'); assert.ok(clock - room.timer < 0.4, 'no time is lost'); assert.equal(room.round, 1);
  const at = room.torpedoes[0] && { ...room.torpedoes[0] }; run(room, 0.5); if (at && room.torpedoes[0]) assert.notEqual(room.torpedoes[0].z, at.z, 'and it all moves on');
});

test('every kind of game for one can be stopped, but no game with other people', () => {
  for (const d of [game({}, { practice: true }), game({ mission: 'gauntlet' }), game({ solo: true, fill: 'easy', mode: 'treasure' }, { seats: 4 })]) { run(d.room, 5); const { phase } = d.room; d.room.handle(d.me, { t: 'hold', on: true }); assert.equal(d.room.held, true, phase); const then = sea(d.room); run(d.room, 3); assert.equal(sea(d.room), then); d.room.handle(d.me, { t: 'hold', on: false }); run(d.room, 3.2); assert.equal(d.room.phase, phase); }
  const two = game({}, { people: 2 }), mixed = game({ fill: 'easy' }, { people: 2, seats: 3 }), lobby = game({}, { seats: 3 }); if (mixed.room.phase === 'waiting') mixed.room.handle(mixed.me, { t: 'start' }); assert.equal(mixed.room.here.length, 3);
  for (const d of [two, mixed, lobby]) { run(d.room, 5); d.room.handle(d.me, { t: 'hold', on: true }); assert.equal(d.room.held, false); assert.equal(d.last().alone, false); }
  two.room.drop(two.p[1]); two.room.handle(two.me, { t: 'hold', on: true }); assert.equal(two.room.held, false, 'someone who lost the connection still counts');
  for (const on of ['x', 1, {}, undefined]) { const d = game({}, { practice: true }); d.room.handle(d.me, { t: 'hold', on }); assert.equal(d.room.held, false); }
});

test('a page that is reloaded or loses its connection while stopped is not left frozen', () => {
  for (const seats of [2, 4]) {
    const { room, me } = game({ solo: true, fill: 'easy' }, { seats }); run(room, 5); room.handle(me, { t: 'hold', on: true }); const then = room.timer; room.drop(me); run(room, 5); assert.equal(room.timer, then);
    assert.ok(room.resume(me.token, () => {})); assert.ok(!room.held && !room.paused); assert.equal(room.phase, 'countdown'); run(room, 3.2); assert.equal(room.phase, 'play'); assert.ok(then - room.timer < 0.4);
  }
  const { room, me } = game({ solo: true, fill: 'easy' }); run(room, 5); room.handle(me, { t: 'hold', on: true }); room.leave(me); assert.equal(room.here.some((p) => !p.bot), false); assert.equal(room.empty, true);
});

test('the replay of a hit has no gap where the game was stopped', () => {
  const { room, me, log } = game({}, { practice: true }); run(room, 1); const [t] = room.targets(me), s = me.sub; Object.assign(t.sub, { x: s.x + Math.sin(s.yaw) * 130, y: s.y, z: s.z + Math.cos(s.yaw) * 130 }); t.hull = 10; room.nature.step = () => {}; room.world = Object.assign(Object.create(world), { sample: () => 60, clear: () => true, cover: () => 0, reefAt: () => 0, roofAt: () => -200 });
  room.handle(me, { t: 'fire' }); run(room, 3); room.handle(me, { t: 'hold', on: true }); run(room, 60); room.handle(me, { t: 'hold', on: false }); run(room, 14);
  const film = log.find((m) => m.e === 'replay'); assert.ok(film, 'it was hit'); film.frames.forEach(([n], i) => assert.ok(!i || n - film.frames[i - 1][0] <= 3)); assert.ok(film.frames.length > 60);
});
