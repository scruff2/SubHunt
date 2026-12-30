// Final image: scene in HDR -> light scattered by the water along each view ray -> particles -> bloom -> film look.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OCEAN, U } from './water.js';
import { LAMP_GLSL, LIGHTS } from './effects.js';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const RAY = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D uDepth; uniform mat4 uInvVP; uniform vec3 uCamPos;
vec3 worldAt(vec2 uv) { vec4 p = uInvVP * vec4(vec3(uv, texture2D(uDepth, uv).r) * 2. - 1., 1.); return p.xyz / p.w; }`;

const VOLUME = /* glsl */`${RAY} ${OCEAN} ${LAMP_GLSL}
uniform float uFrame;
const vec3 SCA = vec3(.0016, .0043, .0052);
vec3 veil(vec3 p) { return exp(KD * 1.12 * min(p.y, 0.)) * vec3(.42, .72, .82) * .46 * mix(.02, 1., skyOpen(p)) * uAirCol + vec3(.0008, .0026, .0038); }
void main() {
  vec3 far = worldAt(vUv), rd = far - uCamPos; float dist = length(rd); rd /= dist;
  float end = min(dist, 260.), jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + uFrame * .61803399);
  float mu = dot(rd, uSunDir), g = .72, phase = .3 + .32 * (1. - g * g) / pow(1. + g * g - 2. * g * mu, 1.5);
  vec3 acc = vec3(0.); float prev = 0.;
  for (int i = 0; i < STEPS; i++) {
    float u = (float(i) + 1.) / float(STEPS), next = end * u * sqrt(u), ds = next - prev, t = prev + ds * jit; vec3 p = uCamPos + rd * t; prev = next;
    if (p.y > 0.) break;
    vec2 s = uSunDir.xz / uSunDir.y; float open = min(smoothstep(-4., 3., p.y + 9. - topAt(p.xz + s * 9.).r), smoothstep(-9., 5., p.y + 38. - topAt(p.xz + s * 38.).r));
    vec2 q = (p.xz - s * p.y) / 62.; float shaft = .35 + 2.6 * causticTex(q, 2.6); shaft = mix(1., shaft * shaft * .95 + .12, exp(p.y * .017));
    vec3 light = exp(KD * p.y / uSunDir.y) * open * shaft * phase * 1.55 * uSunCol + veil(p);
    acc += exp(-EXT * t) * (SCA * light + vec3(.00042, .00052, .00056) * lampAt(p)) * ds;
  }
  // Beyond the marched distance the haze only thickens towards its final colour.
  if (dist > end) { vec3 p = uCamPos + rd * end; acc += exp(-EXT * end) * SCA / EXT * (veil(p) + exp(KD * min(p.y, 0.) / uSunDir.y) * phase * .7 * uSunCol); }
  gl_FragColor = vec4(acc, dist);
}`;

const COMPOSE = /* glsl */`${RAY} uniform sampler2D uScene, uVolume; uniform vec2 uHalf; const vec3 EXT = vec3(.034, .0125, .0098);
void main() {
  float dist = distance(worldAt(vUv), uCamPos); vec3 sum = vec3(0.); float w = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 v = texture2D(uVolume, vUv + vec2(x, y) * uHalf * 1.25); float k = (x == 0 && y == 0 ? 1.5 : 1.) / (.02 + abs(v.a - dist) / (dist + 1.)); sum += v.rgb * k; w += k; }
  gl_FragColor = vec4(min(texture2D(uScene, vUv).rgb, vec3(60.)) * exp(-EXT * dist) + sum / w, 1.);
}`;

const FINISH = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D uImage; uniform float uExposure, uSeed, uHurt, uAspect; uniform vec2 uTexel;
vec3 aces(vec3 c) { c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c; c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081); return mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c; }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 d = vUv - .5; float r2 = dot(d, d);
  vec3 c = vec3(texture2D(uImage, vUv + d * r2 * .006).r, texture2D(uImage, vUv).g, texture2D(uImage, vUv - d * r2 * .006).b);
  vec3 blur = (texture2D(uImage, vUv + uTexel * vec2(1., 0.)).rgb + texture2D(uImage, vUv - uTexel * vec2(1., 0.)).rgb + texture2D(uImage, vUv + uTexel * vec2(0., 1.)).rgb + texture2D(uImage, vUv - uTexel * vec2(0., 1.)).rgb) * .25;
  c = max(c + (c - blur) * .22, 0.);
  c *= vec3(1.24, 1., .95) * uExposure * (1. - r2 * .85); c = aces(c);
  c = mix(c, vec3(.55, .04, .01) * (.3 + dot(c, vec3(.33))), uHurt * smoothstep(.12, .5, r2));
  c = mix(vec3(dot(c, vec3(.25, .6, .15))), c, .95); c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .4);
  c += (hash(gl_FragCoord.xy + uSeed) - .5) * .022;
  gl_FragColor = vec4(c, 1.);
}`;

