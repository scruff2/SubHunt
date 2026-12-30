// One match from this player's side: predicts our own sub, smooths everything else, drives the camera.
import { DT, MOTION as POSE, stepSub, sinkWreck, newSub, forward, wrapAngle } from '../shared/sim.js';

const DELAY = 0.13;                       // seconds of smoothing for things the server moves
// A dying sub: seconds after the fatal hit, place along the hull in metres from the middle, and size of each blast.
const DEATH = [[0.8, 7, 17], [1.7, -8, 20], [2.9, 1, 27], [3.3, 10, 15], [3.75, -9, 19]];
const MOST_WRECKS = 20;                   // sunken practice targets kept on the sea floor; past this the oldest goes
const lerp = (a, b, t) => a + (b - a) * t;
const spin = (a, b, t) => a + wrapAngle(b - a) * t;

export class Game {
  constructor(ocean, net, slot) {
    Object.assign(this, { ocean, net, slot, world: ocean.world, order: 1, seq: 0, owed: 0, history: new Map(), snaps: [], offset: null, lamp: true, wrecks: Array(4).fill(null), sunken: [], keys: new Set(), foes: new Map(), watch: null, target: null });
    this.view = { yaw: null, pitch: 0, dist: 40, dragYaw: 0, dragPitch: 0, homing: false, reach: 35 };
    this.sub = newSub(this.world.spawns[slot % 2]);      // only until the first snapshot says where we really are
    this.prev = { ...this.sub }; this.shown = { ...this.sub }; this.phase = 'waiting'; this.torpedoTrail = new Map();
  }

  get live() { return ['play', 'waiting', 'practice', 'roundEnd'].includes(this.phase) && !this.paused; }
  get latest() { return this.snaps[this.snaps.length - 1]; }

  input() {
    const k = this.keys, on = (...c) => c.some((q) => k.has(q));
    return { o: this.order, r: (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0), v: (on('ArrowDown', 'KeyR') ? 1 : 0) - (on('ArrowUp', 'KeyF') ? 1 : 0) };
  }

  onSnapshot(m) {
    const now = performance.now() / 1000, sent = m.k * DT, off = now - sent; this.offset = this.offset === null || Math.abs(off - this.offset) > 1 ? off : Math.min(off, this.offset + 0.0008);
    const fresh = m.ph !== this.phase; this.phase = m.ph; m.time = sent;
    this.snaps.push(m); while (this.snaps.length > 30) this.snaps.shift();
    // Compare the server's answer with what we predicted for the same input, and ease the difference in.
    const then = this.history.get(m.a) ?? this.sub; let gap = 0; const diff = {};
    for (const key of POSE) { diff[key] = key === 'yaw' ? wrapAngle(m.me[key] - then[key]) : m.me[key] - then[key]; }
    gap = Math.hypot(diff.x, diff.y, diff.z);
    if (gap > 9 || fresh || !this.live) {
      Object.assign(this.sub, m.me); this.prev = { ...this.sub }; this.history.clear();
      if (gap > 60) this.view.yaw = null;
    } else {
      const k = 0.22; for (const key of POSE) { this.sub[key] += diff[key] * k; this.prev[key] += diff[key] * k; }
      for (const [seq, h] of this.history) { if (seq <= m.a) this.history.delete(seq); else for (const key of POSE) h[key] += diff[key] * k; }
      if (Math.abs(m.me.stuck - (then.stuck ?? 0)) > 0.4) { this.sub.stuck = m.me.stuck; this.sub.free = m.me.free; }
    }
  }

  onSunk(e) {
    if (this.phase === 'waiting' || (this.phase === 'practice' && e.slot === this.slot)) return;
    this.wrecks[e.slot] = { slot: e.slot, x: e.x, y: e.y, z: e.z, v: [0, -0.8, 0], nose: Math.random() < 0.7 ? -1 : 1, yaw: e.yaw, pitch: 0, speed: 0, yr: 0, t: 0, blasts: 0, list: Math.random() < 0.5 ? -1 : 1, sinking: true };
  }
  /** In practice a new target takes the old one's seat; the old one stays where it sank. */
  replaced(slot) { const w = this.wrecks[slot]; if (!w) return; this.wrecks[slot] = null; this.sunken.push(w); if (this.sunken.length > MOST_WRECKS) this.sunken.shift(); }
  newRound() { this.wrecks.fill(null); this.sunken = []; this.watch = null; this.radio = null; this.order = 1; this.view.yaw = null; this.history.clear(); }

