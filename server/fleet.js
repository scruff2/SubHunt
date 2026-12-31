// Ships on the surface: a destroyer that hunts submarines by sonar and drops depth charges, and freighters that cross the
// field in convoy. Nobody steers them; they know only what their own sonar tells them.
import { forward, wrapAngle, HULLS } from '../shared/sim.js';
import { LIMIT, THERMOCLINE } from '../shared/world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const CHARGE = { sink: 5, blast: 24, damage: 26 };
const KIND = {
  destroyer: { hull: 95, noise: 0.72, cruise: 7, chase: 11.5, turn: 0.1, letter: 'D' },
  freighter: { hull: 78, noise: 0.8, cruise: 5, chase: 5, turn: 0.05, letter: 'M' },
};
const MOST_FIRES = 4;
const CLEAR = -15;              // ships keep to water with nothing above this under them
const GRID = 50, SIDE = Math.floor((LIMIT * 2) / GRID);

/** The highest ground under a ship at a place, bow to stern and side to side. */
const under = (w, x, z, r = 34) => Math.max(w.roofAt(x, z), w.roofAt(x + r, z), w.roofAt(x - r, z), w.roofAt(x, z + r), w.roofAt(x, z - r));

/** A smooth way for big ships from one place to another, round everything shallow, as [x, z] points; null if there is none. */
export function seaRoute(w, from, to) {
  const cell = (v) => clamp(Math.floor((v + LIMIT) / GRID), 0, SIDE - 1), mid = (i) => -LIMIT + (i + 0.5) * GRID, id = (i, j) => j * SIDE + i;
  const start = id(cell(from.x), cell(from.z)), goal = id(cell(to.x), cell(to.z)), cost = new Float64Array(SIDE * SIDE).fill(Infinity), prev = new Int32Array(SIDE * SIDE).fill(-1), open = new Set([start]), deep = new Map(); cost[start] = 0;
  const ok = (n) => { if (!deep.has(n)) deep.set(n, under(w, mid(n % SIDE), mid(Math.floor(n / SIDE)), 42) < CLEAR); return deep.get(n); };
  while (open.size) {
    let at = -1; for (const n of open) if (at < 0 || cost[n] < cost[at]) at = n; if (at === goal) break; open.delete(at); const i = at % SIDE, j = Math.floor(at / SIDE);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if ((!a && !b) || i + a < 0 || j + b < 0 || i + a >= SIDE || j + b >= SIDE) continue; const n = id(i + a, j + b); if (!ok(n)) continue;
      const c = cost[at] + Math.hypot(a, b); if (c < cost[n]) { cost[n] = c; prev[n] = at; open.add(n); }
    }
  }
  if (!Number.isFinite(cost[goal])) return null;
  let path = []; for (let n = goal; n >= 0; n = prev[n]) path.unshift([mid(n % SIDE), mid(Math.floor(n / SIDE))]);
  // Straighten what can be straightened, then round the corners off.
  const free = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t <= d; t += 25) if (under(w, a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d, 36) >= CLEAR) return false; return true; };
  const short = [path[0]]; for (let i = 0; i < path.length - 1;) { let j = path.length - 1; while (j > i + 1 && !free(path[i], path[j])) j--; short.push(path[j]); i = j; } path = short;
  for (let k = 0; k < 3; k++) path = path.flatMap((p, i) => (i === 0 || i === path.length - 1 ? [p] : [[p[0] + (path[i - 1][0] - p[0]) * 0.25, p[1] + (path[i - 1][1] - p[1]) * 0.25], [p[0] + (path[i + 1][0] - p[0]) * 0.25, p[1] + (path[i + 1][1] - p[1]) * 0.25]]));
  return path;
}

const routes = new WeakMap();
/** Ways across a map from one edge to the other; worked out once per map. */
export function crossings(w) {
  if (routes.has(w)) return routes.get(w); const E = LIMIT - 60, out = [];
  for (const [a, b] of [[{ x: E, z: 260 }, { x: -E, z: -180 }], [{ x: E, z: -520 }, { x: -E, z: 460 }], [{ x: 430, z: E }, { x: -330, z: -E }], [{ x: -560, z: E }, { x: 640, z: -E }]]) { const r = seaRoute(w, a, b); if (r) { out.push(r); out.push([...r].reverse()); } }
  routes.set(w, out); return out;
}
/** The place and heading `d` metres along a route. */
function along(route, d) {
  for (let i = 1; i < route.length; i++) { const [ax, az] = route[i - 1], [bx, bz] = route[i], l = Math.hypot(bx - ax, bz - az); if (d <= l || i === route.length - 1) { const t = l ? d / l : 0; return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az), end: i === route.length - 1 && d >= l }; } d -= l; }
}
const lengthOf = (route) => route.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - route[i][0], p[1] - route[i][1]), 0);

