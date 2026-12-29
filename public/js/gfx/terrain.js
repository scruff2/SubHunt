// Turns the sampled distance field into a detailed sea-floor mesh (surface nets at 3 m).
import * as THREE from 'three';
import { HALF, NX, Y0 } from '../../shared/world.js';
import { noise3 } from '../../shared/noise.js';
import { underwater, U } from './water.js';

const CELL = 3, SPAN = 120, N = SPAN / CELL, W = N + 3, H = 104;   // nodes per chunk, with a one-cell border

/** Small-scale roughness on top of the collision surface: under a metre, so it never misleads. */
const rough = (x, y, z) => 0.85 * noise3(x / 7.3, y / 5.2, z / 7.3, 501) + 0.42 * noise3(x / 3.1, y / 2.6, z / 3.1, 502);

function buildChunk(world, x0, z0) {
  const field = new Float32Array(W * W * H), amp = new Float32Array(W * W);
  const at = (i, j, k) => (j * W + k) * W + i;
  let min = Infinity, max = -Infinity;
  for (let k = 0; k < W; k++) for (let i = 0; i < W; i++) {
    const x = x0 + (i - 1) * CELL, z = z0 + (k - 1) * CELL, t = world.topAt(x, z);
    const slope = Math.hypot(world.topAt(x + 4, z) - world.topAt(x - 4, z), world.topAt(x, z + 4) - world.topAt(x, z - 4)) / 8;
    amp[k * W + i] = (0.25 + 0.95 * Math.min(1, slope * 1.1)) * (1 - 0.9 * world.sandAt(x, z));
    for (let j = 0; j < H; j++) {
      const y = Y0 + j * CELL; let f = world.sample(x, y, z);
      if (Math.abs(f) < 5) f += rough(x, y, z) * (y < t - 7 ? 1.2 : amp[k * W + i]);
      field[at(i, j, k)] = f;
    }
  }
  const index = new Int32Array(W * W * H).fill(-1), pos = [], tri = [];
  const O = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const c = new Float32Array(8);
  for (let j = 0; j < H - 1; j++) for (let k = 0; k < W - 1; k++) for (let i = 0; i < W - 1; i++) {
    let neg = 0;
    for (let q = 0; q < 8; q++) { c[q] = field[at(i + O[q][0], j + O[q][1], k + O[q][2])]; if (c[q] < 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) {
      if ((c[a] < 0) === (c[b] < 0)) continue;
      const t = c[a] / (c[a] - c[b]);
      x += O[a][0] + (O[b][0] - O[a][0]) * t; y += O[a][1] + (O[b][1] - O[a][1]) * t; z += O[a][2] + (O[b][2] - O[a][2]) * t; n++;
    }
    index[at(i, j, k)] = pos.length / 3;
    const py = Y0 + (j + y / n) * CELL; if (py < min) min = py; if (py > max) max = py;
    pos.push(x0 + (i - 1 + x / n) * CELL, py, z0 + (k - 1 + z / n) * CELL);
  }
  const quad = (a, b, d, e, flip) => { if (a < 0 || b < 0 || d < 0 || e < 0) return; if (flip) tri.push(a, d, b, a, e, d); else tri.push(a, b, d, a, d, e); };
  for (let j = 1; j < H - 1; j++) for (let k = 1; k <= N; k++) for (let i = 1; i <= N; i++) {
    const s = field[at(i, j, k)] < 0;
    if (s !== field[at(i + 1, j, k)] < 0) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], !s);
    if (s !== field[at(i, j + 1, k)] < 0) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], !s);
    if (s !== field[at(i, j, k + 1)] < 0) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], !s);
  }
  const count = pos.length / 3, normal = new Float32Array(count * 3), mat = new Float32Array(count * 4), v = [0, 0, 0];
  for (let q = 0; q < count; q++) {
    const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2], top = world.topAt(x, z), sand = world.sandAt(x, z);
    const i = Math.min(W - 1, Math.max(0, Math.round((x - x0) / CELL) + 1)), k = Math.min(W - 1, Math.max(0, Math.round((z - z0) / CELL) + 1));
    const a = y < top - 7 ? 1.2 : amp[k * W + i], F = (px, py, pz) => world.sample(px, py, pz) + a * rough(px, py, pz), e = 1.9;
    v[0] = F(x + e, y, z) - F(x - e, y, z); v[1] = F(x, y + e, z) - F(x, y - e, z); v[2] = F(x, y, z + e) - F(x, y, z - e);
    const l = Math.hypot(...v) || 1; for (let d = 0; d < 3; d++) normal[q * 3 + d] = v[d] / l;
    const nx = v[0] / l, ny = v[1] / l, nz = v[2] / l;
    const open = 0.5 * Math.min(1, Math.max(0, F(x + nx * 4, y + ny * 4, z + nz * 4) / 4)) + 0.5 * Math.min(1, Math.max(0, world.sample(x + nx * 11, y + ny * 11, z + nz * 11) / 10));
    mat[q * 4] = y > top - 9 ? world.reefAt(x, z) : 0; mat[q * 4 + 1] = y > top - 6 ? sand : 0;
    mat[q * 4 + 2] = 0.28 + 0.72 * Math.min(1, open * 1.15); mat[q * 4 + 3] = y < top - 9 ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4));
  g.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(tri) : new Uint16Array(tri), 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(x0 - 3, min, z0 - 3), new THREE.Vector3(x0 + SPAN + 3, max, z0 + SPAN + 3));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  return g;
}

