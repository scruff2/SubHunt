import crypto from 'node:crypto';
import { THERMOCLINE, CRUSH, LIMIT } from '../shared/world.js';
import { Captain, NAMES } from './captain.js';
import { Nature, WHALE } from './nature.js';
import { Fleet } from './fleet.js';
import { CHAPTERS, stocked, board } from '../shared/campaign.js';
import { FIELDS } from './minefield.js';
import { Treasure, Mission, rivalsIn, missionTime } from './quests.js';
import { pickOptions, MISSIONS } from '../shared/options.js';
import { EVERY, newEar, point, fool, overhear, listen } from './listen.js';
import { DT, RULES, MOTION, HULLS, MAX_SPEED, HALF_LENGTH as L, mastBlock, newSub, stepSub, forward, engineNoise, wrapAngle } from '../shared/sim.js';

const READY = 60;                 // seconds a player's page has to get the sea ready before the seat is given up
const GRACE = 45;                 // seconds a dropped player has to come back
// 28 m/s is about 54 knots, as real ones run; a sub at flank does 30.
const TORPEDO = { speed: 28, life: 40, turn: 0.34, arm: 0.55, fuze: 6.5, blast: 27, damage: 38 };
const MINE = { arm: 2.5, trigger: 21, blast: 32, damage: 42 };
const CRATE = { reach: 17, respawn: 50 };
const SIGHT = 190;                // furthest a sub is ever drawn for the other player
const LIGHT = { day: 1, dusk: 0.8, night: 0.5 };      // how far eyes reach, against daylight; a sub with its lamp lit is seen from as far as ever
const MOVIE = 10;                 // most seconds of a torpedo's run that are kept to show afterwards
const newStats = () => ({ fired: 0, struck: 0, hits: 0, damage: 0, sunk: 0, ships: 0, longest: 0 });
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Distance from a point to a sub's hull line. */
function hullDistance(p, s, half = L) {
  const f = forward(s.yaw, s.pitch);
  const t = clamp((p.x - s.x) * f[0] + (p.y - s.y) * f[1] + (p.z - s.z) * f[2], -half, half);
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
   * `options` are those of shared/options.js; with teams, odd and even seats fight each other. `solo` starts as soon as
   * one player is ready, and keeps the game out of the lobby. `chapter` is one of shared/campaign.js: `carry` is what was
   * left of the submarine after the one before, and `pick` what she then took from the supply boat.
   */
  constructor(code, world, random = Math.random, practice = false, seats = 2, { solo = false, mission = null, chapter = null, carry = null, pick = null, ...options } = {}) {
    const story = CHAPTERS[chapter]; if (story) { mission = story.mission; options = { fill: options.fill, time: story.time, weather: story.weather }; }
    options = pickOptions(options); if (options.mode === 'teams') seats = 4;
    const level = Object.hasOwn(FIELDS, String(options.fill)) ? options.fill : 'normal';
    if (mission) { options = { ...options, mode: 'battle', ships: 'none', fill: !rivalsIn(mission) ? 'none' : options.fill === 'none' ? 'normal' : options.fill }; seats = 1 + rivalsIn(mission); solo = true; }
    Object.assign(this, { code, world, random, practice, seats, solo, options, mission, level, chapter: story ? chapter : null, carry: story && chapter > 0 ? stocked(carry, pick) : null, left: null, treasure: options.mode === 'treasure', fill: options.fill === 'none' ? null : options.fill, teams: options.mode === 'teams', players: Array(seats).fill(null), tick: 0, time: 0, phase: 'waiting', timer: 0, round: 0, paused: false, held: false, still: 0, idle: 0 });
    // The number is public and finds the game in the lobby. The code is the secret in an invite link, which opens it without the password.
    this.number = 0; this.password = null; this.film = []; this.nature = null; this.fleet = null; this.quest = null;
    this.clearField();
  }

  clearField() {
    this.torpedoes = []; this.mines = []; this.decoys = []; this.nextId = this.nextId ?? 1;
    this.crates = this.world.crates.map((c) => ({ ...c, wait: 0 }));
    this.fleet = this.quest = null; this.nature = new Nature(this);
  }

  /** The game's row in the lobby, or null when there is nothing to show. */
  listing() {
    const here = this.here;
    if (this.practice || this.solo || !here.some((p) => p.connected && !p.bot) || (this.phase === 'matchEnd' && here.length < 2)) return null;
    return { n: this.number, names: here.map((p) => p.name), map: this.world.index, seats: this.seats, mode: this.options.mode, open: this.phase === 'waiting' && here.length < this.seats, locked: this.password !== null };
  }
  /** Everyone who has a seat, connected or not. */
  get here() { return this.players.filter(Boolean); }
  /** With only two left, a lost connection stops the clock; in a bigger match the others play on. */
  get duel() { return this.here.length <= 2; }
  /** Whether one person is playing with nobody else, so that stopping the game bothers no one. */
  get alone() { return (this.fighting || this.phase === 'practice') && this.here.filter((p) => !p.bot).length === 1; }
  /** Whoever may start a match early: the longest-seated player who is connected. */
  get host() { return this.here.find((p) => p.connected && !p.bot) ?? null; }
  opensWith(password) { return this.password === null || (typeof password === 'string' && password.trim().toLowerCase() === this.password.toLowerCase()); }

  // ---- people ----------------------------------------------------------------

  /** `ready` is false for someone whose page still has to load the sea; the match waits for them. */
  join(name, send, ready = true) {
    const slot = this.players.indexOf(null);
    if (slot < 0 || (this.seats > 2 && this.phase !== 'waiting')) return null;
    const p = {
      slot, name, send, token: crypto.randomBytes(12).toString('hex'), connected: true, away: 0, ready, wait: 0, wins: 0, rematch: false,
      stats: newStats(), contactId: this.contactName(),
    };
    this.players[slot] = p;
    this.outfit(p);
    send(this.welcome(p));
    if (this.practice) { this.addTarget(p); this.setPhase('practice', 0); }
    else this.tryStart();
    return p;
  }

  welcome(p) { return { t: 'joined', code: this.code, token: p.token, slot: p.slot, map: this.world.index, password: this.password, opt: this.options, mission: this.mission, chapter: this.chapter }; }

  /** Starts once every seat is taken and every page is ready to play. */
  tryStart() { if ((this.here.length === this.seats || (this.solo && this.here.length)) && !this.fighting && this.here.every((p) => p.ready)) this.startMatch(); else this.announce(); }

  /** Someone at a seat with no person behind it. */
  dummy(slot, name) { return (this.players[slot] = { slot, name, send() {}, token: null, bot: true, connected: true, ready: true, away: 0, wins: 0, rematch: false, stats: newStats(), contactId: this.contactName() }); }
  /** Puts a computer captain in every empty seat. */
  addCaptains() {
    const names = NAMES.filter((n) => !this.here.some((p) => p.name === n));
    this.players.forEach((p, slot) => { if (p) return; const q = this.dummy(slot, CHAPTERS[this.chapter]?.rival ?? names.splice(Math.floor(this.random() * names.length), 1)[0]); this.outfit(q); q.captain = new Captain(this, q, this.fill); q.send = (m) => q.captain.hear(m); });
  }

  addTarget(p) {
    const q = this.dummy(1 - p.slot, 'Target'); q.target = true; this.placeTarget(q, p, true);
  }

  /** Puts a fresh target in open water within ping range of the player; the first one is ahead of the bow. */
  placeTarget(q, p, ahead = false) {
    this.outfit(q); q.respawn = 0; q.contactId = this.contactName(); q.lamp = true;
    for (let n = 0; n < 900; n++) {
      const a = ahead && n < 500 ? p.sub.yaw + (this.random() - 0.5) * 1.1 : this.random() * Math.PI * 2, d = 190 + this.random() * 110;
      const x = p.sub.x + Math.sin(a) * d, z = p.sub.z + Math.cos(a) * d, floor = n < 200 ? -200 : this.world.roofAt(x, z) + 19;      // over higher ground, look above it
      const at = { x, y: clamp(Math.max(floor, p.sub.y + (this.random() - 0.5) * 50), -200, -14), z, yaw: this.random() * Math.PI * 2 };
      if (Math.max(Math.abs(at.x), Math.abs(at.z)) > LIMIT - 95 || this.world.sample(at.x, at.y, at.z) < 17 || !this.world.clear(p.sub, at)) continue;
      q.sub = newSub(at); q.sub.moored = true; return;
    }
  }

  resume(token, send) {
    const p = this.players.find((q) => q && q.token === token);
    if (!p) return null;
    p.send = send; p.connected = true; p.away = 0; p.seq = 0;
    send(this.welcome(p));
    this.hold(false);      // the page that opened the menu may be gone; if not, it asks again
    if (this.paused && this.here.every((q) => q.connected)) { this.paused = false; this.regroup(); }
    this.announce();
    return p;
  }

  /** Stops everything while someone who plays alone has the menu open. */
  hold(on) {
    if (on === this.held || (on && !this.alone)) return;
    this.held = on; if (!on) this.regroup(); this.announce();
  }
  /** After a stop, a round goes on with a short countdown. */
  regroup() {
    if (this.phase === 'play') { this.resumeTo = this.timer; this.setPhase('countdown', 3); } else if (this.phase === 'countdown') this.timer = Math.max(this.timer, 3);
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
    if (this.teams && this.fighting && this.sides(here).size === 1) { this.endMatch(other.slot, 'left'); return; }
    if (here.length === 1) { if (this.fighting) this.endMatch(other.slot, 'left'); else if (this.seats === 2 || this.phase === 'matchEnd') this.toWaiting(other); else this.announce(); return; }
    this.event({ e: 'left', name: p.name });
    this.announce();
    if (this.phase === 'play') this.settle('left'); else if (this.phase === 'matchEnd') this.tryRematch();
  }
  get fighting() { return ['countdown', 'play', 'roundEnd'].includes(this.phase); }

  toWaiting(p) {
    this.paused = this.held = false; this.round = 0; p.wins = 0; p.rematch = false;
    this.clearField(); this.outfit(p); this.setPhase('waiting', 0);
  }

  get empty() { return !this.players.some((p) => p?.connected && !p.bot); }
  /** A sonar label that nothing else in the water is using. */
  contactName() { for (;;) { const id = 'S' + (10 + Math.floor(this.random() * 89)); if (!this.here.some((p) => p.contactId === id) && !this.decoys.some((d) => d.contactId === id) && !this.nature?.whales.some((w) => w.contactId === id)) return id; } }

  outfit(p) {
    p.captain?.reset();
    // Start places are evenly spread, and everyone moves on to the next one each round.
    const here = this.here, crowd = this.fighting || this.starting ? here.length : this.seats, places = this.world.places(crowd);
    // Partners start next to each other.
    const line = this.teams ? [0, 2, 1, 3].filter((n) => crowd === this.seats || this.players[n]) : null;
    const spawn = places[((line ? line.indexOf(p.slot) : crowd === this.seats ? p.slot : here.indexOf(p)) + this.round) % crowd];
    Object.assign(p, {
      sub: newSub(spawn), input: { o: 1, r: 0, v: 0 }, seq: p.seq ?? 0, hull: 100, tubes: Array(RULES.tubes).fill(0), reserve: RULES.reserve,
      mines: RULES.mines, decoys: RULES.decoys, pingWait: 0, burst: 0, exposed: 0, mineSight: 0, bump: 0, bearing: null, heard: new Map(), pinged: new Map(), fireWait: 0, mastUp: false, mastTime: 0, mastWait: 0,
      leak: 0, jam: 0, power: 0, scopeUp: false, ear: newEar(), ships: 0, lamp: p.bot ? this.options.time !== 'night' : p.lamp ?? true,
    });
    if (this.carry && !p.bot) board(p, this.carry);
  }

  // ---- match flow ------------------------------------------------------------

  setPhase(phase, timer) { this.phase = phase; this.timer = timer; this.announce(); }

  startMatch() {
    if (this.fill) this.addCaptains();
    this.round = 0; this.starting = true;
    for (const p of this.here) { p.wins = 0; p.rematch = false; p.stats = newStats(); }
    this.startRound();
    this.starting = false;
    if (this.duel && this.here.some((p) => !p.connected)) { this.paused = true; this.announce(); }
  }

  startRound() {
    this.round++; this.resumeTo = null; this.left = null; this.sweep = RULES.sweepTime;
    this.clearField();
    for (const p of this.here) this.outfit(p);
    this.film = []; this.reel = null;
    if (this.mission) { this.quest = new Mission(this, this.mission); this.quest.begin(); }
    else {
      if (this.treasure) this.quest = new Treasure(this);
      // With two sides, one defends the convoy and the other attacks it, turn about.
      const sides = [...this.sides(this.here)].sort(), convoy = this.options.ships === 'convoy' && !this.treasure;
      if (this.options.ships !== 'none') this.fleet = new Fleet(this, convoy, convoy && sides.length === 2 ? sides[this.round % 2] : null);
    }
    this.setPhase('countdown', 4);
  }

  /** Which side a seat fights for; without teams, each is its own. */
  side(slot) { return slot === null ? null : this.mission ? Math.min(1, slot) : this.teams ? slot % 2 : slot; }
  sides(list) { return new Set(list.map((p) => this.side(p.slot))); }

  /** Ends the round once no more than one side is left afloat. */
  settle(reason) {
    if (this.treasure) { if (this.sides(this.here).size < 2) this.endRound(this.here[0]?.slot ?? null, reason); return; }      // the sunk come back
    const afloat = this.here.filter((p) => p.hull > 0);
    if (this.mission) { const [me] = this.here; if (me.hull <= 0) this.quest.end(false, reason); return; }
    if (this.sides(afloat).size < 2) this.endRound(afloat[0]?.slot ?? null, reason);
  }

  tryRematch() { if (this.phase === 'matchEnd' && (this.mission || this.here.length > 1) && this.here.every((p) => p.rematch || p.bot)) this.startMatch(); else this.announce(); }

  /** Someone on the side with the highest score, or null for a tie. Partners' scores are added up. */
  leader(score) {
    const sum = new Map(); for (const p of this.here) sum.set(this.side(p.slot), (sum.get(this.side(p.slot)) ?? 0) + score(p));
    const top = Math.max(...sum.values()), best = [...sum].filter(([, v]) => v === top);
    return best.length === 1 ? this.here.find((p) => this.side(p.slot) === best[0][0]).slot : null;
  }

  endRound(winner, reason) {
    if (this.phase !== 'play') return;
    if (winner !== null) for (const p of this.here) if (this.side(p.slot) === this.side(winner)) p.wins++;
    this.lastRound = { winner, reason };
    this.setPhase('roundEnd', this.reel && this.time - this.reel.at < 0.2 ? 4 + this.reel.long : 6);      // time to watch the last shot again
  }

  endMatch(winner, reason) {
    this.paused = this.held = false; this.result = { winner, reason };
    this.setPhase('matchEnd', 0);
  }

  announce() {
    const seat = (p) => p && { name: p.name, wins: p.wins, connected: p.connected, ready: p.ready, rematch: p.rematch || !!p.bot, bot: p.bot ? 1 : 0, stats: p.stats, afloat: p.hull > 0 };
    for (const p of this.players) this.tell(p, {
      t: 'room', phase: this.phase, timer: r2(this.timer), round: this.round, paused: this.paused, held: this.held, alone: this.alone, seats: this.seats, host: this.host?.slot ?? null, players: this.players.map(seat),
      opt: this.options, mission: this.mission, chapter: this.chapter, left: this.left, guard: this.fleet?.guard ?? null, solo: this.solo ? 1 : 0, last: this.phase === 'roundEnd' ? this.lastRound : null, result: this.phase === 'matchEnd' ? this.result : null,
    });
  }

  tell(p, msg) { if (msg.t === 'ev' && p) overhear(p, msg); if (p?.connected) p.send(msg); }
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
      case 'fire': case 'mine': case 'decoy': case 'ping': case 'mast': case 'scope':
        if (p.hull > 0 && !this.held && ['play', 'waiting', 'practice'].includes(this.phase)) this[m.t](p);
        break;
      case 'lamp': p.lamp = m.on === true; break;
      case 'hold': this.hold(m.on === true); break;
      case 'listen': point(this, p, m.b); break;
      case 'start':    // the host needn't wait for every seat to fill
        if (this.phase === 'waiting' && (this.fill || (this.here.length > 1 && !this.teams)) && this.host === p && this.here.every((q) => q.ready)) this.startMatch();
        break;
      case 'swap': {   // over to the other team, if there is room
        const to = this.players.findIndex((q, i) => !q && i % 2 !== p.slot % 2); if (!this.teams || this.phase !== 'waiting' || to < 0) break;
        this.players[p.slot] = null; this.players[to] = p; p.slot = to; this.outfit(p); this.tell(p, this.welcome(p)); this.announce();
        break;
      }
      case 'rematch':
        if (this.phase !== 'matchEnd' || (this.here.length < 2 && !this.mission)) break;
        p.rematch = true; this.tryRematch();
        break;
      case 'wait':     // opponent has gone: go back to free diving and wait for another
        if (this.phase === 'matchEnd' && this.here.length === 1) this.toWaiting(p);
        break;
    }
  }

  /** Whether something belonging to the captain in seat `owner` is meant for `p`. */
  hostile(owner, p) { return this.side(owner) !== this.side(p.slot); }
  foes(p) { return this.here.filter((q) => this.hostile(q.slot, p)); }
  /** Partners still afloat. */
  mates(p) { return this.here.filter((q) => q !== p && q.hull > 0 && !this.hostile(q.slot, p)); }
  /** Distance from a point, or from a whole sub, to the middle line of something long. */
  lineGap(o, s, half) { return o.rd === undefined ? hullDistance(o, s, half) : Math.min(...[-L, 0, L].map((d) => { const f = forward(o.yaw, o.pitch); return hullDistance({ x: o.x + f[0] * d, y: o.y + f[1] * d, z: o.z + f[2] * d }, s, half); })); }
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
    for (const { at } of p.heard.values()) {
      if (!at) continue;
      const dot = ((at.x - s.x) * f[0] + (at.y - s.y) * f[1] + (at.z - s.z) * f[2]) / (dist(at, s) || 1);
      if (dot > best) { best = dot; way = { x: at.x, y: at.y, z: at.z }; }
    }
    this.torpedoes.push({ id: this.nextId++, owner: p.slot, x: s.x + f[0] * 17, y: s.y + f[1] * 17 - 0.6, z: s.z + f[2] * 17, yaw: s.yaw, pitch: s.pitch, age: 0, way, tick: this.beat, from: { x: s.x, y: s.y, z: s.z }, kick: clamp(s.speed + 5, 12, TORPEDO.speed) });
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
    if (this.random() < 0.5) { [d.contactId, p.contactId] = [p.contactId, d.contactId]; fool(this, p.slot, d.id); }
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
      if (d >= (this.world.clear(p.sub, q.sub) ? 620 : 210) * (1 - 0.45 * this.world.cover(q.sub.x, q.sub.y, q.sub.z)) * (this.nature.mask(q.sub) < 1 ? 0.65 : 1)) continue;
      p.pinged.set(q.slot, 4);
      found.push({ d: Math.round(d), b: Math.round(Math.atan2(q.sub.x - p.sub.x, q.sub.z - p.sub.z) * 1000) / 1000 });
    }
    // Whales echo just as a hull does, and ships more loudly.
    for (const [o, key, reach] of [...(this.practice ? [] : this.nature.whales.map((w) => [w, 'w' + w.i, 560])), ...(this.fleet?.ships ?? []).map((s) => [s, 's' + s.id, 700])]) {
      const d = dist(o, p.sub); if (d >= (this.world.clear(p.sub, o) ? reach : 200)) continue; p.pinged.set(key, 4); found.push({ d: Math.round(d), b: Math.round(Math.atan2(o.x - p.sub.x, o.z - p.sub.z) * 1000) / 1000 });
    }
    // The nearest comes first; the rest go along with it.
    const [first, ...more] = found.sort((a, b) => a.d - b.d).slice(0, 5);
    this.tell(p, { t: 'ev', e: 'echo', ...(first ?? { none: true }), ...(more.length ? { more } : {}) });
  }

  /** Raises or lowers the radio mast. While it is up, the enemy has a bearing on it. */
  mast(p) {
    if (p.mastUp) { this.lowerMast(p, 'ordered'); return; }
    if (p.hull <= 0 || p.mastWait > 0 || mastBlock(p.sub)) return;
    p.mastUp = true; p.mastTime = 0; this.tell(p, { t: 'ev', e: 'mastup' });
    for (const q of this.targets(p)) this.tell(q, { t: 'ev', e: 'enemymast', b: r2(Math.atan2(p.sub.x - q.sub.x, p.sub.z - q.sub.z) + (this.random() - 0.5) * 0.3) });
  }

  /** Raises or lowers the periscope. It needs the same shallow water and low speed as the mast. */
  scope(p) { if (!p.scopeUp && mastBlock(p.sub)) return; p.scopeUp = !p.scopeUp; this.tell(p, { t: 'ev', e: 'scope', up: p.scopeUp ? 1 : 0 }); }

  lowerMast(p, why, wait = 3) { p.mastUp = false; p.mastTime = 0; p.mastWait = wait; this.tell(p, { t: 'ev', e: 'mastdown', why }); }

  stepMast(p, dt) {
    if (p.scopeUp && mastBlock(p.sub)) { p.scopeUp = false; this.tell(p, { t: 'ev', e: 'scope', up: 0, why: mastBlock(p.sub) }); }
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
    // The sea's own clock, and that of the film, stand still along with everything in it.
    this.tick++; if (this.paused || this.held || (this.phase === 'countdown' && this.resumeTo)) this.still++; else this.time += dt;
    for (const p of this.players) if (p && !p.connected && (p.away += dt) > GRACE) { this.leave(p); break; }
    for (const p of this.players) if (p?.connected && !p.ready && (p.wait += dt) > READY) { this.tell(p, { t: 'err', msg: "This page took too long to get the sea ready. Reload it and join again." }); this.leave(p); break; }
    if (this.paused || this.held) {
      if (this.tick % 15 === 0) this.snapshots();
      return;
    }
    if (this.phase === 'countdown' && (this.timer -= dt) <= 0) {
      const t = this.resumeTo ?? (this.mission ? missionTime(this.mission) : RULES.roundTime); this.resumeTo = null;
      this.setPhase('play', t);
    } else if (this.phase === 'roundEnd') {
      if ((this.timer -= dt) <= 0) {
        if (this.mission) this.endMatch(this.lastRound.winner, this.lastRound.reason);
        else if (this.here.some((p) => p.wins >= RULES.winsNeeded) || this.round >= RULES.maxRounds) this.endMatch(this.leader((p) => p.wins), 'score');
        else this.startRound();
      }
    }
    if (['play', 'waiting', 'practice', 'roundEnd'].includes(this.phase)) this.simulate(dt);
    if (this.phase === 'play') {
      this.timer -= dt; this.quest?.step(dt); if (this.phase === 'play') this.checkConvoy();
      if (this.phase === 'play' && this.timer <= this.sweep && !this.mission) {
        this.sweep -= RULES.sweepEvery;
        for (const p of this.here) p.exposed = Math.max(p.exposed, 4);
        this.event({ e: 'sweep' });
      }
      if (this.phase === 'play' && this.timer <= 0) {
        if (this.mission) this.quest.end(false, 'time'); else if (this.fleet?.freighters) this.checkConvoy(true);
        else if (this.treasure) this.endRound(this.leader((p) => this.quest.scores[p.slot]), 'time'); else this.endRound(this.leader((p) => Math.round(p.hull)), 'time');
      }
    }
    if (this.tick % 2 === 0) this.snapshots();
  }

  /** Ends the round once the convoy's fate is settled. Unless two sides fight over it, whoever sank most ships wins. */
  checkConvoy(late = false) {
    const f = this.fleet; if (!f?.freighters || this.mission) return; const left = f.freighters - f.sunk - f.away, lost = f.sunk >= 2; if (!late && left > 0 && !(lost && f.guard !== null)) return;
    if (f.guard === null) this.endRound(this.leader((p) => p.ships), 'convoy'); else this.endRound(this.here.find((p) => (this.side(p.slot) === f.guard) !== lost)?.slot ?? null, 'convoy');
  }

  simulate(dt) {
    this.nature.step(dt); if (this.phase === 'play') this.fleet?.step(dt);
    for (const p of this.players) if (p && p.hull > 0) { if (this.phase === 'play') p.captain?.step(dt); this.stepPlayer(p, dt); }
    for (const q of this.players) if (q?.target && q.respawn > 0 && (q.respawn -= dt) <= 0) {
      const [p] = this.foes(q); if (p) { this.placeTarget(q, p); this.tell(p, { t: 'ev', e: 'newtarget', slot: q.slot }); }
    }
    this.collideSubs();
    this.stepTorpedoes(dt);
    this.stepMines(dt);
    this.decoys = this.decoys.filter((d) => {
      d.age += dt; d.y += this.world.sample(d.x, d.y - 3, d.z) > 2 ? -0.5 * dt : 0; const [u, v] = this.world.flowAt(d.x, d.y, d.z); d.x += u * dt; d.z += v * dt;
      return d.age < 22;
    });
    for (const c of this.crates) {
      if (c.wait > 0) { c.wait = Math.max(0, c.wait - dt); continue; }
      const p = this.players.find((q) => q && q.hull > 0 && hullDistance(c, q.sub) < CRATE.reach);
      if (!p) continue;
      c.wait = CRATE.respawn;
      p.hull = Math.min(100, p.hull + 25); p.reserve = Math.min(RULES.reserve, p.reserve + 2);
      p.mines = Math.min(RULES.mines, p.mines + 1); p.decoys = Math.min(RULES.decoys, p.decoys + 1);
      p.leak = p.jam = p.power = 0;
      p.tubes = p.tubes.map((t) => (t === -1 && p.reserve > 0 ? (p.reserve--, RULES.reload) : t));
      this.tell(p, { t: 'ev', e: 'supply' });
    }
    if (this.tick % 2 === 0) this.shoot();
  }

  /** Ticks in which something could move. */
  get beat() { return this.tick - this.still; }
  /** Keeps the last few seconds of every sub and torpedo, and shows them once a torpedo has sunk someone. */
  shoot() {
    const row = (o) => [r2(o.x), r2(o.y), r2(o.z), r4(o.yaw), r4(o.pitch)];
    this.film.push([this.beat, this.here.filter((p) => p.hull > 0).map((p) => [p.slot, ...row(p.sub), r2(p.sub.speed)]), this.torpedoes.map((t) => [t.id, ...row(t)])]); if (this.film.length > (MOVIE + 5) * 15) this.film.shift();
    const k = this.reel; if (!k || this.time < k.at + 1.6) return; this.reel = null; if (!['roundEnd', 'practice'].includes(this.phase)) return;
    this.event({ e: 'replay', id: k.id, slot: k.slot, by: k.by, tick: k.tick, offer: this.phase === 'practice' ? 1 : 0, frames: this.film.filter(([n]) => n > Math.max(k.born, k.tick - MOVIE * 30) && n <= k.tick + 45) });
  }

  /** Something breaks when she takes a hard knock: a leak, the steering gear or the electrics. */
  breaks(p, dealt) {
    if (p.target || dealt < 7 || this.random() > Math.min(0.85, dealt / 36)) return; const whole = ['leak', 'jam', 'power'].filter((n) => p[n] === 0), k = whole[Math.floor(this.random() * whole.length)]; if (!k) return;
    p[k] = RULES[k]; this.tell(p, { t: 'ev', e: 'damage', k });
  }
  mend(p, dt) {
    const pace = Math.abs(p.sub.speed) <= RULES.mastSpeed ? 2 : 1; if (p.leak > 0 && p.hull > 10) p.hull -= Math.min(0.3 * dt, p.hull - 10);
    for (const k of ['leak', 'jam', 'power']) if (p[k] > 0 && (p[k] = Math.max(0, p[k] - dt * pace)) === 0) this.tell(p, { t: 'ev', e: 'mended', k });
    p.sub.jam = p.jam > 0 ? 1 : 0;
  }

  stepPlayer(p, dt) {
    this.mend(p, dt);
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
    return Math.min(1.3, engineNoise(p.sub, straining) + p.burst + (p.leak > 0 ? 0.22 : 0) + (this.treasure && this.quest?.carried(p) ? 0.1 : 0));
  }

  hurt(p, amount, by, cause, rammer = null) {
    if (this.phase === 'roundEnd' || p.hull <= 0) return;
    const dealt = Math.min(p.hull, amount);
    p.hull -= dealt;
    if (by && by !== p) { by.stats.damage += Math.round(dealt); by.stats.hits++; }
    if (p.hull > 0 && cause !== 'pressure') this.breaks(p, dealt);
    if (p.hull > 0) { if (p.target && by) this.tell(by, { t: 'ev', e: 'target', hull: Math.ceil(p.hull) }); return; }
    p.hull = 0;
    this.event({ e: 'sunk', slot: p.slot, x: r2(p.sub.x), y: r2(p.sub.y), z: r2(p.sub.z), yaw: r4(p.sub.yaw), why: cause, by: (by ?? rammer)?.slot ?? null });
    const sinker = by ?? rammer; if (sinker && sinker !== p && this.hostile(sinker.slot, p)) sinker.stats.sunk++;
    if (p.target) { p.respawn = 8; return; }
    if (this.phase === 'waiting' || this.phase === 'practice') { this.clearField(); this.outfit(p); return; }
    if (this.treasure) { this.quest?.lost(p); this.announce(); return; }
    // Both can go down on the same tick, so settle the round after this tick's damage is in.
    queueMicrotask(() => { if (this.phase !== 'play') return; this.settle(cause); if (this.phase === 'play') this.announce(); });
  }

  explode(at, blast, damage, owner, cause = 'enemy', shot = null) {
    this.nature.fright(at); let struck = this.fleet?.blast(at, blast, damage, owner) ?? false;
    this.event({ e: 'boom', x: r2(at.x), y: r2(at.y), z: r2(at.z), s: blast });
    for (const p of this.players) {
      if (!p || p.hull <= 0) continue;
      const d = hullDistance(at, p.sub);
      if (d > blast) continue;
      const share = clamp(1.25 - d / blast, 0, 1);
      if (!this.world.clear(at, p.sub) && d > 10) continue;
      this.tell(p, { t: 'ev', e: 'hit', b: r2(Math.atan2(at.x - p.sub.x, at.z - p.sub.z)) });
      const by = this.players[owner]; if (by && this.hostile(owner, p)) { this.tell(by, { t: 'ev', e: 'scored' }); struck = true; }
      if (shot && p.hull <= damage * share && by !== p) this.reel = { id: shot.id, slot: p.slot, by: owner, tick: this.beat, born: shot.tick, at: this.time, long: Math.min(MOVIE, shot.age) + 1.5 };
      this.hurt(p, damage * share, by, cause);
    }
    const by = this.players[owner]; if (struck && shot && by) { by.stats.struck++; by.stats.longest = Math.max(by.stats.longest, Math.round(dist(shot.from, at))); }
    for (const m of this.mines) if (!m.dead && dist(m, at) < Math.min(blast, m.trigger ?? blast)) m.dead = true;
  }

  stepTorpedoes(dt) {
    for (const t of this.torpedoes) {
      t.age += dt;
      const f = forward(t.yaw, t.pitch), foes = this.here.filter((q) => this.hostile(t.owner, q) && q.hull > 0);
      const seen = (o, noise) => {
        const dx = o.x - t.x, dy = o.y - t.y, dz = o.z - t.z, d = Math.hypot(dx, dy, dz) || 1;
        const reach = 55 + 110 * Math.min(1, noise);
        return d < reach && (dx * f[0] + dy * f[1] + dz * f[2]) / d > 0.45 && this.world.clear(t, o) ? noise / (d + 20) : 0;
      };
      const ships = this.fleet?.prey(t.owner) ?? [];
      let goal = null, best = 0;
      for (const foe of foes) { const q = seen(foe.sub, this.noise(foe)); if (q > best) { best = q; goal = foe.sub; } }
      for (const s of ships) { const at = { x: s.x, y: -3, z: s.z }, q = seen(at, 0.85); if (q > best) { best = q; goal = at; } }
      for (const d of this.decoys) if (this.side(d.owner) !== this.side(t.owner)) { const q = seen(d, 0.95); if (q > best) { best = q; goal = d; } }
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
      const near = foes.some((foe) => hullDistance(t, foe.sub) < TORPEDO.fuze) || ships.some((s) => hullDistance(t, s, HULLS[s.kind].half) < HULLS[s.kind].beam / 2 + 2) || this.decoys.some((d) => this.side(d.owner) !== this.side(t.owner) && dist(d, t) < 5 && (d.age = 99));
      if (this.world.sample(t.x, t.y, t.z) < 1 || (armed && near)) { t.dead = true; if (armed) this.explode(t, TORPEDO.blast, TORPEDO.damage, t.owner, 'enemy', t); }
      else if (t.age > TORPEDO.life) t.dead = true;
    }
    this.torpedoes = this.torpedoes.filter((t) => !t.dead);
  }

  stepMines(dt) {
    for (const m of this.mines) {
      m.age += dt;
      if (m.age > MINE.arm && this.here.some((q) => this.hostile(m.owner, q) && q.hull > 0 && hullDistance(m, q.sub) < (m.trigger ?? MINE.trigger) && this.world.clear(m, q.sub)) || (m.age > MINE.arm && m.owner !== null && this.fleet?.prey(m.owner).some((s) => hullDistance(m, s, HULLS[s.kind].half) < MINE.trigger))) m.dead = true;
    }
    // Exploding mines can set off others, so keep going until nothing new goes off.
    for (let m; (m = this.mines.find((q) => q.dead && !q.done));) { m.done = true; this.explode(m, m.blast ?? MINE.blast, m.damage ?? MINE.damage, m.owner); }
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
    q *= this.nature.mask(src);                                        // a whale beside it
    // Waves and rain drown out whatever is near the surface in a storm.
    if (this.options.weather === 'storm') q *= (1 - 0.6 * clamp((src.y + 70) / 50, 0, 1)) * (1 - 0.35 * clamp((s.y + 50) / 40, 0, 1));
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
    if (!this.practice) for (const w of this.nature.whales) hear(w, w.contactId, WHALE.noise + 0.12 * Math.sin(this.time * 0.11 + w.i * 3), p.pinged.has('w' + w.i));
    for (const s of this.fleet?.ships ?? []) hear(s, s.contactId, s.kind === 'destroyer' ? 0.45 + s.speed * 0.045 : 0.8, p.pinged.has('s' + s.id));
    for (const d of this.decoys) if (this.hostile(d.owner, p)) hear(d, d.contactId, 0.8, false);
    for (const [id, h] of p.heard) if (h.stamp !== now) p.heard.delete(id);
    // Partners pass on what they have a firm track of.
    for (const q of this.mates(p)) for (const [id, h] of q.heard) { if (!h.at) continue; const own = out.find((c) => c.id === id), c = own ?? { id, q: 1.2 }; if (own?.x !== undefined) continue; Object.assign(c, h.at, { b: r2(Math.atan2(h.at.x - p.sub.x, h.at.z - p.sub.z)), via: q.slot }); if (!own) out.push(c); }
    return out;
  }

  /** From how far off a sub can be seen under water. */
  sight(q) { return SIGHT * (q.lamp ? Math.max(0.95, LIGHT[this.options.time]) : LIGHT[this.options.time]); }
  /** From how far off a mast or a ship can be seen above it. */
  get horizon() { return RULES.scopeRange * { day: 1, dusk: 0.75, night: 0.4 }[this.options.time] * (this.options.weather === 'storm' ? 0.55 : 1); }

  visible(p, o, range = SIGHT) {
    const d = dist(p.sub, o);
    if (d > range) return false;
    if (d < 60) return true;
    // The camera rides above and behind the sub, so check from there too.
    return this.world.clear(p.sub, o) || this.world.clear({ x: p.sub.x, y: Math.min(-2, p.sub.y + 14), z: p.sub.z }, { x: o.x, y: o.y + 4, z: o.z });
  }

  snapshots() { for (const p of this.players) if (p?.connected && !p.bot) this.tell(p, this.snapshot(p)); }

  snapshot(p) {
    // Someone sunk with the fight still on watches the others, and so may see everything. With teams they see only what a partner does.
    const down = p.hull <= 0, eye = (down && this.mates(p)[0]) || p, spy = down && !this.teams && !this.mission && !this.treasure;
    const s = p.sub, ghost = down && !this.duel && !this.mission && !this.treasure && (this.phase === 'play' || this.phase === 'roundEnd'), pose = (o) => [o.id, r2(o.x), r2(o.y), r2(o.z), r4(o.yaw), r4(o.pitch)];
    const all = ghost && spy, mine = (o) => !this.hostile(o.owner, p), spot = (o) => [o.id, r2(o.x), r2(o.y), r2(o.z), mine(o) ? 1 : 0];
    const msg = {
      t: 's', k: this.tick, a: p.seq, ph: this.phase, tm: r2(this.timer),
      me: { ...Object.fromEntries(MOTION.map((k) => [k, r4(s[k])])), stuck: r2(s.stuck), free: r2(s.free) },
      hull: r2(p.hull), tubes: p.tubes.map(r2), res: p.reserve, mines: p.mines, decoys: p.decoys, noise: r2(this.noise(p)), pw: r2(p.pingWait), mast: [p.mastUp ? 1 : 0, r2(p.mastTime), r2(p.mastWait)],
      c: this.senses(p),
      tp: this.torpedoes.filter((t) => all || mine(t) || dist(t, eye.sub) < 360).map((t) => [...pose(t), mine(t) ? 1 : 0, t.hot ? 1 : 0]),
      mn: this.mines.filter((m) => all || mine(m) || this.visible(eye, m, eye.mineSight > 0 ? 330 : 120)).map(spot),
      dc: this.decoys.filter((d) => all || mine(d) || this.visible(eye, d, 150)).map(spot),
      cr: this.crates.map((c) => (c.wait > 0 ? 0 : 1)),
    };
    const mates = this.mates(p); if (mates.length) msg.al = mates.map((q) => [q.slot, Math.round(q.hull)]);
    msg.foes = [...this.targets(p).filter((q) => all || this.visible(eye, q.sub, this.sight(q))), ...mates].map((q) => [q.slot, r2(q.sub.x), r2(q.sub.y), r2(q.sub.z), r4(q.sub.yaw), r4(q.sub.pitch), r2(q.sub.speed), q.mastUp ? 1 : 0, q.lamp ? 1 : 0]);
    if (ghost) msg.gh = 1;
    if (p.leak || p.jam || p.power) msg.fx = [p.leak, p.jam, p.power].map(r2); if (s.jam) msg.me.jam = 1;
    const whales = this.nature.whales.filter((w) => all || this.visible(eye, w, 230)); if (whales.length) msg.wh = whales.map((w) => [w.contactId, ...pose({ ...w, id: 0 }).slice(1), r2(w.speed), w.i]);
    const f = this.fleet, up = p.scopeUp && this.phase !== 'roundEnd', reach = this.horizon;
    if (f) { msg.sh = f.ships.filter((o) => all || this.visible(eye, o, 260) || (up && dist(o, s) < reach * 1.2)).map((o) => [o.id, o.kind === 'destroyer' ? 0 : 1, r2(o.x), r2(o.z), r4(o.yaw), r2(o.speed), o.contactId, f.friendly(p.slot) ? 1 : 0, ...(o.fires.length ? [o.fires] : [])]); msg.dch = f.charges.filter((c) => all || this.visible(eye, c, 220)).map((c) => [c.id, r2(c.x), r2(c.y), r2(c.z)]); if (f.freighters) msg.cv = [f.freighters, f.sunk, f.away]; }
    // Through the periscope: raised masts, and hulls so shallow that they break the surface or leave a wash. Whales blowing look much the same.
    if (up) msg.pv = [...this.foes(p).filter((q) => q.hull > 0 && dist(q.sub, s) < reach && (q.mastUp || q.scopeUp || q.sub.y > -6.5)).map((q) => [q.slot, r2(q.sub.x), r2(q.sub.z), r4(q.sub.yaw), q.mastUp || q.scopeUp ? 1 : 0, q.sub.y > -6.5 ? 1 : 0]), ...this.nature.whales.filter((w) => w.y > -7 && dist(w, s) < reach).map((w) => [10 + w.i, r2(w.x), r2(w.z), r4(w.yaw), 2, 0])];
    if (!down && !this.paused && !this.held && !p.bot && this.tick % EVERY === 0 && ['play', 'waiting', 'practice', 'countdown'].includes(this.phase)) Object.assign(msg, listen(this, p));
    if (this.quest) Object.assign(msg, this.quest.view(p));
    return msg;
  }
}
