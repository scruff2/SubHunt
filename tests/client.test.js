// The browser's side of a match, run here against a real room: every seat must be able to get in and play.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/world.js';
import { rng } from '../shared/noise.js';
import { forward, WRECK_POINTS } from '../shared/sim.js';
import { Room } from '../server/room.js';

// The web server maps /shared/ to the shared folder; do the same for this import.
const source = fs.readFileSync(new URL('../public/js/game.js', import.meta.url), 'utf8').replaceAll("'../shared/", `'${new URL('../shared/', import.meta.url)}`);
const { Game } = await import('data:text/javascript,' + encodeURIComponent(source));

test('every seat can enter a match and finds its own sub where the server put it', () => {
  for (const map of [0, 1, 2, 3]) for (const seats of [2, 3, 4]) {
    const world = new World(map), room = new Room('SEATS', world, rng(3), false, seats), log = Array.from({ length: seats }, () => []);
    for (let i = 0; i < seats; i++) room.join('P' + i, (m) => log[i].push(m));
    room.step(); room.step();
    for (let i = 0; i < seats; i++) {
      const { slot } = log[i].find((m) => m.t === 'joined'), game = new Game({ world }, { send() {} }, slot);
      game.onSnapshot(log[i].findLast((m) => m.t === 's')); const { x, y, z } = room.players[i].sub;
      assert.ok(Math.hypot(game.sub.x - x, game.sub.y - y, game.sub.z - z) < 0.1, `map ${map}, seat ${i + 1} of ${seats}`);
    }
  }
});

test('every seat can play a round, be sunk, and watch the others', async () => {
  const world = new World(0), nothing = () => {};
  for (const seats of [3, 4]) for (let me = 0; me < seats; me++) {
    const drawn = new Map(), mesh = { rotation: { set: nothing }, position: { set: nothing } };
    const ocean = { world, time: 0, crates: [], effects: { bubbles: nothing, silt: nothing }, light: nothing, sunken: nothing, prop: () => mesh, sweepProps: nothing, pod: nothing, fleet: nothing, camera: { position: { set: nothing }, lookAt: nothing }, sub: (slot, at) => drawn.set(slot, at) };
    const room = new Room('ROUND', world, rng(3), false, seats); let game = null; const early = [];
    const hear = (m) => { if (!game) return early.push(m); if (m.t === 's') game.onSnapshot(m); if (m.t === 'ev' && m.e === 'sunk') game.onSunk(m); };
    for (let i = 0; i < seats; i++) room.join('P' + i, i === me ? hear : nothing);
    game = new Game(ocean, { send: nothing }, early.find((m) => m.t === 'joined').slot);
    // The page's clock is moved along with the match.
    const clock = performance.now; let now = 0; performance.now = () => now;
    const play = async (seconds) => { for (let i = 0; i < seconds * 30; i++) { now += 1000 / 30; room.step(); game.update(1 / 30); await null; } };
    try {
      await play(5); assert.equal(game.phase, 'play'); assert.ok(drawn.get(me) && !game.ghost);
      room.hurt(room.players[me], 999, null, 'rock'); await play(8);
      assert.equal(room.phase, 'play'); assert.ok(game.ghost, `seat ${me + 1} of ${seats} watches`); assert.equal(game.foes.size, seats - 1);
      const first = game.watch; assert.notEqual(first, me); game.switchWatch(1); assert.ok(game.watch !== first && game.watch !== me);
    } finally { performance.now = clock; }
  }
});

test('a page that never gets ready gives its seat back, and the match goes on without it', () => {
  for (const seats of [2, 3]) {
    const room = new Room('LATE', new World(0), rng(3), false, seats), log = Array.from({ length: seats + 1 }, () => []), add = (i, ready) => room.join('P' + i, (m) => log[i].push(m), ready);
    for (let i = 0; i < seats - 1; i++) add(i, true);
    const late = add(seats - 1, false); for (let i = 0; i < 30 * 59; i++) room.step();
    assert.equal(room.phase, 'waiting'); assert.equal(room.listing().open, false);
    for (let i = 0; i < 60; i++) room.step();
    assert.ok(log[seats - 1].some((m) => m.t === 'err')); assert.equal(room.listing().open, true);
    add(seats, true); assert.equal(room.phase, 'countdown');
    room.handle(late, { t: 'ready' }); room.drop(late); assert.equal(room.paused, false, 'the page that left has no more say');
  }
});

