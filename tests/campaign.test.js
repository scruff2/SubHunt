// The campaign: the missions as chapters, with what is left of the boat handed on from one to the next.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { newSub, RULES } from '../shared/sim.js';
import { MISSIONS } from '../shared/options.js';
import { CHAPTERS, FRESH, SUPPLIES, trim, stocked, shortest } from '../shared/campaign.js';
import { Room } from '../server/room.js';
import { startServer } from '../server/index.js';
import { WebSocket } from 'ws';

const worlds = [0, 1, 2, 3].map((i) => new World(i)), flush = () => new Promise((r) => setImmediate(r));
async function run(room, seconds, until = () => false) { for (let i = 0; i < seconds * 30 && !until(); i++) { room.step(); await null; } await flush(); }
function sail(chapter, carry, pick, seed = 5) {
  const log = [], room = new Room('SAGA', worlds[CHAPTERS[chapter].map], rng(seed), false, 2, { chapter, carry, pick, fill: 'easy' }), me = room.join('Ann', (m) => log.push(m));
  return { room, me, log, last: (t) => log.findLast((m) => m.t === t) };
}
/** Brings a chapter to its happy end without a fight. */
async function win(d) {
  const { room, me } = d, q = room.quest; for (const r of room.here.slice(1)) r.captain.step = () => {}; if (room.fleet) room.fleet.hunt = () => {}; room.nature.whales = [];
  if (q.id === 'gauntlet') Object.assign(me.sub, q.goal); if (q.id === 'minefield') { room.mines = []; room.fleet = null; Object.assign(me.sub, { x: q.from.x + (q.from.x > 0 ? -520 : 520), z: q.from.z, y: -30 }); } if (q.id === 'rescue') Object.assign(me.sub, q.lost, { y: q.lost.y + 14 });
  if (q.id === 'wolfpack') for (const f of room.fleet.ships.filter((o) => o.kind === 'freighter').slice(0, 2)) { f.hull = 1; room.explode({ x: f.x, y: -3, z: f.z }, 27, 38, 0); }
  if (q.id === 'duel') room.hurt(room.here[1], 999, me, 'enemy');
  await run(room, 14, () => room.phase === 'roundEnd');
}

test('all four missions are in the story, each chapter sets its own scene, and the boat is handed on', async () => {
  for (const id of Object.keys(MISSIONS)) assert.ok(CHAPTERS.some((c) => c.mission === id), id);
  let carry = null, pick = null;
  for (const [i, c] of CHAPTERS.entries()) {
    const d = sail(i, carry, pick); await run(d.room, 4.2); assert.equal(d.room.phase, 'play', c.title); assert.equal(d.last('joined').chapter, i); assert.equal(d.last('joined').map, c.map); assert.equal(d.room.options.time, c.time); assert.equal(d.room.options.weather, c.weather);
    assert.equal(d.room.here.length, 1 + MISSIONS[c.mission].rivals); if (c.rival) assert.equal(d.room.here[1].name, c.rival); assert.ok(d.room.world.sample(d.me.sub.x, d.me.sub.y, d.me.sub.z) > 8);
    const want = stocked(carry, pick), s = d.last('s'); assert.ok(Math.abs(s.hull - want.hull) < 1.1, `${s.hull} and ${want.hull}`); assert.equal(s.tubes.filter((t) => t >= 0).length + s.res, want.torpedoes); assert.equal(s.mines, want.mines); assert.equal(s.decoys, want.decoys);
    for (const r of d.room.here.slice(1)) assert.equal(r.hull, 100, 'the others are as good as new');
    assert.equal(d.last('room').left, null); d.me.hull = 61.4 - i; d.me.tubes = [0, -1]; d.me.reserve = 0; d.me.mines = 1; d.me.decoys = 0; d.me.jam = 9;
    await win(d); assert.equal(d.room.phase, 'roundEnd', c.title); assert.equal(d.room.lastRound.winner, 0, c.title); const { left, chapter } = d.last('room'); assert.equal(chapter, i); assert.deepEqual({ ...left, broken: null }, { hull: 61 - i, torpedoes: 1, mines: 1, decoys: 0, broken: null }); carry = left; pick = Object.keys(SUPPLIES)[i % 3];
  }
});

test('a failed chapter hands nothing on, and starts again with the same boat', async () => {
  const carry = { hull: 40, torpedoes: 3, mines: 0, decoys: 1, broken: ['leak'] }, d = sail(1, carry, 'torpedoes'); await run(d.room, 4.2);
  assert.deepEqual([d.me.hull > 38, d.me.tubes, d.me.reserve, d.me.mines, d.me.decoys, d.me.leak > 20], [true, [0, 0], 5, 0, 1, true]);
  d.me.reserve = 0; d.room.hurt(d.me, 999, null, 'rock'); await run(d.room, 0.1); assert.equal(d.room.phase, 'roundEnd'); assert.equal(d.last('room').left, null); await run(d.room, 14, () => d.room.phase === 'matchEnd');
  d.room.handle(d.me, { t: 'rematch' }); assert.equal(d.room.phase, 'countdown'); assert.equal(d.me.hull, 40); assert.equal(d.me.reserve, 5); assert.ok(d.me.leak > 0);
  // Missions with nobody else aboard can be tried again too.
  const e = sail(0); await run(e.room, 4.2); e.room.hurt(e.me, 999, null, 'rock'); await run(e.room, 14, () => e.room.phase === 'matchEnd'); e.room.handle(e.me, { t: 'rematch' }); assert.equal(e.room.phase, 'countdown'); assert.equal(e.me.hull, 100);
});

