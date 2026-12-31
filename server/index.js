// SubHunt server: serves the page and runs the matches. Configure with environment variables:
//   PORT (default 8090), HOST (default 0.0.0.0), BASE_PATH (default /subhunt)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAPS } from '../shared/maps.js';
import { World } from '../shared/world.js';
import { DT } from '../shared/sim.js';
import { Room } from './room.js';
import { LEVELS } from './captain.js';
import { MISSIONS } from '../shared/options.js';
import { CHAPTERS } from '../shared/campaign.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
const PASSWORD = /^[\p{L}\p{N}]{4,10}$/u, MAX_PER_IP = 20, MAX_WRONG = 20;      // wrong passwords or codes from one address in ten minutes
const MOUNTS = [
  ['/vendor/addons/', 'node_modules/three/examples/jsm'],
  ['/vendor/', 'node_modules/three/build'],
  ['/shared/', 'shared'],
  ['/', 'public'],
];

/** Changes whenever the page's own code does, so a page left open since before an update can be told apart. */
function codeVersion() {
  const hash = crypto.createHash('sha1'), add = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(dir, f.name); if (f.isDirectory()) add(p); else hash.update(f.name).update(fs.readFileSync(p)); } };
  add(path.join(ROOT, 'public/js')); add(path.join(ROOT, 'shared')); hash.update(fs.readFileSync(path.join(ROOT, 'public/index.html')));
  return hash.digest('hex').slice(0, 12);
}

