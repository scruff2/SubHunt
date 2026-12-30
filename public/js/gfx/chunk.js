// Turns the sampled distance field into a detailed sea-floor mesh (surface nets at 3 m).
// No graphics library here, so that workers can run it.
import { HALF, NX, NY, Y0, FINE, CELL as STEP } from '../../shared/world.js';
import { noise3 } from '../../shared/noise.js';

const CELL = 3; export const SPAN = 120, N = SPAN / CELL, W = N + 3, H = 104;   // nodes per chunk, with a one-cell border

/** Small-scale roughness on top of the collision surface: under a metre, so it never misleads. */
const rough = (x, y, z) => 0.85 * noise3(x / 7.3, y / 5.2, z / 7.3, 501) + 0.42 * noise3(x / 3.1, y / 2.6, z / 3.1, 502);

/** Every value of one column of the field, at this mesh's finer spacing. Its points fall on the field's samples or halfway between. */
function column(world, x, z, out) {
  const at = (v) => Math.min(NX - 1, Math.max(0, v)), u = (x + HALF) / STEP, w = (z + HALF) / STEP, f = world.field, layer = NX * NX;
  const i0 = at(Math.floor(u)), i1 = at(Math.ceil(u)), k0 = at(Math.floor(w)) * NX, k1 = at(Math.ceil(w)) * NX;
  for (let j = 0, c = 0; j < NY; j++, c += layer) out[j * 2] = (f[c + k0 + i0] + f[c + k0 + i1] + f[c + k1 + i0] + f[c + k1 + i1]) / (4 * FINE);
  for (let j = 1; j < NY * 2 - 1; j += 2) out[j] = (out[j - 1] + out[j + 1]) / 2;
  out[NY * 2 - 1] = out[NY * 2 - 2] + CELL;      // above the surface
}

export function buildChunk(world, x0, z0) {
  const field = new Float32Array(W * W * H), amp = new Float32Array(W * W);
  const at = (i, j, k) => (j * W + k) * W + i;
  let min = Infinity, max = -Infinity, low = H, high = 0; const col = new Float32Array(H);
  for (let k = 0; k < W; k++) for (let i = 0; i < W; i++) {
    const x = x0 + (i - 1) * CELL, z = z0 + (k - 1) * CELL, t = world.topAt(x, z);
    const slope = Math.hypot(world.topAt(x + 4, z) - world.topAt(x - 4, z), world.topAt(x, z + 4) - world.topAt(x, z - 4)) / 8;
    amp[k * W + i] = (0.25 + 0.95 * Math.min(1, slope * 1.1)) * (1 - 0.9 * world.sandAt(x, z));
    column(world, x, z, col);
    for (let j = 0; j < H; j++) {
      const y = Y0 + j * CELL; let f = col[j];
      if (Math.abs(f) < 5) f += rough(x, y, z) * (y < t - 7 ? 1.2 : amp[k * W + i]);
      field[at(i, j, k)] = f; if (f >= 0) { if (j < low) low = j; } else if (j > high) high = j;
    }
  }
  low = Math.max(0, low - 1); high = Math.min(H - 2, high + 1);      // all the surface lies between these layers
  const index = new Int32Array(W * W * H).fill(-1), pos = [], tri = [];
  const O = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const c = new Float32Array(8);
  for (let j = low; j <= high; j++) for (let k = 0; k < W - 1; k++) for (let i = 0; i < W - 1; i++) {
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
  for (let j = Math.max(1, low); j <= high; j++) for (let k = 1; k <= N; k++) for (let i = 1; i <= N; i++) {
    const s = field[at(i, j, k)] < 0;
    if (s !== field[at(i + 1, j, k)] < 0) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], !s);
    if (s !== field[at(i, j + 1, k)] < 0) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], !s);
    if (s !== field[at(i, j, k + 1)] < 0) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], !s);
  }
  // Leaves out specks that the fine detail has cut off from the ground, which would hang in the water.
  const of = Int32Array.from({ length: pos.length / 3 }, (_, i) => i), root = (a) => { while (of[a] !== a) a = of[a] = of[of[a]]; return a; };
  for (let q = 0; q < tri.length; q += 3) { of[root(tri[q])] = root(tri[q + 1]); of[root(tri[q + 1])] = root(tri[q + 2]); }
  const size = new Int32Array(of.length); for (let q = 0; q < tri.length; q += 3) size[root(tri[q])]++;
  for (let q = 0; q < of.length; q++) { const x = pos[q * 3] - x0, z = pos[q * 3 + 2] - z0; if (x < CELL || z < CELL || x > SPAN - CELL || z > SPAN - CELL) size[root(q)] = 1e6; }      // these may go on next door
  if (size.some((n) => n > 0 && n < 300)) tri.splice(0, tri.length, ...tri.filter((_, q) => size[root(tri[q - (q % 3)])] >= 300));
  const count = pos.length / 3, normal = new Int16Array(count * 4), mat = new Uint8Array(count * 4), v = [0, 0, 0];
  for (let q = 0; q < count; q++) {
    const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2], top = world.topAt(x, z), sand = world.sandAt(x, z);
    const i = Math.min(W - 1, Math.max(0, Math.round((x - x0) / CELL) + 1)), k = Math.min(W - 1, Math.max(0, Math.round((z - z0) / CELL) + 1));
    const a = y < top - 7 ? 1.2 : amp[k * W + i], F = (px, py, pz) => world.ground(px, py, pz) + a * rough(px, py, pz), e = 1.9;
    v[0] = F(x + e, y, z) - F(x - e, y, z); v[1] = F(x, y + e, z) - F(x, y - e, z); v[2] = F(x, y, z + e) - F(x, y, z - e);
    const l = Math.hypot(...v) || 1; for (let d = 0; d < 3; d++) normal[q * 4 + d] = Math.round((v[d] / l) * 32767);
    const nx = v[0] / l, ny = v[1] / l, nz = v[2] / l;
    const open = 0.5 * Math.min(1, Math.max(0, F(x + nx * 4, y + ny * 4, z + nz * 4) / 4)) + 0.5 * Math.min(1, Math.max(0, world.ground(x + nx * 11, y + ny * 11, z + nz * 11) / 10));
    mat[q * 4] = 255 * (y > top - 9 ? world.reefAt(x, z) : 0) + 0.5; mat[q * 4 + 1] = 255 * (y > top - 6 ? sand : 0) + 0.5;
    mat[q * 4 + 2] = 255 * (0.28 + 0.72 * Math.min(1, open * 1.15)) + 0.5; mat[q * 4 + 3] = 255 * (y < top - 9 ? 1 : 0) + 0.5;
  }
  return { x0, z0, min, max, pos: new Float32Array(pos), normal, mat, tri: count > 65535 ? new Uint32Array(tri) : new Uint16Array(tri) };
}
