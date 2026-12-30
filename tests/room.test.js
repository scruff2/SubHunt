import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub, RULES, ORDERS } from '../shared/sim.js';
import { Room } from '../server/room.js';

const world = new World(0);
const flush = () => new Promise((r) => setImmediate(r));
async function run(room, seconds) { for (let i = 0; i < seconds * 30; i++) { room.step(); await null; } await flush(); }
function duel() {
  const log = [[], []], room = new Room('TEST', world, rng(3));
  const a = room.join('A', (m) => log[0].push(m)), b = room.join('B', (m) => log[1].push(m));
  const last = (i) => log[i].findLast((m) => m.t === 's');
  const events = (i, e) => log[i].filter((m) => m.t === 'ev' && m.e === e);
  return { room, a, b, log, last, events };
}
/** Puts both subs in open water above the trench, `gap` metres apart, A facing B. */
function faceOff(d, gap) {
  const [x, z] = [-440, -262];
  d.a.sub = newSub({ x, y: -100, z, yaw: Math.PI / 2 }); d.b.sub = newSub({ x: x + gap, y: -100, z, yaw: 0 });
  assert.ok(world.clear(d.a.sub, d.b.sub) && world.sample(x + gap, -100, z) > 10);
}

test('a match starts when the second player joins, after a countdown', async () => {
  const d = duel(); assert.equal(d.room.phase, 'countdown'); assert.equal(d.room.join('C', () => {}), null);
  await run(d.room, 4.2); assert.equal(d.room.phase, 'play');
});

test('a silent enemy across the map is never revealed in the data sent to a player', async () => {
  const d = duel(); await run(d.room, 4.2); d.b.sub.x += 3.21; await run(d.room, 2);
  const s = d.last(0); assert.deepEqual(s.foes, []); assert.equal(s.gh, undefined); assert.deepEqual(s.c, []);
  assert.ok(!JSON.stringify(s).includes(String(Math.round(d.b.sub.x * 100) / 100)));
});

test('sonar: silent is unheard, half gives a bearing, flank a track; own speed deafens', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 170);
  d.b.sub.x += 0; const at = (speed) => { d.b.sub.speed = speed; return d.room.signal(d.a, d.b.sub, d.room.noise(d.b)); };
  assert.ok(at(ORDERS[2].speed) < 1, `silent ${at(ORDERS[2].speed)}`); const half = at(ORDERS[3].speed); assert.ok(half > 1 && half < 1.7, `half ${half}`); assert.ok(at(ORDERS[5].speed) > 1.7);
  const quiet = at(8); d.a.sub.speed = ORDERS[5].speed; assert.ok(at(8) < quiet * 0.5);
});

test('ping shows the enemy to you and you to the enemy', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 170); d.b.sub.x += 0;
  d.room.handle(d.a, { t: 'ping' }); await run(d.room, 0.3);
  const [echo] = d.events(0, 'echo'), A = d.a.sub, B = d.b.sub; assert.equal(d.events(0, 'echo').length, 1); assert.ok(Math.abs(Math.sin(echo.b - Math.atan2(B.x - A.x, B.z - A.z))) < 0.05 && !echo.none, 'reports the bearing to the enemy'); assert.ok(d.last(0).c[0].x !== undefined); assert.ok(d.last(1).c[0].x !== undefined);
  d.room.handle(d.a, { t: 'ping' }); assert.equal(d.events(0, 'ping').length, 1, 'cooldown');
});

test('a ping that misses says so, and gives nothing else away', async () => {
  const d = duel(); await run(d.room, 4.2); d.room.handle(d.a, { t: 'ping' }); await run(d.room, 0.3);
  assert.ok(Math.hypot(d.a.sub.x - d.b.sub.x, d.a.sub.z - d.b.sub.z) > 620); assert.deepEqual(d.events(0, 'echo'), [{ t: 'ev', e: 'echo', none: true }]);
});

test('torpedoes hit, sink, and win the round; two rounds win the match', async () => {
  const d = duel();
  for (let round = 0; round < 2; round++) {
    await run(d.room, 4.2);
    for (let shot = 0; shot < 4 && d.b.hull > 0; shot++) { faceOff(d, 110); d.a.tubes = [0, 0]; d.room.handle(d.a, { t: 'fire' }); await run(d.room, 6); }
    assert.equal(d.b.hull, 0); assert.equal(d.a.hull, 100); assert.equal(d.a.wins, round + 1);
    await run(d.room, 6.5);
  }
  assert.equal(d.room.phase, 'matchEnd'); assert.equal(d.room.result.winner, 0);
  d.room.handle(d.a, { t: 'rematch' }); assert.equal(d.room.phase, 'matchEnd');
  d.room.handle(d.b, { t: 'rematch' }); assert.equal(d.room.phase, 'countdown'); assert.equal(d.a.wins, 0);
});