const quad = (fragmentShader, uniforms, defines) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false }));

export const QUALITY = { high: { samples: 4, steps: 34, half: 2, ratio: 1.5 }, medium: { samples: 2, steps: 22, half: 2, ratio: 1 }, low: { samples: 0, steps: 14, half: 3, ratio: 0.75 } };

export class Pipeline {
  constructor(renderer, effects) {
    this.renderer = renderer; this.effects = effects; this.frame = 0; this.scale = 1;
    this.ray = { uDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uCamPos: effects.uniforms.uCamPos };
    this.compose = quad(COMPOSE, { ...this.ray, uScene: { value: null }, uVolume: { value: null }, uHalf: { value: new THREE.Vector2() } });
    this.finish = quad(FINISH, { uImage: { value: null }, uExposure: { value: 1 }, uSeed: { value: 0 }, uHurt: { value: 0 }, uAspect: { value: 1 }, uTexel: { value: new THREE.Vector2() } });
    this.copy = quad('precision highp float; varying vec2 vUv; uniform sampler2D uScene; void main() { gl_FragColor = vec4(min(texture2D(uScene, vUv).rgb, vec3(60.)), 1.); }', { uScene: { value: null } });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.55, 1.1);
    this.setQuality('high');
  }
  setQuality(name) {
    this.q = QUALITY[name]; this.name = name;
    this.volume?.material.dispose(); this.volume = quad(VOLUME, { ...this.ray, ...U, ...LIGHTS, uFrame: { value: 0 } }, { STEPS: this.q.steps });
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, this.q.ratio) * this.scale, W = Math.max(2, Math.round(w * r)), H = Math.max(2, Math.round(h * r));
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
    for (const t of [this.scene, this.vol, this.out]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.scene = new THREE.WebGLRenderTarget(W, H, { ...opt, samples: this.q.samples, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
    this.vol = new THREE.WebGLRenderTarget(Math.ceil(W / this.q.half), Math.ceil(H / this.q.half), { ...opt, depthBuffer: false });
    this.out = new THREE.WebGLRenderTarget(W, H, { ...opt, depthBuffer: false });
    this.bloom.setSize(W, H); this.ray.uDepth.value = this.effects.uniforms.uDepth.value = this.scene.depthTexture; this.effects.uniforms.uRes.value.set(W, H);
    this.compose.material.uniforms.uHalf.value.set(1 / this.vol.width, 1 / this.vol.height); this.finish.material.uniforms.uTexel.value.set(1 / W, 1 / H);
  }
  /**
   * Adjusts the drawing resolution to suit the graphics card. Uses the card's own timer, because
   * frame rate alone also drops when the browser or the laptop's battery saver holds it back.
   */
  adapt() {
    const gl = this.renderer.getContext(), ext = (this.timer ??= gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? false); if (!ext || !this.queries) return;
    for (const q of [...this.queries]) {
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6, bad = gl.getParameter(ext.GPU_DISJOINT_EXT); gl.deleteQuery(q); this.queries.delete(q);
      if (!bad) { this.cost = this.cost ? this.cost * 0.93 + ms * 0.07 : ms; this.count = (this.count ?? 0) + 1; }
    }
    if ((this.count ?? 0) < 60) return;
    const s = this.cost > 21 ? Math.max(0.6, this.scale * 0.88) : this.cost < 12 && this.scale < 1 ? Math.min(1, this.scale * 1.1) : this.scale;
    this.count = 0; if (s !== this.scale) { this.scale = s; this.cost = 0; this.resize(); }
  }
  /** Runs `draw`, timing it on the graphics card where the browser allows. */
  timed(draw) {
    const gl = this.renderer.getContext(); this.queries ??= new Set(); const q = this.timer && this.queries.size < 4 ? gl.createQuery() : null;
    if (q) gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q); draw(); if (q) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.queries.add(q); }
  }
  /** Draws a scene that is not under water. */
  renderAir(scene, camera, { exposure = 1, hurt = 0, dt = 0.016 } = {}) {
    const r = this.renderer; this.frame++; r.autoClear = true; camera.updateMatrixWorld(); r.setRenderTarget(this.scene); r.clear(); r.render(scene, camera);
    this.copy.material.uniforms.uScene.value = this.scene.texture; r.setRenderTarget(this.out); this.copy.render(r); this.develop(exposure, hurt, dt);
  }
  /** Draws a small picture of a scene in the air over part of the screen; `box` is in page pixels. */
  inset(scene, camera, box, exposure) {
    const r = this.renderer, k = this.scene.width / innerWidth, w = Math.max(2, Math.round(box.wide * k)), h = Math.max(2, Math.round(box.tall * k));
    if (this.small?.width !== w || this.small.height !== h) { this.small?.dispose(); this.small = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, samples: Math.max(2, this.q.samples) }); }
    camera.updateMatrixWorld(); r.autoClear = true; r.setRenderTarget(this.small); r.clear(); r.render(scene, camera);
    const f = this.finish.material.uniforms, x = Math.round(box.left * k), y = this.scene.height - Math.round(box.top * k) - h; f.uImage.value = this.small.texture; f.uTexel.value.set(1 / w, 1 / h); f.uExposure.value = exposure; f.uHurt.value = 0;
    r.setRenderTarget(null); r.autoClear = false; r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true); this.finish.render(r); r.setScissorTest(false); r.setViewport(0, 0, this.scene.width, this.scene.height); r.autoClear = true; f.uTexel.value.set(1 / this.scene.width, 1 / this.scene.height);
  }
  render(world3d, camera, { exposure = 1, hurt = 0, dt = 0.016 } = {}) {
    const r = this.renderer; this.frame++; r.autoClear = true;
    camera.updateMatrixWorld(); this.effects.uniforms.uCamPos.value.copy(camera.position); this.effects.uniforms.uNearFar.value.set(camera.near, camera.far);
    this.effects.uniforms.uPx.value = this.scene.height / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    this.ray.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    r.setRenderTarget(this.scene); r.clear(); r.render(world3d, camera);
    this.volume.material.uniforms.uFrame.value = this.frame % 64; r.setRenderTarget(this.vol); this.volume.render(r);
    const c = this.compose.material.uniforms; c.uScene.value = this.scene.texture; c.uVolume.value = this.vol.texture; r.setRenderTarget(this.out); this.compose.render(r);
    r.autoClear = false; r.render(this.effects.scene, camera); r.autoClear = true;
    this.develop(exposure, hurt, dt);
  }
  /** Bloom and the film look, from `out` to the screen. */
  develop(exposure, hurt, dt) {
    const r = this.renderer; this.bloom.render(r, null, this.out, dt, false);
    const f = this.finish.material.uniforms; f.uImage.value = this.out.texture; f.uExposure.value = exposure; f.uSeed.value = (this.frame * 17.3) % 911; f.uHurt.value = hurt; r.setRenderTarget(null); this.finish.render(r);
  }
}
