// The listening station: what shows on the waterfall, what the crew make of it, and working out the distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub } from '../shared/sim.js';
import { Room } from '../server/room.js';
import { BINS, EVERY, point, listen, astern } from '../server/listen.js';
import { Plot } from '../public/js/plot.js';

const world = new World(0);
async function run(room, seconds) { for (let i = 0; i < seconds * 30; i++) { room.step(); await null; } }
/** A match with everything still and in clear water, so that only distance and noise count. */
async function game(n = 2, options = {}) {
  const log = [], room = new Room('EAR', world, rng(3), false, n, options), p = []; for (let i = 0; i < n; i++) { log[i] = []; p[i] = room.join('ABCD'[i], (m) => log[i].push(m)); }
  await run(room, 4.2); room.nature.whales = []; room.nature.step = () => {}; if (room.fleet) room.fleet.step = () => {}; room.world = Object.assign(Object.create(world), { clear: () => true, cover: () => 0 });
  p.forEach((q, i) => { q.sub = newSub({ x: 0, y: -60, z: -900 + i * 1800, yaw: 0 }); q.input = { o: 1, r: 0, v: 0 }; }); return { room, p, log, last: (i, f) => log[i].findLast((m) => m.t === 's' && m[f] !== undefined)?.[f] };
}
const lines = (d, i, n = 12) => { const sum = Array(BINS).fill(0); for (let k = 0; k < n; k++) [...listen(d.room, d.p[i]).wf].forEach((c, b) => (sum[b] += parseInt(c, 36) / n)); return sum; };
const bin = (yaw) => ((Math.round((-yaw / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS, usual = (l) => [...l].sort((a, b) => a - b)[BINS >> 1];
const place = (q, from, b, d, speed = 0) => { q.sub = newSub({ x: from.sub.x + Math.sin(b) * d, y: from.sub.y, z: from.sub.z + Math.cos(b) * d, yaw: b + 1.5 }); q.sub.speed = speed; };

test('the waterfall is loudest where the sound comes from, and names nobody', async () => {
  const d = await game(), [a, b] = d.p; place(b, a, 1.2, 350, 7); const l = lines(d, 0), top = l.indexOf(Math.max(...l)); assert.ok(Math.abs(top - bin(1.2)) <= 2, `${top}, not ${bin(1.2)}`); assert.ok(l[top] > usual(l) * 2);
  await run(d.room, 0.5); const m = d.log[0].findLast((q) => q.wf); assert.match(m.wf, new RegExp(`^[0-9a-z]{${BINS}}$`)); assert.equal(m.bm, undefined); assert.ok(d.log[0].filter((q) => q.wf).every((q) => q.k % EVERY === 0));
  assert.equal(m.foes.length, 0, 'she is well out of sight'); assert.ok(!JSON.stringify([m.wf]).includes(b.contactId));
});

test('quiet, distance, our own speed and our own propeller all hide a sound', async () => {
  const d = await game(), [a, b] = d.p, over = (angle, far, speed, own = 0) => { a.sub.speed = own; place(b, a, angle, far, speed); const l = lines(d, 0); return Math.max(...[-1, 0, 1].map((k) => l[(bin(angle) + k + BINS) % BINS])) - usual(l); };
  const loud = over(1, 300, 7); assert.ok(loud > 6); assert.ok(over(1, 300, 0) < 2, 'stopped, she makes no trace'); assert.ok(over(1, 900, 7) < 2, 'too far'); assert.ok(over(1, 300, 7, 15.4) < loud * 0.6, 'deafened by speed'); assert.ok(over(Math.PI, 300, 7) < 1, 'dead astern');
  a.sub.speed = 0; assert.ok(astern(a, a.sub.yaw + Math.PI) < 0.1 && astern(a, a.sub.yaw) === 1);
});

test('the crew name each kind of sound once they have listened long enough, and a decoy fools them', async () => {
  const d = await game(2, { ships: 'convoy' }), [a, b] = d.p, r = d.room, at = (o, q, far = 200) => Object.assign(o, { x: a.sub.x + Math.sin(q) * far, z: a.sub.z + Math.cos(q) * far }), ship = (k) => r.fleet.ships.find((s) => s.kind === k), far = r.fleet.ships.map((s) => Object.assign(s, { x: 1100, z: 1100 })); assert.ok(far.length > 2);
  const hear = (q, seconds = 9) => { r.handle(a, { t: 'listen', b: q }); const out = []; for (let i = 0; i < seconds * 5; i++) out.push(listen(r, a).bm); return out; };
  place(b, a, 1.2, 200, 7); let h = hear(1.2); assert.equal(h[0].w, undefined, 'not at once'); assert.equal(h.at(-1).w, 'sub'); assert.equal(h.at(-1).v, 2); assert.ok(Math.abs(h.at(-1).b - 1.2) < 0.1);
  b.sub.x = b.sub.z = 1100; at(ship('freighter'), -1); assert.equal(hear(-1).at(-1).w, 'freighter'); ship('freighter').x = 1100; at(ship('destroyer'), -1); assert.equal(hear(-1).at(-1).w, 'destroyer'); ship('destroyer').x = 1100;
  r.nature.whales = [{ i: 0, speed: 2, y: -60, contactId: 'S99', ...at({}, 0.5, 120) }]; r.nature.mask = () => 1; assert.equal(hear(0.5, 14).at(-1).w, 'whale'); r.nature.whales = [];
  r.torpedoes.push({ id: 900, owner: 1, y: -60, yaw: 0, pitch: 0, ...at({}, 0.2, 300) }); assert.equal(hear(0.2, 1)[0].w, 'torpedo', 'nobody mistakes one of those'); r.torpedoes = [];
  place(b, a, 1.2, 200, 7); hear(1.2); b.fireWait = 0; r.random = () => 0; r.handle(b, { t: 'decoy' }); assert.equal(a.ear.lock.key, 'd' + r.decoys[0].id, 'the trace may go with the decoy'); assert.equal(listen(r, a).bm.w, 'sub');
  assert.equal(hear(2.6, 1)[0].n, undefined, 'nothing there'); r.handle(a, { t: 'listen', b: null }); assert.equal(listen(r, a).bm, undefined); for (const bad of ['x', {}, NaN, undefined]) r.handle(a, { t: 'listen', b: bad }); assert.equal(a.ear.aim, null);
  hear(1.2, 1); r.decoys = []; for (let i = 0; i < 40; i++) listen(r, a); assert.ok(a.ear.lock === null || a.ear.lock.key === 'p1', 'a sound that stops is let go');
});

test('explosions, pings and tapping mark the waterfall for a moment', async () => {
  const d = await game(), [a] = d.p; const calm = usual(lines(d, 0)); d.room.explode({ x: a.sub.x + 400, y: -40, z: a.sub.z }, 27, 1, null); const l = lines(d, 0, 2); assert.ok(l[bin(Math.PI / 2)] > calm + 12); assert.ok(Math.max(...lines(d, 0, 12).slice(0)) < 36); assert.ok(lines(d, 0, 3)[bin(Math.PI / 2)] < calm + 3, 'and fade');
  d.room.handle(a, { t: 'ping' }); assert.ok(usual(lines(d, 0, 1)) > calm + 12, 'our own ping fills it');
});

test('the distance can only be found by turning, and is then right to within what is claimed', () => {
  const rnd = rng(5), noise = () => (rnd() + rnd() + rnd() - 1.5) * 2;
  const trial = ([tx, tz, vx, vz], legs) => { const p = new Plot(); let t = 0, x = 0, z = 0, f = null, wrong = 0, seen = 0; for (const [long, ox, oz] of legs) for (let i = 0; i < long * 5; i++) { t += 0.2; x += ox * 0.2; z += oz * 0.2; const a = tx + vx * t, b = tz + vz * t; p.add(t, x, z, Math.atan2(a - x, b - z) + noise() * 0.025, 0.025); if (i % 5 === 0 && (f = p.solve(t))) { seen++; if (Math.hypot(f.x - a, f.z - b) > 2.5 * f.err + 10) wrong++; } } return { f, seen, wrong, off: f && Math.hypot(f.x - tx - vx * t, f.z - tz - vz * t) }; };
  let seen = 0, wrong = 0; for (let n = 0; n < 12; n++) {
    assert.equal(trial([0, 400, -3, 0], [[45, 3.5, 0]]).seen, 0, 'one straight course tells nothing'); assert.equal(trial([0, 300, 3, 0], [[45, 0, 0]]).seen, 0, 'nor does lying still');
    for (const legs of [[[25, 3.5, 0], [30, 0, 6]], [[25, 3.5, 0], [30, -3.5, 0]]]) { const r = trial([0, 400, -3, 0], legs); assert.ok(r.f, 'found after a turn'); assert.ok(r.off < 170, `${r.off} m off`); seen += r.seen; wrong += r.wrong; }
  }
  assert.ok(wrong / seen < 0.08, `${wrong} of ${seen} claims were wrong`);
});

test('in practice the still target can be found by listening alone', async () => {
  const log = [], room = new Room('SOLO', world, rng(4), true), p = room.join('A', (m) => log.push(m)); room.handle(p, { t: 'ready' }); await run(room, 1); const [t] = room.targets(p), b = Math.atan2(t.sub.x - p.sub.x, t.sub.z - p.sub.z); p.sub.yaw = b;
  room.handle(p, { t: 'listen', b }); await run(room, 14); assert.equal(log.findLast((m) => m.bm).bm.w, 'sub'); assert.equal(log.findLast((m) => m.bm).bm.v, 0, 'stopped');
});