test('practice: every target sunk stays on the sea floor for the rest of the game', async () => {
  const world = new World(0), nothing = () => {}, mesh = { rotation: { set: nothing }, position: { set: nothing } }; let lying = [];
  const ocean = { world, time: 0, crates: [], effects: { bubbles: nothing, silt: nothing }, light: nothing, sunken: (w) => { lying = w.map((q) => [q.x, q.y, q.z, q.yaw, q.pitch]); }, prop: () => mesh, sweepProps: nothing, pod: nothing, fleet: nothing, camera: { position: { set: nothing }, lookAt: nothing }, sub: nothing };
  const room = new Room('SOLO', world, rng(4), true), early = []; let game = null;
  room.join('A', (m) => { if (!game) return early.push(m); if (m.t === 's') game.onSnapshot(m); if (m.t === 'ev' && m.e === 'sunk') game.onSunk(m); if (m.t === 'ev' && m.e === 'newtarget') game.replaced(m.slot); });
  game = new Game(ocean, { send: nothing }, early.find((m) => m.t === 'joined').slot);
  const clock = performance.now; let now = 0; performance.now = () => now;
  const play = async (seconds) => { for (let i = 0; i < seconds * 30; i++) { now += 1000 / 30; room.step(); game.update(1 / 30); await null; } };
  try {
    await play(1);
    for (let n = 1; n <= 3; n++) { room.hurt(room.players[1], 999, room.players[0], 'enemy'); await play(9); assert.equal(room.players[1].hull, 100); assert.equal(game.wrecks[1], null); assert.equal(lying.length, n); }
    await play(45); const settled = JSON.stringify(lying);      // the last one may still have been going down
    for (const [x, y, z, yaw, pitch] of lying) { const f = forward(yaw, pitch), gap = Math.min(...WRECK_POINTS.map(([o, reach]) => world.sample(x + f[0] * o, y + f[1] * o, z + f[2] * o) - reach)); assert.ok(gap < 0.3 && gap > -1, `${gap} m off the bottom`); }
    await play(90); assert.equal(JSON.stringify(lying), settled, 'still there long after');
    game.newRound(); await play(0.1); assert.equal(lying.length, 0);
  } finally { performance.now = clock; }
});

test('whales, ships, treasure, the periscope and the replay all reach the picture', async () => {
  const world = new World(0), nothing = () => {}, mesh = { rotation: { set: nothing }, position: { set: nothing } }, shown = { pod: [], fleet: [], props: new Set() }, clock = performance.now; let now = 0;
  const ocean = { world, time: 0, crates: [], effects: { list: [], bubbles: nothing, silt: nothing }, light: nothing, sunken: nothing, pod: (l) => (shown.pod = l), fleet: (l) => (shown.fleet = l), prop: (id, shape) => (shown.props.add(shape), mesh), sweepProps: nothing, camera: { position: { x: 0, y: 0, z: 0, set: nothing }, lookAt: nothing }, sub: nothing };
  const room = new Room('ALL', world, rng(3), false, 2, { mode: 'treasure', ships: 'destroyer' }), film = []; let game = null; const early = [];
  const hear = (m) => { if (!game) return early.push(m); if (m.t === 's') game.onSnapshot(m); if (m.e === 'sunk') game.onSunk(m); if (m.e === 'shipsunk') game.onShipSunk(m); if (m.e === 'replay') film.push(m); };
  room.join('A', hear); room.join('B', nothing); game = new Game(ocean, { send: nothing }, 0); performance.now = () => now;
  const play = async (seconds) => { for (let i = 0; i < seconds * 30; i++) { now += 1000 / 30; room.step(); game.update(1 / 30); await null; } };
  try {
    await play(5); const [a, b] = room.players, [w] = room.nature.whales, [d] = room.fleet.ships; assert.ok(shown.props.has('relic'));
    // The same patch of open water for everyone: near the surface, beside the destroyer.
    Object.assign(a.sub, { x: d.x + Math.cos(d.yaw) * 90, z: d.z - Math.sin(d.yaw) * 90, y: -8, speed: 0 }); Object.assign(w, { x: a.sub.x + 20, y: -20, z: a.sub.z }); a.jam = 9; await play(0.4);
    assert.equal(game.sub.jam, 1, 'the page steers as badly as the server does'); assert.equal(shown.pod.length, 1); assert.equal(shown.fleet[0].kind, 'destroyer'); assert.equal(game.scoped, false);
    room.handle(a, { t: 'scope' }); await play(0.4); assert.ok(game.scoped); assert.equal(ocean.scope.ships.length, 1);
    d.hull = 1; room.explode({ x: d.x, y: -5, z: d.z }, 27, 60, 0); await play(2); assert.equal(game.hulks.length, 1); assert.ok(game.hulks[0].y < 0, 'she settles');
    game.play({ id: 5, slot: 1, by: 0, tick: 130, frames: Array.from({ length: 45 }, (_, i) => [100 + i * 2, [[1, 60, -30, 0, 0, 0, 2]], i < 15 ? [[5, i * 4, -30, 0, Math.PI / 2, 0]] : []]) });
    let boom = 0; game.onBoom = () => boom++; assert.equal(game.scoped, false); await play(2); assert.equal(boom, 1); assert.ok(game.reel); await play(4); assert.equal(game.reel, null, 'and then the game is back'); assert.ok(b.hull > 0);
  } finally { performance.now = clock; }
});

