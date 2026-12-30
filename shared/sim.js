// Submarine motion. The server runs this as the truth and the client runs it to predict.
import { LIMIT } from './world.js';

export const DT = 1 / 30;
/** Speeds in m/s. Flank is 30 knots. */
export const ORDERS = [
  { name: 'Astern', speed: -4 },
  { name: 'Stop', speed: 0 },
  { name: 'Silent', speed: 3.5 },
  { name: 'Half', speed: 7 },
  { name: 'Full', speed: 11 },
  { name: 'Flank', speed: 15.4 },
];
export const MAX_SPEED = 15.4;
export const HULL_RADIUS = 2.5;
/** Half the length of the hull's centre line; the rounded ends reach a little further. */
export const HALF_LENGTH = 12.4;
/** Half length, beam and draught of the ships on the surface. */
export const HULLS = { destroyer: { half: 38, beam: 9, draught: 4 }, freighter: { half: 45, beam: 14, draught: 7 } };
const HULL_POINTS = [1, 0.6, 0.2, -0.2, -0.6, -1].map((k) => k * HALF_LENGTH);

export const RULES = {
  tubes: 2, reserve: 6, reload: 6, mines: 3, decoys: 2, pingCooldown: 8,
  roundTime: 600, sweepTime: 75, sweepEvery: 15, winsNeeded: 2, maxRounds: 5,
  mastDepth: 10, mastSpeed: 4, mastTime: 10, mastCooldown: 20,   // metres, m/s, seconds up for a report, seconds between
  leak: 26, jam: 20, power: 16,                                  // seconds the crew needs to mend each kind of damage; half that at Silent or slower
  scopeRange: 1100,                                              // metres at which a mast or a ship can be made out from the periscope by day
  radioError: 60, radioRadius: 80, radioShow: 25,                // how far off the report can be, the circle drawn, seconds shown
};

/** Why the radio mast can't be up: 'deep', 'fast', or null when it can. */
export const mastBlock = (s) => (-s.y > RULES.mastDepth + 0.5 ? 'deep' : Math.abs(s.speed) > RULES.mastSpeed ? 'fast' : null);

/**
 * How the boat handles. She is heavy: the rudder and planes take time to move, the hull takes
 * time to answer them, and both need water flowing past to do anything. Angles in radians.
 */
export const HANDLING = {
  gather: 1.1, coast: 0.75, brake: 1.75, // m/s²: speeding up, slowing by drag, engines against the motion
  helm: 0.6, planes: 0.65,               // how fast rudder and planes move, in full deflections per second
  swing: 1.7,                            // seconds for the turn to build up or die away
  thruster: 0.03, turn: 0.235,           // turn rate when stopped, and the most that speed can add
  bite: 5,                               // speed at which the rudder has half its full effect
  scrub: 0.32,                           // share of speed lost in a hard turn
  slip: 0.95,                            // seconds of turn by which the track lags the bow
  pitch: 0.33, trim: 0.85,               // steepest climb or dive, and how briskly she takes it up
  ballast: 1.3, flood: 2.6,              // m/s from the tanks alone, and seconds for them to act
  shoal: 60, shore: 0.28, fend: 0.21,    // edge of the field: metres it is felt from, outward m/s allowed per metre left, rad/s the bow swings back
};
/** Everything that changes as a sub moves; `rd` and `pl` are where the rudder and planes are now. */
export const MOTION = ['x', 'y', 'z', 'yaw', 'pitch', 'speed', 'yr', 'pr', 'vy', 'rd', 'pl'];

export const newSub = (spawn) => ({ x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw, pitch: 0, speed: 0, yr: 0, pr: 0, vy: 0, rd: 0, pl: 0, stuck: 0, free: 0 });

export function forward(yaw, pitch) {
  const c = Math.cos(pitch);
  return [Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c];
}

const toward = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const n = [0, 0, 0], drift = [0, 0], still = [0, 0];
/** A jammed rudder moves only this far either way. */
export const JAMMED = 0.3;

/**
 * Advances a sub one tick. input: { o: order index, r: turn (1 = starboard), v: rise (1 = up) }.
 * Returns how hard it struck rock, in m/s.
 *
 * Soft sand does no damage but grounds a sub that runs onto it too fast. `stuck` is the pull
 * left to break (seconds of full effort): astern and rising together works best. `free` is a
 * short grace period after breaking loose. `jam` is set while the rudder is damaged. She is carried along by any
 * current, unless she is aground or `moored`.
 */
