// Draws the sunken city: the solids of shared/ruins.js as weathered, overgrown marble.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3 } from '../../shared/noise.js';
import { underwater } from './water.js';
import { tridentGeometry, pedestalGeometry, bronze } from './trident.js';

const BLOCK = 150, FAR = 430;      // drawn in squares this wide, out to where the water hides them

/** An upright shaft of unit radius and height, fluted, a little slimmer at the top; `broken` leaves a jagged end. */
function shaft({ flutes = 20, broken = false, taper = 0.14, rows = 10 } = {}) {
  const N = flutes ? flutes * 4 : 28, pos = [], idx = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2, v = j / rows, groove = flutes ? 0.075 * Math.abs(Math.sin((a * flutes) / 2)) - 0.075 : 0, r = (1 + groove) * (1 - taper * v ** 1.6);
    let y = v - 0.5; if (broken && j === rows) y -= 0.16 + 0.16 * noise3(Math.cos(a) * 1.7, Math.sin(a) * 1.7, 3, 11);
    pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const last = rows * (N + 1), mid = pos.length / 3; pos.push(0, broken ? 0.28 : 0.5, 0); const foot = mid + 1; pos.push(0, -0.5, 0);
  for (let i = 0; i < N; i++) idx.push(last + i, last + i + 1, mid, i + 1, i, foot);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const f = broken || !flutes ? g.toNonIndexed() : g; f.computeVertexNormals(); return smooth(f, broken || !flutes ? 0.75 : 0);
}
/** Rounds off the shading of a faceted shape where neighbouring faces nearly agree. */
function smooth(g, limit) {
  if (g.index) return g.toNonIndexed(); const p = g.attributes.position, n = g.attributes.normal, seen = new Map(), key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 5000)).join();
  for (let i = 0; i < p.count; i++) { const k = key(i); if (!seen.has(k)) seen.set(k, []); seen.get(k).push([n.getX(i), n.getY(i), n.getZ(i)]); }
  const out = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const a = [n.getX(i), n.getY(i), n.getZ(i)], s = [0, 0, 0]; for (const b of seen.get(key(i))) if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > limit) for (let d = 0; d < 3; d++) s[d] += b[d]; const l = Math.hypot(...s) || 1; out.set(s.map((v) => v / l), i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}
const plain = (g) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k); return o; };
const disc = (r0, r1, y0, y1) => { const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, 28); g.translate(0, (y0 + y1) / 2, 0); return plain(g); };
const slab = (w, y0, y1) => { const g = new THREE.BoxGeometry(w, y1 - y0, w); g.translate(0, (y0 + y1) / 2, 0); return plain(g); };

