// Works out where a sound comes from by its bearing alone, as real crews do. One bearing gives no distance, but as we
// move, the bearings cross. The best steady course that fits them all is found by least squares, along with how far
// out it could be. A target that turns stops fitting, and the older bearings are then dropped.
const KEEP = 100, GAP = 0.6, wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const SPREAD = { whale: 2, freighter: 4, torpedo: 20 };      // likely speed of each kind of thing, in m/s

/** Solves A x = b and gives the inverse too, for a small symmetric A. */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i], ...b.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i]; for (let j = i; j < M[i].length; j++) M[i][j] /= d; for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i]; if (f) for (let j = i; j < M[i].length; j++) M[k][j] -= f * M[i][j]; } }
  return { x: M.map((r) => r[n]), inv: M.map((r) => r.slice(n + 1)) };
}

export class Plot {
  constructor() { this.clear(); }
  clear() { this.marks = []; this.sum = null; this.fix = null; }

  /** One bearing, taken at time `t` from where we were then. `err` is how far off it may be, in radians. */
  add(t, x, z, b, err) {
    const s = (this.sum ??= { t, n: 0, x, z, b, off: 0, err }); s.n++; s.off += wrap(b - s.b); s.x += (x - s.x) / s.n; s.z += (z - s.z) / s.n; s.err += (err - s.err) / s.n; if (t - s.t < GAP) return;
    this.marks.push({ t: (s.t + t) / 2, x: s.x, z: s.z, b: s.b + s.off / s.n, err: s.err / Math.sqrt(s.n) + 0.003 }); this.sum = null; while (this.marks[0].t < t - KEEP) this.marks.shift();
  }

  /** Where it is now: { x, z, vx, vz, err, range }, or null while the distance is still anyone's guess. */
  solve(now, kind) {
    const m = this.marks; this.fix = null; if (m.length < 8) return null; const v = SPREAD[kind] ?? 5, last = m[m.length - 1]; let best = null;
    for (const far of [90, 220, 450, 850]) {
      const p0 = [last.x + Math.sin(last.b) * 500, last.z + Math.cos(last.b) * 500, 0, 0]; let p = [last.x + Math.sin(last.b) * far, last.z + Math.cos(last.b) * far, 0, 0], inv = null, cost = 0;
      for (let n = 0; n < 12; n++) {
        const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), g = [0, 0, 0, 0]; cost = 0; [450, 450, v, v].forEach((s, i) => { const w = 1 / (s * s), r = p0[i] - p[i]; A[i][i] += w; g[i] += w * r; cost += w * r * r; });
        for (const q of m) {
          const T = q.t - now, dx = p[0] + p[2] * T - q.x, dz = p[1] + p[3] * T - q.z, d2 = Math.max(100, dx * dx + dz * dz), r = wrap(q.b - Math.atan2(dx, dz)), w = 1 / (q.err * q.err), J = [dz / d2, -dx / d2, (dz / d2) * T, (-dx / d2) * T]; cost += w * r * r;
          for (let i = 0; i < 4; i++) { g[i] += w * J[i] * r; for (let j = 0; j < 4; j++) A[i][j] += w * J[i] * J[j]; }
        }
        const s = solve(A, g); if (!s) break; inv = s.inv; const big = Math.hypot(s.x[0], s.x[1]), k = Math.min(1, 200 / (big || 1)); p = p.map((a, i) => a + s.x[i] * k); if (big < 0.5) break;
      }
      if (inv && (!best || cost < best.cost)) best = { p, inv, cost };
    }
    if (!best) return null;
    if (best.cost / m.length > 4 && m.length > 16) { m.splice(0, Math.floor(m.length / 2)); return null; }      // it has turned: start again from the newer half
    const [x, z, vx, vz] = best.p, err = Math.sqrt(best.inv[0][0] + best.inv[1][1]), range = Math.hypot(x - last.x, z - last.z); if (err > 220 || err > range * 0.4) return null;
    return (this.fix = { x, z, vx, vz, err, range });
  }
}
