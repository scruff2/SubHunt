// The 3D scene: sea floor, water surface, subs, weapons and lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { World } from '../../shared/world.js';
import { forward } from '../../shared/sim.js';
import { rng } from '../../shared/noise.js';
import { U, SUN_DIR, OCEAN, underwater } from './water.js';
import { makeTextures, makeCutouts } from './textures.js';
import { terrainMaterial, buildTerrain, cullTerrain } from './terrain.js';
import { SubModel, TEAM } from './sub.js';
import { Life } from './life.js';
import { Ruins } from './ruins.js';
import { Villages } from './village.js';
import { Ships } from './ships.js';
import { Effects, LIGHTS } from './effects.js';
import { Pipeline } from './pipeline.js';
import { Whale, ShipModel } from './vessels.js';
import { Above } from './above.js';
import { setSky, MAST_LOOK } from './sky.js';

function surfaceMesh() {
  const m = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`precision highp float; ${OCEAN} varying vec3 vP; uniform vec3 uSkyCol, uTopCol, uSunUp; uniform float uRough;
      vec2 wave(vec2 p, float far) { vec2 g = vec2(0.); float a = .62, f = .16, s = 1.1; vec2 d = vec2(.8, .6);
        for (int i = 0; i < 7; i++) { float ph = dot(p, d) * f + uTime * s + float(i) * 1.7; g += d * cos(ph + .6 * sin(ph * .5 + p.y * f * .4)) * a * .085 * (i > 3 ? far : 1.); d = mat2(.36, .93, -.93, .36) * d; f *= 1.63; s *= 1.27; a *= .93; } return g; }
      void main() { vec3 rd = normalize(vP - cameraPosition); float dist = distance(vP, cameraPosition); vec2 g = wave(vP.xz, exp(-dist * .012)) * uRough; vec3 n = normalize(vec3(g.x, -1., g.y));
        vec3 t = refract(rd, n, 1.333); float cosi = max(dot(-rd, n), 0.); vec3 c;
        vec3 under = vec3(.035, .16, .19) + vec3(.02, .07, .08) * causticTex(vP.xz / 60., 3.); under *= uAirCol;
        if (dot(t, t) < .001) c = under;
        else { float cost = abs(dot(t, n)), rs = (1.333 * cosi - cost) / (1.333 * cosi + cost), rp = (1.333 * cost - cosi) / (1.333 * cost + cosi), F = clamp((rs * rs + rp * rp) * .5, 0., 1.);
          float up = clamp(t.y, 0., 1.), sun = max(dot(t, uSunDir), 0.); vec3 sky = mix(uSkyCol, uTopCol, pow(up, .55)) * 1.1 + uSunUp * (pow(sun, 900.) * 45. + pow(sun, 60.) * 2.6 + pow(sun, 6.) * .5); c = mix(sky, under, F); }
        gl_FragColor = vec4(c, 1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), m); mesh.rotation.x = -Math.PI / 2; mesh.frustumCulled = false; return mesh;
}

const paint = (g, hex, power = 1) => { const o = g.index ? g.toNonIndexed() : g; o.deleteAttribute('uv'); const c = new THREE.Color(hex).multiplyScalar(power), a = new Float32Array(o.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) c.toArray(a, i); o.setAttribute('color', new THREE.BufferAttribute(a, 3)); return o; };
const metal = () => underwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }), { emit: 'totalEmissiveRadiance += max(vColor.rgb - 1., 0.) + pingGlow(vWPos) * .6;' });

function torpedoGeometry() {
  const b = new THREE.LatheGeometry([[0, 1.9], [0.16, 1.86], [0.27, 1.7], [0.3, 1.45], [0.3, -1.3], [0.2, -1.8], [0.08, -2]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 20); b.rotateX(Math.PI / 2);
  const parts = [paint(b, 0x2c3b2c)], ring = new THREE.CylinderGeometry(0.305, 0.305, 0.22, 20, 1, true); ring.rotateX(Math.PI / 2); ring.translate(0, 0, 1.1); parts.push(paint(ring, 0xc8961e));
  for (let i = 0; i < 4; i++) { const f = new THREE.BoxGeometry(0.03, 0.5, 0.5); f.translate(0, 0.32, -1.65); f.rotateZ((i * Math.PI) / 2); parts.push(paint(f, 0x8a7a4a)); }
  const hot = new THREE.SphereGeometry(0.1, 10, 8); hot.translate(0, 0, -2.02); parts.push(paint(hot, 0xff8c3a, 7)); return mergeGeometries(parts);
}
function mineGeometry() {
  const parts = [paint(new THREE.SphereGeometry(1.15, 32, 22), 0x23211d)], seam = new THREE.TorusGeometry(1.16, 0.05, 6, 40); seam.rotateX(Math.PI / 2); parts.push(paint(seam, 0x3d342a));
  for (const [x, y, z] of [[0, 1, 0], [0, -1, 0], [1, .4, 0], [-1, .4, 0], [0, .4, 1], [0, .4, -1], [.7, -.45, .7], [-.7, -.45, .7], [.7, -.45, -.7], [-.7, -.45, -.7]]) {
    const v = new THREE.Vector3(x, y, z).normalize(), h = new THREE.CylinderGeometry(0.07, 0.12, 0.42, 10); h.translate(0, 1.3, 0); h.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v)); parts.push(paint(h, 0x5a4632));
  }
  return mergeGeometries(parts);
}
function chargeGeometry() {
  const b = new THREE.CylinderGeometry(0.42, 0.42, 1.25, 20), parts = [paint(b, 0x2d3130)]; for (const y of [-0.6, 0, 0.6]) { const r = new THREE.TorusGeometry(0.43, 0.035, 6, 24); r.rotateX(Math.PI / 2); r.translate(0, y, 0); parts.push(paint(r, 0x54402c)); } return mergeGeometries(parts);
}
/** A golden amphora, standing in the sand. */
function relicGeometry() {
  const body = new THREE.LatheGeometry([[0.02, 0], [0.34, 0.03], [0.3, 0.14], [0.17, 0.26], [0.42, 0.62], [0.68, 1.06], [0.72, 1.36], [0.56, 1.68], [0.26, 1.9], [0.2, 2.12], [0.22, 2.42], [0.36, 2.52], [0.34, 2.58], [0.16, 2.5]].map(([r, y]) => new THREE.Vector2(r, y)), 40), parts = [paint(body, 0xc58a22, 1.25)];
  for (const s of [1, -1]) { const c = new THREE.CatmullRomCurve3([[0.2, 2.3], [0.66, 2.42], [0.86, 2.02], [0.62, 1.58]].map(([x, y]) => new THREE.Vector3(x * s, y, 0))); parts.push(paint(new THREE.TubeGeometry(c, 18, 0.06, 8), 0xc58a22, 1.25)); }
  for (const [y, r] of [[1.36, 0.72], [1.08, 0.685], [1.62, 0.6]]) { const t = new THREE.TorusGeometry(r, 0.022, 6, 40); t.rotateX(Math.PI / 2); t.translate(0, y, 0); parts.push(paint(t, 0x4a2a10)); }
  const g = mergeGeometries(parts); g.scale(1.25, 1.25, 1.25); return g;
}
function crateGeometry() {
  const parts = [], body = new THREE.CapsuleGeometry(1.5, 2.6, 8, 28); parts.push(paint(body, 0xb8b2a4));
  for (const y of [-1.2, 1.2]) { const r = new THREE.TorusGeometry(1.56, 0.13, 8, 36); r.rotateX(Math.PI / 2); r.translate(0, y, 0); parts.push(paint(r, 0xd8641c)); }
  for (let i = 0; i < 4; i++) { const b = new THREE.CylinderGeometry(0.09, 0.09, 4.2, 8), a = (i * Math.PI) / 2; b.translate(Math.cos(a) * 1.75, 0, Math.sin(a) * 1.75); parts.push(paint(b, 0x3a3a38)); }
  const l = new THREE.SphereGeometry(0.34, 14, 10); l.translate(0, 3.05, 0); parts.push(paint(l, 0x9dffc0, 7)); return mergeGeometries(parts);
}

export class Ocean {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; this.renderer.setClearColor(0x000000, 1);
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.6, 1100);
    this.scene = new THREE.Scene(); this.effects = new Effects(); this.pipeline = new Pipeline(this.renderer, this.effects);
    this.tex = makeTextures(this.renderer); U.uCaustic.value = this.tex.caustic;
    this.ground = terrainMaterial(this.tex); this.life = new Life(this.tex, makeCutouts(rng(12))); this.ruins = new Ruins(this.tex); this.ships = new Ships(this.tex); this.villages = new Villages(this.tex);
    const sun = (this.sun = new THREE.DirectionalLight(new THREE.Color(1, 0.96, 0.87), 11));
    this.scene.add(sun, new THREE.AmbientLight(0xffffff, 1), (this.surface = surfaceMesh()));
    this.spots = [0, 1].map(() => { const l = new THREE.SpotLight(0xdcefff, 0, 0, 0.42, 0.65, 2); this.scene.add(l, l.target); return l; });
    this.flashes = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffffff, 0, 0, 2); this.scene.add(l); return { l, power: 0, fade: 1 }; });
    this.subs = [0, 1, 2, 3].map((t) => { const s = new SubModel(this.tex, t); s.group.visible = false; this.scene.add(s.group); return s; });
    this.old = [];      // models for sunken practice targets, made as they are needed
    this.shapes = { torpedo: torpedoGeometry(), mine: mineGeometry(), crate: crateGeometry(), charge: chargeGeometry(), relic: relicGeometry() }; this.metal = metal(); this.props = new Map();
    this.time = 0; this.sky = 1; this.shake = 0; this.lamps = [0, 0]; this.slow = 0;
    this.whales = [0, 1].map(() => { const w = new Whale(this.tex); this.scene.add(w.group); return w; }); this.hulls = new Map(); this.above = null;
    this.setSky(); addEventListener('resize', () => this.resize()); this.resize();
  }
  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.pipeline.resize(); }

  async load(map, progress) {
    if (this.world?.index === map) return this.world;
    const world = new World(map); this.land?.traverse((o) => o.geometry?.dispose()); this.land?.removeFromParent(); this.clearProps();
    this.land = await buildTerrain(world, this.ground, progress); this.scene.add(this.land, this.life.populate(world)); for (const g of [this.ruins.build(world), this.ships.build(world), this.villages.build(world)]) if (g) this.scene.add(g);
    this.world = world; this.crates = world.crates.map((c, i) => this.prop('crate' + i, 'crate', c.x, c.y, c.z));
    this.renderer.compile(this.scene, this.camera); return world;
  }

  /** The hour and the weather, as chosen for the game. */
  setSky(time, weather) { setSky(time, weather); this.sun.position.copy(SUN_DIR).multiplyScalar(100); }

  /** Gets the view above the waves ready beforehand, so that the first look at it doesn't hold up the game. */
  prepareAbove() {
    if (this.above) return; const a = (this.above = new Above(this.tex)), at = { x: 0, z: 0, yaw: 0, ships: ['destroyer', 'freighter'].map((kind, i) => ({ id: 'first ' + kind, kind, x: 0, z: 100 + i * 90, yaw: 1, speed: 5, fires: [[0, 1]] })), masts: [], wide: 16, tall: 9 };
    a.update(0.03, { ...at, blasts: [{ x: 0, y: -3, z: 100, k: 1 }] }); this.pipeline.inset(a.scene, a.camera, { left: 0, top: 0, wide: 32, tall: 18 }, 1);
  }

  /** Shows the whales in sight, and hides the rest. */
  pod(list, dt) { this.whales.forEach((w, i) => { const at = list.find((q) => q.i === i); if (at) w.place(at, dt); else w.group.visible = false; }); }

  /** Shows ships from below: rows of { id, kind, x, y, z, yaw, pitch, roll, speed }. */
  fleet(list, dt) {
    for (const s of list) {
      let m = this.hulls.get(s.id); if (!m) { m = new ShipModel(this.tex, s.kind); this.hulls.set(s.id, m); this.scene.add(m.mesh); } m.mesh.position.set(s.x, s.y ?? 0, s.z); m.mesh.rotation.set(s.pitch ?? 0, s.yaw, s.roll ?? 0);
      const v = Math.abs(s.speed ?? 0), half = s.kind === 'destroyer' ? 35 : 41, f = [Math.sin(s.yaw), Math.cos(s.yaw)];
      // From below, a fire is a flicker through the surface, and water pours into the hole beneath it.
      if ((s.y ?? 0) > -3) for (const [o, side] of s.fires ?? []) { const x = s.x + f[0] * o + f[1] * side * 5, z = s.z + f[1] * o - f[0] * side * 5; if (Math.random() < dt * 9) this.effects.emit({ kind: 2, x: x + Math.random() * 5 - 2.5, y: -0.9, z: z + Math.random() * 5 - 2.5, vx: 0, vy: 0, vz: 0, rise: 0, size: 5 + Math.random() * 6, grow: 3, life: 0.35 + Math.random() * 0.4, a: 0.28, r: 4, g: 1.6, b: 0.4 }); if (Math.random() < dt * 16) this.effects.bubbles(x, -2.4, z, 5, 2.5, 3, 0.8); }
      if (v > 1 && Math.random() < dt * 24) this.effects.bubbles(s.x - f[0] * half, -2.6, s.z - f[1] * half, 7, 5, 2.4, 0.5, -f[0] * 2, -1, -f[1] * 2);
    }
    for (const [id, m] of this.hulls) if (!list.some((s) => s.id === id)) { m.mesh.removeFromParent(); this.hulls.delete(id); }
  }

  prop(id, shape, x, y, z) {
    let p = this.props.get(id); if (!p) { p = new THREE.Mesh(this.shapes[shape], this.metal); p.rotation.order = 'YXZ'; p.userData.shape = shape; this.props.set(id, p); this.scene.add(p); }
    p.position.set(x, y, z); p.userData.seen = this.time; return p;
  }
  /** Removes props of a kind that were not refreshed this frame. */
  sweepProps(shape) { for (const [id, p] of this.props) if (p.userData.shape === shape && p.userData.seen !== this.time) { p.removeFromParent(); this.props.delete(id); } }
  clearProps() { for (const p of this.props.values()) p.removeFromParent(); this.props.clear(); }

  flash(x, y, z, power, color, fade = 3) { const f = this.flashes.slice(0, 3).reduce((a, b) => (a.power < b.power ? a : b)); f.l.position.set(x, y, z); f.l.color.set(...color); f.power = power; f.fade = fade; }
  explosion(x, y, z, size, glow = 1, inside = false) {
    const k = size / 27; (this.blasts ??= []).push({ x, y, z, k, inside, at: this.time }); this.effects.explosion(x, y, z, k, glow); this.flash(x, y, z, 26000 * k * glow, [1, 0.62, 0.3], 4.5);
    const d = this.camera.position.distanceTo({ x, y, z }); this.shake = Math.max(this.shake, 2.6 * k * Math.exp(-d / 85));
  }
  ping(slot, own, x, y, z) { U.uPing.value[slot].set(x, y, z, 0); U.uPingCol.value[slot].set(...(own ? [0.3, 1, 0.75] : [1, 0.4, 0.16])); }

  /** The beam and shadow of one sub. There are only two of these, however many subs there are, as each one slows every pixel. */
  light(n, s, dt, lamp = 0) {
    const spot = this.spots[n], on = !!s; if (!spot) return; this.lamps[n] += ((on ? lamp : 0) - this.lamps[n]) * Math.min(1, dt * 7); const power = this.lamps[n] * 21000;
    spot.intensity = power; LIGHTS.uLampPos.value[n].w = power * 0.3; U.uShade.value[n].w = on ? 1 : 0; if (!on) return; const f = forward(s.yaw, s.pitch);
    spot.position.set(s.x + f[0] * 15.9, s.y + f[1] * 15.9 - 0.6, s.z + f[2] * 15.9); spot.target.position.set(spot.position.x + f[0] * 50, spot.position.y + f[1] * 50 - 5, spot.position.z + f[2] * 50);
    LIGHTS.uLampPos.value[n].set(spot.position.x, spot.position.y, spot.position.z, power * 0.3); LIGHTS.uLampDir.value[n].copy(spot.target.position).sub(spot.position).normalize();
    U.uShade.value[n].set(s.x, s.y, s.z, 1); U.uShadeDir.value[n].set(...f);
  }

  /** Partners wear the same colour. */
  colours(teams) { this.subs.forEach((m, n) => m.team.value.copy(TEAM[teams ? n % 2 : n])); }

  /** Shows a sub at a pose; pass null to hide it. `beam` says which light it carries, if any. */
  sub(slot, s, dt, lamp = 0, hull = 100, beam = slot) {
    const m = this.subs[slot]; m.group.visible = !!s; this.light(beam, s, dt, lamp); if (!s) return;
    m.place(s, dt); m.hurt.value = 1 - hull / 100; const f = forward(s.yaw, s.pitch); for (const l of m.lamps) l.visible = lamp > 0;
    // Propeller wash: cavitation bubbles at speed, silt when skimming the bottom.
    const v = Math.abs(s.speed ?? 0), tail = [s.x - f[0] * 16, s.y - f[1] * 16, s.z - f[2] * 16];
    if (Math.random() < dt * Math.max(0, v - 5.4) * 13.5) this.effects.bubbles(...tail, 6, 3, 2.2, 0.2, -f[0] * 3, 0, -f[2] * 3);
    if ((v > 2 || s.stuck > 0) && Math.random() < dt * 14 && this.world.sample(s.x, s.y - 5, s.z) < 3) this.effects.silt(tail[0], tail[1] - 2, tail[2], 1, 4 + Math.random() * 3, 3);
  }

  /** Shows the wrecks of earlier practice targets, each with a model of its own, and hides the rest. */
  sunken(wrecks, dt) {
    wrecks.forEach((w, n) => {
      if (!this.old[n]) { const m = new SubModel(this.tex, w.slot); m.hurt.value = 1; for (const l of m.lamps) l.visible = false; this.scene.add(m.group); this.old[n] = m; }
      const m = this.old[n]; m.group.visible = this.camera.position.distanceTo(w) < 420; if (m.group.visible) m.place(w, w.sinking ? dt : 0);
    });
    for (let n = wrecks.length; n < this.old.length; n++) this.old[n].group.visible = false;
  }

  render(dt, { hurt = 0 } = {}) {
    this.time += dt; U.uTime.value = this.time; const cam = this.camera.position;
    for (const p of U.uPing.value) if (p.w >= 0) { p.w += 190 * dt; if (p.w > 720) p.w = -1; }
    let near = null, best = 130; for (const c of [...(this.crates ?? []), ...(this.relics ?? [])]) if (c.visible) { const relic = this.relics?.includes(c); if (!relic) c.rotation.y = this.time * 0.35; const d = c.position.distanceTo(cam); if (d < best) { best = d; near = c; } }
    const home = this.villages.near(cam); if (home && (home.wait -= dt) < 0) { const [x, z, y] = home.snore; home.wait = home.wait < -1 ? 0 : home.left-- > 0 ? 0.13 : ((home.left = 4), 3.2); this.effects.bubbles(x, y, z, 2, 0.25, 0.5, 0.3); }
    const glow = this.flashes[3], relic = this.relics?.includes(near); glow.power = !near ? 0 : relic ? 26 / MAST_LOOK.eye : 420; if (!near && home) { glow.power = 90; glow.l.position.copy(home.lamp); glow.l.color.set(1, 0.7, 0.42); } if (near) { glow.l.position.copy(near.position); glow.l.position.y += relic ? 5.5 : 4; glow.l.color.set(1, relic ? 0.8 : 0.95, relic ? 0.42 : 0.7); }      // a crate has its own lamp; gold only glimmers
    this.flashes.forEach((f, i) => { if (i < 3) f.power = f.power < 1 ? 0 : f.power * Math.exp(-f.fade * dt); f.l.intensity = f.power; const p = f.l.position; LIGHTS.uFlash.value[i].set(p.x, p.y, p.z, f.power * 0.6); LIGHTS.uFlashCol.value[i].set(f.l.color.r, f.l.color.g, f.l.color.b); });
    if (this.shake > 0.01) { const s = this.shake, t = this.time * 38; cam.x += Math.sin(t) * s * 0.5; cam.y += Math.sin(t * 1.31 + 1) * s * 0.5; this.camera.rotateZ(Math.sin(t * 0.83) * s * 0.012); this.shake *= Math.exp(-3.4 * dt); }
    this.surface.position.set(cam.x, 0, cam.z); cullTerrain(this.land, cam); this.ruins.cull(cam); this.ships.cull(cam); this.villages.cull(cam); this.life.cull(cam, { low: 0.65, medium: 0.85, high: 1 }[this.pipeline.name]); this.effects.update(dt);
    // The eye adapts: open the exposure in the deep and in caves.
    this.life.update(dt);
    const sky = this.world ? this.world.skyAt(cam.x, cam.y, cam.z) : 1; this.sky += (sky - this.sky) * Math.min(1, dt * 1.2);
    const light = Math.exp(0.0085 * cam.y) * (0.3 + 0.7 * this.sky), exposure = 1.6 / (0.27 + light) * MAST_LOOK.eye;
    const up = this.scope ?? this.lookout, bright = 1.15 * MAST_LOOK.exposure, blasts = (this.blasts ?? []).filter((b) => this.time - b.at < 0.6); this.blasts = this.scope || this.lookout ? [] : blasts; // kept for a picture about to open
    if (up) { const a = (this.above ??= new Above(this.tex)); a.update(dt, { ...up, blasts, fresh: this.time - (this.aired ?? -9) > 1 || this.wasUp !== !!this.scope }); this.aired = this.time; this.wasUp = !!this.scope; }
    if (this.scope) { this.pipeline.timed(() => this.pipeline.renderAir(this.above.scene, this.above.camera, { exposure: bright, hurt, dt })); return; }
    this.pipeline.timed(() => { this.pipeline.render(this.scene, this.camera, { exposure, hurt, dt }); if (this.lookout) this.pipeline.inset(this.above.scene, this.above.camera, this.lookout, bright); });
  }
}
