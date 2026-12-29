// The submarine, built from lofted sections after modern attack submarines: a full rounded bow, a
// long parallel midbody, a tapered stern with cruciform fins, and a low sail. It faces +Z and is
// about 30 m long and 4.1 m across. Rudder, planes, propeller and masts move.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { underwater } from './water.js';

export const TEAM = [[0.95, 0.52, 0.08], [0.1, 0.62, 0.72], [0.42, 0.7, 0.12], [0.8, 0.2, 0.55]].map((c) => new THREE.Color(...c));

const R = 2.05, NOSE = 15.2, BOW = 10.4, WAIST = -2.5, TAIL = -14.5, SAIL_TOP = 4.35, SAIL_Z = 4.4, HINGE = -12.1, MAST_TIP = 10.05, MAST_DOWN = SAIL_TOP - 0.15 - MAST_TIP;
const { smoothstep, clamp } = THREE.MathUtils;
const flat = (g) => { const out = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(out.attributes)) if (!['position', 'normal'].includes(k)) out.deleteAttribute(k); return out; };

/** Joins rings of points into a skin. Each section is an array of [x, y, z] of the same length. */
function loft(sections, capEnds = true) {
  const p = [], idx = [], n = sections[0].length;
  for (const s of sections) for (const v of s) p.push(...v);
  for (let a = 0; a < sections.length - 1; a++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, A = a * n + i, B = a * n + j, C = A + n, D = B + n; idx.push(A, B, D, A, D, C); }
  if (capEnds) for (const [a, flip] of [[0, true], [sections.length - 1, false]]) {
    const c = p.length / 3, s = sections[a]; p.push(...[0, 1, 2].map((d) => s.reduce((q, v) => q + v[d], 0) / n));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (flip) idx.push(c, a * n + j, a * n + i); else idx.push(c, a * n + i, a * n + j); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const wing = (t, thick) => 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
/** Wing-section outline between two chord fractions: chord along z (leading edge at +z), thickness along x, z = 0 at `pivot`. */
function foil(chord, thick, n = 28, from = 0, to = 1, pivot = 0.3) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, t = from + (to - from) * (1 - Math.cos(a)) / 2;
    return [(a < Math.PI ? 1 : -1) * wing(t, thick) * chord, -(t - pivot) * chord];
  });
}

/** A fin standing along +y, or part of one between chord fractions. `pivot` is the chord fraction that stays on a straight line. */
function fin({ root, tip, base = 0, span, thick, sweep = 0, from = 0, to = 1, pivot = 0.3, rot = 0, at = [0, 0, 0] }) {
  const secs = [0, 0.2, 0.4, 0.6, 0.8, 0.94, 0.985, 1].map((t) => {
    const c = root + (tip - root) * t, k = t === 1 ? 0.25 : t > 0.95 ? 0.75 : 1;
    return foil(c, thick * k, 28, from, to, pivot).map(([x, z]) => [x, base + t * (span - base), z - sweep * t]);
  });
  const g = loft(secs); g.rotateZ(rot); g.translate(...at); return flat(g);
}

function hullRadius(z) {
  if (z > BOW) return R * Math.max(0, 1 - ((z - BOW) / (NOSE - BOW)) ** 2.4) ** 0.48;
  if (z > WAIST) return R;
  const t = clamp((WAIST - z) / (WAIST - TAIL), 0, 1); return 0.3 + (R - 0.3) * (1 - t ** 1.95) ** 1.08;
}

function hull() {
  const secs = [], N = 120, zs = [];
  for (let i = 0; i <= 48; i++) zs.push(TAIL + (BOW - TAIL) * (i / 48));
  for (let i = 1; i <= 26; i++) zs.push(BOW + (NOSE - BOW) * Math.sin((i / 26) * Math.PI / 2));
  for (const z of zs) {
    const r = Math.max(0.015, hullRadius(z));
    // The casing: a flat walkway faired into the round pressure hull.
    const deck = smoothstep(z, -8.2, -4.5) * (1 - smoothstep(z, 9.6, 12.2));
    secs.push(Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r, w = 0.74, side = Math.abs(x);
      const top = r + 0.2 - 0.05 * Math.min(1, side / w) ** 2 - Math.max(0, side - w) * 1.9;
      return [x, y > 0 ? y + Math.max(0, top - y) * deck : y, z];
    }));
  }
  return flat(loft(secs));
}

