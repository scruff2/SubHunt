import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import http from 'node:http';
import { startServer } from '../server/index.js';

test('serves the game under /subhunt and runs a match over WebSockets', async (t) => {
  const app = startServer({ port: 0, host: '127.0.0.1' }); const port = await app.ready; t.after(() => app.close());
  const get = (p) => new Promise((ok) => http.get({ port, host: '127.0.0.1', path: p }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => ok({ code: r.statusCode, loc: r.headers.location, b })); }));
  assert.equal((await get('/subhunt?room=ABCD')).loc, '/subhunt/?room=ABCD');
  for (const p of ['/subhunt/shared/sim.js', '/shared/sim.js', '/subhunt/vendor/three.module.js', '/subhunt/vendor/addons/postprocessing/UnrealBloomPass.js']) assert.equal((await get(p)).code, 200, p);
  for (const p of ['/subhunt/../package.json', '/subhunt/shared/..%2fpackage.json', '/subhunt/shared/..%5cserver%5cindex.js', '/shared/../server/room.js', '/subhunt/server/index.js', '/%zz']) assert.ok((await get(p)).code >= 400, p);

  const open = (opts) => new Promise((ok, no) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/subhunt/ws`, opts), log = []; ws.on('message', (m) => { log.push(m = JSON.parse(m)); if (m.t === 'joined') ws.send('{"t":"ready"}'); }); ws.on('error', no);
    ws.on('open', () => ok({ ws, log, say: (m) => ws.send(JSON.stringify({ v: app.version, ...m })), until: async (f) => { for (let i = 0; i < 300; i++) { const h = log.find(f); if (h) return h; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); } }));
  });
  await assert.rejects(open({ headers: { Origin: 'https://evil.example' } }));
  const a = await open(); a.say({ t: 'create', name: '<b>Ann</b>', map: 1 }); const j = await a.until((m) => m.t === 'joined'); assert.match(j.code, /^[A-Z]{6}$/); assert.equal(j.map, 1);
  const c = await open(); c.say({ t: 'join', code: 'ZZZZZ' }); await c.until((m) => m.t === 'err');
  c.say({ t: 'join', code: j.code.toLowerCase(), name: 'Bo' }); await c.until((m) => m.t === 'joined');
  const room = await a.until((m) => m.t === 'room' && m.players[1]); assert.equal(room.players[0].name, 'bAnnb'); assert.equal(room.players[1].name, 'Bo');
  await a.until((m) => m.t === 's' && m.ph === 'play');
  c.ws.terminate(); await a.until((m) => m.t === 'room' && m.paused);
  const d = await open(); const tok = c.log.find((m) => m.t === 'joined').token; d.say({ t: 'resume', code: j.code, token: tok }); await d.until((m) => m.t === 'joined'); await a.until((m) => m.t === 'room' && !m.paused && m.phase === 'countdown' && m.timer === 3);
});

test('lobby: lists open games, asks for passwords, and never gives away the link code', async (t) => {
  const app = startServer({ port: 0, host: '127.0.0.1' }); const port = await app.ready; t.after(() => app.close());
  const games = async () => (await fetch(`http://127.0.0.1:${port}/subhunt/games`)).json();
  const open = (ip = '10.0.0.1') => new Promise((ok, no) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/subhunt/ws`, { headers: { 'X-Forwarded-For': ip } }), log = []; ws.on('message', (m) => { log.push(m = JSON.parse(m)); if (m.t === 'joined') ws.send('{"t":"ready"}'); }); ws.on('error', no);
    ws.on('open', () => ok({ ws, log, say: (m) => ws.send(JSON.stringify({ v: app.version, ...m })), next: async (...kinds) => { for (let i = 0; i < 300; i++) { const n = log.findIndex((m) => kinds.includes(m.t)); if (n >= 0) return log.splice(n, 1)[0]; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); } }));
  });
  assert.deepEqual(await games(), []);
  const a = await open(), b = await open(), solo = await open();
  a.say({ t: 'create', name: 'Ann', map: 2 }); await a.next('joined');
  solo.say({ t: 'create', name: 'Sol', practice: true, password: 'abcd' }); await solo.next('joined');
  b.say({ t: 'create', name: 'Bea', password: 'no' }); assert.match((await b.next('err')).msg, /4 to 10/);
  b.say({ t: 'create', name: 'Bea', password: 'Shark7' }); const secret = await b.next('joined'); assert.equal(secret.password, 'Shark7');
  const list = await games(); assert.deepEqual(list, [{ n: 1, names: ['Ann'], map: 2, seats: 2, mode: 'battle', open: true, locked: false }, { n: list[1].n, names: ['Bea'], map: 0, seats: 2, mode: 'battle', open: true, locked: true }], 'practice games stay out, and no code or password is shown');

  const c = await open('10.0.0.2'); c.say({ t: 'join', n: list[1].n }); assert.equal((await c.next('err')).why, 'password');
  c.say({ t: 'join', n: list[1].n, password: 'wrong' }); assert.match((await c.next('err')).msg, /wrong/);
  c.say({ t: 'join', n: list[1].n, name: 'Cy', password: ' shark7 ' }); await c.next('joined');
  const d = await open('10.0.0.3'); d.say({ t: 'join', n: list[1].n, password: 'shark7' }); assert.match((await d.next('err')).msg, /just filled up/);
  d.say({ t: 'join', n: 1, name: 'Di' }); await d.next('joined');
  assert.deepEqual((await games()).map((g) => [g.names.join(), g.open]), [['Ann,Di', false], ['Bea,Cy', false]]);

  // A link opens a locked game without the password; guessing runs out of tries, for that address only.
  const e = await open('10.0.0.4'); e.say({ t: 'create', name: 'Eve', password: 'Whale8' }); const { code } = await e.next('joined'), n = (await games()).find((g) => g.open).n;
  const f = await open('10.0.0.5'); for (let i = 0; i < 20; i++) { f.say({ t: 'join', n, password: 'guess' + i }); await f.next('err'); }
  f.say({ t: 'join', n, password: 'Whale8' }); assert.match((await f.next('err')).msg, /Too many/);
  const g = await open('10.0.0.6'); g.say({ t: 'join', code, name: 'Gus' }); await g.next('joined');
  a.ws.terminate(); d.ws.terminate(); await new Promise((r) => setTimeout(r, 100)); assert.ok(!(await games()).some((x) => x.names.includes('Ann')), 'abandoned games are not listed');
});

test('a four-player game fills up in the lobby, and only the host can start it early', async (t) => {
  const app = startServer({ port: 0, host: '127.0.0.1' }); const port = await app.ready; t.after(() => app.close());
  const games = async () => (await fetch(`http://127.0.0.1:${port}/subhunt/games`)).json();
  const open = () => new Promise((ok, no) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/subhunt/ws`), log = []; ws.on('message', (m) => { log.push(m = JSON.parse(m)); if (m.t === 'joined') ws.send('{"t":"ready"}'); }); ws.on('error', no);
    ws.on('open', () => ok({ log, say: (m) => ws.send(JSON.stringify({ v: app.version, ...m })), until: async (f) => { for (let i = 0; i < 300; i++) { const h = log.findLast(f); if (h) return h; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); } }));
  });
  const a = await open(), b = await open(), c = await open(), d = await open();
  a.say({ t: 'create', name: 'Ann', players: 4 }); await a.until((m) => m.t === 'joined');
  b.say({ t: 'join', n: 1 }); await b.until((m) => m.t === 'joined'); c.say({ t: 'join', n: 1 }); await c.until((m) => m.t === 'joined');
  const [g] = await games(); assert.deepEqual([g.names, g.seats, g.open], [['Ann', 'Captain 2', 'Captain 3'], 4, true]);
  b.say({ t: 'start' }); await new Promise((r) => setTimeout(r, 80)); assert.ok(!b.log.some((m) => m.phase === 'countdown'), 'a guest cannot start it');
  a.say({ t: 'start' }); await c.until((m) => m.t === 'room' && m.phase === 'countdown'); assert.equal((await games())[0].open, false);
  d.say({ t: 'join', n: 1 }); assert.match((await d.until((m) => m.t === 'err')).msg, /filled up or started/);
  for (const players of [9, '4', -1, null]) { const x = await open(); x.say({ t: 'create', players }); await x.until((m) => m.t === 'joined'); assert.equal((await x.until((m) => m.t === 'room')).seats, 2); }
});

test('a page from before an update is turned away without taking a seat, and a match waits for every page to be ready', async (t) => {
  const app = startServer({ port: 0, host: '127.0.0.1' }); const port = await app.ready; t.after(() => app.close());
  const page = await (await fetch(`http://127.0.0.1:${port}/subhunt/`)).text(); assert.ok(page.includes(`<meta name="version" content="${app.version}">`));
  const games = async () => (await fetch(`http://127.0.0.1:${port}/subhunt/games`)).json(), pause = () => new Promise((r) => setTimeout(r, 80));
  const open = () => new Promise((ok, no) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/subhunt/ws`), log = []; ws.on('message', (m) => log.push(JSON.parse(m))); ws.on('error', no);
    ws.on('open', () => ok({ log, say: (m) => ws.send(JSON.stringify(m)), until: async (f) => { for (let i = 0; i < 300; i++) { const h = log.findLast(f); if (h) return h; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); } }));
  });
  const v = app.version, [a, b, c] = [await open(), await open(), await open()], joined = (m) => m.t === 'joined', off = (m) => m.phase === 'countdown';
  a.say({ t: 'create', name: 'Ann', players: 3, v }); await a.until(joined); a.say({ t: 'ready' }); b.say({ t: 'join', n: 1, name: 'Bo', v }); await b.until(joined);
  for (const old of [undefined, 'before']) { c.log.length = 0; c.say({ t: 'join', n: 1, name: 'Cy', v: old }); const no = await c.until((m) => m.t === 'err'); assert.equal(no.why, 'old'); assert.match(no.msg, /Reload/); }
  assert.deepEqual((await games())[0].names, ['Ann', 'Bo']);
  a.say({ t: 'start' }); await pause(); assert.ok(!a.log.some(off), 'the host cannot start without Bo, who is still loading');
  c.say({ t: 'join', n: 1, name: 'Cy', v }); await c.until(joined); c.say({ t: 'ready' }); await pause(); assert.ok(!a.log.some(off), 'full, but Bo is still loading');
  b.say({ t: 'ready' }); for (const p of [a, b, c]) await p.until(off);
});
