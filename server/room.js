import crypto from 'node:crypto';
import { THERMOCLINE, CRUSH, LIMIT } from '../shared/world.js';
import { DT, RULES, MOTION, MAX_SPEED, HALF_LENGTH as L, mastBlock, newSub, stepSub, forward, engineNoise, wrapAngle } from '../shared/sim.js';

const READY = 60;                 // seconds a player's page has to get the sea ready before the seat is given up
const GRACE = 45;                 // seconds a dropped player has to come back
// 28 m/s is about 54 knots, as real ones run; a sub at flank does 30.
const TORPEDO = { speed: 28, life: 40, turn: 0.34, arm: 0.55, fuze: 6.5, blast: 27, damage: 38 };
const MINE = { arm: 2.5, trigger: 21, blast: 32, damage: 42 };
const CRATE = { reach: 17, respawn: 50 };
const SIGHT = 190;                // furthest a sub is ever drawn for the other player
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Distance from a point to a sub's hull line. */
function hullDistance(p, s) {
  const f = forward(s.yaw, s.pitch);
  const t = clamp((p.x - s.x) * f[0] + (p.y - s.y) * f[1] + (p.z - s.z) * f[2], -L, L);
  return Math.hypot(p.x - s.x - f[0] * t, p.y - s.y - f[1] * t, p.z - s.z - f[2] * t);
}

/** Closest points of two hull lines: the unit vector from a to b, and the distance between them. */
function hullGap(a, b) {
  const u = forward(a.yaw, a.pitch), v = forward(b.yaw, b.pitch), w = [a.x - b.x, a.y - b.y, a.z - b.z], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const uv = dot(u, v), uw = dot(u, w), vw = dot(v, w), den = 1 - uv * uv;
  let s = den > 1e-4 ? clamp((uv * vw - uw) / den, -L, L) : 0;
  const t = clamp(vw + uv * s, -L, L); s = clamp(uv * t - uw, -L, L);
  const d = [0, 1, 2].map((i) => -(w[i] + u[i] * s - v[i] * t)), gap = Math.hypot(...d);
  return { gap, dir: gap > 1e-3 ? d.map((c) => c / gap) : [0, 1, 0] };
}

export class Room {
  /**
   * With `practice`, one player hunts stationary targets that never shoot back.
   * With 2 seats it is a duel. With 3 or 4 it is everyone for themselves: the last one afloat takes the round.
   */
  constructor(code, world, random = Math.random, practice = false, seats = 2) {
    Object.assign(this, { code, world, random, practice, seats, players: Array(seats).fill(null), tick: 0, time: 0, phase: 'waiting', timer: 0, round: 0, paused: false, idle: 0 });
    // The number is public and finds the game in the lobby. The code is the secret in an invite link, which opens it without the password.
    this.number = 0; this.password = null;
    this.clearField();
  }

  clearField() {
    this.torpedoes = []; this.mines = []; this.decoys = []; this.nextId = this.nextId ?? 1;
    this.crates = this.world.crates.map((c) => ({ ...c, wait: 0 }));
  }

  /** The game's row in the lobby, or null when there is nothing to show. */
  listing() {
    const here = this.here;
    if (this.practice || !here.some((p) => p.connected) || (this.phase === 'matchEnd' && here.length < 2)) return null;
    return { n: this.number, names: here.map((p) => p.name), map: this.world.index, seats: this.seats, open: this.phase === 'waiting' && here.length < this.seats, locked: this.password !== null };
  }
  /** Everyone who has a seat, connected or not. */
  get here() { return this.players.filter(Boolean); }
  /** With only two left, a lost connection stops the clock; in a bigger match the others play on. */
  get duel() { return this.here.length <= 2; }
  /** Whoever may start a match early: the longest-seated player who is connected. */
  get host() { return this.here.find((p) => p.connected) ?? null; }
  opensWith(password) { return this.password === null || (typeof password === 'string' && password.trim().toLowerCase() === this.password.toLowerCase()); }

  // ---- people ----------------------------------------------------------------

  /** `ready` is false for someone whose page still has to load the sea; the match waits for them. */
  join(name, send, ready = true) {
    const slot = this.players.indexOf(null);
    if (slot < 0 || (this.seats > 2 && this.phase !== 'waiting')) return null;
    const p = {
      slot, name, send, token: crypto.randomBytes(12).toString('hex'), connected: true, away: 0, ready, wait: 0, wins: 0, rematch: false,
      stats: { fired: 0, hits: 0, damage: 0 }, contactId: this.contactName(),
    };
    this.players[slot] = p;
    this.outfit(p);
    send({ t: 'joined', code: this.code, token: p.token, slot, map: this.world.index, password: this.password });
    if (this.practice) { this.addTarget(p); this.setPhase('practice', 0); }
    else this.tryStart();
    return p;
  }