function sail() {
  const base = 1.75, h = SAIL_TOP - base, secs = [];
  for (const t of [0, 0.05, 0.1, 0.16, 0.23, 0.32, 0.5, 0.7, 0.86, 0.92, 0.955, 0.98, 0.995, 1]) {
    const y = t * h, c = 6 - 0.55 * t, half = 0.56 - 0.07 * t;
    const flare = 0.42 * Math.max(0, 1 - (y - 0.3) / 0.62) ** 2.4;            // fillet where it meets the casing
    const over = Math.max(0, (t - 0.9) / 0.1), inset = 0.24 * (1 - Math.sqrt(Math.max(0, 1 - over * over)));   // rounded top edge
    const kx = 1 + (Math.min(0.17, flare) - inset) / half, kz = 1 + (Math.min(0.42, flare) * 1.5 - inset) / (c / 2);
    secs.push(foil(c, (half * 2) / c, 56, 0, 1, 0.45).map(([x, z]) => [x * kx, base + y, SAIL_Z + z * kz - 0.32 * t]));
  }
  return flat(loft(secs));
}

const rod = (r, h, x, y, z, r2 = r) => { const g = new THREE.CylinderGeometry(r2, r, h, 16); g.translate(x, y + h / 2, z); return flat(g); };

/** Seven broad, swept-back blades, as on a real quiet propeller. */
function propeller() {
  const profile = [[0.001, 0.62], [0.1, 0.6], [0.2, 0.5], [0.28, 0.28], [0.32, 0], [0.32, -0.3], [0.27, -0.62], [0.16, -0.92], [0.05, -1.06], [0.001, -1.08]];
  const hub = new THREE.LatheGeometry(profile.reverse().map(([r, z]) => new THREE.Vector2(r, z)), 24); hub.rotateX(Math.PI / 2);
  const blades = [flat(hub)];
  for (let b = 0; b < 7; b++) {
    const secs = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, r = 0.24 + 1.12 * t, chord = (0.4 + 0.42 * Math.sin(Math.PI * Math.min(1, t * 0.95) ** 1.1)) * Math.sqrt(Math.max(0.004, 1 - t ** 5)), lean = 0.95 * t ** 1.8, pitch = Math.atan(0.36 / r);
      secs.push(foil(chord, 0.11 - 0.06 * t, 18, 0, 1, 0.5).map(([x, c]) => {
        const along = c * Math.cos(pitch) + x * Math.sin(pitch), ax = c * Math.sin(pitch) - x * Math.cos(pitch), a = along / r - lean;
        return [Math.sin(a) * r, Math.cos(a) * r, ax - 0.28 * t * t];
      }));
    }
    const g = loft(secs); g.rotateZ((b / 7) * Math.PI * 2); blades.push(flat(g));
  }
  return mergeGeometries(blades);
}

