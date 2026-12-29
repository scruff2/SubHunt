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
    const ws = new WebSocket(`ws://127.0.0.1:${port}/subhunt/ws`, opts), log = []; ws.on('message', (m) => log.push(JSON.parse(m))); ws.on('error', no);
    ws.on('open', () => ok({ ws, log, say: (m) => ws.send(JSON.stringify(m)), until: async (f) => { for (let i = 0; i < 300; i++) { const h = log.find(f); if (h) return h; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); } }));
  });
  await assert.rejects(open({ headers: { Origin: 'https://evil.example' } }));
  const a = await open(); a.say({ t: 'create', name: '<b>Ann</b>', map: 1 }); const j = await a.until((m) => m.t === 'joined'); assert.match(j.code, /^[A-Z]{4}$/); assert.equal(j.map, 1);
  const c = await open(); c.say({ t: 'join', code: 'ZZZZZ' }); await c.until((m) => m.t === 'err');
  c.say({ t: 'join', code: j.code.toLowerCase(), name: 'Bo' }); await c.until((m) => m.t === 'joined');
  const room = await a.until((m) => m.t === 'room' && m.players[1]); assert.equal(room.players[0].name, 'bAnnb'); assert.equal(room.players[1].name, 'Bo');
  await a.until((m) => m.t === 's' && m.ph === 'play');
  c.ws.terminate(); await a.until((m) => m.t === 'room' && m.paused);
  const d = await open(); const tok = c.log.find((m) => m.t === 'joined').token; d.say({ t: 'resume', code: j.code, token: tok }); await d.until((m) => m.t === 'joined'); await a.until((m) => m.t === 'room' && !m.paused && m.phase === 'countdown' && m.timer === 3);
});
