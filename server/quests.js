// Games that are won by something other than sinking the other side: the treasure hunt, and missions for one player.
import { newSub, RULES } from '../shared/sim.js';
import { MISSIONS, TREASURE } from '../shared/options.js';
import { remains } from '../shared/campaign.js';
import { LIMIT } from '../shared/world.js';
import { Captain } from './captain.js';
import { Fleet } from './fleet.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), r2 = (v) => Math.round(v * 100) / 100;

/** Resting places for treasure that a sub can get at: beside the wrecks, and inside the great buildings. */
export function treasureSpots(w) {
  return (w.hoard ??= [...(w.ships ?? []).flatMap((s) => s.parts.map((p) => p.origin)), ...[w.temple, w.pyramid].filter(Boolean).map((s) => [s.x, s.y, s.z])].flatMap(([x, y, z]) => {
    // Look outwards from the middle for bare sea floor with room above it.
    for (let r = 0; r <= 40; r += 5) for (let a = 0; a < 6.28; a += r ? 0.52 : 9) { const u = x + Math.sin(a) * r, v = z + Math.cos(a) * r, floor = w.floorBelow(u, Math.min(-10, y + 14), v); if (floor > -235 && floor < -20 && Math.max(Math.abs(u), Math.abs(v)) < LIMIT - 70 && w.sample(u, floor + 9, v) > 6.5) return [{ x: u, y: floor + 0.7, z: v }]; }
    return [];
  }));
}

/** Artifacts lie at the wrecks. Pick one up by stopping over it, and carry it back to where you started. */
export class Treasure {
  constructor(room) {
    this.room = room; this.items = []; this.scores = room.players.map(() => 0); const spots = [...treasureSpots(room.world)], homes = room.here.map((p) => p.sub);
    for (const p of room.here) p.home = { x: p.sub.x, y: p.sub.y, z: p.sub.z };
    const count = TREASURE.wins * 2 - 1;
    for (let gap = 340; this.items.length < count && gap > -1; gap -= 85) for (const s of spots.slice().sort(() => room.random() - 0.5)) {
      if (this.items.length < count && !this.items.some((q) => flat(q, s) < gap) && homes.every((h) => flat(h, s) > gap * 0.7)) this.items.push({ id: this.items.length, ...s, by: null, home: null });
    }
  }
  score(slot) { return this.room.here.reduce((a, p) => a + (this.room.side(p.slot) === this.room.side(slot) ? this.scores[p.slot] : 0), 0); }
  carried(p) { return this.items.find((q) => q.by === p.slot); }

  step(dt) {
    const { room } = this;
    for (const p of room.here) {
      if (p.hull <= 0) { if ((p.back -= dt) <= 0) this.revive(p); continue; }
      const load = this.carried(p);
      if (load) {
        if (flat(p.sub, p.home) > TREASURE.home) continue; load.by = null; load.home = p.slot; this.scores[p.slot]++; room.event({ e: 'banked', slot: p.slot, n: this.scores[p.slot] });
        if (this.score(p.slot) >= TREASURE.wins) { room.endRound(p.slot, 'treasure'); return; }
        continue;
      }
      if (Math.abs(p.sub.speed) > TREASURE.speed) continue;
      const item = this.items.find((q) => q.by === null && q.home === null && dist(q, p.sub) < TREASURE.reach); if (!item) continue;
      item.by = p.slot; room.event({ e: 'taken', slot: p.slot });
    }
  }
  /** What a sunk sub was carrying falls to the bottom. She is back at her start a little later. */
  lost(p) { p.back = TREASURE.back; const q = this.carried(p); if (!q) return; q.by = null; Object.assign(q, { x: p.sub.x, z: p.sub.z, y: this.room.world.floorBelow(p.sub.x, p.sub.y, p.sub.z) + 0.7 }); this.room.event({ e: 'dropped', slot: p.slot }); }
  revive(p) { const { home } = p; this.room.outfit(p); p.home = home; p.sub = newSub({ ...home, yaw: Math.atan2(-home.x, -home.z) }); this.room.event({ e: 'back', slot: p.slot }); }

  /** Row per artifact: where it lies, and 0 for lying there, 1 for aboard some sub, 2 for safe home; and whose it is. */
  view(p) { return { ar: this.items.map((q) => (q.by !== null ? [q.id, 0, 0, 0, 1, q.by] : q.home !== null ? [q.id, 0, 0, 0, 2, q.home] : [q.id, r2(q.x), r2(q.y), r2(q.z), 0, -1])), hm: [r2(p.home.x), r2(p.home.z)], sc: this.scores }; }
}

/** One player against the odds. Everyone else aboard is a computer captain, and they are all on the same side. */
export class Mission {
  constructor(room, id) { this.room = room; this.id = id; this.brief = MISSIONS[id]; this.hold = 0; this.knock = 4; }