function shapes() {
  const gable = new THREE.BufferGeometry(), P = [[-1, -1, -1], [1, -1, -1], [0, 1, -1], [-1, -1, 1], [1, -1, 1], [0, 1, 1]], faces = [[0, 2, 1], [3, 4, 5], [0, 3, 5], [0, 5, 2], [1, 2, 5], [1, 5, 4], [0, 1, 4], [0, 4, 3]];
  gable.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((f) => f.flatMap((i) => P[i])), 3)); gable.computeVertexNormals();
  const lying = shaft({ broken: true, rows: 5 }); lying.rotateX(Math.PI / 2);
  const spire = new THREE.CylinderGeometry(0.72 * Math.SQRT2, Math.SQRT2, 1.8, 4, 6, false), tip = new THREE.ConeGeometry(0.72 * Math.SQRT2, 0.2, 4);
  spire.translate(0, -0.1, 0); tip.translate(0, 0.9, 0); const obelisk = mergeGeometries([plain(spire), plain(tip)]); obelisk.rotateY(Math.PI / 4); obelisk.computeVertexNormals();
  return {
    trident: tridentGeometry(), pedestal: pedestalGeometry(),
    column: shaft(), stump: shaft({ broken: true, taper: 0.05, rows: 6 }), log: lying, round: shaft({ flutes: 0, taper: 0, rows: 4 }), obelisk, gable,
    box: plain(new THREE.BoxGeometry(2, 2, 2, 7, 5, 7)), dome: plain(new THREE.SphereGeometry(1, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
    head: mergeGeometries([disc(0.87, 1.24, -1.15, -0.5), slab(2.7, -0.5, 0)]), foot: mergeGeometries([slab(2.7, 0, 0.36), disc(1.24, 1.05, 0.36, 0.8)]),
  };
}

const material = (tex, worn) => underwater(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), {
  uniforms: { rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b }, crustA: { value: tex.crust.a }, crustB: { value: tex.crust.b } },
  head: `uniform sampler2D rockA, rockB, crustA, crustB; vec3 mW; float mGrow;
    vec4 tri3(sampler2D t, vec3 p) { return texture2D(t, p.zy) * mW.x + texture2D(t, p.xz) * mW.y + texture2D(t, p.xy) * mW.z; }
    vec3 bump3(sampler2D t, vec3 p) { vec2 a = texture2D(t, p.zy).xy, b = texture2D(t, p.xz).xy, c = texture2D(t, p.xy).xy; return vec3(0., a.y, a.x) * mW.x + vec3(b.x, 0., b.y) * mW.y + vec3(c.x, c.y, 0.) * mW.z; }`,
  // Edges are worn: every corner wanders a little from where the mason left it.
  vertex: !worn ? '' : `{ vec3 q = (instanceMatrix * vec4(position, 1.)).xyz, k = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    transformed += .24 * vec3(sin(q.y * .9 + q.z * .7) + .6 * sin(q.z * 2.1), .7 * sin(q.x * .8 + q.z * 1.1), sin(q.y * 1.1 - q.x * .6) + .6 * sin(q.x * 1.9)) / max(k, vec3(1.)) * smoothstep(1.2, 3., min(k.x, k.z)); }`,
  albedo: `mW = pow(abs(wN0), vec3(4.)); mW /= mW.x + mW.y + mW.z;
    vec4 st = tri3(rockA, vWPos / 13.), big = tri3(rockA, vWPos / 47. + .4), cr = tri3(crustA, vWPos / 7.);
    vec3 stone = diffuseColor.rgb * (.55 + .6 * st.a + .45 * big.a);
    float course = abs(fract(vWPos.y / 3.1) - .5), side = 1. - smoothstep(.5, .8, abs(wN0.y)); stone *= 1. - .5 * side * smoothstep(.465, .495, course);      // the joints between courses
    stone *= 1. - .3 * side * smoothstep(.45, .75, texture2D(rockA, vec2((vWPos.x + vWPos.z) / 9., vWPos.y / 70.)).a);                                          // long dark streaks
    float up = smoothstep(.1, .9, wN0.y); mGrow = smoothstep(.42, .7, big.a * .55 + cr.a * .4 + up * .42 - .08) * smoothstep(-.6, .1, wN0.y);
    vec3 weed = mix(vec3(.05, .085, .035), vec3(.2, .17, .07), cr.a) + cr.rgb * vec3(.16, .13, .09);
    diffuseColor.rgb = mix(stone, weed, mGrow * .9); occlusion = clamp(.5 + .5 * st.a + .2 * wN0.y, .35, 1.); roughnessFactor = mix(.78, .97, mGrow);`,
  bump: 'wN = normalize(wN + mix(.75 * bump3(rockB, vWPos / 13.), 1.2 * bump3(crustB, vWPos / 7.), mGrow));',
  emit: 'totalEmissiveRadiance += pingGlow(vWPos);',
  sunAt: 'vWPos + wN0 * vec3(8.5, 0., 8.5)',      // the shade map is coarse, so look from clear of our own wall
});

export class Ruins {
  constructor(tex) { this.tex = tex; this.sets = []; }

  build(world) {
    this.clear(); if (!world.solids) return null;
    this.shapes ??= shapes(); this.worn ??= material(this.tex, true); this.smooth ??= material(this.tex, false); this.bronze ??= bronze(this.tex); this.group = new THREE.Group();
    const bins = new Map(), o = new THREE.Object3D(); o.rotation.order = 'YXZ';
    const put = (shape, s, y, sx, sy, sz) => { const key = shape + Math.floor(s.x / BLOCK) + ',' + Math.floor(s.z / BLOCK); if (!bins.has(key)) bins.set(key, { shape, items: [] }); o.position.set(s.x, y, s.z); o.rotation.y = s.yaw; o.scale.set(sx, sy, sz); o.updateMatrix(); bins.get(key).items.push([o.matrix.clone(), s.color]); };
    for (const s of world.solids) {
      if (s.look === 'hidden') continue;
      if (s.look === 'trident') put(s.look, s, s.y - s.hy, 1, 1, 1); else if (s.look === 'pedestal') put(s.look, s, s.y + s.hy, 1, 1, 1);
      else if (s.look === 'column' || s.look === 'stump') {
        put(s.look, s, s.y, s.r, s.hy * 2, s.r); put('foot', s, s.y - s.hy, s.r, s.r, s.r); if (s.look === 'column') put('head', s, s.y + s.hy, s.r, s.r, s.r);
      } else if (s.k === 'log') put('log', s, s.y, s.r, s.r, s.hz * 2);
      else if (s.k === 'cyl') put(s.look, s, s.y, s.r, s.hy * 2, s.r);
      else if (s.k === 'dome') put('dome', s, s.y, s.r, s.r, s.r);
      else put(s.look, s, s.y, s.hx, s.hy, s.hz);
    }
    const tint = new THREE.Color();
    for (const { shape, items } of bins.values()) {
      const mesh = new THREE.InstancedMesh(this.shapes[shape], shape === 'trident' ? this.bronze : shape === 'box' || shape === 'gable' ? this.worn : this.smooth, items.length);
      items.forEach(([m, c], i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, tint.set(c)); });
      mesh.computeBoundingSphere(); this.group.add(mesh); this.sets.push(mesh);
    }
    return this.group;
  }

  cull(cam) { for (const m of this.sets) m.visible = m.boundingSphere.center.distanceTo(cam) - m.boundingSphere.radius < FAR; }
  clear() { for (const m of this.sets) m.dispose(); this.group?.removeFromParent(); this.group = null; this.sets = []; }
}