test('torpedoes run at a realistic speed for 40 seconds, and clear the bow of a fast sub', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 110); d.a.sub.speed = ORDERS[5].speed; d.room.world = { sample: () => 99, clear: () => false, cover: () => 0, normal() {}, sandAt: () => 0, crates: [], schools: [] }; d.room.nature.whales = [];
  d.room.handle(d.a, { t: 'in', s: 1, o: 5, r: 0, v: 0 }); d.b.sub = newSub({ x: 0, y: -100, z: 500, yaw: 0 }); d.room.handle(d.a, { t: 'fire' });
  const t = d.room.torpedoes[0], x0 = t.x; let gap = 99;
  for (let i = 0; i < 60; i++) { d.room.simulate(1 / 30); gap = Math.min(gap, t.x - d.a.sub.x); }
  assert.ok(gap > 14.5, `bow clearance ${gap}`); const x2 = t.x; for (let i = 0; i < 300; i++) d.room.simulate(1 / 30);
  const knots = (t.x - x2) / 10 * 1.944; assert.ok(knots > 45 && knots < 60, `${knots} knots`);
  let secs = 12; while (d.room.torpedoes.length && secs < 60) { d.room.simulate(1 / 30); secs += 1 / 30; }
  assert.ok(Math.abs(secs - 40) < 0.5 && t.x - x0 > 1000, `${secs}s ${t.x - x0}m`);
});

test('a decoy draws a torpedo off a silent sub', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 130);
  d.room.decoys.push({ id: 99, owner: 1, x: d.b.sub.x - 30, y: -100, z: d.b.sub.z + 34, age: 0, contactId: 'S99' });
  d.room.handle(d.a, { t: 'fire' }); await run(d.room, 5);
  assert.ok(d.b.hull > 80, `hull ${d.b.hull}`); assert.equal(d.room.decoys.length, 0);
});

test('mines ignore their owner, hurt the enemy, and chain', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 170);
  d.room.handle(d.a, { t: 'mine' }); await run(d.room, 4); assert.equal(d.a.hull, 100); assert.equal(d.room.mines.length, 1);
  const m = d.room.mines[0]; d.room.mines.push({ ...m, id: 77, y: m.y + 25 });
  d.a.sub.x -= 60; d.b.sub = newSub({ x: m.x, y: m.y - 14, z: m.z, yaw: 0 }); await run(d.room, 0.2);
  assert.ok(d.b.hull > 60 && d.b.hull < 70, `hull ${d.b.hull}`); assert.equal(d.room.mines.length, 0); assert.equal(d.events(0, 'boom').length, 2);
});

test('ammunition runs out and supplies refill it', async () => {
  const d = duel(); await run(d.room, 4.2);
  for (let i = 0; i < 12; i++) { d.room.handle(d.a, { t: 'fire' }); await run(d.room, 3.2); }
  assert.equal(d.a.stats.fired, RULES.reserve + RULES.tubes); assert.deepEqual(d.a.tubes, [-1, -1]);
  const c = d.room.crates[0]; d.a.sub = newSub({ ...c, yaw: 0 }); d.a.hull = 40; await run(d.room, 0.1);
  assert.equal(d.a.hull, 65); assert.ok(d.a.tubes.every((t) => t > 0)); assert.ok(c.wait > 0);
});

test('deep water crushes, and running aground is announced but harmless', async () => {
  const d = duel(); await run(d.room, 4.2);
  const bar = world.map.sandbars[0].pts[1];
  d.a.sub = { ...newSub({ x: bar[0], y: -24, z: bar[1] - 90, yaw: 0 }), speed: ORDERS[4].speed }; d.room.handle(d.a, { t: 'in', s: 1, o: 4, r: 0, v: 0 });
  await run(d.room, 14); assert.equal(d.events(0, 'aground').length, 1); assert.equal(d.a.hull, 100);
  assert.ok(d.last(0).me.stuck > 0);
  const deep = new Room('DEEP', new World(1), rng(4)), p = deep.join('A', () => {});
  p.sub = newSub({ x: 440, y: -270, z: 0, yaw: 0 }); assert.ok(deep.world.sample(440, -270, 0) > 4);
  await run(deep, 5); assert.ok(p.hull < 80 && p.hull > 40, `hull ${p.hull}`);
});