export class Fleet {
  /** `convoy` sends freighters across with the destroyer as escort. `guard` is the side the ships belong to, or null. */
  constructor(room, convoy = false, guard = null) {
    Object.assign(this, { room, guard, ships: [], charges: [], sunk: 0, away: 0, freighters: 0 }); const { random, world } = room, ways = crossings(world); if (!ways.length) return;
    // The way that starts furthest from everyone gives them time to get ready.
    const homes = room.here.map((p) => p.sub), far = (r) => Math.min(...homes.map((h) => Math.hypot(h.x - r[0][0], h.z - r[0][1]))) + random() * 300;
    this.route = [...ways].sort((a, b) => far(b) - far(a))[0];
    if (convoy) for (let i = 0; i < 3; i++) { const lead = 330 - i * 130, at = along(this.route, lead); this.add('freighter', at, { lead }); this.freighters++; }
    const at = convoy ? along(this.route, 430) : { ...along(this.route, lengthOf(this.route) * 0.5) }; this.add('destroyer', at, {});
  }

  add(kind, at, extra) {
    const K = KIND[kind], { room } = this, id = room.nextId++;
    this.ships.push({ id, kind, x: at.x, y: -2.5, z: at.z, yaw: at.yaw, pitch: 0, speed: K.cruise, hull: K.hull, contactId: K.letter + (10 + (id * 37) % 90), pinged: 0, fires: [], fix: null, ping: 6 + room.random() * 6, racks: 0, wait: 0, goal: null, ...extra });
  }

  /** Starts the lone destroyer at the place on her route that is nearest to `d` metres from a point. */
  standOff(from, d) { const [s] = this.ships; if (!s) return; let best = null; for (let t = 0; t <= lengthOf(this.route); t += 40) { const at = along(this.route, t), off = Math.abs(flat(at, from) - d); if (!best || off < best.off) best = { off, at }; } Object.assign(s, { x: best.at.x, z: best.at.z, yaw: best.at.yaw }); }

  /** Whether ships are on the same side as the captain in this seat. */
  friendly(slot) { return this.guard !== null && this.room.side(slot) === this.guard; }
  /** Ships a captain may fire at. */
  prey(slot) { return this.friendly(slot) ? [] : this.ships; }

  step(dt) {
    const { room } = this, { world } = room;
    // Whoever is after the convoy gets word of it now and then.
    if (this.freighters && (this.word = (this.word ?? 2) - dt) <= 0) { this.word = 70; const s = this.ships.find((q) => q.lead !== undefined); if (s) for (const p of room.here) if (!this.friendly(p.slot)) { const j = () => Math.round((room.random() - 0.5) * 120); room.tell(p, { t: 'ev', e: 'radio', x: Math.round(s.x) + j(), z: Math.round(s.z) + j(), ship: 1 }); } }
    for (const s of this.ships) {
      const K = KIND[s.kind]; s.pinged = Math.max(0, s.pinged - dt);
      if (s.lead !== undefined) {
        const lead = (s.lead += s.speed * dt), at = along(this.route, lead); s.x = at.x; s.z = at.z; s.yaw += wrapAngle(at.yaw - s.yaw) * Math.min(1, dt * 0.12);
        if (at.end) { s.gone = true; this.away++; }
        continue;
      }
      this.hunt(s, dt);
      const want = s.want, off = wrapAngle(want.yaw - s.yaw); s.yaw += clamp(off, -K.turn * dt, K.turn * dt); s.speed += clamp(want.speed * (Math.abs(off) > 1 ? 0.6 : 1) - s.speed, -0.7 * dt, 0.6 * dt);
      const x = s.x + Math.sin(s.yaw) * s.speed * dt, z = s.z + Math.cos(s.yaw) * s.speed * dt;
      if (under(world, x, z, 14) < -10 && Math.max(Math.abs(x), Math.abs(z)) < LIMIT - 5) { s.x = x; s.z = z; } else { s.speed = Math.max(0.5, s.speed * (1 - dt)); s.yaw += K.turn * dt; }
    }
    this.ships = this.ships.filter((s) => !s.gone && !s.dead);
    // Subs near the surface can be run down.
    for (const s of this.ships) for (const p of room.here) {
      if (p.hull <= 0 || p.sub.y < -10 || flat(p.sub, s) > HULLS[s.kind].half + 16 || room.lineGap(p.sub, s, HULLS[s.kind].half) > HULLS[s.kind].beam / 2 + 3) continue;
      p.sub.y -= 3 * dt; if (p.bump === 0) { p.bump = 1; room.tell(p, { t: 'ev', e: 'rammed' }); room.hurt(p, 16, null, 'ship'); }
    }
    for (const c of this.charges) {
      c.y -= CHARGE.sink * dt; c.x += c.vx * dt; c.z += c.vz * dt; if (c.y > c.at && world.sample(c.x, c.y, c.z) > 1.2) continue;
      c.dead = true; room.explode(c, CHARGE.blast, CHARGE.damage, null, 'charge');
    }
    this.charges = this.charges.filter((c) => !c.dead);
  }

