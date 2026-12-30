// The view through the periscope: sky, waves, ships, raised masts and blowing whales.
import * as THREE from 'three';
import { MAST_LOOK, SKY } from './sky.js';
import { ShipModel } from './vessels.js';

const SWELL = /* glsl */`
uniform float uTime, uRough;
/* Height of the sea in the first component, slope in the others. Each wave runs its own way, long ones first. */
vec3 swell(vec2 p, float far) {
  vec3 o = vec3(0.); float a = .34, f = .052; vec2 d = vec2(.86, .51);
  for (int i = 0; i < 13; i++) { float k = float(i), s = sqrt(9.8 * f), ph = dot(p, d) * f + uTime * s + k * 2.3, amp = a * exp(-f * f * far * far * .00006) * (k < 5. ? uRough : mix(1., uRough, .5)); float sn = sin(ph), up = exp(sn - 1.);
    o.x += amp * (up * 2. - 1.); o.yz += d * f * amp * 2. * up * cos(ph); d = mat2(.31, .95, -.95, .31) * d; d = normalize(d + vec2(.45, .2)); f *= 1.48; a *= .66; }
  return o;
}`;

const MOST = 2800, WIND = [2.4, 1.2], DECK = { destroyer: 3, freighter: 4.6 };
const some = (n) => Math.floor(n + Math.random()), rnd = (a, b) => a + Math.random() * (b - a), hot = new THREE.Vector3();

