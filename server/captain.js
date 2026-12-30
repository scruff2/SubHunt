// A submarine captain played by the computer. It is given no secrets: it knows what its own sonar, lookouts and alarms
// tell it, the same as a player's screen would, and it steers with the same rudder, planes and engine orders.
import { forward, settledYaw, stoppingDistance, wrapAngle, HANDLING } from '../shared/sim.js';
import { LIMIT, CRUSH } from '../shared/world.js';

/**
 * react: seconds before it answers a new threat or contact     ping: seconds without a contact before it pings
 * range: furthest it fires, in metres                          salvo: seconds between shots
 * aim: how far off its idea of the enemy's course may be       dodge: chance of using a decoy on each torpedo
 * stalk: closes in quietly rather than at speed                mines: lays them when chased or leaving supplies
 */
export const LEVELS = {
  easy: { react: 3, ping: 40, range: 170, salvo: 14, aim: 1, dodge: 0.3, stalk: false, mines: false },
  normal: { react: 1.6, ping: 28, range: 230, salvo: 9, aim: 0.4, dodge: 0.7, stalk: true, mines: true },
  hard: { react: 0.7, ping: 22, range: 280, salvo: 6, aim: 0.1, dodge: 0.95, stalk: true, mines: true },
};
export const NAMES = ['Kestrel', 'Marlin', 'Viper', 'Osprey'];

const THINK = 0.2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const TURNS = [0, 0.3, -0.3, 0.65, -0.65, 1.05, -1.05, 1.6, -1.6, 2.3, -2.3];

/**
 * The clearest heading near the straight line to a place, for anything that swims: { yaw, y, reach }, where `reach` is how
 * far that way is open. `y` is the depth to make for, clear of the bottom and of sandbars, and no higher than `top`.
 */
export function course(w, s, to, look, top = -11) {
  const want = Math.atan2(to.x - s.x, to.z - s.z); let best = null;
  for (const turn of TURNS) {
    const yaw = want + turn, sx = Math.sin(yaw), sz = Math.cos(yaw); let floor = -400, sand = -400;
    for (let d = 12; d <= look; d += 17) { const x = s.x + sx * d, z = s.z + sz * d; floor = Math.max(floor, w.roofAt(x, z)); if (w.sandAt(x, z) > 0.3) sand = Math.max(sand, w.topAt(x, z) + 13); }
    const y = clamp(Math.max(to.y, floor + 11, sand), CRUSH + 25, top), slope = clamp((y - s.y) / look, -0.3, 0.3), reach = w.raycast(s.x, s.y, s.z, s.x + sx * look, clamp(s.y + slope * look, -400, -6), s.z + sz * look, 5.5);
    const x1 = s.x + sx * look, z1 = s.z + sz * look, edge = Math.max(Math.abs(x1), Math.abs(z1)) > LIMIT - HANDLING.shoal - 10 ? 2.5 : 0;
    const cost = Math.abs(turn) + 0.25 * Math.abs(wrapAngle(yaw - s.yaw)) + (reach < look ? 1.5 + 3 * (1 - reach / look) : 0) + edge + (sand > -11 ? 1.5 : 0);
    if (!best || cost < best.cost) best = { cost, yaw, y, reach };
    if (cost < 0.4) break;
  }
  return best;
}

export class Captain {
  constructor(room, me, level) { Object.assign(this, { room, me, skill: LEVELS[level] }); this.reset(); }

  /** Forgets everything, for a new round. */
  reset() { Object.assign(this, { wait: 0, now: 0, fix: null, bearing: null, goal: null, seen: new Map(), quiet: this.skill.ping * (0.3 + this.room.random() * 0.5), shot: 0, mined: 0, mark: null, back: 0, lean: 0, detour: null, trying: false }); }

  /** What the crew report: the same messages a player's page gets. */
  hear(m) {
    if (m.t !== 'ev') return; const s = this.me.sub;
    if (m.e === 'ping' && !m.own) this.note({ x: m.x, y: m.y, z: m.z });      // whoever pings gives themselves away
    else if ((m.e === 'incoming' || m.e === 'enemymast') && !this.fix) this.bearing = { b: m.b, t: this.now };
    else if (m.e === 'radio' && m.ship) this.lead = { x: m.x, z: m.z, t: this.now };
    else if (m.e === 'radio' && m.x !== undefined) this.note({ x: m.x, y: s.y, z: m.z });
    else if (m.e === 'supply') { this.goal = null; if (this.skill.mines && this.room.random() < 0.5) this.room.handle(this.me, { t: 'mine' }); }
  }