export function stepSub(s, input, world, dt = DT) {
  const H = HANDLING;
  s.free = Math.max(0, s.free - dt);
  s.rd = toward(s.rd, input.r * (s.jam ? JAMMED : 1), H.helm * dt); s.pl = toward(s.pl, input.v, H.planes * dt);
  if (s.stuck > 0) {
    s.stuck -= dt * ((input.o === 0 ? 0.45 : 0) + (input.v > 0 ? 0.3 : 0) + (input.o === 0 && input.v > 0 ? 0.25 : 0));
    s.speed = s.vy = s.yr = s.pr = 0;
    if (s.stuck > 0) return 0;
    s.stuck = 0; s.free = 3.5; s.speed = -4; s.vy = 4;
  }

  const way = Math.abs(s.speed), hard = Math.min(1, Math.abs(s.yr) / H.turn), want = ORDERS[input.o].speed * (1 - H.scrub * hard);
  s.speed = toward(s.speed, want, (want * s.speed < 0 || (input.o === 0 && s.speed > 0) ? H.brake : Math.abs(want) > way ? H.gather : H.coast + hard) * dt);
  s.yr += (-s.rd * (H.thruster + H.turn * way / (way + H.bite)) - s.yr) * dt / H.swing;
  s.yaw += s.yr * dt;
  // Planes lose their bite at low speed and work backwards going astern. The hull rights itself.
  const angle = s.pl * H.pitch * Math.max(-0.4, Math.min(1, s.speed / 6));
  s.pr += (H.trim * H.trim * (angle - s.pitch) - 2 * H.trim * s.pr) * dt;
  s.pitch += s.pr * dt;
  s.vy += (s.pl * H.ballast - s.vy) * dt / H.flood;

  // The shallows at the edge of the field slow her and turn her back. Without this the edge would stop only her outward
  // movement, and she would slide along it sideways.
  const going = Math.sign(s.speed), hx = Math.sin(s.yaw - s.yr * H.slip) * going, hz = Math.cos(s.yaw - s.yr * H.slip) * going;
  const corner = Math.min(Math.abs(s.x), Math.abs(s.z)) > LIMIT - H.shoal && hx * s.x > 0 && hz * s.z > 0;      // two edges must not turn her against each other
  for (const [at, out, across] of [[s.x, hx, hz], [s.z, hz, -hx]]) {
    const o = out * Math.sign(at), left = LIMIT - Math.abs(at); if (o <= 0 || left > H.shoal) continue;
    s.speed = going * Math.min(Math.abs(s.speed), (left * H.shore + 0.15) / o);
    s.yaw -= (corner ? 1 : Math.sign(across * at || 1)) * Math.sqrt(o) * (1 - left / H.shoal) * H.fend * dt;
  }

  // In a turn the hull skids: she travels a little outside the way the bow points.
  const f = forward(s.yaw, s.pitch), go = forward(s.yaw - s.yr * H.slip, s.pitch);
  const flow = s.moored || !world.flowAt ? still : world.flowAt(s.x, s.y, s.z, drift);
  s.x += (go[0] * s.speed + flow[0]) * dt;
  s.y += (go[1] * s.speed + s.vy) * dt;
  s.z += (go[2] * s.speed + flow[1]) * dt;

  let impact = 0;
  for (const o of HULL_POINTS) {
    const px = s.x + f[0] * o, py = s.y + f[1] * o, pz = s.z + f[2] * o;
    const d = world.sample(px, py, pz);
    if (d >= HULL_RADIUS) continue;
    world.normal(px, py, pz, n);
    const push = Math.min(HULL_RADIUS - d, 2);
    s.x += n[0] * push; s.y += n[1] * push; s.z += n[2] * push;
    const into = -((go[0] * s.speed + flow[0]) * n[0] + (go[1] * s.speed + s.vy) * n[1] + (go[2] * s.speed + flow[1]) * n[2]);
    if (into > 0 && n[1] > 0.45 && world.sandAt(px, pz) > 0.5) {
      if (s.free === 0 && (into > 0.9 || Math.abs(s.speed) > 4.7)) s.stuck = Math.min(6, 2.5 + into * 0.5);
      s.vy += into * 0.5;
      continue;
    }
    if (into > 0) {
      impact = Math.max(impact, into);
      s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), into * 0.35);
      s.vy += n[1] * into * 0.4;
    }
    // Rock on one side of the bow swings the bow away, so a glancing hit slides off.
    s.yaw += (n[0] * f[2] - n[2] * f[0]) * Math.sign(o) * 0.35 * dt;
  }
  if (s.y > -5) { s.y = -5; s.vy = Math.min(0, s.vy); if (s.pitch > 0) s.pitch *= 1 - 1.5 * dt; }
  s.x = Math.max(-LIMIT, Math.min(LIMIT, s.x));
  s.z = Math.max(-LIMIT, Math.min(LIMIT, s.z));
  return impact;
}