export class Above {
  constructor(tex) {
    this.tex = tex; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 6000); this.models = new Map(); this.marks = []; this.time = 0;
    this.u = { uTime: { value: 0 }, uRough: { value: 1 }, uBlaze: { value: 1 }, uFire: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uEye: { value: new THREE.Vector3() }, ...MAST_LOOK };
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.air = new THREE.HemisphereLight(0xffffff, 0x223038, 1); this.scene.add(this.sun, this.air); this.scene.fog = new THREE.FogExp2(0xffffff, 0.0004);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 32), new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }', fragmentShader: `precision highp float; varying vec3 vD; ${SKY} void main() { gl_FragColor = vec4(sky(normalize(vD), 1.), 1.); }` })); dome.frustumCulled = false; dome.renderOrder = -1;
    // Rings that widen with distance put the detail where it can be seen.
    const R = 230, A = 260, P = [], I = []; for (let r = 0; r <= R; r++) { const d = 0.4 + 4600 * (Math.exp(6.6 * r / R) - 1) / (Math.exp(6.6) - 1); for (let a = 0; a < A; a++) { const t = a / A * Math.PI * 2; P.push(Math.sin(t) * d, 0, Math.cos(t) * d); } }
    for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const p = r * A + a, q = r * A + (a + 1) % A; I.push(p, p + A, q, q, p + A, q + A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.sea = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.DoubleSide,
      vertexShader: `${SWELL} uniform vec3 uEye; varying vec3 vP; void main() { vec3 p = position + vec3(uEye.x, 0., uEye.z); float far = length(position.xz); p.y = swell(p.xz, far).x * smoothstep(3200., 1500., far); vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `precision highp float; ${SWELL} ${SKY} uniform vec3 uEye; uniform vec4 uFire[3]; varying vec3 vP;
        void main() { vec3 v = vP - uEye; float d = length(v); v /= d; vec3 s = swell(vP.xz, d); float rip = exp(-d * .012);
          vec2 q = vP.xz; vec2 fine = vec2(noise(q * 2.1 + uTime * vec2(.9, .5)) - noise(q * 2.1 + vec2(.35, 0.) + uTime * vec2(.9, .5)), noise(q * 2.1 + uTime * vec2(.9, .5)) - noise(q * 2.1 + vec2(0., .35) + uTime * vec2(.9, .5))) * rip * (.35 + .3 * uRough);
          vec3 n = normalize(vec3(-s.y - fine.x, 1., -s.z - fine.y)); if (dot(n, -v) < .02) n = normalize(n - v * (.02 - dot(n, -v)));
          // Far off, each point stands for many facets, so the slope that shows is the average one and the glitter spreads.
          float fres = .02 + .98 * pow(1. - max(dot(n, -v), 0.), 5.); fres *= mix(1., .62, smoothstep(40., 900., d)); vec3 r = reflect(v, n); r.y = abs(r.y) + .015; r = normalize(r);
          vec3 body = uDeep * (1. + 1.1 * smoothstep(-.1, 1., s.x) + .5 * max(0., dot(n, uSunTo))), c = mix(body, sky(r, 0.), clamp(fres, 0., 1.));
          float tight = mix(420., 45., smoothstep(10., 700., d)); c += uSunCol * pow(max(dot(r, uSunTo), 0.), tight) * tight * .0085 * uGlint;
          float crest = smoothstep(mix(1.25, .62, clamp(uRough - 1., 0., 1.)), 1.9, s.x + 2.2 * length(s.yz)), lace = noise(q * 1.3 + uTime * .3) * .6 + noise(q * 4.7 - uTime * .4) * .4; c = mix(c, uFoam, clamp(crest * smoothstep(.32, .75, lace), 0., 1.) * (.45 + .5 * clamp(uRough - 1., 0., 1.)));
          for (int i = 0; i < 3; i++) if (uFire[i].w > 0.) { vec3 L = uFire[i].xyz - vP; float l = length(L); L /= l; vec2 way = uFire[i].xz - uEye.xz, to = normalize(vP.xz - uEye.xz); float far = length(way), off = (to.x * way.y - to.y * way.x) / far + n.x * .16; /* the glitter runs in a path towards the eye, narrower the lower the eye */ c += vec3(1., .36, .07) * uFire[i].w * (pow(max(dot(r, L), 0.), 26.) * exp(-off * off / pow(.05 + 1.6 * uEye.y / far, 2.)) * 1.5 / (1. + l * .02) + .5 * max(dot(n, L), 0.) / (1. + l * l * .006)); }
          c = mix(c, haze(v), 1. - exp(-pow(d * uFog, 1.6))); gl_FragColor = vec4(c, 1.); }` }));
    this.sea.frustumCulled = false; this.scene.add(dome, this.sea);
    // Spray, smoke, flames and flying scraps: soft round puffs that always face us. Kinds: 0 spray, 1 funnel smoke, 2 fire, 3 smoke of a burning ship, 4 scraps.
    this.puff = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute float aSize, aFade, aKind, aAge, aSeed; varying float vF, vK, vA, vS; uniform float uPx; void main() { vF = aFade; vK = aKind; vA = aAge; vS = aSeed; vec4 mv = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uPx / -mv.z, 1., 420.); }',
      fragmentShader: `precision highp float; ${SKY} uniform float uBlaze; varying float vF, vK, vA, vS;
        void main() { vec2 q = gl_PointCoord * 2. - 1.; float l = length(q); if (l > 1.) discard; if (vK > 3.5) { if (l > .7) discard; gl_FragColor = vec4(uHorizon * .05, 1.) * vF; return; }
          float n = noise(q * 2.4 + vS * 40.) * .6 + noise(q * 6. + vS * 90.) * .4, r = l + (n - .5) * .9; if (r > 1.) discard; float a = vF * (1. - smoothstep(.55, 1., l)) * smoothstep(1., .1, r); vec3 c;
          if (vK < .5) { c = uFoam * (.75 + .4 * n); a *= 1.1; } else if (vK < 1.5) { c = uHorizon * (.16 + .22 * n); a *= .5; }
          else if (vK < 2.5) { float heat = clamp(1.15 - vA * 1.1 - l * .55 + (n - .5) * 1.1, 0., 1.); c = mix(vec3(.5, .045, .006), mix(vec3(2.4, .62, .07), vec3(4.6, 2.5, .8), smoothstep(.55, 1., heat)), smoothstep(.05, .6, heat)) * uBlaze; gl_FragColor = vec4(c * a, a * .5); return; }
          else { c = uHorizon * (.035 + .1 * n) + uSunCol * .02 * n + vec3(1.3, .34, .05) * uBlaze * .5 * smoothstep(.13, 0., vA) * n; a *= .95; }
          a = clamp(a, 0., 1.); gl_FragColor = vec4(c * a, a); }` });
    const pg = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['aSize', 1], ['aFade', 1], ['aKind', 1], ['aAge', 1], ['aSeed', 1]]) { const a = new THREE.BufferAttribute(new Float32Array(MOST * n), n); a.setUsage(THREE.DynamicDrawUsage); pg.setAttribute(k, a); } this.points = new THREE.Points(pg, this.puff); this.points.frustumCulled = false; this.scene.add(this.points); this.spray = [];
    // Firelight on the ship and the sea, and the flash of an explosion.
    this.fires = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff7a2a, 0, 0, 2); this.scene.add(l); return l; }); this.flash = 0;
    this.u.uPx = { value: 800 }; this.poles = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5, 12), new THREE.MeshStandardMaterial({ color: 0x30363a, roughness: 0.6 })), top = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.6), m.material); top.position.y = 2.6; m.add(top); m.visible = false; this.scene.add(m); return m; });
  }

  /** Height of the waves here and now, matching the shader. */
  height(x, z) { let o = 0, a = 0.34, f = 0.052, dx = 0.86, dz = 0.51; const t = this.u.uTime.value, R = this.u.uRough.value; for (let i = 0; i < 13; i++) { o += a * (i < 5 ? R : 1 + (R - 1) * 0.5) * (Math.exp(Math.sin((x * dx + z * dz) * f + t * Math.sqrt(9.8 * f) + i * 2.3) - 1) * 2 - 1); const nx = 0.31 * dx - 0.95 * dz + 0.45, nz = 0.95 * dx + 0.31 * dz + 0.2, l = Math.hypot(nx, nz); dx = nx / l; dz = nz / l; f *= 1.48; a *= 0.66; } return o; }

  puffs(x, y, z, n, { size = 1.2, spread = 1, up = 1, life = 1.6, dx = 0, dz = 0, smoke = 0 } = {}) { for (let i = 0; i < n; i++) this.add({ x: x + (Math.random() - 0.5) * spread, y, z: z + (Math.random() - 0.5) * spread, vx: dx + (Math.random() - 0.5) * spread * 0.5, vy: up * (0.5 + Math.random()), vz: dz + (Math.random() - 0.5) * spread * 0.5, kind: smoke, grow: smoke ? 1.5 : 0.5, size: size * (0.5 + Math.random()), life: life * (0.6 + Math.random() * 0.8) }); }
  add(p) { if (this.spray.length < MOST) this.spray.push({ age: 0, a: 0.7, seed: Math.random(), drag: 0, ...p }); }

  /** Water thrown up by a charge or a torpedo going off below. */
  column(x, z, k) {
    for (let i = some(130 * k); i > 0; i--) { const v = Math.random(), a = rnd(0, 6.28), w = (1 - v) * 4.5 * Math.random(); this.add({ kind: 0, x: x + Math.cos(a) * 3 * k * Math.random(), y: rnd(-1, 1), z: z + Math.sin(a) * 3 * k * Math.random(), vx: Math.cos(a) * w, vy: (7 + 20 * v) * Math.sqrt(k), vz: Math.sin(a) * w, g: 9.5, size: rnd(1.6, 4) * k, grow: 1.5, life: rnd(2.2, 4.6), a: 0.75 }); }
    for (let i = some(50 * k); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(5, 11) * Math.sqrt(k); this.add({ kind: 0, x: x + Math.cos(a) * 3, y: 0.4, z: z + Math.sin(a) * 3, vx: Math.cos(a) * v, vy: rnd(1, 5), vz: Math.sin(a) * v, g: 6, drag: 0.9, size: rnd(1.5, 3.5), grow: 1.4, life: rnd(1.5, 3.4), a: 0.6 }); }
    for (let i = some(14 * k); i > 0; i--) this.add({ kind: 0, x: x + rnd(-6, 6), y: rnd(2, 14) * k, z: z + rnd(-6, 6), vx: WIND[0], vy: rnd(-0.6, 0.6), vz: WIND[1], g: 0.2, size: rnd(6, 11) * k, grow: 1.2, life: rnd(4, 8), a: 0.2 });
  }
  /** A ship is hit: a ball of flame, black smoke, sparks and scraps. */
  fireball(x, y, z, k) {
    this.flash = Math.max(this.flash, k); this.flashAt = [x, y + 4, z];
    for (let i = some(60 * k); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(3, 15) * k; this.add({ kind: 2, x, y, z, vx: Math.cos(a) * v, vy: rnd(2, 17) * k, vz: Math.sin(a) * v, g: 0, drag: 2.3, size: rnd(3, 7) * k, grow: 6 * k, life: rnd(0.5, 1.5), a: 1 }); }
    for (let i = some(46 * k); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(1, 7) * k; this.add({ kind: 3, x, y: y + rnd(0, 4), z, vx: Math.cos(a) * v, vy: rnd(4, 13) * k, vz: Math.sin(a) * v, g: 0, drag: 0.8, wind: 1, lift: 1.6, size: rnd(3, 7) * k, grow: 1.7, life: rnd(5, 12), a: 0.75, delay: rnd(0.1, 0.5) }); }
    for (let i = some(70 * k); i > 0; i--) { const a = rnd(0, 6.28), v = rnd(2, 15); this.add({ kind: i % 3 ? 4 : 2, x, y, z, vx: Math.cos(a) * v, vy: rnd(8, 25), vz: Math.sin(a) * v, g: 9.8, drag: 0.12, size: i % 3 ? rnd(0.12, 0.5) : rnd(0.3, 0.8), grow: 0, life: rnd(2, 5), a: 1, falls: 1 }); }
  }
  /** Flames and smoke from every place where a ship has been hit, until the sea puts them out. Returns the brightest ones. */
  burn(s, m, dt) {
    m.mesh.updateMatrixWorld(); const beam = s.kind === 'destroyer' ? 2.6 : 4.2;
    (s.fires ?? []).forEach(([o, side], i) => {
      hot.set(side * beam, DECK[s.kind] + 0.4, o).applyMatrix4(m.mesh.matrixWorld); const [x, y, z] = [hot.x, hot.y, hot.z]; m.age[i] = (m.age[i] ?? 0) + dt; const k = Math.min(1, 0.35 + m.age[i] * 0.4) * (s.t !== undefined ? 1.35 : 1);
      if (y < 0.5) { if (!m.out.has(i)) { m.out.add(i); for (let n = 0; n < 45; n++) this.add({ kind: 0, x: x + rnd(-5, 5), y: rnd(0, 2), z: z + rnd(-5, 5), vx: WIND[0] * 0.6, vy: rnd(2, 8), vz: WIND[1] * 0.6, g: 0.4, drag: 0.7, size: rnd(2, 5), grow: 2.2, life: rnd(3, 7), a: 0.45 }); } return; }
      for (let n = some(dt * 62 * k); n > 0; n--) this.add({ kind: 2, x: x + rnd(-1.6, 1.6), y: y + rnd(-0.3, 0.6), z: z + rnd(-1.6, 1.6), vx: WIND[0] * 0.5 + rnd(-1, 1), vy: rnd(3, 8.5) * k, vz: WIND[1] * 0.5 + rnd(-1, 1), g: -1.5, drag: 0.6, size: rnd(1.5, 3.8) * k, grow: -0.7, life: rnd(0.35, 1.05), a: 0.95 });
      for (let n = some(dt * 13 * k); n > 0; n--) this.add({ kind: 3, x: x + rnd(-1.4, 1.4), y: y + rnd(3, 6) * k, z: z + rnd(-1.4, 1.4), vx: WIND[0] * 0.6, vy: rnd(4, 7), vz: WIND[1] * 0.6, g: 0, drag: 0.25, wind: 1, lift: 2.2, size: rnd(2.2, 4.2) * k, grow: 1.35, life: rnd(9, 17), a: 0.72 });
      if (Math.random() < dt * 5) this.add({ kind: 2, x, y: y + 2, z, vx: rnd(-2, 4), vy: rnd(6, 12), vz: rnd(-2, 3), g: 1, drag: 0.5, size: rnd(0.2, 0.45), grow: 0, life: rnd(1.5, 3), a: 1 });
      this.lit.push([x, y + 2.6, z, k * (0.72 + 0.2 * Math.sin(this.time * 17 + i * 9) + 0.16 * Math.sin(this.time * 29 + i))]);
    });
  }
  /** Moves everything in the air on, and drops what has faded or fallen in the sea. */
  drift(dt) {
    let n = 0; const splash = []; for (const p of this.spray) {
      if (p.delay > 0) { p.delay -= dt; this.spray[n++] = p; continue; }
      p.age += dt; if (p.age > p.life) continue; if (p.falls && p.y < 0 && p.vy < 0) { splash.push(p); continue; }
      const k = Math.exp(-p.drag * dt); if (p.wind) { p.vx = WIND[0] + (p.vx - WIND[0]) * k; p.vz = WIND[1] + (p.vz - WIND[1]) * k; p.vy = p.lift + (p.vy - p.lift) * k; } else if (p.drag) { p.vx *= k; p.vy *= k; p.vz *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= (p.g ?? (p.vy > 1.4 ? 5 : 0.35)) * dt; p.size = Math.max(0.1, p.size + p.grow * dt); this.spray[n++] = p;
    }
    this.spray.length = n; for (const p of splash) this.puffs(p.x, 0.3, p.z, 2, { size: 0.9, spread: 0.6, up: 2.4, life: 0.9 });
  }

  /** Sets the scene from the periscope's place, bearing and power, and what can be seen from it. */
  update(dt, { x, z, yaw, tilt = 0, power = 1, ships, masts, sinking = [], high = 0, wide = innerWidth, tall = innerHeight, blasts = [], fresh = false }) {
    const look = MAST_LOOK; this.time += dt; this.u.uBlaze.value = 1.5 / look.exposure; this.jolt = (this.jolt ?? 0) * Math.exp(-3 * dt); this.u.uTime.value = this.time; this.u.uRough.value = look.uStorm.value ? 3.4 : 1; const eye = this.u.uEye.value, h = this.height(x, z);
    // The tube rides with the boat, not with every wave, so in a storm the sea slaps against the glass.
    this.lift = (this.lift ?? 0) + (h * 0.55 - (this.lift ?? 0)) * Math.min(1, dt * 1.5); eye.set(x, 2.7 + high + this.lift + (look.uStorm.value ? 0.7 : 0), z); this.wash = Math.max((this.wash ?? 0) * Math.exp(-1.6 * dt), Math.min(1, Math.max(0, (h - eye.y + 0.5) * 1.4)));
    const roll = Math.sin(this.time * 0.7) * 0.006 * this.u.uRough.value, cam = this.camera; cam.position.copy(eye); cam.fov = 42 / power; cam.aspect = wide / tall; cam.rotation.order = 'YXZ'; cam.rotation.set(tilt + Math.sin(this.time * 41) * this.jolt * 0.012 + Math.sin(this.time * 0.53) * 0.003 * this.u.uRough.value, yaw + Math.PI, roll); cam.updateProjectionMatrix(); this.u.uPx.value = tall / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    this.sun.position.copy(look.uSunTo.value).multiplyScalar(100).add(eye); this.sun.target.position.copy(eye); this.sun.target.updateMatrixWorld(); this.sun.color.copy(look.uSunCol.value).multiplyScalar(look.light); this.sun.intensity = 1; this.air.color.copy(look.uZenith.value).lerp(look.uHorizon.value, 0.5); this.air.groundColor.copy(look.uDeep.value); this.air.intensity = 3.4; this.scene.fog.color.copy(look.uHorizon.value); this.scene.fog.density = look.uFog.value * 0.85;
    const seen = new Set(), afloat = [...ships, ...sinking]; if (fresh) this.spray.length = 0; this.lit = []; for (const s of afloat) {
      seen.add(s.id); let m = this.models.get(s.id); if (m && (m.kind !== s.kind || m.age.length > (s.fires?.length ?? 0))) { m.mesh.removeFromParent(); m = null; } /* another game's ship, with the same number */ if (!m) { m = Object.assign(new ShipModel(this.tex, s.kind, true), { kind: s.kind, sway: Math.random() * 6, age: [], out: new Set() }); this.models.set(s.id, m); this.scene.add(m.mesh); } const long = s.kind === 'destroyer' ? 30 : 36, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      m.mesh.position.set(s.x, (s.y ?? 0) + this.height(s.x, s.z) * 0.3, s.z); m.mesh.rotation.set((s.pitch ?? 0) + (this.height(s.x - fx * long, s.z - fz * long) - this.height(s.x + fx * long, s.z + fz * long)) / long * 0.3, s.yaw, (s.roll ?? 0) + Math.sin(this.time * 0.5 + m.sway) * 0.02 * this.u.uRough.value);
      // Coming upon a ship already alight, her smoke must have been rising for a while.
      const old = !fresh ? [] : blasts.length ? (s.fires ?? []).slice(0, -1) : s.fires ?? []; if (old.length) { const had = this.lit.length; for (let i = 0; i < 44; i++) { this.burn({ ...s, fires: old }, m, 0.25); this.drift(0.25); } this.lit.length = had; } this.burn(s, m, dt);
      // Where the sea closes over her it boils with the air rushing out.
      if (s.y < -0.8 && s.y > -30) for (let n = some(dt * 46); n > 0; n--) { hot.set(rnd(-4, 4), rnd(0, DECK[s.kind] + 2), rnd(-1, 1) * long * 1.15).applyMatrix4(m.mesh.matrixWorld); if (Math.abs(hot.y) < 3.5) this.add({ kind: 0, x: hot.x, y: 0.2, z: hot.z, vx: rnd(-1.6, 1.6), vy: rnd(1.5, 5.5), vz: rnd(-1.6, 1.6), g: 5, size: rnd(1.2, 3.2), grow: 1.3, life: rnd(0.9, 2.2), a: 0.5 }); }
      const v = Math.abs(s.speed ?? 0); if (v > 1 && Math.random() < dt * 30) { this.puffs(s.x + fx * long * 1.1, 0.2, s.z + fz * long * 1.1, 2, { size: 0.5 + v * 0.1, spread: 3.4, up: 0.5, life: 1 }); this.puffs(s.x - fx * long * 1.22, 0.1, s.z - fz * long * 1.22, 2, { size: 1, spread: 6, up: 0.15, life: 3 }); }
      if (s.y === undefined || s.y > -1) for (const [o, h] of s.kind === 'destroyer' ? [[-3, 10.9], [-12, 10.9]] : [[-5.6, 16.9]]) if (Math.random() < dt * 11) this.puffs(s.x + fx * o, h, s.z + fz * o, 1, { size: 1.5, spread: 0.7, up: 1.1, life: 8, dx: 2.4, dz: 1.2, smoke: 1 });
    }
    for (const b of blasts) {
      const s = afloat.find((o) => { const half = o.kind === 'destroyer' ? 38 : 45, dx = b.x - o.x, dz = b.z - o.z, u = Math.max(-half, Math.min(half, dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw))); return Math.hypot(dx - Math.sin(o.yaw) * u, dz - Math.cos(o.yaw) * u) < 16; }), k = b.k * (s && b.y > -14 ? 1 : Math.exp(b.y / 26));
      if (k < 0.12) continue; this.column(b.x, b.z, b.inside ? k * 0.3 : k); if (s && b.y > -14) this.fireball(b.x, Math.max(1.5, (s.y ?? 0) + DECK[s.kind]), b.z, b.k); const d = Math.hypot(b.x - x, b.z - z); this.jolt = Math.max(this.jolt, 1.4 * k * Math.exp(-d / 160)); if (d < 90) this.wash = 1;
    }
    // The nearest thing to a real fire's light: the three strongest shine on the ship and glitter on the sea.
    this.flash *= Math.exp(-3.2 * dt); if (this.flash > 0.03) this.lit.push([...this.flashAt, this.flash * 9]); this.lit.sort((a, b) => b[3] - a[3]); const blaze = this.u.uBlaze.value;
    this.fires.forEach((l, i) => { const f = this.lit[i]; l.intensity = f ? f[3] * 260 * blaze : 0; if (f) l.position.set(f[0], f[1], f[2]); this.u.uFire.value[i].set(f?.[0] ?? 0, f?.[1] ?? 0, f?.[2] ?? 0, f ? f[3] * 0.55 * blaze : 0); });
    for (const [id, m] of this.models) if (!seen.has(id)) { m.mesh.removeFromParent(); this.models.delete(id); }
    this.poles.forEach((p, i) => { const m = masts.find((q) => q[0] === i && q[4] === 1); p.visible = !!m; if (m) { p.position.set(m[1], this.height(m[1], m[2]) * 0.4 + 0.6, m[2]); p.rotation.y = m[3]; } });
    for (const [, mx, mz, myaw, kind, awash] of masts) { const y = this.height(mx, mz); if (kind === 2) { if (Math.random() < dt * 40 && (this.time + mx) % 9 < 1.4) this.puffs(mx + Math.sin(myaw) * 8, y + 1, mz + Math.cos(myaw) * 8, 4, { size: 0.8, spread: 0.9, up: 6, life: 1.6 }); } else if (Math.random() < dt * (awash ? 50 : 26)) this.puffs(mx - Math.sin(myaw) * (awash ? Math.random() * 14 : 0.6), y, mz - Math.cos(myaw) * (awash ? Math.random() * 14 : 0.6), 1, { size: awash ? 1.1 : 0.4, spread: awash ? 3 : 0.6, up: 0.2, life: 2 }); }
    this.drift(dt); const G = this.points.geometry.attributes; let n = 0;
    for (const p of this.spray) { if (p.delay > 0) continue; const t = p.age / p.life; G.position.setXYZ(n, p.x, p.y, p.z); G.aSize.setX(n, p.size); G.aFade.setX(n, Math.min(1, p.age * (p.kind === 2 ? 20 : 6)) * (p.kind === 4 ? 1 : 1 - t) * p.a); G.aKind.setX(n, p.kind); G.aAge.setX(n, t); G.aSeed.setX(n++, p.seed); }
    this.points.geometry.setDrawRange(0, n); for (const k in G) G[k].needsUpdate = true;
  }
}