  /** Lays the scene once everyone has a sub. */
  begin() {
    const { room, id } = this, { world, random } = room, [me, ...rivals] = room.here, place = (p, at, yaw) => { p.sub = newSub({ ...at, yaw }); };
    const water = (x, z, y = -60) => { const roof = world.roofAt(x, z); return { x, z, y: Math.min(-16, Math.max(y, roof + 24)) }; };
    const open = (near, far, from = { x: 0, z: 0 }) => { for (let n = 0; ; n++) { const a = random() * 6.283, r = near + random() * (far - near), at = water(from.x + Math.sin(a) * r, from.z + Math.cos(a) * r); if (n > 400 || (Math.max(Math.abs(at.x), Math.abs(at.z)) < LIMIT - 90 && world.sample(at.x, at.y, at.z) > 14 && world.roofAt(at.x, at.z) < -34)) return at; } };
    if (id === 'gauntlet') {
      const a = random() * 6.283, far = (t) => { let best = null; for (let i = -9; i <= 9; i++) { const at = water(Math.sin(t + i * 0.05) * 1000, Math.cos(t + i * 0.05) * 1000), k = world.roofAt(at.x, at.z) + Math.abs(i); if (Math.max(Math.abs(at.x), Math.abs(at.z)) < LIMIT - 80 && (!best || k < best.k)) best = { ...at, k }; } return best ?? water(Math.sin(t) * 900, Math.cos(t) * 900); };
      const from = far(a), to = far(a + Math.PI); place(me, from, Math.atan2(to.x - from.x, to.z - from.z)); this.goal = to;
      rivals.forEach((q, i) => place(q, open(80, 260, { x: (from.x + to.x) / 2 + (i ? 260 : -260), z: (from.z + to.z) / 2 }), random() * 6.283)); room.fleet = new Fleet(room, false, 1);
    } else if (id === 'rescue') {
      let at = open(620, 900, me.sub); at = { ...at, y: world.floorBelow(at.x, at.y, at.z) + 3.4 }; this.goal = null; this.lost = { ...at, yaw: random() * 6.283 };
      for (const q of rivals) place(q, open(200, 420, at), random() * 6.283);
    } else if (id === 'minefield') {
      const at = open(0, 420); place(me, at, random() * 6.283); this.from = at;
      for (let n = 0; n < 6000 && room.mines.length < 90; n++) {
        const a = random() * 6.283, r = 85 + Math.sqrt(random()) * 330, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r, m = { x, z, y: Math.max(world.topAt(x, z) + 9, at.y + (random() - 0.5) * 110) };
        if (m.y > -9 || Math.max(Math.abs(x), Math.abs(z)) > LIMIT || world.sample(x, m.y, z) < 6 || room.mines.some((q) => dist(q, m) < 40)) continue; room.mines.push({ id: room.nextId++, owner: null, ...m, age: 9 });
      }
    } else if (id === 'wolfpack') room.fleet = new Fleet(room, true, 1);
    for (const q of rivals) q.captain?.reset();
  }

  step(dt) {
    const { room } = this, [me] = room.here, s = me.sub; if (me.hull <= 0) return;
    if (this.goal && dist({ ...this.goal, y: s.y }, s) < 60) return this.end(true, 'made');
    if (this.id === 'minefield' && flat(s, this.from) > 500) return this.end(true, 'made');
    if (this.id === 'wolfpack') { const f = room.fleet; if (f.sunk >= 2) return this.end(true, 'made'); if (f.freighters - f.sunk - f.away === 0) return this.end(false, 'away'); }
    if (this.id === 'duel' && room.foes(me).every((q) => q.hull <= 0)) return this.end(true, 'made');
    if (this.lost) {
      if ((this.knock -= dt) <= 0) { this.knock = 9; if (dist(s, this.lost) < 1500) room.tell(me, { t: 'ev', e: 'tapping', q: r2(Math.max(0.1, 1 - dist(s, this.lost) / 1300)), b: r2(Math.atan2(this.lost.x - s.x, this.lost.z - s.z) + (room.random() - 0.5) * 0.24) }); }
      this.hold = dist(s, this.lost) < 34 && Math.abs(s.speed) < 1.6 ? this.hold + dt : Math.max(0, this.hold - dt * 2); if (this.hold >= 10) this.end(true, 'made');
    }
  }
  end(won, why) { const me = this.room.here[0]; if (won) this.room.left = remains(me); this.room.endRound(won ? me.slot : this.room.players.findIndex((p, i) => i !== me.slot), why); this.won = won; }

  view(p) {
    return { ms: { id: this.id, ...(this.goal ? { x: r2(this.goal.x), z: r2(this.goal.z), r: 60 } : this.from ? { x: r2(this.from.x), z: r2(this.from.z), r: 500 } : {}), ...(this.lost && (dist(this.lost, p.sub) < 200 || this.found) ? (this.found = { lost: [r2(this.lost.x), r2(this.lost.y), r2(this.lost.z), r2(this.lost.yaw)], hold: r2(this.hold / 10) }, { ...this.found, hold: r2(this.hold / 10) }) : {}) } };
  }
}
export const rivalsIn = (id) => MISSIONS[id].rivals;
export const missionTime = (id) => MISSIONS[id].time ?? RULES.roundTime;
export { Captain };