  update(dt) {
    const me = this.latest, alive = (me?.hull ?? 100) > 0;
    for (this.owed = Math.min(this.owed + dt, 0.2); this.owed >= DT; this.owed -= DT) {
      this.prev = { ...this.sub }; const inp = this.input();
      this.net.send({ t: 'in', s: ++this.seq, ...inp });
      if (this.live && alive) stepSub(this.sub, inp, this.world);
      this.history.set(this.seq, { ...this.sub }); if (this.history.size > 90) this.history.delete(this.history.keys().next().value);
    }
    const a = this.owed / DT, s = this.shown;
    for (const k of POSE) s[k] = k === 'yaw' ? spin(this.prev[k], this.sub[k], a) : lerp(this.prev[k], this.sub[k], a); s.stuck = this.sub.stuck; s.mast = me?.mast[0] ?? 0;

    const O = this.ocean, own = this.wrecks[this.slot];
    for (const w of [...this.wrecks, ...this.sunken]) if (w) this.sink(w, dt);

    // Everything the server moves is drawn slightly in the past, between two known states.
    const t = performance.now() / 1000 - (this.offset ?? 0) - DELAY; let i = this.snaps.length - 1; while (i > 0 && this.snaps[i].time > t) i--;
    const A = this.snaps[i], B = this.snaps[i + 1] ?? A; if (!A) { O.sub(this.slot, own ?? s, dt, this.lamp ? 1 : 0, 100, 0); return; }
    const u = B === A ? 0 : Math.max(0, Math.min(1, (t - A.time) / (B.time - A.time)));
    this.foes.clear();
    for (const q of B.foes) {
      const f = A.foes.find((o) => o[0] === q[0]) ?? q;
      this.foes.set(q[0], { slot: q[0], x: lerp(f[1], q[1], u), y: lerp(f[2], q[2], u), z: lerp(f[3], q[3], u), yaw: spin(f[4], q[4], u), pitch: lerp(f[5], q[5], u), speed: q[6], yr: 0, mast: q[7] });
    }
    this.follow(); const eye = this.eye, from = (o) => Math.hypot(o.x - eye.x, o.y - eye.y, o.z - eye.z);
    const all = this.wrecks.map((w, n) => ({ n, wreck: !!w, at: w ?? (n === this.slot ? s : this.foes.get(n) ?? null) })), seen = all.filter((o) => o.at).sort((a, b) => from(a.at) - from(b.at));
    // The sub in front of the camera and the nearest other one get the two lamps.
    for (const { n, wreck, at } of all) O.sub(n, at, dt, wreck ? 0 : n === this.slot ? (this.lamp && alive ? 1 : 0) : this.ghost ? 0.8 : 0.35, wreck ? 0 : n === this.slot ? me?.hull ?? 100 : 100, at ? seen.findIndex((o) => o.n === n) : -1);
    // Old wrecks cast a shadow only when a live sub doesn't need it.
    const old = [...this.sunken].sort((a, b) => from(a) - from(b)); O.sunken(this.sunken, dt); for (let n = seen.length; n < 2; n++) O.light(n, old[n - seen.length] ?? null, dt);

    this.torpedoes = [];
    for (const q of B.tp) {
      const p = A.tp.find((o) => o[0] === q[0]) ?? q, x = lerp(p[1], q[1], u), y = lerp(p[2], q[2], u), z = lerp(p[3], q[3], u), yaw = spin(p[4], q[4], u), pitch = lerp(p[5], q[5], u);
      const mesh = O.prop('t' + q[0], 'torpedo', x, y, z); mesh.rotation.set(-pitch, yaw, O.time * 9); const d = forward(yaw, pitch); this.torpedoes.push({ id: q[0], x, y, z, d, mine: q[6] === 1, hot: q[7] === 1 });
      const c = this.torpedoTrail.get(q[0]) ?? 0, n = Math.floor(c + dt * 75); this.torpedoTrail.set(q[0], c + dt * 75 - n);
      if (n) O.effects.bubbles(x - d[0] * 2.3, y - d[1] * 2.3, z - d[2] * 2.3, n, 0.7, 1.6, 0.26, -d[0] * 4, 0, -d[2] * 4);
    }
    O.sweepProps('torpedo');
    for (const q of B.mn) { const m = O.prop('m' + q[0], 'mine', q[1], q[2] + Math.sin(O.time * 0.8 + q[0]) * 0.25, q[3]); m.rotation.y = O.time * 0.15 + q[0]; } O.sweepProps('mine');
    for (const q of B.dc) if (Math.random() < dt * 26) O.effects.bubbles(q[1], q[2], q[3], 7, 2.4, 3, 0.45);
    B.cr.forEach((on, n) => { if (O.crates[n]) O.crates[n].visible = !!on; });
    this.camera(dt, eye);
  }