  /** Takes in a position for the enemy, and works out their course from the one before. */
  note(at) {
    const old = this.fix, dt = old ? this.now - old.t : 0; let vx = old?.vx ?? 0, vz = old?.vz ?? 0;
    if (old && dt < 0.3) return;
    if (old && dt < 6 && flat(at, old) < 20 * dt + 25) { const k = Math.min(1, dt * 0.35); vx += ((at.x - old.x) / dt - vx) * k; vz += ((at.z - old.z) / dt - vz) * k; const v = Math.hypot(vx, vz); if (v > 16) { vx *= 16 / v; vz *= 16 / v; } } else vx = vz = 0;
    this.fix = { ...at, vx, vz, t: this.now, since: old && dt < 10 ? old.since : this.now }; this.bearing = null;
  }

  step(dt) {
    this.now += dt; if ((this.wait -= dt) > 0) return; this.wait += THINK;
    const { me, room, skill } = this, s = me.sub, [c] = room.senses(me).filter((q) => this.wanted(q.id)).sort((a, b) => (b.x !== undefined) - (a.x !== undefined) || b.q - a.q);
    if (c?.x !== undefined) this.note(c); else if (c) this.bearing = { b: c.b, t: this.now };
    if (this.fix && this.now - this.fix.t > 45) this.fix = null; if (this.bearing && this.now - this.bearing.t > 12) this.bearing = null;
    this.quiet = this.fix && this.now - this.fix.t < 8 ? Math.max(this.quiet, 9) : this.quiet - THINK;
    if (s.stuck > 0) return this.order(0, 0, 1);
    // Wedged somewhere: back out, then try another way.
    if (!this.mark || dist(this.mark, s) > 7) this.mark = { x: s.x, y: s.y, z: s.z, t: this.now }; else if (this.now - this.mark.t > 9 && (me.input.o > 1 || this.trying)) { this.back = this.now + 5; this.lean = room.random() < 0.5 ? 1 : -1; this.detour = { yaw: s.yaw + this.lean * (1.2 + room.random()), until: this.now + 22 }; this.goal = null; this.mark = null; }
    this.trying = false;
    if (this.back > this.now) return this.order(0, this.lean, 1);
    if (!this.evade(s) && !this.errand(s)) (this.fix && this.now - this.fix.since > skill.react ? this.hunt(s) : this.patrol(s));
  }

  /** Which sounds are worth chasing: not a whale once it has been seen, nor a ship unless the orders are to sink ships. */
  wanted(id) {
    if ('DM'.includes(id[0])) return id[0] === 'M' && !!this.room.fleet?.freighters && !this.room.fleet.friendly(this.me.slot);
    const w = this.room.nature.whales.find((q) => q.contactId === id); if (w && this.room.visible(this.me, w, 150)) (this.known ??= new Set()).add(id); return !this.known?.has(id);
  }