test('time running out exposes both subs, then the healthier one wins', async () => {
  const d = duel(); await run(d.room, 4.2); d.b.hull = 60; d.room.timer = RULES.sweepTime + 0.5;
  await run(d.room, 1); assert.equal(d.events(0, 'sweep').length, 1); assert.ok(d.last(0).c[0].x !== undefined && d.last(1).c[0].x !== undefined);
  await run(d.room, RULES.sweepTime); assert.equal(d.room.phase, 'roundEnd'); assert.deepEqual(d.room.lastRound, { winner: 0, reason: 'time' });
});

test('a dropped player can come back; if not, the other wins', async () => {
  const d = duel(); await run(d.room, 10); const left = d.room.timer;
  d.room.drop(d.b); await run(d.room, 20); assert.equal(d.room.timer, left, 'clock stops');
  assert.ok(d.room.resume(d.b.token, () => {})); await run(d.room, 3.1); assert.equal(d.room.phase, 'play'); assert.ok(left - d.room.timer < 0.5);
  d.room.drop(d.b); await run(d.room, 46); assert.equal(d.room.phase, 'matchEnd'); assert.deepEqual(d.room.result, { winner: 0, reason: 'left' });
  d.room.handle(d.a, { t: 'wait' }); assert.equal(d.room.phase, 'waiting'); assert.ok(d.room.join('C', () => {}));
});

test('reloading the page while waiting or after a match keeps your seat', async () => {
  const room = new Room('WAIT', world, rng(5)), a = room.join('A', () => {}); await run(room, 1);
  room.drop(a); await run(room, 5); assert.ok(room.resume(a.token, () => {})); assert.equal(room.phase, 'waiting');
  room.drop(a); const b = room.join('B', () => {}); assert.ok(b.slot === 1 && room.paused, 'match waits for the absent host');
  room.resume(a.token, () => {}); await run(room, 4.2); assert.equal(room.phase, 'play');
  const lone = new Room('LONE', world, rng(5)), c = lone.join('C', () => {}); lone.drop(c); await run(lone, 46); assert.equal(lone.players[0], null);
});

test('subs cannot pass through each other, and ramming hurts both', async () => {
  const d = duel(); await run(d.room, 4.2); faceOff(d, 60); d.a.sub.speed = ORDERS[5].speed; d.room.handle(d.a, { t: 'in', s: 1, o: 5, r: 0, v: 0 });
  let closest = 99; for (let i = 0; i < 150; i++) { d.room.step(); closest = Math.min(closest, Math.hypot(d.a.sub.x - d.b.sub.x, d.a.sub.y - d.b.sub.y, d.a.sub.z - d.b.sub.z)); }
  assert.ok(closest > 5, `closest ${closest}`); assert.ok(d.a.hull < 95 && d.b.hull < 95 && d.a.hull > 40, `${d.a.hull} ${d.b.hull}`); assert.ok(d.events(0, 'rammed').length && d.events(1, 'rammed').length);
});

test('practice: a new target appears near the player anywhere on the map', () => {
  for (const [x, z] of [[950, 300], [-300, -950], [900, 700]]) {
    const room = new Room('FAR', world, rng(5), true), p = room.join('A', () => {}), q = room.players[1]; p.sub = newSub({ x, y: Math.max(-40, world.topAt(x, z) + 25), z, yaw: 0 });
    for (let n = 0; n < 10; n++) { room.placeTarget(q, p); const d = Math.hypot(q.sub.x - x, q.sub.z - z); assert.ok(d < 305 && world.clear(p.sub, q.sub), `${x}, ${z}: ${d} m away`); }
  }
});

