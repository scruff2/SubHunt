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

export class Above {
  constructor(tex) {
    this.tex = tex; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 6000); this.models = new Map(); this.marks = []; this.time = 0;
    this.u = { uTime: { value: 0 }, uRough: { value: 1 }, uEye: { value: new THREE.Vector3() }, ...MAST_LOOK };
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.air = new THREE.HemisphereLight(0xffffff, 0x223038, 1); this.scene.add(this.sun, this.air); this.scene.fog = new THREE.FogExp2(0xffffff, 0.0004);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 32), new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }', fragmentShader: `precision highp float; varying vec3 vD; ${SKY} void main() { gl_FragColor = vec4(sky(normalize(vD), 1.), 1.); }` })); dome.frustumCulled = false; dome.renderOrder = -1;
    // Rings that widen with distance put the detail where it can be seen.
    const R = 230, A = 260, P = [], I = []; for (let r = 0; r <= R; r++) { const d = 0.4 + 4600 * (Math.exp(6.6 * r / R) - 1) / (Math.exp(6.6) - 1); for (let a = 0; a < A; a++) { const t = a / A * Math.PI * 2; P.push(Math.sin(t) * d, 0, Math.cos(t) * d); } }
    for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const p = r * A + a, q = r * A + (a + 1) % A; I.push(p, p + A, q, q, p + A, q + A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.sea = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.DoubleSide,
      vertexShader: `${SWELL} uniform vec3 uEye; varying vec3 vP; void main() { vec3 p = position + vec3(uEye.x, 0., uEye.z); float far = length(position.xz); p.y = swell(p.xz, far).x * smoothstep(3200., 1500., far); vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `precision highp float; ${SWELL} ${SKY} uniform vec3 uEye; varying vec3 vP;
        void main() { vec3 v = vP - uEye; float d = length(v); v /= d; vec3 s = swell(vP.xz, d); float rip = exp(-d * .012);
          vec2 q = vP.xz; vec2 fine = vec2(noise(q * 2.1 + uTime * vec2(.9, .5)) - noise(q * 2.1 + vec2(.35, 0.) + uTime * vec2(.9, .5)), noise(q * 2.1 + uTime * vec2(.9, .5)) - noise(q * 2.1 + vec2(0., .35) + uTime * vec2(.9, .5))) * rip * (.35 + .3 * uRough);
          vec3 n = normalize(vec3(-s.y - fine.x, 1., -s.z - fine.y)); if (dot(n, -v) < .02) n = normalize(n - v * (.02 - dot(n, -v)));
          // Far off, each point stands for many facets, so the slope that shows is the average one and the glitter spreads.
          float fres = .02 + .98 * pow(1. - max(dot(n, -v), 0.), 5.); fres *= mix(1., .62, smoothstep(40., 900., d)); vec3 r = reflect(v, n); r.y = abs(r.y) + .015; r = normalize(r);
          vec3 body = uDeep * (1. + 1.1 * smoothstep(-.1, 1., s.x) + .5 * max(0., dot(n, uSunTo))), c = mix(body, sky(r, 0.), clamp(fres, 0., 1.));
          float tight = mix(420., 45., smoothstep(10., 700., d)); c += uSunCol * pow(max(dot(r, uSunTo), 0.), tight) * tight * .0085 * uGlint;
          float crest = smoothstep(mix(1.25, .62, clamp(uRough - 1., 0., 1.)), 1.9, s.x + 2.2 * length(s.yz)), lace = noise(q * 1.3 + uTime * .3) * .6 + noise(q * 4.7 - uTime * .4) * .4; c = mix(c, uFoam, clamp(crest * smoothstep(.32, .75, lace), 0., 1.) * (.45 + .5 * clamp(uRough - 1., 0., 1.)));
          c = mix(c, haze(v), 1. - exp(-pow(d * uFog, 1.6))); gl_FragColor = vec4(c, 1.); }` }));
    this.sea.frustumCulled = false; this.scene.add(dome, this.sea);
    // Spray and spouts: soft round puffs that always face us.
    this.puff = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, vertexShader: 'attribute float aSize; attribute float aFade; attribute float aTone; varying float vT; varying float vF; varying float vS; uniform float uPx; void main() { vF = aFade; vT = aTone; vS = fract(position.x * 7.31 + position.z * 3.7); vec4 mv = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uPx / -mv.z, 1., 300.); }',
      fragmentShader: `precision highp float; ${SKY} varying float vF, vS, vT; void main() { vec2 q = gl_PointCoord * 2. - 1.; float n = noise(q * 2.4 + vS * 40.) * .6 + noise(q * 6. + vS * 90.) * .4, r = length(q) + (n - .5) * .9; if (r > 1. || length(q) > 1.) discard; float edge = 1. - smoothstep(.55, 1., length(q)); gl_FragColor = vec4(mix(uFoam * (.75 + .4 * n), uHorizon * (.16 + .22 * n), vT), clamp(vF * edge * smoothstep(1., .1, r) * mix(1.1, .5, vT), 0., 1.)); }` });
    const pg = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['aSize', 1], ['aFade', 1], ['aTone', 1]]) { const a = new THREE.BufferAttribute(new Float32Array(900 * n), n); a.setUsage(THREE.DynamicDrawUsage); pg.setAttribute(k, a); } this.points = new THREE.Points(pg, this.puff); this.points.frustumCulled = false; this.scene.add(this.points); this.spray = [];
    this.u.uPx = { value: 800 }; this.poles = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5, 12), new THREE.MeshStandardMaterial({ color: 0x30363a, roughness: 0.6 })), top = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.6), m.material); top.position.y = 2.6; m.add(top); m.visible = false; this.scene.add(m); return m; });
  }

  /** Height of the waves here and now, matching the shader. */
  height(x, z) { let o = 0, a = 0.34, f = 0.052, dx = 0.86, dz = 0.51; const t = this.u.uTime.value, R = this.u.uRough.value; for (let i = 0; i < 13; i++) { o += a * (i < 5 ? R : 1 + (R - 1) * 0.5) * (Math.exp(Math.sin((x * dx + z * dz) * f + t * Math.sqrt(9.8 * f) + i * 2.3) - 1) * 2 - 1); const nx = 0.31 * dx - 0.95 * dz + 0.45, nz = 0.95 * dx + 0.31 * dz + 0.2, l = Math.hypot(nx, nz); dx = nx / l; dz = nz / l; f *= 1.48; a *= 0.66; } return o; }

  puffs(x, y, z, n, { size = 1.2, spread = 1, up = 1, life = 1.6, dx = 0, dz = 0, smoke = 0 } = {}) { for (let i = 0; i < n && this.spray.length < 900; i++) this.spray.push({ x: x + (Math.random() - 0.5) * spread, y, z: z + (Math.random() - 0.5) * spread, vx: dx + (Math.random() - 0.5) * spread * 0.5, vy: up * (0.5 + Math.random()), vz: dz + (Math.random() - 0.5) * spread * 0.5, smoke, size: size * (0.5 + Math.random()), age: 0, life: life * (0.6 + Math.random() * 0.8) }); }

  /** Sets the scene from the periscope's place, bearing and power, and what can be seen from it. */
  update(dt, { x, z, yaw, tilt = 0, power = 1, ships, masts, sinking = [] }) {
    const look = MAST_LOOK; this.time += dt; this.u.uTime.value = this.time; this.u.uRough.value = look.uStorm.value ? 3.4 : 1; const eye = this.u.uEye.value, h = this.height(x, z);
    // The tube rides with the boat, not with every wave, so in a storm the sea slaps against the glass.
    this.lift = (this.lift ?? 0) + (h * 0.55 - (this.lift ?? 0)) * Math.min(1, dt * 1.5); eye.set(x, 2.7 + this.lift + (look.uStorm.value ? 0.7 : 0), z); this.wash = Math.max((this.wash ?? 0) * Math.exp(-1.6 * dt), Math.min(1, Math.max(0, (h - eye.y + 0.5) * 1.4)));
    const roll = Math.sin(this.time * 0.7) * 0.006 * this.u.uRough.value, cam = this.camera; cam.position.copy(eye); cam.fov = 42 / power; cam.aspect = innerWidth / innerHeight; cam.rotation.order = 'YXZ'; cam.rotation.set(tilt + Math.sin(this.time * 0.53) * 0.003 * this.u.uRough.value, yaw + Math.PI, roll); cam.updateProjectionMatrix(); this.u.uPx.value = innerHeight / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    this.sun.position.copy(look.uSunTo.value).multiplyScalar(100).add(eye); this.sun.target.position.copy(eye); this.sun.target.updateMatrixWorld(); this.sun.color.copy(look.uSunCol.value).multiplyScalar(look.light); this.sun.intensity = 1; this.air.color.copy(look.uZenith.value).lerp(look.uHorizon.value, 0.5); this.air.groundColor.copy(look.uDeep.value); this.air.intensity = 3.4; this.scene.fog.color.copy(look.uHorizon.value); this.scene.fog.density = look.uFog.value * 0.85;
    const seen = new Set(); for (const s of [...ships, ...sinking]) {
      seen.add(s.id); let m = this.models.get(s.id); if (!m) { m = new ShipModel(this.tex, s.kind, true); this.models.set(s.id, m); this.scene.add(m.mesh); } const long = s.kind === 'destroyer' ? 30 : 36, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      m.mesh.position.set(s.x, (s.y ?? 0) + this.height(s.x, s.z) * 0.3, s.z); m.mesh.rotation.set((s.pitch ?? 0) + (this.height(s.x - fx * long, s.z - fz * long) - this.height(s.x + fx * long, s.z + fz * long)) / long * 0.3, s.yaw, (s.roll ?? 0) + Math.sin(this.time * 0.5 + s.id) * 0.02 * this.u.uRough.value);
      const v = Math.abs(s.speed ?? 0); if (v > 1 && Math.random() < dt * 30) { this.puffs(s.x + fx * long * 1.1, 0.2, s.z + fz * long * 1.1, 2, { size: 0.5 + v * 0.1, spread: 3.4, up: 0.5, life: 1 }); this.puffs(s.x - fx * long * 1.22, 0.1, s.z - fz * long * 1.22, 2, { size: 1, spread: 6, up: 0.15, life: 3 }); }
      if (s.y === undefined || s.y > -1) for (const [o, h] of s.kind === 'destroyer' ? [[-3, 10.9], [-12, 10.9]] : [[-5.6, 16.9]]) if (Math.random() < dt * 11) this.puffs(s.x + fx * o, h, s.z + fz * o, 1, { size: 1.5, spread: 0.7, up: 1.1, life: 8, dx: 2.4, dz: 1.2, smoke: 1 });
    }
    for (const [id, m] of this.models) if (!seen.has(id)) { m.mesh.removeFromParent(); this.models.delete(id); }
    this.poles.forEach((p, i) => { const m = masts.find((q) => q[0] === i && q[4] === 1); p.visible = !!m; if (m) { p.position.set(m[1], this.height(m[1], m[2]) * 0.4 + 0.6, m[2]); p.rotation.y = m[3]; } });
    for (const [, mx, mz, myaw, kind, awash] of masts) { const y = this.height(mx, mz); if (kind === 2) { if (Math.random() < dt * 40 && (this.time + mx) % 9 < 1.4) this.puffs(mx + Math.sin(myaw) * 8, y + 1, mz + Math.cos(myaw) * 8, 4, { size: 0.8, spread: 0.9, up: 6, life: 1.6 }); } else if (Math.random() < dt * (awash ? 50 : 26)) this.puffs(mx - Math.sin(myaw) * (awash ? Math.random() * 14 : 0.6), y, mz - Math.cos(myaw) * (awash ? Math.random() * 14 : 0.6), 1, { size: awash ? 1.1 : 0.4, spread: awash ? 3 : 0.6, up: 0.2, life: 2 }); }
    const G = this.points.geometry.attributes; let n = 0; for (const p of this.spray) { p.age += dt; if (p.age > p.life) continue; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= p.vy > 1.4 ? 5 * dt : 0.35 * dt; p.size += dt * (p.smoke ? 1.5 : 0.5); const t = p.age / p.life; G.position.setXYZ(n, p.x, p.y, p.z); G.aSize.setX(n, p.size); G.aFade.setX(n, Math.min(1, p.age * 6) * (1 - t) * 0.7); G.aTone.setX(n, p.smoke); this.spray[n++] = p; } this.spray.length = n; this.points.geometry.setDrawRange(0, n); for (const k in G) G[k].needsUpdate = true;
  }
}