// Points along a wreck, bow to stern, with the hull's reach around each; the tail fins stick out further.
export const WRECK_POINTS = [[12.4, 2.3], [8.3, 2.3], [4.1, 2.3], [0, 2.3], [-4.1, 2.3], [-8.3, 2.4], [-12.2, 3]];

/**
 * Sinks a wreck for a moment: { x, y, z, yaw, pitch, v: [x, y, z], rest }. The whole hull meets the
 * ground, so she noses in, tips to match the slope, slides and comes to rest. Returns how hard she touched.
 */
export function sinkWreck(w, world, dt) {
  let touch = 0;
  for (let left = Math.min(dt, 0.2); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60), v = w.v, from = [w.x, w.y, w.z, w.pitch, w.yaw]; let held = false;
    v[1] = Math.max(-6, v[1] - 1.1 * h); w.x += v[0] * h; w.y += v[1] * h; w.z += v[2] * h;
    if (!w.touched) w.pitch += (0.42 * (w.nose ?? 1) - w.pitch) * 0.3 * h;
    for (let pass = 0; pass < 6; pass++) for (const [o, reach] of WRECK_POINTS) {
      const f = forward(w.yaw, w.pitch), px = w.x + f[0] * o, py = w.y + f[1] * o, pz = w.z + f[2] * o, gap = reach - world.sample(px, py, pz); if (gap <= 0) continue;
      world.normal(px, py, pz, n); held = true;
      // Share the push between moving the hull and turning it about its middle, as its weight would.
      const sp = Math.sin(w.pitch), cp = Math.cos(w.pitch), sy = Math.sin(w.yaw), cy = Math.cos(w.yaw), up = o * (-sy * sp * n[0] + cp * n[1] - cy * sp * n[2]), side = o * cp * (cy * n[0] - sy * n[2]), TURN = 1 / 70;
      const push = Math.min(gap, 0.6) / (1 + (up * up + side * side) * TURN); w.x += n[0] * push; w.y += n[1] * push; w.z += n[2] * push;
      w.pitch = Math.max(-1.1, Math.min(1.1, w.pitch + up * push * TURN)); w.yaw += side * push * TURN;
      const into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; if (into < 0) { touch = Math.max(touch, -into); for (let k = 0; k < 3; k++) v[k] -= n[k] * into; }
    }
    if (!held) continue;
    // Mud and rock drag on her, more the longer she grinds along.
    w.touched = true; w.grip = (w.grip ?? 0) + h; for (let k = 0; k < 3; k++) v[k] *= Math.exp(-(1.6 + 0.6 * w.grip) * h);
    const moved = Math.hypot(w.x - from[0], w.y - from[1], w.z - from[2]) + 12 * (Math.abs(w.pitch - from[3]) + Math.abs(w.yaw - from[4]));
    w.rest = moved < 0.35 * h ? (w.rest ?? 0) + h : 0;
  }
  return touch;
}

/** The heading the bow will settle on if the wheel is let go now. */
export const settledYaw = (s) => s.yaw + s.yr * HANDLING.swing - (s.rd * Math.abs(s.rd) / (2 * HANDLING.helm)) * (HANDLING.thruster + HANDLING.turn * Math.abs(s.speed) / (Math.abs(s.speed) + HANDLING.bite));

/** Metres needed to stop with the engines full astern. */
export const stoppingDistance = (s) => s.speed ** 2 / (2 * HANDLING.brake);

/** How loud a sub's machinery is, 0..1.2. Fast propellers cavitate in shallow water. */
export function engineNoise(s, straining = false) {
  const v = Math.abs(s.speed) / MAX_SPEED;
  const cavitation = Math.abs(s.speed) > 8.7 && s.y > -80 ? 0.2 : 0;
  if (s.stuck > 0) return straining ? 0.85 : 0.08;
  return 0.08 + 0.9 * v ** 1.5 + cavitation;
}

export const wrapAngle = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