  /** True once we have been sunk while others fight on, and have seen our own boat go down. */
  get ghost() { const w = this.wrecks[this.slot]; return !!this.latest?.gh && (!w || w.t > 6.5); }
  /** The sub the camera and our ears are with. */
  get eye() { return (this.ghost && this.target) || (this.wrecks[this.slot] ?? this.shown); }
  /** Keeps a watcher with one of the subs still fighting. */
  follow() {
    if (!this.ghost) { this.watch = this.target = null; return; }
    const gone = this.wrecks[this.watch]; if (this.watch === null || (!this.foes.has(this.watch) && !(gone?.t < 5))) this.switchWatch(1);
    this.target = this.foes.get(this.watch) ?? this.wrecks[this.watch] ?? null;
  }
  switchWatch(step) {
    const slots = [...this.foes.keys()].sort(); if (!slots.length) return; const at = slots.indexOf(this.watch);
    this.watch = slots[at < 0 ? 0 : (at + step + slots.length) % slots.length]; this.target = this.foes.get(this.watch); this.view.yaw = null;
  }
  /** The enemy in sight that a sonar contact belongs to, if any. */
  behind(c) {
    const s = this.shown, miss = (f) => (c.x !== undefined ? Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z) / 40 : Math.abs(wrapAngle(Math.atan2(f.x - s.x, f.z - s.z) - c.b)) / 0.4);
    const [best] = [...this.foes.values()].sort((a, b) => miss(a) - miss(b)); return best && miss(best) < 1 ? best : null;
  }

  sink(w, dt) {
    const fx = this.ocean.effects, f = forward(w.yaw, w.pitch), along = (o) => [w.x + f[0] * o, w.y + f[1] * o, w.z + f[2] * o]; w.t += dt;
    for (; w.blasts < DEATH.length && w.t >= DEATH[w.blasts][0]; w.blasts++) {
      const [, o, size] = DEATH[w.blasts], [x, y, z] = along(o); this.onBoom?.({ x, y, z, s: size, glow: 0.22 });   // dimmer than a warhead, or they hide the sub
      fx.bubbles(x, y, z, 60, 5, 9, 3);
    }
    // Air pours out along the hull, hardest just after the last blast, down to a trickle that never quite stops.
    const rush = w.t < DEATH[2][0] ? 0.6 : Math.exp(-(w.t - DEATH[2][0]) / 3.5);
    if (!w.sinking && Math.hypot(w.x - this.eye.x, w.y - this.eye.y, w.z - this.eye.z) > 260) return;      // too far off to see
    for (let n = dt * (5 * Math.max(0.2, Math.exp(-w.t / 60)) + 55 * rush); n > 0; n--) if (Math.random() < n) { const [x, y, z] = along((Math.random() - 0.5) * 24); fx.bubbles(x, y + 1, z, 10, 3, 4, 0.9); if (Math.random() < 0.35 * rush) fx.bubbles(x, y + 2, z, 2, 2, 3, 3.4); }
    if (!w.sinking) return;
    const first = !w.touched, hit = sinkWreck(w, this.world, dt); w.yr += (w.list * 1.1 - w.yr) * dt * 0.3;   // the model leans with its turn rate, so this rolls her over
    if (first && w.touched) this.onSettle?.(w);
    if (first && w.touched || hit > 2.5) for (const o of [-10, 0, 10]) { const [x, y, z] = along(o); if (this.world.sample(x, y, z) < 6) fx.silt(x, y - 2, z, 14, 8, 11); }
    if (w.rest > 1.5) w.sinking = false;
  }

  /** How far left (-1) or right (1) of the camera's view something is, for the speakers. */
  side(x, z) { const s = this.eye; return this.sideOf(Math.atan2(x - s.x, z - s.z)); }
  sideOf(yaw) { return -0.85 * Math.sin(yaw - (this.view.yaw ?? 0) - this.view.dragYaw); }

  /** What there is to hear right now, for Sound.frame. */
  heard() {
    const m = this.latest, s = this.shown, w = this.world, c = m?.c.reduce((a, b) => (a && a.q >= b.q ? a : b), null);
    if (!m || m.hull <= 0 || this.wrecks[this.slot]) return { speed: this.ghost && !this.eye.sinking ? this.eye.speed : 0, valve: 0, contact: null, torpedoes: [], reef: 0 };
    const foe = c && this.behind(c);
    const torpedoes = (this.torpedoes ?? []).map((t) => {
      const dx = t.x - s.x, dy = t.y - s.y, dz = t.z - s.z, d = Math.hypot(dx, dy, dz) || 1, away = (t.d[0] * dx + t.d[1] * dy + t.d[2] * dz) / d;
      return { d, mine: t.mine, pan: this.side(t.x, t.z), pitch: 1 - 0.09 * away };      // pitch drops as it passes, more than in life so you can hear it
    }).sort((a, b) => a.d - b.d).slice(0, 3);
    let near = 400; for (const h of w.coralHeads) near = Math.min(near, Math.hypot(h.x - s.x, h.y - s.y, h.z - s.z));
    return { speed: this.live ? s.speed : 0, valve: this.live ? this.input().v : 0, contact: c && { q: c.q, pan: this.sideOf(c.b), turn: foe ? Math.max(0, Math.min(1, Math.abs(foe.speed) / 3 - 0.05)) : 1 }, torpedoes, reef: Math.max(0, 1 - near / 130) };
  }

  /** The latest radio report while it is still worth showing: { x, z, fade }. */
  get report() { const left = this.radio ? this.radio.until - performance.now() / 1000 : 0; return left > 0 ? { ...this.radio, fade: Math.min(1, left / 8) } : null; }

  drag(dx, dy) { this.view.dragYaw -= dx * 0.005; this.view.dragPitch = Math.max(-0.9, Math.min(1.25, this.view.dragPitch + dy * 0.004)); this.view.homing = false; }
  /** Swings the camera back to its usual place behind the sub. */
  resetView() { this.view.homing = true; this.view.dragYaw = wrapAngle(this.view.dragYaw); }
  zoom(d) { this.view.homing = false; this.view.dist = Math.max(20, Math.min(75, this.view.dist * (d > 0 ? 1.1 : 0.91))); }

  camera(dt, s) {
    const v = this.view, cam = this.ocean.camera; if (v.yaw === null) { v.yaw = s.yaw; v.pitch = s.pitch; }
    v.yaw += wrapAngle(s.yaw - v.yaw) * Math.min(1, dt * 1.7); v.pitch += (s.pitch - v.pitch) * Math.min(1, dt * 1.5);
    // The player's angle and zoom stay put, turning with the sub, until they ask for the usual view.
    if (v.homing) { const k = Math.exp(-5 * dt); v.dragYaw *= k; v.dragPitch *= k; v.dist = 40 + (v.dist - 40) * k; if (Math.abs(v.dragYaw) + Math.abs(v.dragPitch) + Math.abs(v.dist - 40) / 40 < 0.002) { v.dragYaw = v.dragPitch = 0; v.dist = 40; v.homing = false; } }
    const yaw = v.yaw + v.dragYaw, up = Math.max(-1.2, Math.min(1.35, 0.3 - v.pitch * 0.55 + v.dragPitch)), c = Math.cos(up);
    const from = [s.x, s.y + 4.6, s.z], dir = [-Math.sin(yaw) * c, Math.sin(up), -Math.cos(yaw) * c];
    let reach = v.dist; if (from[1] + dir[1] * reach > -1.6) { dir[1] = (-1.6 - from[1]) / reach; }
    const hit = this.world.raycast(...from, from[0] + dir[0] * reach, from[1] + dir[1] * reach, from[2] + dir[2] * reach, 1.8); if (hit < reach) reach = Math.max(7, hit - 0.5);
    v.reach += (reach - v.reach) * Math.min(1, dt * (reach < v.reach ? 14 : 2.2));
    cam.position.set(from[0] + dir[0] * v.reach, from[1] + dir[1] * v.reach, from[2] + dir[2] * v.reach);
    const f = forward(v.yaw + v.dragYaw, v.pitch * 0.6), level = Math.max(0, 1 - Math.abs(v.dragPitch) * 1.5), ahead = 20 * level; cam.lookAt(s.x + f[0] * ahead, s.y + 3 + 3.5 * level + f[1] * ahead, s.z + f[2] * ahead);
  }
}