test('the supply boat gives one thing, never too much, and nonsense is made sense of', () => {
  const low = { hull: 20, torpedoes: 1, mines: 0, decoys: 0, broken: ['jam'] };
  assert.deepEqual(stocked(low, 'hull'), { ...low, hull: 60, broken: [] }); assert.deepEqual(stocked(low, 'torpedoes'), { ...low, torpedoes: 5 }); assert.deepEqual(stocked(low, 'small'), { ...low, mines: RULES.mines, decoys: RULES.decoys }); assert.deepEqual(stocked(low, 'everything'), low); assert.deepEqual(stocked(FRESH, 'torpedoes'), FRESH);
  assert.equal(shortest(low), 'torpedoes'); assert.equal(shortest({ ...FRESH, hull: 30 }), 'hull');
  for (const bad of [null, 7, 'x', [], {}]) assert.deepEqual(trim(bad), FRESH);
  assert.deepEqual(trim({ hull: 9999, torpedoes: -4, mines: 1.4, decoys: NaN, broken: ['leak', 'leak', '__proto__', 5] }), { hull: 100, torpedoes: 0, mines: 1, decoys: RULES.decoys, broken: ['leak'] }); assert.equal(trim({ hull: -5 }).hull, 1);
});

test('progress is saved for each captain, and repeating a chapter keeps the later ones open', async () => {
  const kept = new Map(); globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const source = fs.readFileSync(new URL('../public/js/campaign.js', import.meta.url), 'utf8').replaceAll("'../shared/", `'${new URL('../shared/', import.meta.url)}`), { progress, finished, restart } = await import('data:text/javascript,' + encodeURIComponent(source));
  const left = (hull) => ({ hull, torpedoes: 4, mines: 2, decoys: 1, broken: [] });
  assert.deepEqual(progress('Ann'), { at: 0, starts: [FRESH] }); finished('Ann', 3, left(50)); assert.equal(progress('Ann').at, 0, 'no skipping ahead');
  finished('Ann', 0, left(80)); finished('Ann', 0, left(80)); assert.equal(progress('Ann').at, 1); finished('Ann', 1, left(60)); finished('Ann', 0, left(95)); assert.equal(progress('Ann').at, 2); assert.equal(progress('Ann').starts[1].hull, 95); assert.equal(progress('Ann').starts[2].hull, 60); assert.equal(progress('Ann').starts[1].torpedoes, 4); assert.equal(progress('Ann').starts[2].torpedoes, 8, 'with those of the Heron'); assert.equal(progress('Bo').at, 0);
  finished('Ann', 2, left(50)); finished('Ann', 3, left(40)); finished('Ann', 4, left(5)); assert.equal(progress('Ann').at, CHAPTERS.length); assert.equal(progress('Ann').starts.length, CHAPTERS.length);
  finished('__proto__', 0, left(70)); assert.equal(progress('__proto__').at, 1); restart('Ann'); assert.equal(progress('Ann').at, 0); assert.equal(progress('__proto__').at, 1);
  for (const bad of ['{', '[]', '7', '{"Ann":{"at":5}}', '{"Ann":{"at":"x","starts":3}}']) { kept.set('subhunt-campaign', bad); assert.deepEqual(progress('Ann'), { at: 0, starts: [FRESH] }, bad); }
});

test('the server opens a chapter on its own map, and turns the final duel away outside the story', async () => {
  const app = startServer({ port: 0, host: '127.0.0.1' }), port = await app.ready;
  const ask = (msg) => new Promise((ok, no) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), got = []; ws.on('open', () => ws.send(JSON.stringify({ v: app.version, name: 'Ann', ...msg }))); ws.on('error', no); ws.on('message', (raw) => { const m = JSON.parse(raw); got.push(m); if (m.t === 'err') ok({ err: m }); if (m.t === 'room') { ok({ joined: got.find((k) => k.t === 'joined'), room: m }); ws.close(); } }); });
  try {
    const a = await ask({ t: 'create', chapter: 2, map: 0, carry: { hull: 50, torpedoes: 2, mines: 0, decoys: 0, broken: ['leak', 'jam', 'power'] }, pick: 'hull', options: { fill: 'hard' } }); assert.equal(a.joined.map, CHAPTERS[2].map); assert.equal(a.joined.chapter, 2); assert.equal([...app.rooms.values()].at(-1).players[0].hull, 90);
    for (const chapter of [9, -1, '1', 1.5, null]) assert.equal((await ask({ t: 'create', chapter })).joined.chapter, null); assert.equal((await ask({ t: 'create', mission: 'duel' })).joined.mission, null); assert.equal((await ask({ t: 'create', chapter: 1, practice: true })).joined.chapter, null);
  } finally { await app.close(); }
});
