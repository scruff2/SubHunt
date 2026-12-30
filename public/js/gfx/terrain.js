// The sea floor as it is drawn: its material, its chunks (see chunk.js) and the height map used for shadows.
import * as THREE from 'three';
import { HALF, NX, Y0 } from '../../shared/world.js';
import { SPAN, buildChunk } from './chunk.js';
import { underwater, U } from './water.js';

/** Turns a chunk's numbers into something that can be drawn. */
function toGeometry({ x0, z0, pos, normal, mat, tri, min, max }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4, true));
  g.setIndex(new THREE.BufferAttribute(tri, 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(x0 - 3, min, z0 - 3), new THREE.Vector3(x0 + SPAN + 3, max, z0 + SPAN + 3));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  return g;
}

/** Builds the chunks on several processor cores at once; `done` gets each as it is ready. */
function inWorkers(world, jobs, done) {
  const { index, field, top, reef, sand } = world, count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), crew = [];
  return new Promise((ok, no) => {
    let left = jobs.length;
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./chunk-worker.js', import.meta.url), { type: 'module' }), next = () => { const job = jobs.pop(); if (job) w.postMessage({ job }); };
      crew.push(w); w.onerror = (e) => no(new Error(e.message || 'worker failed')); w.onmessageerror = () => no(new Error('worker failed'));
      w.onmessage = ({ data }) => { done(data); if (--left) next(); else ok(); };
      w.postMessage({ world: { index, field, top, reef, sand } }); next(); next();      // one in hand, so it never waits for us
    }
  }).finally(() => crew.forEach((w) => w.terminate()));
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
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) { let s = 0; for (let d = -R; d <= R; d++) s += world.roof[k * NX + Math.min(NX - 1, Math.max(0, i + d))]; tmp[k * NX + i] = s / (2 * R + 1); }
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) { let s = 0; for (let d = -R; d <= R; d++) s += tmp[Math.min(NX - 1, Math.max(0, k + d)) * NX + i]; blur[k * NX + i] = s / (2 * R + 1); }
  for (let c = 0; c < NX * NX; c++) { data[c * 2] = half(world.roof[c]); data[c * 2 + 1] = half(blur[c]); }
  const t = new THREE.DataTexture(data, NX, NX, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export async function buildTerrain(world, material, progress) {
  U.uTopTex.value?.dispose(); U.uTopTex.value = topTexture(world);
  const group = new THREE.Group(), ready = new Set(), all = [], key = ([x, z]) => x + ',' + z;
  for (let z = -HALF; z < HALF; z += SPAN) for (let x = -HALF; x < HALF; x += SPAN) all.push([x, z]);
  const add = (c) => { const mesh = new THREE.Mesh(toGeometry(c), material); mesh.matrixAutoUpdate = false; group.add(mesh); ready.add(key([c.x0, c.z0])); progress?.(ready.size / all.length); };
  try { await inWorkers(world, [...all], add); } catch (e) {      // this browser can't: do the rest here, more slowly
    console.warn('Building the sea floor without workers:', e.message); let last = performance.now();
    for (const job of all) if (!ready.has(key(job))) { add(buildChunk(world, ...job)); if (performance.now() - last > 40) { await new Promise((r) => setTimeout(r)); last = performance.now(); } }
  }
  return group;
}

/** Water hides everything beyond this many metres (under half a percent of the light gets through), so it needn't be drawn. */
const MURK = 560;
export function cullTerrain(group, cam) { for (const m of group.children) m.visible = m.geometry.boundingBox.distanceToPoint(cam) < MURK; }