  /** The destroyer's watch: listen, ping, run in over what she finds, and roll depth charges. */
  hunt(s, dt) {
    const { room } = this, K = KIND.destroyer, quarry = room.here.filter((p) => p.hull > 0 && !this.friendly(p.slot)), ear = { sub: { x: s.x, y: -5, z: s.z, speed: s.speed } }; s.ping -= dt; s.racks -= dt; s.pause = (s.pause ?? 0) - dt;
    if ((s.wait -= dt) <= 0) {
      s.wait = 0.5; let best = null;
      for (const p of quarry) { const q = room.signal(ear, p.sub, room.noise(p)) * 1.25; if (q > 1 && (!best || q > best.q)) best = { q, p }; }
      if (best) { const j = () => (room.random() - 0.5) * (best.q > 1.7 ? 14 : 90), u = best.p.sub; s.fix = { x: u.x + j(), y: clamp(u.y + j(), -200, -12), z: u.z + j(), t: room.time, vx: 0, vz: 0 }; }
      if (s.ping <= 0) {
        s.ping = s.fix ? 8 : 17; const at = { x: Math.round(s.x), y: -4, z: Math.round(s.z) };
        for (const p of room.here) { if (flat(p.sub, s) < 700) room.tell(p, { t: 'ev', e: 'ping', own: false, ship: 1, ...at }); }
        for (const p of quarry) {
          const u = p.sub, d = Math.hypot(u.x - s.x, u.y, u.z - s.z), reach = 340 * (u.y < THERMOCLINE ? 0.62 : 1) * (1 - 0.45 * room.world.cover(u.x, u.y, u.z)) * (room.world.clear({ x: s.x, y: -5, z: s.z }, u) ? 1 : 0.35) * room.nature.mask(u);
          if (d > reach) continue; const j = () => (room.random() - 0.5) * 10, old = s.fix; s.fix = { x: u.x + j(), y: clamp(u.y + j() * 1.6, -200, -12), z: u.z + j(), t: room.time, vx: 0, vz: 0 };
          if (old && room.time - old.t > 3 && room.time - old.t < 12) { const k = 1 / (room.time - old.t); s.fix.vx = clamp((s.fix.x - old.x) * k, -11, 11); s.fix.vz = clamp((s.fix.z - old.z) * k, -11, 11); }
        }
      }
      if (s.fix && room.time - s.fix.t > 26) s.fix = null;
      s.want = this.head(s, K);
    }
    s.want ??= { yaw: s.yaw, speed: K.cruise };
    // Six charges in a pattern as she passes over.
    if (s.left > 0 && s.pause <= 0) {
      s.left--; s.pause = 0.8; const side = s.left % 2 ? 1 : -1, r = [Math.cos(s.yaw), -Math.sin(s.yaw)], back = 32;
      this.charges.push({ id: room.nextId++, x: s.x - Math.sin(s.yaw) * back + r[0] * side * 5, y: -2, z: s.z - Math.cos(s.yaw) * back + r[1] * side * 5, vx: r[0] * side * 1.6, vz: r[1] * side * 1.6, at: clamp(s.depth + (room.random() - 0.5) * 24, -210, -14) });
      for (const p of room.here) if (flat(p.sub, s) < 420) room.tell(p, { t: 'ev', e: 'charges', x: Math.round(s.x), z: Math.round(s.z) });
    }
    if (s.fix && s.racks <= 0) {
      const t = room.time - s.fix.t, fall = -s.fix.y / CHARGE.sink, x = s.fix.x + s.fix.vx * (t + fall * 0.6), z = s.fix.z + s.fix.vz * (t + fall * 0.6);
      if (Math.hypot(x - s.x, z - s.z) < 30) { s.racks = 24; s.left = 6; s.pause = 0; s.depth = s.fix.y; }
    }
  }