export function terrainMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  return underwater(m, {
    uniforms: { rockA: { value: tex.rock.a }, rockB: { value: tex.rock.b }, sandA: { value: tex.sand.a }, sandB: { value: tex.sand.b }, crustA: { value: tex.crust.a }, crustB: { value: tex.crust.b } },
    vHead: 'attribute vec4 aMat; varying vec4 vMat;', vertex: 'vMat = aMat;',
    head: /* glsl */`varying vec4 vMat; uniform sampler2D rockA, rockB, sandA, sandB, crustA, crustB;
      float gSand, gReef; vec3 gW; vec2 gSandUv;
      vec4 tri(sampler2D t, vec3 p) { return texture2D(t, p.zy) * gW.x + texture2D(t, p.xz) * gW.y + texture2D(t, p.xy) * gW.z; }
      vec3 triN(sampler2D t, vec3 p, vec3 n, float k, inout vec2 ra) {
        vec4 a = texture2D(t, p.zy), b = texture2D(t, p.xz), c = texture2D(t, p.xy);
        ra = a.zw * gW.x + b.zw * gW.y + c.zw * gW.z;
        return normalize(n + k * (vec3(0., a.y, a.x) * gW.x + vec3(b.x, 0., b.y) * gW.y + vec3(c.x, c.y, 0.) * gW.z));
      }`,
    albedo: /* glsl */`
      gW = pow(abs(wN0), vec3(5.)); gW /= gW.x + gW.y + gW.z;
      vec4 rk = tri(rockA, vWPos / 17.), rk2 = tri(rockA, vWPos / 61. + .31);
      float rh = rk.a * .65 + rk2.a * .35; vec3 rockC = rk.rgb * (.45 + 1.25 * rk2.a) + rk2.rgb * .18;
      float strata = .5 + .5 * sin(vWPos.y * .62 + rk2.a * 7.); rockC *= mix(1., .72 + .4 * strata, .55 * (1. - gW.y));
      rockC = mix(rockC, rockC * vec3(.62, .72, .85) + .012, smoothstep(-90., -210., vWPos.y));
      gSandUv = vWPos.xz / 15.; vec4 sd = texture2D(sandA, gSandUv); float sd2 = texture2D(sandA, vWPos.zx / 83.).a;
      vec3 sandC = sd.rgb * (.68 + .62 * sd2); sandC = mix(sandC, sandC * vec3(.5, .55, .56), smoothstep(-70., -170., vWPos.y));
      vec4 cr = tri(crustA, vWPos / 11.); vec4 cr2 = tri(crustA, vWPos / 37. + .17); vec3 crC = mix(cr.rgb, cr2.rgb, .35) * (.18 + 1.05 * cr2.a) * (.45 + .9 * cr.a);
      gReef = smoothstep(.35, .62, vMat.x + (cr.a - .45) * .7 - (rk2.a - .5) * .5) * smoothstep(-.35, .1, wN0.y);
      float flatness = wN0.y + (rk2.a - .5) * .34 - (rh - .45) * .42;
      gSand = max(smoothstep(.74, .85, flatness) * (1. - .75 * gReef), smoothstep(.25, .6, vMat.y));
      diffuseColor.rgb = mix(mix(rockC, crC, gReef), sandC, gSand);
      occlusion = vMat.z;
      roughnessFactor = .95;`,
    bump: /* glsl */`
      vec2 ra, rb; vec3 nR = triN(rockB, vWPos / 17., wN, 1.15, ra);
      if (gReef > .01) { vec3 nC = triN(crustB, vWPos / 11., wN, 1.25, rb); nR = normalize(mix(nR, nC, gReef)); ra = mix(ra, rb, gReef); }
      vec4 sb = texture2D(sandB, gSandUv), sf = texture2D(sandB, vWPos.xz / 4.3);
      vec3 nS = normalize(wN + vec3(sb.x + sf.x * .4, 0., sb.y + sf.y * .4) * .8);
      wN = normalize(mix(nR, nS, gSand)); occlusion *= mix(ra.y, sb.w, gSand);
      diffuseColor.rgb *= mix(mix(.55, 1., ra.y), 1., gSand); roughnessFactor = mix(ra.x, sb.z, gSand);`,
    emit: 'totalEmissiveRadiance += pingGlow(vWPos);',
  });
}

/** Height and blurred height of the sea floor, for shadows and cave darkness. */
export function topTexture(world) {
  const data = new Uint16Array(NX * NX * 2), half = THREE.DataUtils.toHalfFloat;
  const blur = new Float32Array(NX * NX), tmp = new Float32Array(NX * NX), R = 3;
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) { let s = 0; for (let d = -R; d <= R; d++) s += world.top[k * NX + Math.min(NX - 1, Math.max(0, i + d))]; tmp[k * NX + i] = s / (2 * R + 1); }
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) { let s = 0; for (let d = -R; d <= R; d++) s += tmp[Math.min(NX - 1, Math.max(0, k + d)) * NX + i]; blur[k * NX + i] = s / (2 * R + 1); }
  for (let c = 0; c < NX * NX; c++) { data[c * 2] = half(world.top[c]); data[c * 2 + 1] = half(blur[c]); }
  const t = new THREE.DataTexture(data, NX, NX, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export async function buildTerrain(world, material, progress) {
  const group = new THREE.Group(); let last = performance.now(), n = 0; const total = (HALF * 2 / SPAN) ** 2;
  U.uTopTex.value?.dispose(); U.uTopTex.value = topTexture(world);
  for (let z = -HALF; z < HALF; z += SPAN) for (let x = -HALF; x < HALF; x += SPAN) {
    const mesh = new THREE.Mesh(buildChunk(world, x, z), material); mesh.matrixAutoUpdate = false; group.add(mesh); n++;
    if (performance.now() - last > 40) { progress?.(n / total); await new Promise((r) => setTimeout(r)); last = performance.now(); }
  }
  return group;
}