const solo = [world, new World(1), new World(2), new World(3)];
test('practice: a still, harmless target near the bow, replaced after it is sunk', async () => {
  for (let map = 0; map < 4; map++) for (let seed = 1; seed < 12; seed++) {
    const log = [], room = new Room('SOLO', solo[map], rng(seed), true), p = room.join('A', (m) => log.push(m)), q = room.players[1];
    const events = (e) => log.filter((m) => m.t === 'ev' && m.e === e).length, d = Math.hypot(q.sub.x - p.sub.x, q.sub.z - p.sub.z);
    assert.equal(room.phase, 'practice'); assert.ok(d >= 185 && d <= 305 && room.world.clear(p.sub, q.sub), `map ${map} seed ${seed}: ${d}`);
    const at = { ...q.sub }; await run(room, 5); assert.deepEqual([q.sub.x, q.sub.y, q.sub.z], [at.x, at.y, at.z]);
    room.handle(p, { t: 'ping' }); assert.equal(events('echo'), 1); assert.ok(!log.find((m) => m.e === 'echo').none);
    if (seed > 1) continue;
    for (let shot = 0; shot < 6 && q.hull > 0; shot++) { p.sub = newSub({ ...p.sub, yaw: Math.atan2(q.sub.x - p.sub.x, q.sub.z - p.sub.z) }); p.exposed = 0; q.exposed = 5; p.tubes = [0, 0]; await run(room, 0.7); room.handle(p, { t: 'fire' }); await run(room, 13); if (events('sunk')) break; }
    assert.equal(events('sunk'), 1, `map ${map}`); assert.ok(events('target') >= 1); assert.equal(p.hull, 100); await run(room, 8.5);
    assert.equal(events('newtarget'), 1); assert.equal(q.hull, 100); assert.equal(room.phase, 'practice');
    room.drop(p); assert.ok(room.empty, 'room can be cleaned up'); assert.ok(room.resume(p.token, () => {}));
  }
});

test('radio mast: needs shallow and slow, takes 10 s, gives a rough position and shows the enemy a bearing', async () => {
  const d = duel(); await run(d.room, 4.2); const A = d.a, B = d.b, put = (s, x, z, y) => { Object.assign(s, newSub({ x, y, z, yaw: 0 })); };
  const [p, q] = world.spawns, top = -9; put(B.sub, q.x, q.z, q.y); B.input.o = 1;
  put(A.sub, p.x, p.z, -40); d.room.handle(A, { t: 'mast' }); assert.equal(A.mastUp, false, 'too deep');
  put(A.sub, p.x, p.z, top); A.sub.speed = ORDERS[4].speed; d.room.handle(A, { t: 'mast' }); assert.equal(A.mastUp, false, 'too fast');
  A.sub.speed = 0; await run(d.room, 0.2); assert.equal(d.last(1).c.length, 0, 'B hears nothing at first');
  d.room.handle(A, { t: 'mast' }); assert.equal(A.mastUp, true); assert.equal(d.events(1, 'enemymast').length, 1);
  await run(d.room, 1.5); const c = d.last(1).c[0], real = Math.atan2(A.sub.x - B.sub.x, A.sub.z - B.sub.z);
  assert.ok(c && c.x === undefined, 'a bearing, never a position'); assert.ok(Math.abs(Math.sin((c.b - real) / 2)) < 0.1);
  await run(d.room, 7.5); assert.equal(d.events(0, 'radio').length, 0); await run(d.room, 1.5);
  const [r] = d.events(0, 'radio'), miss = Math.hypot(r.x - B.sub.x, r.z - B.sub.z); assert.ok(miss <= RULES.radioRadius, `${miss}`); assert.ok(!('y' in r));
  assert.equal(A.mastUp, false); d.room.handle(A, { t: 'mast' }); assert.equal(A.mastUp, false, 'cools down'); await run(d.room, 1.5); assert.equal(d.last(1).c.length, 0, 'bearing is gone');
  await run(d.room, 19); d.room.handle(A, { t: 'mast' }); assert.equal(A.mastUp, true); A.sub.speed = 8; await run(d.room, 0.1);
  assert.equal(A.mastUp, false, 'speeding up lowers it'); assert.equal(d.events(0, 'mastdown').at(-1).why, 'fast'); assert.equal(d.events(0, 'radio').length, 1);
});

test('junk input is harmless', async () => {
  const d = duel(); await run(d.room, 4.2);
  for (const m of [{ t: 'in' }, { t: 'in', o: 1e9, r: 'x', v: NaN, s: {} }, { t: 'constructor' }, { t: '__proto__' }, {}, { t: 'in', o: -5, r: null }]) d.room.handle(d.a, m);
  await run(d.room, 1); assert.ok(Number.isFinite(d.a.sub.x));
});