let shared;
function parts() {
  if (shared) return shared;
  // Each tail fin is a fixed front part and a hinged flap behind it. Fins 1 and 3 are the horizontal ones.
  const TAILFIN = [0, 1, 2, 3].map((i) => ({ root: 3.1, tip: 1.6, base: 0, span: i === 0 ? 2.95 : i === 2 ? 2.55 : 3, thick: 0.11, pivot: 0.58, rot: (i * Math.PI) / 2 }));
  const flap = (i) => fin({ ...TAILFIN[i], base: 1.12, root: 2.54, from: 0.59, thick: 0.108 });
  const plate = (side) => { const g = fin({ root: 1.7, tip: 1.2, base: 0, span: 0.62, thick: 0.08, pivot: 0.5 }), d = g.clone(); d.rotateZ(Math.PI); const m = mergeGeometries([g, d]); m.translate(side * 3, 0, HINGE + 0.35); return m; };
  const wingPlane = (side) => fin({ root: 1.75, tip: 1.15, base: 0.2, span: 2.75, thick: 0.12, sweep: 0.22, pivot: 0.35, rot: (-side * Math.PI) / 2 });
  // A towed-sonar housing runs along one side of the casing.
  const tube = new THREE.CapsuleGeometry(0.15, 13.5, 6, 14); tube.rotateX(Math.PI / 2); tube.translate(1.22, 1.72, 0.2);
  const body = mergeGeometries([hull(), sail(), flat(tube), plate(1), plate(-1), ...TAILFIN.map((f) => fin({ ...f, to: 0.575, at: [0, 0, HINGE] }))]);
  const masts = mergeGeometries([
    rod(0.085, 5.45, 0, SAIL_TOP - 0.1, 4.9), rod(0.13, 0.36, 0, MAST_TIP - 0.36, 4.9), rod(0.15, 1.35, 0.03, SAIL_TOP - 0.1, 3.9), rod(0.18, 0.3, 0.03, SAIL_TOP + 1.2, 3.9, 0.12), rod(0.055, 5.75, -0.1, SAIL_TOP - 0.1, 3.2, 0.02),
  ]);
  return (shared = { body, masts, prop: propeller(), rudder: mergeGeometries([flap(0), flap(2)]), planes: mergeGeometries([flap(1), flap(3)]), sailPlanes: mergeGeometries([wingPlane(1), wingPlane(-1)]) });
}