  /** Starts once every seat is taken and every page is ready to play. */
  tryStart() { if (this.here.length === this.seats && !this.fighting && this.here.every((p) => p.ready)) this.startMatch(); else this.announce(); }

  addTarget(p) {
    const q = { slot: 1 - p.slot, name: 'Target', send() {}, token: null, bot: true, connected: true, away: 0, wins: 0, rematch: false, stats: { fired: 0, hits: 0, damage: 0 }, contactId: this.contactName() };
    this.players[q.slot] = q; this.placeTarget(q, p, true);
  }

  /** Puts a fresh target in open water within ping range of the player; the first one is ahead of the bow. */
  placeTarget(q, p, ahead = false) {
    this.outfit(q); q.respawn = 0; q.contactId = this.contactName();
    for (let n = 0; n < 900; n++) {
      const a = ahead && n < 500 ? p.sub.yaw + (this.random() - 0.5) * 1.1 : this.random() * Math.PI * 2, d = 190 + this.random() * 110;
      const x = p.sub.x + Math.sin(a) * d, z = p.sub.z + Math.cos(a) * d, floor = n < 200 ? -200 : this.world.roofAt(x, z) + 19;      // over higher ground, look above it
      const at = { x, y: clamp(Math.max(floor, p.sub.y + (this.random() - 0.5) * 50), -200, -14), z, yaw: this.random() * Math.PI * 2 };
      if (Math.max(Math.abs(at.x), Math.abs(at.z)) > LIMIT - 95 || this.world.sample(at.x, at.y, at.z) < 17 || !this.world.clear(p.sub, at)) continue;
      q.sub = newSub(at); return;
    }
  }

  resume(token, send) {
    const p = this.players.find((q) => q && q.token === token);
    if (!p) return null;
    p.send = send; p.connected = true; p.away = 0; p.seq = 0;
    send({ t: 'joined', code: this.code, token, slot: p.slot, map: this.world.index, password: this.password });
    if (this.paused && this.here.every((q) => q.connected)) { this.paused = false; if (this.phase === 'play') { this.resumeTo = this.timer; this.setPhase('countdown', 3); } }
    this.announce();
    return p;
  }

  drop(p) {
    if (this.players[p.slot] !== p) return;
    p.connected = false; p.away = 0;
    // The seat is kept for a while, so reloading the page is harmless.
    if (this.fighting && this.duel) this.paused = true;
    else p.input = { o: 1, r: 0, v: 0 };      // the others play on while this one drifts to a stop
    this.announce();
  }

  leave(p) {
    if (this.players[p.slot] !== p) return;
    this.players[p.slot] = null;
    if (this.practice) return;
    const here = this.here, [other] = here;
    if (!other) return;
    if (here.length === 1) { if (this.fighting) this.endMatch(other.slot, 'left'); else if (this.seats === 2 || this.phase === 'matchEnd') this.toWaiting(other); else this.announce(); return; }
    this.event({ e: 'left', name: p.name });
    this.announce();
    if (this.phase === 'play') this.settle('left'); else if (this.phase === 'matchEnd') this.tryRematch();
  }
  get fighting() { return ['countdown', 'play', 'roundEnd'].includes(this.phase); }

  toWaiting(p) {
    this.paused = false; this.round = 0; p.wins = 0; p.rematch = false;
    this.clearField(); this.outfit(p); this.setPhase('waiting', 0);
  }

  get empty() { return !this.players.some((p) => p?.connected && !p.bot); }
  /** A sonar label that nothing else in the water is using. */
  contactName() { for (;;) { const id = 'S' + (10 + Math.floor(this.random() * 89)); if (!this.here.some((p) => p.contactId === id) && !this.decoys.some((d) => d.contactId === id)) return id; } }