  /** Heading and speed: over the quarry, along with the convoy, or round a beat of her own; always in deep enough water. */
  head(s, K) {
    const { room } = this, ward = this.ships.find((q) => q.lead !== undefined); let to, speed = K.cruise;
    if (s.fix && !(s.racks > 14)) { const t = room.time - s.fix.t + 2; to = { x: s.fix.x + s.fix.vx * t, z: s.fix.z + s.fix.vz * t }; speed = K.chase; }
    else if (ward) { const a = along(this.route, ward.lead + 120 + 60 * Math.sin(room.time * 0.05)), w = 70 * Math.sin(room.time * 0.09); to = { x: a.x + Math.cos(a.yaw) * w, z: a.z - Math.sin(a.yaw) * w }; if (flat(to, s) > 160) speed = K.chase; }
    else {
      if (!s.goal || flat(s.goal, s) < 90 || room.time > s.goal.until) { for (let n = 0; n < 40; n++) { const a = room.random() * 6.283, r = room.random() * 800, x = Math.sin(a) * r, z = Math.cos(a) * r; if (under(room.world, x, z, 60) < CLEAR) { s.goal = { x, z, until: room.time + 200 }; break; } } }
      to = s.goal ?? { x: 0, z: 0 };
    }
    const want = Math.atan2(to.x - s.x, to.z - s.z); let best = null;
    for (const turn of [0, 0.3, -0.3, 0.7, -0.7, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6]) {
      let open = 200; for (let d = 30; d <= 200; d += 28) { const x = s.x + Math.sin(want + turn) * d, z = s.z + Math.cos(want + turn) * d; if (under(room.world, x, z, 18) >= CLEAR + 2 || Math.max(Math.abs(x), Math.abs(z)) > LIMIT - 20) { open = d; break; } }
      const cost = Math.abs(turn) + 0.3 * Math.abs(wrapAngle(want + turn - s.yaw)) + (open < 200 ? 3.5 * (1 - open / 200) + 0.4 : 0); if (!best || cost < best.cost) best = { cost, yaw: want + turn, open };
    }
    return { yaw: best.yaw, speed: best.open < 70 ? 3 : speed };
  }

  /** A torpedo or mine goes off beside a ship. `owner` is the seat it belonged to. True if it did any harm. */
  blast(at, blast, damage, owner) {
    const { room } = this, by = room.players[owner]; let struck = false; if (owner === null) return false;
    for (const s of this.prey(owner)) {
      const d = room.lineGap(at, s, HULLS[s.kind].half) - HULLS[s.kind].beam / 2; if (s.dead || d > blast) continue;
      const dealt = Math.min(s.hull, damage * clamp(1.25 - Math.max(0, d) / blast, 0, 1)); s.hull -= dealt; struck = true;
      // Where she was hit she burns: metres from the middle towards the bow, and the side.
      const dx = at.x - s.x, dz = at.z - s.z, half = HULLS[s.kind].half * 0.8, along = Math.round(clamp(dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw), -half, half)), port = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw) >= 0 ? 1 : -1; if (dealt > 6 && s.fires.length < MOST_FIRES && !s.fires.some(([o]) => Math.abs(o - along) < 5)) s.fires.push([along, port]); if (by) { by.stats.damage += Math.round(dealt); by.stats.hits++; room.tell(by, { t: 'ev', e: 'scored' }); }
      const state = { id: s.id, kind: s.kind, x: Math.round(s.x), z: Math.round(s.z), yaw: Math.round(s.yaw * 100) / 100, v: Math.round(s.speed * 10) / 10, fires: s.fires };
      // Whoever hit her, and their partners, get a look at her.
      if (s.hull > 0 && by && dealt > 6) for (const p of room.here) if (room.side(p.slot) === room.side(by.slot)) room.tell(p, { t: 'ev', e: 'shiphit', side: port, ...state });
      if (s.hull > 0) { if (s.kind === 'destroyer' && by) s.fix = { x: at.x, y: by.sub.y, z: at.z, t: room.time, vx: 0, vz: 0 }; continue; }
      s.dead = true; if (s.kind === 'freighter') this.sunk++; if (by) { by.stats.ships++; by.ships++; }
      room.event({ e: 'shipsunk', side: port, ...state, by: by?.slot ?? null });
    }
    return struck;
  }
}
