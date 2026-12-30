// Poseidon's trident: a cast bronze, modelled in metres from the top of its pedestal, and the moulded marble it stands on.
// Everything is a smooth closed skin; `relief` marks what is raised (1, rubbed bright) and what is hollow (0, green).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRIDENT } from '../../shared/ruins.js';
import { underwater } from './water.js';

const clamp = (v) => Math.min(1, Math.max(0, v)), ease = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
/** Reads a smooth curve through [position, value] pairs that never swings past them. */
function line(keys) {
  const slope = keys.slice(1).map((k, i) => (k[1] - keys[i][1]) / (k[0] - keys[i][0])), lean = keys.map((_, i) => { const a = slope[i - 1] ?? slope[i], b = slope[i] ?? slope[i - 1]; return a * b > 0 ? (2 * a * b) / (a + b) : 0; });
  return (v) => { let i = 0; while (i < keys.length - 2 && v > keys[i + 1][0]) i++; const [a, b] = [keys[i], keys[i + 1]], h = b[0] - a[0], t = clamp((v - a[0]) / h), u = 1 - t; return a[1] * (1 + 2 * t) * u * u + b[1] * t * t * (3 - 2 * t) + h * t * u * (lean[i] * u - lean[i + 1] * t); };
}

/** A closed skin of `rows` rings with `n` points each; at(v, a) gives [x, y, z, relief]. */
function skin(rows, n, at) {
  const pos = [], rel = [], idx = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) { const [x, y, z, r = 0.6] = at(j / rows, (i / n) * Math.PI * 2); pos.push(x, y, z); rel.push(r); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n), c = a + n, d = b + n; idx.push(a, b, c, c, b, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('relief', new THREE.Float32BufferAttribute(rel, 1)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** A bar bent along points in the x-y plane, `r(v)` thick, pressed flat by `flat` from front to back. */
function bent(points, r, { rows = 48, n = 20, flat = 1, relief = () => 0.6 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  return skin(rows, n, (v, a) => { const p = curve.getPoint(v), t = curve.getTangent(v), k = r(v, a); return [p.x - t.y * Math.cos(a) * k, p.y + t.x * Math.cos(a) * k, -Math.sin(a) * k * flat, relief(v, a)]; });
}
/** A turned shape from a list of [radius, height]. */
function turned(profile, n = 72, mould = () => 0) {
  const c = new THREE.CatmullRomCurve3(profile.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
  return skin(profile.length * 6, n, (v, a) => { const p = c.getPoint(v), m = mould(p.y, a), r = Math.max(0, p.x + m); return [Math.sin(a) * r, p.y, Math.cos(a) * r, 0.55 + m * 4]; });
}
const ring = (y, r, thick) => { const g = skin(40, 14, (v, a) => [Math.sin(v * 6.2832) * (r + Math.cos(a) * thick), y - Math.sin(a) * thick, Math.cos(v * 6.2832) * (r + Math.cos(a) * thick), 0.75 + 0.25 * Math.cos(a)]); return g; };
const mirrored = (make) => [1, -1].map((s) => { const g = make(); if (s > 0) return g; g.scale(-1, 1, 1); const i = g.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; g.computeVertexNormals(); return g; });
/** A long blade: a narrow leaf with a midrib and a fine edge, drawn out to a point. */
function blade(x, y, tall) {
  const wide = line([[0, 0.7], [0.05, 0.72], [0.26, 1.55], [0.55, 1.05], [1, 0]]), deep = line([[0, 0.7], [0.14, 0.56], [0.55, 0.36], [1, 0]]);
  const leaf = skin(72, 48, (v, a) => { const c = Math.cos(a), s = Math.sin(a), sharp = 1 + 1.1 * ease((v - 0.03) / 0.18); return [x + wide(v) * c, y + v * tall, -deep(v) * Math.sign(s) * Math.abs(s) ** sharp, 0.45 + 0.4 * Math.max(Math.abs(c) ** 10, Math.abs(s) ** 12)]; });
  const collar = ring(0, 0.72, 0.2); collar.translate(x, y, 0); return [leaf, collar];
}

export function tridentGeometry() {
  const width = line([[0, 2.2], [0.5, 2.1], [2.2, 1.45], [12, 1.4], [21, 1.15], [24, 1.3], [27.5, 0.98], [37.6, 0.7]]);      // a plain round shaft that thins as it rises
  const shaft = skin(120, 48, (v, a) => { const y = v * 37.6, r = width(y); return [Math.sin(a) * r, y, Math.cos(a) * r, 0.5]; });
  const arms = mirrored(() => bent(TRIDENT.arm, line([[0, 1.2], [0.25, 1], [1, 0.68]]), { rows: 96, n: 36, relief: () => 0.5 })), [ex, ey] = TRIDENT.arm.at(-1);
  return mergeGeometries([shaft, ring(20.6, width(20.6), 0.24), ...arms, ...blade(0, 37.4, 10), ...blade(ex, ey, 8), ...blade(-ex, ey, 8)]);
}

/** Two broad steps and a plain drum with a single moulding at its foot and its rim. */
export function pedestalGeometry() {
  const steps = turned([[0, -17.2], [15, -17.2], [15.2, -17], [15.2, -7.5], [15.2, -6.5], [14.9, -6.2], [12.6, -6.15], [12.3, -6], [12.3, -5.3], [12, -5], [9, -5], [0, -5]], 96);
  const drum = turned([[0, -6], [7.4, -6], [7.5, -5.8], [7.5, -4.6], [7.2, -4.3], [6.5, -4.1], [6.3, -3.7], [6.3, -1.6], [6.5, -1.3], [7.1, -1.1], [7.2, -0.9], [7.2, -0.2], [7, 0], [4, 0], [0, 0]], 96);
  const all = mergeGeometries([steps, drum]); all.deleteAttribute('relief'); return all;
}

export const bronze = (tex) => underwater(new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), {
  uniforms: { rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b }, crustA: { value: tex.crust.a } }, vHead: 'attribute float relief; varying float vRelief;', vertex: 'vRelief = relief;',
  head: `uniform sampler2D rockA, rockB, crustA; varying float vRelief; vec3 mW; float mGreen;
    vec4 tri3(sampler2D t, vec3 p) { return texture2D(t, p.zy) * mW.x + texture2D(t, p.xz) * mW.y + texture2D(t, p.xy) * mW.z; }`,
  albedo: `mW = pow(abs(wN0), vec3(3.)); mW /= mW.x + mW.y + mW.z;
    float blot = tri3(rockA, vWPos / 11.).a, fine = tri3(crustA, vWPos / 3.1).a, run = texture2D(rockA, vec2((vWPos.x + vWPos.z) / 5., vWPos.y / 60.)).a;
    mGreen = smoothstep(.3, .75, .25 + blot * .5 + fine * .25 + run * .3 - vRelief * .55 + .12 * wN0.y);      // green gathers in the hollows, raised edges are rubbed bright
    vec3 metal = mix(vec3(.3, .2, .1), vec3(.78, .6, .3), smoothstep(.55, 1., vRelief)), patina = mix(vec3(.1, .27, .22), vec3(.36, .66, .54), fine * .6 + blot * .5);
    diffuseColor.rgb = mix(metal, patina, mGreen) * (.55 + .6 * smoothstep(0., .7, vRelief)); occlusion = .5 + .5 * smoothstep(0., .6, vRelief); roughnessFactor = mix(.34, .85, mGreen);`,
  bump: 'vec2 b1 = texture2D(rockB, vWPos.zy / 5.).xy, b2 = texture2D(rockB, vWPos.xy / 5.).xy; wN = normalize(wN + .16 * mGreen * (vec3(0., b1.y, b1.x) * mW.x + vec3(b2.x, b2.y, 0.) * mW.z));',
  emit: 'totalEmissiveRadiance += pingGlow(vWPos);',
});