  outfit(p) {
    // Start places are evenly spread, and everyone moves on to the next one each round.
    const here = this.here, crowd = this.fighting || this.starting ? here.length : this.seats, places = this.world.places(crowd);
    const spawn = places[((crowd === this.seats ? p.slot : here.indexOf(p)) + this.round) % crowd];
    Object.assign(p, {
      sub: newSub(spawn), input: { o: 1, r: 0, v: 0 }, seq: p.seq ?? 0, hull: 100, tubes: Array(RULES.tubes).fill(0), reserve: RULES.reserve,
      mines: RULES.mines, decoys: RULES.decoys, pingWait: 0, burst: 0, exposed: 0, mineSight: 0, bump: 0, bearing: null, heard: new Map(), pinged: new Map(), fireWait: 0, mastUp: false, mastTime: 0, mastWait: 0,
    });
  }

  // ---- match flow ------------------------------------------------------------

  setPhase(phase, timer) { this.phase = phase; this.timer = timer; this.announce(); }

  startMatch() {
    this.round = 0; this.starting = true;
    for (const p of this.here) { p.wins = 0; p.rematch = false; p.stats = { fired: 0, hits: 0, damage: 0 }; }
    this.startRound();
    this.starting = false;
    if (this.duel && this.here.some((p) => !p.connected)) { this.paused = true; this.announce(); }
  }

  startRound() {
    this.round++; this.resumeTo = null; this.sweep = RULES.sweepTime;
    this.clearField();
    for (const p of this.here) this.outfit(p);
    this.setPhase('countdown', 4);
  }

  /** Ends the round once no more than one sub is left afloat. */
  settle(reason) {
    const afloat = this.here.filter((p) => p.hull > 0);
    if (afloat.length < 2) this.endRound(afloat[0]?.slot ?? null, reason);
  }

  tryRematch() { if (this.phase === 'matchEnd' && this.here.length > 1 && this.here.every((p) => p.rematch)) this.startMatch(); else this.announce(); }

  /** The one player with the highest score, or null for a tie. */
  leader(score, among = this.here) {
    const top = Math.max(...among.map(score)), best = among.filter((p) => score(p) === top);
    return best.length === 1 ? best[0].slot : null;
  }

  endRound(winner, reason) {
    if (this.phase !== 'play') return;
    if (winner !== null) this.players[winner].wins++;
    this.lastRound = { winner, reason };
    this.setPhase('roundEnd', 6);
  }

  endMatch(winner, reason) {
    this.paused = false; this.result = { winner, reason };
    this.setPhase('matchEnd', 0);
  }

  announce() {
    const seat = (p) => p && { name: p.name, wins: p.wins, connected: p.connected, ready: p.ready, rematch: p.rematch, stats: p.stats, afloat: p.hull > 0 };
    for (const p of this.players) this.tell(p, {
      t: 'room', phase: this.phase, timer: r2(this.timer), round: this.round, paused: this.paused, seats: this.seats, host: this.host?.slot ?? null, players: this.players.map(seat),
      last: this.phase === 'roundEnd' ? this.lastRound : null, result: this.phase === 'matchEnd' ? this.result : null,
    });
  }

  tell(p, msg) { if (p?.connected) p.send(msg); }
  event(msg) { for (const p of this.players) this.tell(p, { t: 'ev', ...msg }); }

  // ---- player actions ----------------------------------------------------------