export function startServer({ port = 8090, host = '0.0.0.0', base = '/subhunt', maxRooms = 60 } = {}) {
  base = base.replace(/\/+$/, '');
  const worlds = MAPS.map((_, i) => new World(i));
  for (const w of worlds) { w.places(3); w.places(4); }      // worked out now, so no match has to wait for it
  const rooms = new Map();
  const version = codeVersion();
  const cache = new Map(), perIp = new Map(), wrong = new Map();

  // The proxy may pass /subhunt through or strip it; accept both.
  const local = (url) => {
    const p = url.split('?')[0];
    return base && (p === base || p.startsWith(base + '/')) ? p.slice(base.length) : p;
  };

  function load(file) {
    const stat = fs.statSync(file);
    let hit = cache.get(file);
    if (!hit || hit.mtime !== stat.mtimeMs) {
      const ext = path.extname(file); let body = fs.readFileSync(file);
      if (ext === '.html') body = Buffer.from(body.toString().replace('%VERSION%', version));
      hit = { mtime: stat.mtimeMs, body, type: TYPES[ext], etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"`, gz: /html|js|css|svg/.test(ext) ? zlib.gzipSync(body) : null };
      cache.set(file, hit);
    }
    return hit;
  }

  const server = http.createServer((req, res) => {
    const end = (code, text, headers = {}) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', ...headers }); res.end(text); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'Method not allowed');
    if (base && req.url.split('?')[0] === base) return end(301, '', { Location: base + '/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '') });
    let p;
    try { p = decodeURIComponent(local(req.url)); } catch { return end(400, 'Bad request'); }
    if (p === '/healthz') return end(200, `ok ${rooms.size} rooms`);
    if (p === '/games') {      // the lobby: games you can join first, then the ones being played
      const list = [...rooms.values()].map((r) => r.listing()).filter(Boolean).sort((a, b) => b.open - a.open || a.n - b.n).slice(0, 50);
      return end(200, JSON.stringify(list), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    if (p === '/' || p === '') p = '/index.html';
    const [prefix, dir] = MOUNTS.find(([m]) => p.startsWith(m)) ?? [];
    const folder = dir && path.join(ROOT, dir), file = dir && path.join(folder, p.slice(prefix.length));
    if (!file || !file.startsWith(folder + path.sep) || !TYPES[path.extname(file)]) return end(404, 'Not found');
    let hit;
    try { hit = load(file); } catch { return end(404, 'Not found'); }
    const headers = { 'Content-Type': hit.type, ETag: hit.etag, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === hit.etag) { res.writeHead(304, headers); return res.end(); }
    const gz = hit.gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    if (gz) headers['Content-Encoding'] = 'gzip';
    const body = gz ? hit.gz : hit.body;
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    let sameSite = false;
    try { sameSite = !req.headers.origin || new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] ?? req.headers.host); } catch { /* malformed origin */ }
    if (local(req.url) !== '/ws' || !sameSite) return socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
    // Caddy puts the visitor's real address last.
    const ip = req.headers['x-forwarded-for']?.split(',').at(-1).trim() ?? req.socket.remoteAddress;
    if ((perIp.get(ip) ?? 0) >= MAX_PER_IP) return socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    wss.handleUpgrade(req, socket, head, (ws) => {
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
      ws.on('close', () => { const left = perIp.get(ip) - 1; if (left) perIp.set(ip, left); else perIp.delete(ip); });
      connect(ws, ip);
    });
  });

  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 6; i++) c += LETTERS[crypto.randomInt(LETTERS.length)]; if (!rooms.has(c)) return c; } };
  const newNumber = () => { const used = new Set([...rooms.values()].map((r) => r.number)); let n = 1; while (used.has(n)) n++; return n; };
  const cleanName = (n, fallback) => (typeof n === 'string' ? n.replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 16) : '') || fallback;

  function connect(ws, ip) {
    let room = null, me = null, budget = 120;
    const send = (m) => { if (ws.readyState === 1 && (m.t !== 's' || ws.bufferedAmount < 200000)) ws.send(JSON.stringify(m)); };
    const fail = (msg, why) => send({ t: 'err', msg, why });
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    const refill = setInterval(() => { budget = Math.min(120, budget + 60); }, 1000);

    ws.on('message', (raw, binary) => {
      if (binary || --budget < 0) return;
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hb') return send({ t: 'hb', c: m.c });
      if (me) {
        if (m.t === 'leave') { room.leave(me); room = me = null; } else room.handle(me, m);
        return;
      }
      // An outdated page can't be trusted to play, so it is turned away before it takes a seat.
      if ((m.t === 'create' || m.t === 'join') && m.v !== version) return fail('SubHunt has been updated. Reload this page, then try again.', 'old');
      if (m.t === 'create') {
        if (rooms.size >= maxRooms) return fail('The server is full. Try again in a few minutes.');
        const code = newCode(), password = typeof m.password === 'string' ? m.password.trim() : '';
        if (password && !PASSWORD.test(password)) return fail('The password must be 4 to 10 letters or digits.');
        const chapter = m.practice !== true && Number.isInteger(m.chapter) && Object.hasOwn(CHAPTERS, m.chapter) ? m.chapter : null;
        room = new Room(code, worlds[chapter !== null ? CHAPTERS[chapter].map : Number.isInteger(m.map) && worlds[m.map] ? m.map : 0], Math.random, m.practice === true, m.practice !== true && [3, 4].includes(m.players) ? m.players : 2, { ...(m.options ?? {}), chapter, carry: m.carry, pick: m.pick, solo: m.solo === true && Object.hasOwn(LEVELS, String(m.options?.fill)), mission: typeof m.mission === 'string' && Object.hasOwn(MISSIONS, m.mission) && !MISSIONS[m.mission].story ? m.mission : null });
        room.number = newNumber(); room.password = (!room.practice && password) || null;
        rooms.set(code, room);
        me = room.join(cleanName(m.name, 'Captain 1'), send, false);
      } else if (m.t === 'join' || m.t === 'resume') {
        // Joined by the code in a link, or by the number in the lobby and the password if there is one.
        const byNumber = m.t === 'join' && m.code === undefined, tries = wrong.get(ip) ?? 0;
        if (m.t === 'join' && tries >= MAX_WRONG) return fail('Too many wrong tries. Wait ten minutes, or ask your opponent for the link.');
        const found = byNumber ? [...rooms.values()].find((r) => r.number === m.n && !r.practice) : rooms.get(String(m.code ?? '').toUpperCase());
        if (!found) { if (m.t === 'join' && !byNumber) wrong.set(ip, tries + 1); return fail(m.t === 'join' ? 'That game has ended.' : 'gone'); }
        if (byNumber && !found.listing()?.open) return fail('That game has just filled up or started.');
        if (byNumber && !found.opensWith(m.password)) { if (m.password) wrong.set(ip, tries + 1); return fail(m.password ? 'That password is wrong. Check it and try again.' : 'That game needs a password.', 'password'); }
        const seat = m.t === 'join' ? found.join(cleanName(m.name, `Captain ${found.players.indexOf(null) + 1}`), send, false) : found.resume(String(m.token), send);
        if (!seat) return fail(m.t === 'join' ? found.here.length < found.seats ? 'That game has already started.' : 'That game is full.' : 'gone');
        room = found; me = seat; seat.socket = ws;
      }
      if (me) me.socket = ws;
    });
    ws.on('close', () => { clearInterval(refill); if (me && me.socket === ws) room.drop(me); });
    ws.on('error', () => {});
  }

  // Fixed 30 Hz simulation that catches up after a hiccup.
  let last = performance.now(), owed = 0;
  const loop = setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 0.25); last = now;
    for (; owed >= DT; owed -= DT) for (const [code, room] of rooms) {
      try { room.step(); } catch (e) { console.error(`room ${code}:`, e); rooms.delete(code); for (const p of room.players) p?.socket?.close(); }
    }
  }, 10);
  const sweep = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const [code, room] of rooms) { room.idle = room.empty ? room.idle + 15 : 0; if (room.idle >= 60) rooms.delete(code); }
  }, 15000);

  const forgive = setInterval(() => wrong.clear(), 600000);

  const ready = new Promise((ok, no) => { server.once('error', no); server.listen(port, host, () => ok(server.address().port)); });
  return { ready, rooms, version, close() { clearInterval(loop); clearInterval(sweep); clearInterval(forgive); for (const c of wss.clients) c.terminate(); return new Promise((r) => server.close(r)); } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const base = process.env.BASE_PATH ?? '/subhunt', host = process.env.HOST ?? '0.0.0.0';
  const app = startServer({ port: Number(process.env.PORT ?? 8090), host, base });
  app.ready.then((port) => {
    console.log(`SubHunt is running:  http://localhost:${port}${base}/`);
    if (host === '0.0.0.0') for (const list of Object.values(os.networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  on your network:   http://${a.address}:${port}${base}/`);
  }, (e) => { console.error(e.code === 'EADDRINUSE' ? 'That port is already in use. Set PORT to another number.' : e); process.exit(1); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { app.close(); setTimeout(() => process.exit(0), 300); });
}
