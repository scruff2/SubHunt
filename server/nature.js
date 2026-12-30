// Whales and shoals of fish. Neither takes sides, but sonar can't tell a whale from a submarine, a sub beside one is
// hard to hear, and fish that scatter show where something fast has just gone by.
import { forward, wrapAngle } from '../shared/sim.js';
import { LIMIT } from '../shared/world.js';
import { course } from './captain.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const WHALE = { noise: 0.4, shade: 48 };        // how loud it is, and how near it a sub is masked, in metres
const SHY = 24, FAST = 7.6, HEARD = 420;               // metres and m/s at which fish take fright, and how far off that is noticed

export class Nature {
  /** Whales begin far from every start place, so nobody opens a round with one beside them. */
  constructor(room, count = 2) {
    this.room = room; this.scared = new Map(); this.whales = [];
    const w = room.world, homes = w.places(room.seats);
    const gap = (at) => Math.min(...homes.map((h) => Math.hypot(h.x - at.x, h.z - at.z)));
    for (let i = 0; i < count; i++) {
      let at = this.spot(0); for (let n = 0; n < 150 && gap(at) < 640; n++) { const other = this.spot(0); if (gap(other) > gap(at)) at = other; }
      this.whales.push({ ...at, i, yaw: room.random() * Math.PI * 2, pitch: 0, speed: 2.2, contactId: room.contactName(), goal: this.spot(), until: 0, wait: i * 0.5, fear: 0, air: 60 + room.random() * 80, steer: null });
    }
  }

  spot(least = 250) {
    const { random, world } = this.room, a = random() * Math.PI * 2, r = least + random() * (970 - least), x = Math.sin(a) * r, z = Math.cos(a) * r, roof = world.roofAt(x, z);
    return { x, y: clamp(-30 - random() * 70, Math.min(-14, roof + 22), -14), z };
  }

  step(dt) {
    const { room } = this;
    for (const w of this.whales) {
      w.fear = Math.max(0, w.fear - dt); w.air -= dt;
      if ((w.wait -= dt) <= 0 || !w.steer) {
        w.wait += 0.5;
        if (Math.hypot(w.goal.x - w.x, w.goal.z - w.z) < 60 || room.time > w.until) { w.goal = this.spot(); w.until = room.time + 240; }
        // Every couple of minutes it comes up to breathe. It gives way to anything big.
        const near = room.here.find((p) => p.hull > 0 && dist(p.sub, w) < 34), to = near ? { x: w.x * 2 - near.sub.x, y: w.y, z: w.z * 2 - near.sub.z } : w.goal;
        w.steer = course(room.world, w, { ...to, y: w.air < 0 ? -5 : to.y }, 70, -5); if (w.air < -14 && w.y > -9) w.air = 90 + room.random() * 70;
      }
      const s = w.steer; w.yaw += clamp(wrapAngle(s.yaw - w.yaw), -0.14 * dt, 0.14 * dt); w.pitch += (clamp((s.y - w.y) / 30, -0.5, 0.5) - w.pitch) * dt * 0.5;
      w.speed += ((w.fear > 0 ? 7 : s.reach < 30 ? 0.8 : 2.3) - w.speed) * dt * 0.4;
      const f = forward(w.yaw, w.pitch), d = w.speed * dt, x = w.x + f[0] * d, y = Math.min(-3.5, w.y + f[1] * d), z = w.z + f[2] * d;
      if (room.world.sample(x, y, z) > 5 && Math.max(Math.abs(x), Math.abs(z)) < LIMIT - 30) Object.assign(w, { x, y, z }); else { w.yaw += 0.35 * dt; w.pitch = 0; if (room.world.sample(w.x, w.y + 1, w.z) > 5) w.y = Math.min(-3.5, w.y + dt); }
    }
    if (room.tick % 6) return;
    for (const p of room.here) {
      if (p.hull <= 0 || Math.abs(p.sub.speed) < FAST) continue;
      room.world.schools.forEach((s, i) => {
        if (dist(s, p.sub) > SHY || room.time < (this.scared.get(i) ?? 0)) return; this.scared.set(i, room.time + 30);
        for (const q of room.here) { const d = dist(q.sub, s), far = !room.hostile(p.slot, q); if (d < (far ? 200 : HEARD)) room.tell(q, { t: 'ev', e: 'fish', i, ...(far ? {} : { b: Math.round(Math.atan2(s.x - q.sub.x, s.z - q.sub.z) * 100) / 100 }) }); }
      });
    }
  }

  /** How much of a sound made at `src` gets past any whale beside it. */
  mask(src) { return this.whales.some((w) => w !== src && dist(w, src) < WHALE.shade) ? 0.5 : 1; }
  /** A blast sends them off. */
  fright(at) { for (const w of this.whales) if (dist(w, at) < 260) { w.fear = 20; w.goal = this.spot(); } }
}