  handle(p, m) {
    if (this.players[p.slot] !== p) return;
    switch (m.t) {
      case 'ready':    // the page has loaded the sea and can play
        if (!p.ready) { p.ready = true; if (!this.practice) this.tryStart(); }
        break;
      case 'in': {
        const pick = (v, lo, hi) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : 0);
        p.input = { o: pick(m.o, 0, 5), r: pick(m.r, -1, 1), v: pick(m.v, -1, 1) };
        if (Number.isSafeInteger(m.s)) p.seq = m.s;
        break;
      }
      case 'fire': case 'mine': case 'decoy': case 'ping': case 'mast':
        if (p.hull > 0 && ['play', 'waiting', 'practice'].includes(this.phase)) this[m.t](p);
        break;
      case 'start':    // the host needn't wait for every seat to fill
        if (this.phase === 'waiting' && this.here.length > 1 && this.host === p && this.here.every((q) => q.ready)) this.startMatch();
        break;
      case 'rematch':
        if (this.phase !== 'matchEnd' || this.here.length < 2) break;
        p.rematch = true; this.tryRematch();
        break;
      case 'wait':     // opponent has gone: go back to free diving and wait for another
        if (this.phase === 'matchEnd' && this.here.length === 1) this.toWaiting(p);
        break;
    }
  }

  foes(p) { return this.here.filter((q) => q !== p); }
  /** Enemies still afloat, nearest first. */
  targets(p) { return this.foes(p).filter((q) => q.hull > 0).sort((a, b) => dist(a.sub, p.sub) - dist(b.sub, p.sub)); }

  fire(p) {
    const tube = p.tubes.findIndex((t) => t === 0);
    if (tube < 0 || p.fireWait > 0) return;
    const f = forward(p.sub.yaw, p.sub.pitch), s = p.sub;
    p.fireWait = 0.4;
    if (p.reserve > 0) { p.reserve--; p.tubes[tube] = RULES.reload; } else p.tubes[tube] = -1;
    // A firm track within reach of the bow is handed to the torpedo as a waypoint.
    let way = null, best = 0.76;
    for (const q of this.targets(p)) {
      const at = p.heard.get(q.contactId)?.at; if (!at) continue;
      const dot = ((at.x - s.x) * f[0] + (at.y - s.y) * f[1] + (at.z - s.z) * f[2]) / (dist(at, s) || 1);
      if (dot > best) { best = dot; way = { x: at.x, y: at.y, z: at.z }; }
    }
    this.torpedoes.push({ id: this.nextId++, owner: p.slot, x: s.x + f[0] * 17, y: s.y + f[1] * 17 - 0.6, z: s.z + f[2] * 17, yaw: s.yaw, pitch: s.pitch, age: 0, way, kick: clamp(s.speed + 5, 12, TORPEDO.speed) });
    p.burst = Math.max(p.burst, 0.55); p.stats.fired++;
    this.tell(p, { t: 'ev', e: 'launch' });
    for (const q of this.targets(p)) if (dist(q.sub, s) < 520) this.tell(q, { t: 'ev', e: 'incoming', b: r2(Math.atan2(s.x - q.sub.x, s.z - q.sub.z)) });
  }

  mine(p) {
    if (p.mines < 1 || p.fireWait > 0) return;
    const f = forward(p.sub.yaw, p.sub.pitch);
    p.mines--; p.fireWait = 0.6; p.burst = Math.max(p.burst, 0.2);
    this.mines.push({ id: this.nextId++, owner: p.slot, x: p.sub.x - f[0] * 17, y: p.sub.y - f[1] * 17, z: p.sub.z - f[2] * 17, age: 0 });
    this.tell(p, { t: 'ev', e: 'minelaid' });
  }

  decoy(p) {
    if (p.decoys < 1 || p.fireWait > 0) return;
    const f = forward(p.sub.yaw, p.sub.pitch);
    p.decoys--; p.fireWait = 0.6;
    // Either blip may keep the old name, so the enemy can't tell which one is the sub.
    const d = { id: this.nextId++, owner: p.slot, x: p.sub.x - f[0] * 14, y: p.sub.y - f[1] * 14, z: p.sub.z - f[2] * 14, age: 0, contactId: this.contactName() };
    if (this.random() < 0.5) [d.contactId, p.contactId] = [p.contactId, d.contactId];
    this.decoys.push(d);
    this.tell(p, { t: 'ev', e: 'decoy' });
  }

  ping(p) {
    if (p.pingWait > 0) return;
    p.pingWait = RULES.pingCooldown; p.exposed = Math.max(p.exposed, 3.5); p.mineSight = 7;
    const at = { x: r2(p.sub.x), y: r2(p.sub.y), z: r2(p.sub.z) }, found = [];
    this.tell(p, { t: 'ev', e: 'ping', own: true, ...at });
    for (const q of this.targets(p)) {
      this.tell(q, { t: 'ev', e: 'ping', own: false, ...at });
      const d = dist(q.sub, p.sub);
      if (d >= (this.world.clear(p.sub, q.sub) ? 620 : 210) * (1 - 0.45 * this.world.cover(q.sub.x, q.sub.y, q.sub.z))) continue;
      p.pinged.set(q.slot, 4);
      found.push({ d: Math.round(d), b: Math.round(Math.atan2(q.sub.x - p.sub.x, q.sub.z - p.sub.z) * 1000) / 1000 });
    }
    // The nearest comes first; the rest go along with it.
    const [first, ...more] = found;
    this.tell(p, { t: 'ev', e: 'echo', ...(first ?? { none: true }), ...(more.length ? { more } : {}) });
  }

  /** Raises or lowers the radio mast. While it is up, the enemy has a bearing on it. */
  mast(p) {
    if (p.mastUp) { this.lowerMast(p, 'ordered'); return; }
    if (p.hull <= 0 || p.mastWait > 0 || mastBlock(p.sub)) return;
    p.mastUp = true; p.mastTime = 0; this.tell(p, { t: 'ev', e: 'mastup' });
    for (const q of this.targets(p)) this.tell(q, { t: 'ev', e: 'enemymast', b: r2(Math.atan2(p.sub.x - q.sub.x, p.sub.z - q.sub.z) + (this.random() - 0.5) * 0.3) });
  }

  lowerMast(p, why, wait = 3) { p.mastUp = false; p.mastTime = 0; p.mastWait = wait; this.tell(p, { t: 'ev', e: 'mastdown', why }); }

  stepMast(p, dt) {
    p.mastWait = Math.max(0, p.mastWait - dt); if (!p.mastUp) return;
    const block = this.phase === 'roundEnd' ? 'ordered' : mastBlock(p.sub); if (block) { this.lowerMast(p, block); return; }
    if ((p.mastTime += dt) < RULES.mastTime) return;
    const [q] = this.targets(p); this.lowerMast(p, 'done', RULES.mastCooldown);      // headquarters reports the nearest
    if (!q) { this.tell(p, { t: 'ev', e: 'radio', none: 1 }); return; }
    // Only a rough position leaves the server, so the exact one can't be dug out of the message.
    const a = this.random() * Math.PI * 2, off = Math.sqrt(this.random()) * RULES.radioError;
    this.tell(p, { t: 'ev', e: 'radio', x: Math.round(q.sub.x + Math.cos(a) * off), z: Math.round(q.sub.z + Math.sin(a) * off) });
  }

  // ---- simulation --------------------------------------------------------------

  step(dt = DT) {
    this.tick++; this.time += dt;
    for (const p of this.players) if (p && !p.connected && (p.away += dt) > GRACE) { this.leave(p); break; }
    for (const p of this.players) if (p?.connected && !p.ready && (p.wait += dt) > READY) { this.tell(p, { t: 'err', msg: "This page took too long to get the sea ready. Reload it and join again." }); this.leave(p); break; }
    if (this.paused) {
      if (this.tick % 15 === 0) this.snapshots();
      return;
    }
    if (this.phase === 'countdown' && (this.timer -= dt) <= 0) {
      const t = this.resumeTo ?? RULES.roundTime; this.resumeTo = null;
      this.setPhase('play', t);
    } else if (this.phase === 'roundEnd') {
      if ((this.timer -= dt) <= 0) {
        if (this.here.some((p) => p.wins >= RULES.winsNeeded) || this.round >= RULES.maxRounds) this.endMatch(this.leader((p) => p.wins), 'score');
        else this.startRound();
      }
    }
    if (['play', 'waiting', 'practice', 'roundEnd'].includes(this.phase)) this.simulate(dt);
    if (this.phase === 'play') {
      this.timer -= dt;
      if (this.timer <= this.sweep) {
        this.sweep -= RULES.sweepEvery;
        for (const p of this.here) p.exposed = Math.max(p.exposed, 4);
        this.event({ e: 'sweep' });
      }
      if (this.timer <= 0) this.endRound(this.leader((p) => Math.round(p.hull)), 'time');
    }
    if (this.tick % 2 === 0) this.snapshots();
  }

  simulate(dt) {
    for (const p of this.players) if (p && p.hull > 0) this.stepPlayer(p, dt);
    for (const q of this.players) if (q?.bot && q.respawn > 0 && (q.respawn -= dt) <= 0) {
      const [p] = this.foes(q); if (p) { this.placeTarget(q, p); this.tell(p, { t: 'ev', e: 'newtarget', slot: q.slot }); }
    }
    this.collideSubs();
    this.stepTorpedoes(dt);
    this.stepMines(dt);
    this.decoys = this.decoys.filter((d) => {
      d.age += dt; d.y += this.world.sample(d.x, d.y - 3, d.z) > 2 ? -0.5 * dt : 0;
      return d.age < 22;
    });
    for (const c of this.crates) {
      if (c.wait > 0) { c.wait = Math.max(0, c.wait - dt); continue; }
      const p = this.players.find((q) => q && q.hull > 0 && hullDistance(c, q.sub) < CRATE.reach);
      if (!p) continue;
      c.wait = CRATE.respawn;
      p.hull = Math.min(100, p.hull + 25); p.reserve = Math.min(RULES.reserve, p.reserve + 2);
      p.mines = Math.min(RULES.mines, p.mines + 1); p.decoys = Math.min(RULES.decoys, p.decoys + 1);
      p.tubes = p.tubes.map((t) => (t === -1 && p.reserve > 0 ? (p.reserve--, RULES.reload) : t));
      this.tell(p, { t: 'ev', e: 'supply' });
    }
  }

  stepPlayer(p, dt) {
    const wasStuck = p.sub.stuck > 0;
    const impact = stepSub(p.sub, p.input, this.world, dt);
    if (p.sub.stuck > 0 && !wasStuck) { p.burst = Math.max(p.burst, 0.5); this.tell(p, { t: 'ev', e: 'aground' }); }
    if (wasStuck && p.sub.stuck === 0) this.tell(p, { t: 'ev', e: 'afloat' });
    for (const k of ['pingWait', 'exposed', 'mineSight', 'bump', 'fireWait']) p[k] = Math.max(0, p[k] - dt);
    for (const [slot, left] of p.pinged) if (left > dt) p.pinged.set(slot, left - dt); else p.pinged.delete(slot);
    p.burst = Math.max(0, p.burst - dt * 0.2);
    this.stepMast(p, dt);
    p.tubes = p.tubes.map((t) => (t > 0 ? Math.max(0, t - dt) : t));
    if (impact > 3 && p.bump === 0) {
      p.bump = 1; p.burst = Math.max(p.burst, 0.4);
      this.tell(p, { t: 'ev', e: 'bump' });
      this.hurt(p, (impact - 2) * 1.65, null, 'rock');
    }
    if (p.sub.y < CRUSH) this.hurt(p, (2 + (CRUSH - p.sub.y) * 0.25) * dt, null, 'pressure');
  }

  /** Subs are solid: they shove each other aside, and ramming hurts both. */
  collideSubs() { const subs = this.here; for (let i = 0; i < subs.length; i++) for (let j = i + 1; j < subs.length; j++) this.collide(subs[i], subs[j]); }
  collide(p, q) {
    if (p.hull <= 0 || q.hull <= 0) return;
    const a = p.sub, b = q.sub; if (dist(a, b) > 32) return;
    const { gap, dir } = hullGap(a, b); if (gap >= 4.6) return;
    const push = (4.6 - gap) / 2, along = (s) => { const f = forward(s.yaw, s.pitch); return f[0] * s.speed * dir[0] + (f[1] * s.speed + s.vy) * dir[1] + f[2] * s.speed * dir[2]; };
    const closing = along(a) - along(b);
    for (const [s, k] of [[a, -1], [b, 1]]) if (!(s.stuck > 0)) { s.x += dir[0] * push * k; s.y = Math.min(-5, s.y + dir[1] * push * k); s.z += dir[2] * push * k; if (closing > 0) s.speed *= 0.9; }
    if (closing < 2.7) return;
    for (const s of [p, q]) if (s.bump === 0) { s.bump = 1; s.burst = Math.max(s.burst, 0.5); this.tell(s, { t: 'ev', e: 'rammed' }); this.hurt(s, (closing - 1.35) * 1.35, null, 'ram', s === p ? q : p); }
  }

  noise(p) {
    const straining = p.input.o === 0 || p.input.v > 0;
    return Math.min(1.3, engineNoise(p.sub, straining) + p.burst);
  }

  hurt(p, amount, by, cause, rammer = null) {
    if (this.phase === 'roundEnd' || p.hull <= 0) return;
    const dealt = Math.min(p.hull, amount);
    p.hull -= dealt;
    if (by && by !== p) { by.stats.damage += Math.round(dealt); by.stats.hits++; }
    if (p.hull > 0) { if (p.bot && by) this.tell(by, { t: 'ev', e: 'target', hull: Math.ceil(p.hull) }); return; }
    p.hull = 0;
    this.event({ e: 'sunk', slot: p.slot, x: r2(p.sub.x), y: r2(p.sub.y), z: r2(p.sub.z), yaw: r4(p.sub.yaw), why: cause, by: (by ?? rammer)?.slot ?? null });
    if (p.bot) { p.respawn = 8; return; }
    if (this.phase === 'waiting' || this.phase === 'practice') { this.clearField(); this.outfit(p); return; }
    // Both can go down on the same tick, so settle the round after this tick's damage is in.
    queueMicrotask(() => { if (this.phase !== 'play') return; this.settle(cause); if (this.phase === 'play') this.announce(); });
  }

  explode(at, blast, damage, owner) {
    this.event({ e: 'boom', x: r2(at.x), y: r2(at.y), z: r2(at.z), s: blast });
    for (const p of this.players) {
      if (!p || p.hull <= 0) continue;
      const d = hullDistance(at, p.sub);
      if (d > blast) continue;
      const share = clamp(1.25 - d / blast, 0, 1);
      if (!this.world.clear(at, p.sub) && d > 10) continue;
      this.tell(p, { t: 'ev', e: 'hit', b: r2(Math.atan2(at.x - p.sub.x, at.z - p.sub.z)) });
      if (owner !== p.slot) this.tell(this.players[owner], { t: 'ev', e: 'scored' });
      this.hurt(p, damage * share, this.players[owner], 'enemy');
    }
    for (const m of this.mines) if (!m.dead && dist(m, at) < blast) m.dead = true;
  }

  stepTorpedoes(dt) {
    for (const t of this.torpedoes) {
      t.age += dt;
      const f = forward(t.yaw, t.pitch), foes = this.here.filter((q) => q.slot !== t.owner && q.hull > 0);
      const seen = (o, noise) => {
        const dx = o.x - t.x, dy = o.y - t.y, dz = o.z - t.z, d = Math.hypot(dx, dy, dz) || 1;
        const reach = 55 + 110 * Math.min(1, noise);
        return d < reach && (dx * f[0] + dy * f[1] + dz * f[2]) / d > 0.45 && this.world.clear(t, o) ? noise / (d + 20) : 0;
      };
      let goal = null, best = 0;
      for (const foe of foes) { const q = seen(foe.sub, this.noise(foe)); if (q > best) { best = q; goal = foe.sub; } }
      for (const d of this.decoys) if (d.owner !== t.owner) { const q = seen(d, 0.95); if (q > best) { best = q; goal = d; } }
      t.hot = !!goal;
      if (!goal && t.way) { if (dist(t, t.way) < 45) t.way = null; else goal = t.way; }
      if (goal) {
        const dx = goal.x - t.x, dy = goal.y - t.y, dz = goal.z - t.z, turn = TORPEDO.turn * dt;
        t.yaw += clamp(wrapAngle(Math.atan2(dx, dz) - t.yaw), -turn, turn);
        t.pitch += clamp(Math.atan2(dy, Math.hypot(dx, dz)) - t.pitch, -turn, turn);
      } else t.pitch *= 1 - 0.4 * dt;
      const g = forward(t.yaw, t.pitch), v = Math.min(TORPEDO.speed, t.kick + 14 * t.age) * dt;
      t.x += g[0] * v; t.y = Math.min(-1.5, t.y + g[1] * v); t.z += g[2] * v;

      const armed = t.age > TORPEDO.arm;
      const near = foes.some((foe) => hullDistance(t, foe.sub) < TORPEDO.fuze) || this.decoys.some((d) => d.owner !== t.owner && dist(d, t) < 5 && (d.age = 99));
      if (this.world.sample(t.x, t.y, t.z) < 1 || (armed && near)) { t.dead = true; if (armed) this.explode(t, TORPEDO.blast, TORPEDO.damage, t.owner); }
      else if (t.age > TORPEDO.life) t.dead = true;
    }
    this.torpedoes = this.torpedoes.filter((t) => !t.dead);
  }

  stepMines(dt) {
    for (const m of this.mines) {
      m.age += dt;
      if (m.age > MINE.arm && this.here.some((q) => q.slot !== m.owner && q.hull > 0 && hullDistance(m, q.sub) < MINE.trigger && this.world.clear(m, q.sub))) m.dead = true;
    }
    // Exploding mines can set off others, so keep going until nothing new goes off.
    for (let m; (m = this.mines.find((q) => q.dead && !q.done));) { m.done = true; this.explode(m, MINE.blast, MINE.damage, m.owner); }
    this.mines = this.mines.filter((m) => !m.dead);
  }

  // ---- what each player can sense ------------------------------------------------

  /** Signal strength of a sound source for a listener: above 1 gives a bearing, above 1.7 a track. */
  signal(p, src, noise) {
    const w = this.world, s = p.sub, d = dist(s, src) || 1;
    let q = (640 * noise) / d;
    q *= 1 - 0.55 * Math.min(1, Math.abs(s.speed) / MAX_SPEED);               // our own flow noise deafens us
    q *= 1 - 0.5 * w.cover(src.x, src.y, src.z);                       // reefs crackle and scatter sound
    if ((s.y - THERMOCLINE) * (src.y - THERMOCLINE) < 0) q *= 0.6;     // the layer bends sound away
    if (!w.clear(s, src)) q *= 0.5;                                    // rock in the way
    return q;
  }

  senses(p) {
    const out = [], now = this.time;
    const hear = (src, id, noise, exposed, least = 0) => {
      const strength = Math.max(least, this.signal(p, src, noise));
      let h = p.heard.get(id);
      if (!h) p.heard.set(id, (h = { next: 0 }));
      h.stamp = now;
      const firm = exposed || strength > 1.7;
      if (!firm && strength < 1) { h.next = 0; h.at = null; return; }
      if (now >= h.next || (firm && !h.at)) {
        const d = dist(p.sub, src), blur = firm ? Math.min(9, d * 0.02) : 0, j = () => (this.random() - 0.5) * 2;
        h.next = now + (firm ? 0.5 : 1.1);
        h.brg = Math.atan2(src.x - p.sub.x, src.z - p.sub.z) + (firm ? 0 : j() * 0.16);
        h.at = firm ? { x: r2(src.x + j() * blur), y: r2(src.y + j() * blur), z: r2(src.z + j() * blur) } : null;
      }
      out.push({ id, q: r2(Math.min(3, strength)), b: r2(h.brg), ...(h.at ?? {}) });
    };
    if (p.hull <= 0) return out;
    for (const q of this.targets(p)) hear(q.sub, q.contactId, this.noise(q), q.exposed > 0 || p.pinged.has(q.slot), q.mastUp ? 1.05 : 0);
    for (const d of this.decoys) if (d.owner !== p.slot) hear(d, d.contactId, 0.8, false);
    for (const [id, h] of p.heard) if (h.stamp !== now) p.heard.delete(id);
    return out;
  }

  visible(p, o, range = SIGHT) {
    const d = dist(p.sub, o);
    if (d > range) return false;
    if (d < 60) return true;
    // The camera rides above and behind the sub, so check from there too.
    return this.world.clear(p.sub, o) || this.world.clear({ x: p.sub.x, y: Math.min(-2, p.sub.y + 14), z: p.sub.z }, { x: o.x, y: o.y + 4, z: o.z });
  }

  snapshots() { for (const p of this.players) if (p?.connected && !p.bot) this.tell(p, this.snapshot(p)); }

  snapshot(p) {
    // Someone sunk with the fight still on watches the others, and so may see everything.
    const s = p.sub, ghost = p.hull <= 0 && !this.duel && (this.phase === 'play' || this.phase === 'roundEnd'), pose = (o) => [o.id, r2(o.x), r2(o.y), r2(o.z), r4(o.yaw), r4(o.pitch)];
    const spot = (o) => [o.id, r2(o.x), r2(o.y), r2(o.z), o.owner === p.slot ? 1 : 0];
    const msg = {
      t: 's', k: this.tick, a: p.seq, ph: this.phase, tm: r2(this.timer),
      me: { ...Object.fromEntries(MOTION.map((k) => [k, r4(s[k])])), stuck: r2(s.stuck), free: r2(s.free) },
      hull: r2(p.hull), tubes: p.tubes.map(r2), res: p.reserve, mines: p.mines, decoys: p.decoys, noise: r2(this.noise(p)), pw: r2(p.pingWait), mast: [p.mastUp ? 1 : 0, r2(p.mastTime), r2(p.mastWait)],
      c: this.senses(p),
      tp: this.torpedoes.filter((t) => ghost || t.owner === p.slot || dist(t, s) < 360).map((t) => [...pose(t), t.owner === p.slot ? 1 : 0, t.hot ? 1 : 0]),
      mn: this.mines.filter((m) => ghost || m.owner === p.slot || this.visible(p, m, p.mineSight > 0 ? 330 : 120)).map(spot),
      dc: this.decoys.filter((d) => ghost || d.owner === p.slot || this.visible(p, d, 150)).map(spot),
      cr: this.crates.map((c) => (c.wait > 0 ? 0 : 1)),
    };
    msg.foes = this.targets(p).filter((q) => ghost || this.visible(p, q.sub)).map((q) => [q.slot, r2(q.sub.x), r2(q.sub.y), r2(q.sub.z), r4(q.sub.yaw), r4(q.sub.pitch), r2(q.sub.speed), q.mastUp ? 1 : 0]);
    if (ghost) msg.gh = 1;
    return msg;
  }
}
