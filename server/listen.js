// The passive sonar station. Each player's crew listens in every direction at once, and what they hear goes out as one
// line of a "waterfall": how loud the sea is on each bearing. No names go with it, so nothing can be dug out of the
// message that isn't in the picture. Pointing the station at a trace adds the beat of its propeller, and, once the crew
// have listened for long enough, what they take it to be.
import { MAX_SPEED, wrapAngle } from '../shared/sim.js';

export const BINS = 180, EVERY = 6;               // bearings in a line, and ticks from one line to the next
export const BEATS = 40, STEP = 0.4;              // the analysed beat: how many bands, and beats a second in each
export const FAINT = 0.3;                         // weakest signal that leaves a trace; sonar proper needs 1 for a bearing
const CLEAR = 0.45, SURE = 4;                     // signal needed to name a sound, and seconds of listening at a fair strength
const BLIND = 0.42, LET_GO = 6;                   // half the deaf arc behind our own propeller, and seconds before a lost trace is given up
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const digit = (v) => Math.round(clamp(v, 0, 1) * 35).toString(36);

export const newEar = () => ({ aim: null, lock: null, bangs: [] });

/** What each kind of thing sounds like: beats a second, how strong each multiple is, and how much is low, middling and high. */
const VOICES = {
  sub: (s) => ({ beat: Math.abs(s.speed) < 0.5 ? 0 : 0.9 + (Math.abs(s.speed) / MAX_SPEED) * 6, lines: [1, 0.55, 0.3], pump: 0.45, tone: [0.5, 0.7, 0.15] }),
  decoy: () => ({ beat: 3.4, lines: [1], tone: [0.3, 0.7, 0.5] }),            // very even, and none of the small sounds of a real boat
  whale: () => ({ beat: 0.3, lines: [0.7], tone: [0.9, 0.3, 0] }),
  destroyer: (s) => ({ beat: 5 + s.speed * 0.45, lines: [1, 0.35], twin: 1.13, tone: [0.4, 0.8, 0.6] }),
  freighter: () => ({ beat: 1.8, lines: [1, 0.9, 0.75, 0.6, 0.45], tone: [1, 0.4, 0.1] }),
  torpedo: () => ({ beat: 13.4, lines: [1], tone: [0, 0.35, 1] }),
};
const NAMES = { decoy: 'sub' };                   // what the crew take it for
const pace = (v) => (v < 0.5 ? 0 : v < 4.5 ? 1 : v < 8.7 ? 2 : 3);

/** Everything in the water that makes a sound, but us. */
function* sources(room, p) {
  for (const q of room.here) if (q !== p && q.hull > 0) yield { key: 'p' + q.slot, at: q.sub, kind: 'sub', mate: !room.hostile(q.slot, p), noise: q.target ? Math.max(0.3, room.noise(q)) : room.noise(q) };
  if (!room.practice) for (const w of room.nature.whales) yield { key: 'w' + w.i, at: w, kind: 'whale', noise: 0.4 * (Math.sin(room.time * 1.1 + w.i * 2) > -0.3 ? 1 : 0.35) };
  for (const s of room.fleet?.ships ?? []) yield { key: 's' + s.id, at: s, kind: s.kind, noise: s.kind === 'destroyer' ? 0.45 + s.speed * 0.045 : 0.8 };
  for (const d of room.decoys) yield { key: 'd' + d.id, at: d, kind: 'decoy', noise: 0.8 };
  for (const t of room.torpedoes) yield { key: 't' + t.id, at: t, kind: 'torpedo', noise: 0.7 };
}

/** How well we hear on a bearing: next to nothing dead astern, through our own wake. */
export function astern(p, b) { const off = Math.abs(wrapAngle(b - p.sub.yaw - Math.PI)); return off < BLIND ? 0.06 : clamp(0.06 + ((off - BLIND) / 0.14) * 0.94, 0, 1); }

function heard(room, p) {
  const out = []; for (const s of sources(room, p)) { const b = Math.atan2(s.at.x - p.sub.x, s.at.z - p.sub.z), q = room.signal(p, s.at, s.noise) * astern(p, b) * (p.power > 0 ? 0.45 : 1); if (q > FAINT * 0.8) out.push({ ...s, b, q }); } return out;
}

/** Turns the station to a bearing, and on to the loudest thing close to it. Null takes the headphones off. */
export function point(room, p, b) {
  const e = p.ear; e.lock = null; e.aim = Number.isFinite(b) ? wrapAngle(b) : null; if (e.aim === null || p.hull <= 0) return;
  const s = heard(room, p).filter((s) => s.q > FAINT && Math.abs(wrapAngle(s.b - e.aim)) < 0.1).sort((a, c) => c.q - a.q)[0]; if (s) e.lock = { key: s.key, n: room.nextId++, long: 0, lost: 0 };
}
/** A decoy may take over the trace of the boat that dropped it, just as it may take over her name. */
export function fool(room, slot, id) { for (const p of room.here) if (p.ear?.lock?.key === 'p' + slot && room.hostile(slot, p)) p.ear.lock.key = 'd' + id; }