function hullMaterial(tex, team, glow, fin = false) {
  return underwater(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1 }), {
    uniforms: { grimeA: { value: tex.rock.a }, crustA: { value: tex.crust.a }, uTeam: { value: TEAM[team] }, uHurt: glow.hurt, uFin: { value: fin ? 1 : 0 } },
    head: /* glsl */`uniform sampler2D grimeA, crustA; uniform vec3 uTeam; uniform float uHurt, uFin; varying vec3 vONorm;
      float seam, dent, domed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 4375.85); }
      float edge(float d, float w) { float a = fwidth(d) + 1e-4; return smoothstep(w + a, w, abs(d)) * clamp(w * 2.5 / a, 0., 1.); }
      float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }`,
    vHead: 'varying vec3 vONorm;', vertex: 'vONorm = normal;',
    albedo: /* glsl */`
      vec3 o = vOPos; float ring = atan(o.x, o.y), rad = length(o.xy), seen = 1. - smoothstep(60., 170., distance(vWPos, cameraPosition));
      bool sailPart = uFin < .5 && o.y > 2.32 && o.z > 0. && o.z < 8.5, finPart = uFin > .5 || (!sailPart && o.z < -9.2 && rad > .42 + (o.z + 14.5) * .33 + .12), hullPart = !sailPart && !finPart;
      float arc = ring * 2.05;
      vec2 tuv = sailPart ? vec2(o.z / .5, o.y / .42) : finPart ? vec2(o.z, max(abs(o.x), abs(o.y))) / .5 : vec2(o.z / .5, ring * 4.138 * (o.z < -8. ? .5 : 1.));
      tuv.x += .5 * mod(floor(tuv.y), 2.);
      // The bow dome is one smooth moulding; everything behind it is covered in rubber tiles.
      float dome = hullPart ? smoothstep(12.35, 12.37, o.z) : 0.; domed = dome;
      vec2 cell = floor(tuv), f = abs(fract(tuv) - .5), fw = fwidth(tuv); float lw = .012;
      float tiles = max(smoothstep(.5 - lw - fw.x, .5 - lw * .4, f.x) * clamp(lw * 3. / max(fw.x, 1e-4), 0., 1.), smoothstep(.5 - lw - fw.y, .5 - lw * .4, f.y) * clamp(lw * 3. / max(fw.y, 1e-4), 0., 1.)) * (1. - dome);
      seam = tiles * .42; dent = 0.;
      vec4 gr = texture2D(grimeA, vec2(o.z / 8., ring * .4 + o.y * .06)), gr2 = texture2D(grimeA, vec2(o.z / 2.1, ring * 1.2 + o.y * .22));
      vec3 black = vec3(.043, .047, .051) * mix(.84 + .32 * hash(cell), 1.05, dome) + vec3(.016) * gr.a;
      vec3 red = vec3(.15, .032, .025) * (.6 + .7 * gr.a);
      float lower = hullPart ? smoothstep(-.78, -.82, o.y + (gr2.a - .5) * .04) : 0.;
      vec3 paint = mix(black, red, lower * (1. - dome * .0));
      float worn = smoothstep(.56, .78, gr2.a * .6 + gr.a * .5 + .1 * lower) * (1. - .7 * dome);
      paint = mix(paint, vec3(.125, .122, .115), worn * .28);
      paint = mix(paint, vec3(.085, .074, .062), step(.988, hash(cell + 7.)) * .75 * (1. - dome));
      if (hullPart) {
        float side = abs(arc), top = step(.0, o.y);
        seam = max(seam, edge(o.z - 12.36, .012));
        // Torpedo-tube shutters, two a side, one above the other.
        float d = min(box(vec2(o.z - 13.05, abs(ring) * 1.75 - 2.15), vec2(.46, .19), .16), box(vec2(o.z - 13.05, abs(ring) * 1.75 - 2.85), vec2(.46, .19), .16));
        seam = max(seam, edge(d, .016)); paint *= 1. - .12 * step(d, 0.);
        // Long sonar panels along the flanks, slightly proud of the hull.
        float panel = box(vec2(o.z - 1.4, side - 3.35), vec2(7.2, .3), .1); seam = max(seam * smoothstep(-.02, .03, panel), edge(panel, .02));
        float inside = smoothstep(.01, -.03, panel); dent -= inside * .02; paint = mix(paint, vec3(.036, .039, .043), inside * .8); seam = max(seam, inside * edge(fract((o.z - 1.4) / 1.8) - .5, .006) * .7);
        // Free-flood slots under the edge of the casing, and hatches along the walkway.
        if (o.y > 1.55 && o.z > -4.4 && o.z < 9.7) { float slot = box(vec2((fract(o.z / .46) - .5) * .46, abs(o.x) - .9), vec2(.15, .017), .015); float in2 = smoothstep(.012, -.012, slot); paint = mix(paint, vec3(.004), in2); }
        if (o.y > 1.9 && abs(o.x) < .75) {
          for (int i = 0; i < 3; i++) { float zc = i == 0 ? -.9 : i == 1 ? -3.6 : 9.1, q = length(vec2(o.x, o.z - zc)); seam = max(seam, edge(q - .27, .016)); paint = mix(paint, vec3(.42), edge(q - .36, .014) * step(.3, fract(atan(o.x, o.z - zc) * 2.5465)) * .55 * (1. - worn * .7)); }
          seam = max(seam, edge(abs(o.x) - .5, .008) * .6);
        }
        // Intake gratings low on the after hull.
        float grate = box(vec2(o.z + 5.2, side - 4.75), vec2(.55, .2), .05); paint = mix(paint, vec3(.006), step(grate, 0.) * step(.45, fract(o.z / .11)) * seen); seam = max(seam, edge(grate, .014));
      }
      if (sailPart) {
        float band = step(3.93, o.y) * step(o.y, 4.03); paint = mix(paint, uTeam * .6 * (.6 + .6 * gr.a), band * (1. - worn * .7));
        float door = box(vec2(o.z - 2.7, o.y - 2.95), vec2(.24, .42), .1); seam = max(seam, edge(door, .012));
        if (o.y > 4.2) { float pit = box(vec2(o.x, o.z - 6.1), vec2(.2, .34), .12); paint = mix(paint, vec3(.004), smoothstep(.01, -.01, pit)); for (int i = 0; i < 3; i++) { float zc = i == 0 ? 4.9 : i == 1 ? 3.9 : 3.2; seam = max(seam, edge(length(vec2(o.x, o.z - zc)) - .2, .014)); } }
      }
      float streak = smoothstep(.45, .8, texture2D(grimeA, vec2(o.z / 1.6, .13 + o.y * .03)).a) * smoothstep(1.9, .3, abs(o.y)) * float(hullPart);
      paint = mix(paint, vec3(.12, .105, .075), streak * .24 * (1. - lower * .5));
      float slime = smoothstep(.55, .8, texture2D(crustA, vec2(o.z / 6., ring * .5)).a + .2 * smoothstep(.4, -2., o.y) - .1); paint = mix(paint, vec3(.07, .082, .04), slime * .32);
      float burn = uHurt * smoothstep(.75 - uHurt * .4, .95, texture2D(grimeA, vec2(o.z / 9., ring * .4 + .4)).a + .15); paint = mix(paint, vec3(.012), burn);
      diffuseColor.rgb = paint * (1. - .55 * seam);
      roughnessFactor = clamp(mix(.5, .34, dome) + .26 * gr2.a + .15 * lower + .2 * streak + .25 * seam, .3, 1.);`,
    bump: /* glsl */`
      vec3 gx = dFdx(vWPos), gy = dFdy(vWPos); float hgt = -seam * .012 - dent + texture2D(grimeA, vec2(vOPos.z / 2.1, atan(vOPos.x, vOPos.y) * 1.2 + vOPos.y * .22)).a * .009 * (1. - domed);
      vec3 r1 = cross(gy, wN), r2 = cross(wN, gx); float det = dot(gx, r1);
      wN = normalize(abs(det) * wN - sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2));`,
    emit: 'totalEmissiveRadiance += pingGlow(vWPos) * .35;',
  });
}

