import test from 'node:test';
import assert from 'node:assert/strict';
import { newSub, stepSub, settledYaw, stoppingDistance, ORDERS, DT } from '../shared/sim.js';

test('flank speed is 30 knots', () => assert.ok(Math.abs(ORDERS[5].speed * 1.944 - 30) < 0.2));

const open = { sample: () => 99, normal() {}, sandAt: () => 0 }, DEG = 180 / Math.PI, LENGTH = 28;
const at = (o) => ({ ...newSub({ x: 0, y: -150, z: 0, yaw: 0 }), speed: ORDERS[o].speed });
const run = (s, input, seconds) => { for (let t = 0; t < Math.round(seconds / DT); t++) stepSub(s, input, open); return s; };

test('the bow answers the helm slowly, and barely at all when stopped', () => {
  assert.ok(Math.abs(run(at(4), { o: 4, r: 1, v: 0 }, 1).yaw) * DEG < 2, 'one second of rudder hardly moves her');
  const turned = -run(at(4), { o: 4, r: 1, v: 0 }, 11).yaw * DEG; assert.ok(turned > 70 && turned < 110, `${turned}`);
  assert.ok(-run(at(1), { o: 1, r: 1, v: 0 }, 10).yaw * DEG < 20);
});

test('turning circles are several boat lengths, and tighter when slow', () => {
  const width = (o) => { const s = at(o); let a = 0, b = 0; while (s.yaw > -2 * Math.PI) { stepSub(s, { o, r: 1, v: 0 }, open); a = Math.min(a, s.x); b = Math.max(b, s.x); } return (b - a) / LENGTH; };
  assert.ok(width(2) > 1.5 && width(4) > 3 && width(2) < width(3) && width(3) < width(4) && width(4) < 6);
});

test('she swings on after the wheel is released, to where the compass mark says', () => {
  for (const [o, held] of [[2, 6], [3, 1], [4, 5]]) {
    const s = run(at(o), { o, r: 1, v: 0 }, held), yaw = s.yaw, mark = settledYaw(s); run(s, { o, r: 0, v: 0 }, 15);
    assert.ok(s.yaw < yaw); assert.ok(Math.abs(s.yaw - mark) * DEG < 2.5, `${s.yaw * DEG} ${mark * DEG}`);
  }
});

test('she climbs by degrees, levels herself, and rises on ballast alone when stopped', () => {
  const s = run(at(4), { o: 4, r: 0, v: 1 }, 0.7); assert.ok(s.pitch * DEG < 4); run(s, { o: 4, r: 0, v: 1 }, 6); assert.ok(s.pitch * DEG > 15 && s.pitch * DEG < 21);
  run(s, { o: 4, r: 0, v: 0 }, 15); assert.ok(Math.abs(s.pitch) * DEG < 0.5 && Math.abs(s.vy) < 0.05);
  const r = run(at(1), { o: 1, r: 0, v: 1 }, 15); assert.ok(r.y > -140 && r.y < -125, `${r.y}`); assert.ok(Math.abs(r.pitch) < 0.01);
});

test('stopping from full speed takes the distance the warnings allow for', () => {
  const s = at(4), need = stoppingDistance(s); let far = 0; while (s.speed > 0) { stepSub(s, { o: 0, r: 0, v: 0 }, open); far = Math.max(far, s.z); }
  assert.ok(Math.abs(far - need) < 2 && far > LENGTH, `${far} ${need}`);
});