/** Short, loud things we are told of anyway also mark the waterfall. */
export function overhear(p, m) {
  const mark = { boom: [0.16, 0.95, 0.7], ping: [m.ship ? 0.05 : 0.04, 0.9, 0.5], tapping: [0.022, 0.75, 0.6], incoming: [0.05, 0.7, 0.5] }[m.e]; if (!mark || !p.ear) return; const [wide, loud, long] = mark;
  const far = m.x === undefined ? 0 : Math.hypot(m.x - p.sub.x, m.z - p.sub.z), b = m.own || (m.x !== undefined && far < 8) ? null : m.b ?? Math.atan2(m.x - p.sub.x, m.z - p.sub.z);
  p.ear.bangs.push({ b, wide, loud: loud * (m.e === 'boom' ? clamp(1.2 - far / 1600, 0.35, 1) : m.e === 'tapping' ? 0.5 + 0.5 * m.q : 1), left: long }); if (p.ear.bangs.length > 12) p.ear.bangs.shift();
}

/** One line of the waterfall, and what the station hears where it points. */
export function listen(room, p) {
  const e = p.ear, s = p.sub, dt = EVERY / 30, all = heard(room, p), rnd = Math.random, line = new Float32Array(BINS), v = Math.min(1, Math.abs(s.speed) / MAX_SPEED);
  const yaw = (i) => (-i * 2 * Math.PI) / BINS, hiss = 0.09 + 0.3 * v ** 1.4 + 0.12 * Math.min(1, p.burst) + (p.leak > 0 ? 0.08 : 0) + (room.options.weather === 'storm' ? 0.1 * clamp((s.y + 70) / 60, 0, 1) : 0);
  for (let i = 0; i < BINS; i++) line[i] = (hiss + rnd() * (0.07 + hiss * 0.3)) * (0.3 + 0.7 * astern(p, yaw(i)));
  const add = (b, wide, loud) => { const mid = (-b / (2 * Math.PI)) * BINS, w = (wide / (2 * Math.PI)) * BINS, n = Math.ceil(w * 3); for (let k = -n; k <= n; k++) { const i = Math.round(mid) + k, d = (i - mid) / w; line[((i % BINS) + BINS) % BINS] += loud * Math.exp(-d * d / 2); } };
  const strength = (q) => clamp(Math.log(q / FAINT) / Math.log(12), 0, 1);
  for (const o of all) { const a = strength(o.q); if (a > 0) add(o.b + (rnd() - 0.5) * 0.03, 0.018 + 0.022 * a, (0.2 + 0.68 * a) * (o.kind === 'decoy' ? 1 : 0.78 + 0.3 * rnd())); }
  for (const g of e.bangs) { if (g.b === null) for (let i = 0; i < BINS; i++) line[i] += g.loud * (0.5 + 0.3 * rnd()); else add(g.b, g.wide, g.loud); g.left -= dt; } e.bangs = e.bangs.filter((g) => g.left > 0);
  const flat = p.power > 0 && rnd() < 0.35, msg = { wf: flat ? '0'.repeat(BINS) : Array.from(line, digit).join('') }; if (e.aim === null) return msg;

  const k = e.lock, o = k && all.find((c) => c.key === k.key); let q = 0; const beats = new Float32Array(BEATS), tone = [0.05 + hiss * 0.5, 0.05 + hiss * 0.4, 0.03 + hiss * 0.3];
  if (o) {
    q = o.q; k.lost = 0; k.long += dt * clamp(q / 0.8, 0.5, 1.6); const err = 0.022 / Math.sqrt(clamp(q, 0.3, 4)); e.aim = wrapAngle(o.b + (rnd() + rnd() + rnd() - 1.5) * 2 * err);
    const a = 0.3 + 0.7 * strength(q), y = VOICES[o.kind](o.at), put = (f, h) => { const x = f / STEP; for (let i = Math.max(0, Math.floor(x) - 1); i <= Math.min(BEATS - 1, Math.floor(x) + 1); i++) beats[i] += h * a * Math.max(0, 1 - Math.abs(i + 0.5 - x) * 0.9); };
    if (y.beat) y.lines.forEach((h, i) => { put(y.beat * (i + 1), h); if (y.twin) put(y.beat * y.twin * (i + 1), h * 0.85); }); if (y.pump) put(11.2, y.pump); y.tone.forEach((h, i) => (tone[i] += h * a));
  } else if (k && (k.lost += dt) > LET_GO) e.lock = null;
  for (let i = 0; i < BEATS; i++) beats[i] = Math.min(1, beats[i] + rnd() * (0.12 + hiss * 0.35));
  msg.bm = { b: r3(e.aim), q: r2(Math.min(3, q)), s: Array.from(beats, digit).join(''), t: tone.map(r2) }; if (e.lock) msg.bm.n = k.n;
  if (o && (o.kind === 'torpedo' || (k.long >= SURE && q >= CLEAR))) k.known = true;      // and they don't forget it when it grows faint
  if (o && k.known) Object.assign(msg.bm, { w: o.mate ? 'mate' : NAMES[o.kind] ?? o.kind }, q < CLEAR ? {} : o.kind === 'decoy' ? { v: 2 } : o.kind === 'sub' ? { v: pace(Math.abs(o.at.speed)) } : {});
  return msg;
}