test('a ship that is hit is shown burning, and takes about a minute to go down', () => {
  const world = new World(0), nothing = () => {}, ocean = { world, effects: { list: [], bubbles: nothing, silt: nothing } }, game = new Game(ocean, { send: nothing }, 0), deep = [...Array(200)].map((_, i) => ({ x: (i % 20) * 90 - 900, z: Math.floor(i / 20) * 180 - 900 })).sort((a, b) => world.roofAt(a.x, a.z) - world.roofAt(b.x, b.z))[0];
  Object.defineProperty(game, 'latest', { value: { c: [] } }); const e = { id: 4, kind: 'destroyer', ...deep, yaw: 0.4, v: 7, side: 1, fires: [[10, 1]], by: 0 }, booms = []; game.onBoom = (b) => booms.push(b);
  assert.equal(game.lookout, null); game.onShipHit(e); assert.equal(game.lookout.sunk, false); assert.equal(game.lookout.ships[0].fires.length, 1); game.onShipSunk(e); assert.ok(game.lookout.sunk);
  const [h] = game.hulks, at = {}; for (let t = 0; t < 170 * 30; t++) { game.founder(h, 1 / 30); if (t % 300 === 0) at[t / 30] = h.y; assert.ok(Number.isFinite(h.y + h.x + h.pitch + h.roll)); if (h.y > h.floor) assert.ok(h.y - Math.abs(Math.sin(h.pitch)) * 38 > h.floor - 6, 'neither end goes through the bottom'); }
  assert.ok(at[20] > -4, `${at[20]} m after 20 s`); assert.ok(at[40] > -14, `${at[40]} m after 40 s`); assert.ok(at[60] < -26, `${at[60]} m after a minute`); assert.equal(h.y, h.floor); assert.ok(booms.length >= 5 && booms.every((b) => b.y < 0)); assert.ok(h.fires.length > 2, 'the fire spreads');
  game.slot = 1; game.look = null; game.onShipSunk({ ...e, id: 5 }); assert.equal(game.lookout, null, 'someone else sank her');
});

test('the periscope turns with the submarine, and stays where it is dragged', () => {
  const world = new World(0), nothing = () => {}, ocean = new Proxy({ world, camera: { position: { set: nothing } } }, { get: (o, k) => (k in o ? o[k] : nothing) }), game = new Game(ocean, { send: nothing }, 0);
  const log = [], room = new Room('TUBE', world, rng(3), false, 2); room.join('A', (m) => log.push(m)); room.join('B', nothing); room.step(); room.step(); game.camera = nothing; game.onSnapshot({ ...log.findLast((m) => m.t === 's'), pv: [] }); assert.ok(game.scoped);
  const look = (yaw) => { for (const o of [game.sub, game.prev, game.shown]) o.yaw = yaw; game.update(0); return ocean.scope.yaw; }; const near = (a, b) => assert.ok(Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-6, `${a}, not ${b}`);
  near(look(3), 3); near(look(3.3), 3.3); game.drag(-200, 0); const off = game.tube.yaw - 3.3; assert.ok(Math.abs(off) > 0.1); near(look(3.9), 3.9 + off); near(look(-2.2), -2.2 + off);
});