const ease = (v, target, dt, rate) => v + (target - v) * Math.min(1, dt * rate);

export class SubModel {
  constructor(tex, team) {
    const p = parts();
    this.group = new THREE.Group(); this.group.rotation.order = 'YXZ';
    this.hurt = { value: 0 }; this.lift = MAST_DOWN; this.rd = 0; this.pl = 0;
    const skin = hullMaterial(tex, team, { hurt: this.hurt }), finSkin = hullMaterial(tex, team, { hurt: this.hurt }, true);
    const steel = underwater(new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.45, metalness: 0.6 }));
    const bronze = underwater(new THREE.MeshStandardMaterial({ color: 0x65492b, roughness: 0.45, metalness: 0.65 }), {
      uniforms: { grimeA: { value: tex.rock.a } }, head: 'uniform sampler2D grimeA;',
      albedo: 'float gg = texture2D(grimeA, vOPos.xy * .3 + vOPos.z * .1).a; diffuseColor.rgb *= .4 + .85 * gg; roughnessFactor = .28 + .5 * gg;' });
    this.materials = [skin, finSkin, steel, bronze];
    const add = (g, m, x = 0, y = 0, z = 0) => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); this.group.add(mesh); return mesh; };
    add(p.body, skin); this.masts = add(p.masts, steel); this.prop = add(p.prop, bronze, 0, 0, TAIL - 0.45);
    this.rudder = add(p.rudder, finSkin, 0, 0, HINGE); this.planes = add(p.planes, finSkin, 0, 0, HINGE); this.sailPlanes = add(p.sailPlanes, finSkin, 0, 3.3, 5.1);
    this.lamps = [0.62, -0.62].map((x) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe9f4ff).multiplyScalar(14) })); m.position.set(x, -1.2, 14.05); this.group.add(m); return m; });
  }
  place(s, dt) {
    this.group.position.set(s.x, s.y, s.z); this.group.rotation.set(-s.pitch, s.yaw, -(s.yr ?? 0) * 0.5);
    this.prop.rotation.z += dt * ((s.speed ?? 0) * 0.8 + 0.25);
    this.rd = ease(this.rd, s.rd ?? 0, dt, 8); this.pl = ease(this.pl, s.pl ?? 0, dt, 8);
    this.rudder.rotation.y = this.rd * 0.5; this.planes.rotation.x = this.pl * 0.4; this.sailPlanes.rotation.x = -this.pl * 0.35;
    // The masts stay housed in the sail until raised, then go just high enough to clear the surface.
    this.lift = ease(this.lift, s.mast ? clamp(1.3 - s.y - MAST_TIP, MAST_DOWN, 0) : MAST_DOWN, dt, 1.8); this.masts.position.y = this.lift; this.masts.visible = this.lift > MAST_DOWN + 0.05;
  }
}
