// Integer-hash value noise. Uses no trigonometry, so Node and every browser agree.
export function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** 2D value noise in [-1, 1]. */
export function noise2(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const u = fade(x - ix), w = fade(z - iz);
  const a = hash3(ix, 0, iz, s), b = hash3(ix + 1, 0, iz, s);
  const c = hash3(ix, 0, iz + 1, s), d = hash3(ix + 1, 0, iz + 1, s);
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * w) * 2 - 1;
}

/** 3D value noise in [-1, 1]. */
export function noise3(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
  const mix = (a, b, t) => a + (b - a) * t;
  const low = mix(
    mix(hash3(ix, iy, iz, s), hash3(ix + 1, iy, iz, s), u),
    mix(hash3(ix, iy + 1, iz, s), hash3(ix + 1, iy + 1, iz, s), u), v);
  const high = mix(
    mix(hash3(ix, iy, iz + 1, s), hash3(ix + 1, iy, iz + 1, s), u),
    mix(hash3(ix, iy + 1, iz + 1, s), hash3(ix + 1, iy + 1, iz + 1, s), u), v);
  return mix(low, high, w) * 2 - 1;
}

export function fbm2(x, z, s, octaves = 4) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, z, s + i * 17);
    x *= 2.03; z *= 2.03; amp *= 0.5;
  }
  return sum;
}

/** Small seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