  /** In a treasure hunt, fetching and carrying come first unless an enemy is close; against a convoy, finding it does. */
  errand(s) {
    const { room, me } = this, foe = this.fix && this.now - this.fix.t < 6 ? dist(this.fix, s) : Infinity;
    if (room.treasure && room.quest) {
      if (room.quest.carried(me)) { this.steer(s, { ...me.home, y: Math.min(s.y, me.home.y) }, foe < 300 ? 5 : 4); return true; }
      if (foe < 260 && me.tubes.some((t) => t >= 0)) return false;
      const [item] = room.quest.items.filter((q) => q.by === null && q.home === null && room.world.roofAt(q.x, q.z) < q.y + 6).sort((a, b) => dist(a, s) - dist(b, s)); if (!item) return false; const d = flat(item, s), off = Math.abs(wrapAngle(Math.atan2(item.x - s.x, item.z - s.z) - s.yaw));
      // Far above it, she goes down in a circle under power, if there is room; the tanks alone take minutes.
      if (d < 75 && s.y > item.y + 32) {
        const ring = (a) => [item.x + Math.sin(a) * 46, item.z + Math.cos(a) * 46], now = Math.atan2(s.x - item.x, s.z - item.z), floor = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => room.world.roofAt(...ring(i * 0.785))));
        if (floor + 13 < s.y - 8) { const [x, z] = ring(now + (d < 20 ? 0 : 0.95)); this.steer(s, { x, z, y: Math.max(item.y + 12, floor + 12) }, 3, true); return true; }
      }
      if (d < 11) { this.order(Math.abs(s.speed) > 3 ? 0 : 1, 0, s.y > item.y + 12 ? -1 : s.y < item.y + 7 ? 1 : 0); return true; }      // overhead: straight down on the tanks
      // She has to be nearly stopped over it, so she slows in good time, and crawls round if she would circle it.
      this.steer(s, { x: item.x, y: item.y + 9, z: item.z }, d < 30 + stoppingDistance(s) * 1.7 || (d < 130 && off > 0.5) ? 2 : 4, d < 130); return true;
    }
    if (this.lead && !this.fix && this.wanted('M')) { if (this.now - this.lead.t > 90 || flat(this.lead, s) < 90) this.lead = null; else { this.steer(s, { ...this.lead, y: -35 }, 4); return true; } }
    return false;
  }

  /** Runs from the nearest torpedo that is coming our way. */
  evade(s) {
    const { room, me, skill } = this, close = room.torpedoes.filter((t) => room.hostile(t.owner, me) && dist(t, s) < 340).map((t) => {
      const f = forward(t.yaw, t.pitch), d = dist(t, s) || 1; return { t, d, on: (f[0] * (s.x - t.x) + f[1] * (s.y - t.y) + f[2] * (s.z - t.z)) / d };
    }).filter((q) => q.on > 0.55).sort((a, b) => a.d - b.d);
    for (const { t } of close) if (!this.seen.has(t.id)) this.seen.set(t.id, { at: this.now, decoy: room.random() < skill.dodge });
    const [near] = close; if (!near || this.now - this.seen.get(near.t.id).at < skill.react) return false;
    const { t, d } = near, plan = this.seen.get(t.id), from = Math.atan2(t.x - s.x, t.z - s.z);
    if (plan.decoy && d < 190) { plan.decoy = false; room.handle(me, { t: 'decoy' }); }
    // Across its path and away, on whichever side the bow already points, changing depth as we go.
    const side = Math.sign(wrapAngle(s.yaw - from)) || 1, yaw = from + side * 2, deep = room.world.roofAt(s.x, s.z) + 14;
    this.steer(s, { x: s.x + Math.sin(yaw) * 200, y: s.y - t.y > 0 ? s.y + 45 : Math.max(deep, s.y - 45), z: s.z + Math.cos(yaw) * 200 }, 5);
    return true;
  }

  hunt(s) {
    const { room, me, skill, fix } = this, age = this.now - fix.t, d = dist(fix, s), wild = skill.aim * Math.sin(this.now * 0.7 + me.slot * 2) * 0.35;
    const lead = age + Math.min(8, d / 28) * (1 - skill.aim * 0.7), at = { x: fix.x + fix.vx * lead, y: fix.y, z: fix.z + fix.vz * lead };
    const yaw = Math.atan2(at.x - s.x, at.z - s.z) + wild, off = Math.abs(wrapAngle(yaw - s.yaw)), rise = Math.abs(Math.atan2(at.y - s.y, flat(at, s)) - s.pitch);
    if (age < 3 && d > 62 && d < skill.range && off < 0.3 && rise < 0.6 && this.now - this.shot > skill.salvo && me.tubes.includes(0) && room.world.clear(s, fix) && !room.mates(me).some((q) => dist(q.sub, s) < d && Math.abs(wrapAngle(Math.atan2(q.sub.x - s.x, q.sub.z - s.z) - yaw)) < 0.35)) { this.shot = this.now; room.handle(me, { t: 'fire' }); }
    // Someone on our tail runs over a mine.
    if (skill.mines && me.mines > 0 && age < 3 && d < 150 && Math.cos(yaw - s.yaw) < -0.7 && this.now - this.mined > 20) { this.mined = this.now; room.handle(me, { t: 'mine' }); }
    const armed = me.tubes.some((t) => t >= 0) || me.reserve > 0;
    if (!armed || me.hull < 30) { const stock = this.supplies(s); if (stock) return this.steer(s, stock, d < 200 ? 4 : 3); }
    if (age > 6 && this.quiet <= 0) this.ping();
    if (age > 8 && flat(at, s) < 60) { this.fix = null; return this.patrol(s); }
    // Too close to shoot safely: sweep past and come round again.
    if (d < 75) return this.steer(s, { x: s.x + Math.sin(yaw + 1.5) * 150, y: s.y, z: s.z + Math.cos(yaw + 1.5) * 150 }, 3);
    this.steer(s, { x: s.x + Math.sin(yaw) * d, y: at.y, z: s.z + Math.cos(yaw) * d }, d > skill.range * 1.15 ? (skill.stalk && d < 420 ? 3 : 4) : off > 0.5 ? 3 : 2);
  }

  patrol(s) {
    if (this.quiet <= 0) this.ping();
    if (this.bearing) { const b = this.bearing.b; return this.steer(s, { x: s.x + Math.sin(b) * 260, y: s.y, z: s.z + Math.cos(b) * 260 }, this.skill.stalk ? 2 : 3); }
    const { me, room } = this, low = me.hull < 60 || me.reserve < 2;
    if (!this.goal || flat(this.goal, s) < (this.goal.stock ? 9 : 45) || (this.goal.stock && room.crates[this.goal.stock - 1].wait > 0) || this.now > this.goal.until) {
      const a = room.random() * Math.PI * 2, r = 120 + room.random() * 560, x = Math.sin(a) * r, z = Math.cos(a) * r;
      this.goal = { ...((low && this.supplies(s)) || { x, y: Math.min(-18, room.world.roofAt(x, z) + 26), z }), until: this.now + 150 };
    }
    this.steer(s, this.goal, 3);
  }

  ping() { this.quiet = this.skill.ping * (0.8 + this.room.random() * 0.5); this.room.handle(this.me, { t: 'ping' }); }

  /** The nearest supplies in open water; those in caves are left to braver captains. */
  supplies(s) {
    const { crates, world } = this.room, [best] = crates.map((c, i) => ({ x: c.x, y: c.y, z: c.z, stock: i + 1, wait: c.wait })).filter((c) => c.wait <= 0 && world.roofAt(c.x, c.z) < c.y).sort((a, b) => dist(a, s) - dist(b, s));
    return best ?? null;
  }

  /** Works the helm towards a place. */
  steer(s, to, order, close = false) {
    this.trying = true; if (this.detour?.until > this.now) to = { x: s.x + Math.sin(this.detour.yaw) * 160, y: s.y, z: s.z + Math.cos(this.detour.yaw) * 160 };
    let look = clamp(38 + stoppingDistance(s) * 1.4, 45, 115); if (close) look = clamp(flat(to, s) + 4, 14, look);      // what lies past the place doesn't matter
    const best = course(this.room.world, s, to, look);
    const off = wrapAngle(best.yaw - settledYaw(s)), climb = best.y - s.y - (s.vy + Math.sin(s.pitch) * s.speed) * 2.5;
    if (best.reach < look * 0.75 || Math.abs(off) > 1.2) order = Math.min(order, best.reach < 26 ? 1 : 2);
    // Whatever the plan, someone keeps an eye on what the bow is swinging towards: brake, and go over it if she can.
    let rise = climb > 2 ? 1 : climb < -2 ? -1 : 0; const w = this.room.world, turn = off > 0.05 ? -1 : off < -0.05 ? 1 : 0, far = stoppingDistance(s) * 1.25 + 16;
    let gap = Infinity; for (const k of [0, 0.7]) { const yaw = s.yaw + k * wrapAngle(settledYaw(s) - s.yaw), f = forward(yaw, s.pitch); gap = Math.min(gap, w.raycast(s.x + f[0] * 12, s.y + f[1] * 12, s.z + f[2] * 12, s.x + f[0] * (12 + far), s.y + f[1] * (12 + far), s.z + f[2] * (12 + far), 4.2)); }
    if (gap < far) {
      order = gap < stoppingDistance(s) * 0.8 + 3 ? 0 : Math.min(order, 2); if (s.y < -12 && w.sample(s.x, s.y + 12, s.z) > 6) rise = 1;
      if (gap < 12 && s.speed < 1.2) { this.back = this.now + 3.5; this.lean = turn || 1; }
    }
    this.order(order, turn, rise);
  }

  order(o, r, v) { this.me.input = { o, r, v }; }
}
