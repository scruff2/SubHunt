// Tileable material textures, computed on the graphics card at load time.
// Each surface has two maps: `a` = colour + height, `b` = normal xy + roughness + occlusion.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const NOISE = /* glsl */`
precision highp float; varying vec2 vUv;
vec2 h2(vec2 p) { uvec2 q = uvec2(ivec2(p) + 4096) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; uint m = (n ^ (n >> 15)) * 2246822519u; return vec2(float(n >> 8), float(m >> 8)) / 16777216.; }
float h1(vec2 p) { return h2(p).x; }
/* Everything below repeats every \`per\` cells, so the textures tile. */
float vn(vec2 p, float per) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(h1(mod(i, per)), h1(mod(i + vec2(1, 0), per)), f.x), mix(h1(mod(i + vec2(0, 1), per)), h1(mod(i + vec2(1, 1), per)), f.x), f.y); }
float fbm(vec2 p, float per, int oct) { float s = 0., a = .5; for (int i = 0; i < oct; i++) { s += a * vn(p, per); p = p * 2. + 13.; per *= 2.; a *= .5; } return s / (1. - pow(.5, float(oct))); }
float ridge(vec2 p, float per, int oct) { float s = 0., a = .5; for (int i = 0; i < oct; i++) { s += a * (1. - abs(vn(p, per) * 2. - 1.)); p = p * 2. + 7.; per *= 2.; a *= .5; } return s / (1. - pow(.5, float(oct))); }
/* x: nearest cell distance, y: distance to the border between cells, zw: cell random */
vec4 cells(vec2 p, float per) { vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; vec2 id = vec2(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec2 c = mod(i + g, per); vec2 o = h2(c); float d = length(g + .1 + .8 * o - f);
    if (d < a) { b = a; a = d; id = h2(c + 77.); } else b = min(b, d); }
  return vec4(a, b - a, id); }
`;

const SURFACES = {
  rock: { bump: 5.5, src: `
    vec2 w = vec2(fbm(uv * 4., 4., 5), fbm(uv * 4. + 31., 4., 5)) - .5, w2 = vec2(fbm(uv * 16., 16., 4), fbm(uv * 16. + 9., 16., 4)) - .5;
    vec2 q = uv + w * .2 + w2 * .035;
    float big = fbm(q * 4., 4., 7), rid = ridge(q * 5., 5., 7), rid2 = ridge(q * 14. + 3., 14., 5), fine = fbm(uv * 60., 60., 4);
    float ledge = big * 7. + rid * 1.5, step1 = floor(ledge) + smoothstep(.55, 1., fract(ledge));
    float cr = cells(q * 4., 4.).y, crack = mix(1., smoothstep(.0, .035, cr), smoothstep(.48, .62, fbm(uv * 5. + 70., 5., 3)));
    h = (step1 / 8.5 * .34 + rid * .3 + rid2 * .2 + fine * .16) * mix(.75, 1., crack);
    col = mix(vec3(.1, .095, .088), vec3(.36, .33, .285), smoothstep(.32, .74, h));
    col = mix(col, vec3(.21, .155, .1), .5 * smoothstep(.5, .7, fbm(uv * 6. + 9., 6., 5)));
    float algae = smoothstep(.46, .68, fbm(uv * 8. + 40., 8., 6) + (h - .5) * .35);
    col = mix(col, vec3(.1, .105, .045) * (.5 + fine), algae * .7);
    float pink = smoothstep(.6, .66, fbm(uv * 12. + 90. + w2, 12., 6)); col = mix(col, vec3(.34, .165, .19) * (.5 + fine), pink * .65);
    float pale = smoothstep(.66, .7, fbm(uv * 17. + 20., 17., 5)); col = mix(col, vec3(.42, .4, .32) * (.6 + .7 * fine), pale * .6);
    vec4 b = cells(uv * 58., 58.); float barn = step(.93, b.z) * smoothstep(.32, .2, b.x); h += barn * .06 * smoothstep(.04, .18, b.x); col = mix(col, vec3(.5, .48, .42), barn * .6);
    col *= mix(.6, 1., crack); rough = .94 - .14 * algae;` },
  sand: { bump: 2.3, src: `
    float w = fbm(uv * 3., 3., 4) - .5, w2 = fbm(uv * 7. + 5., 7., 3) - .5;
    float ph = 6.28318 * (uv.y * 11. + uv.x * 2. + w * 2.6 + w2 * .7), s = sin(ph + .45 * cos(ph));
    float amp = smoothstep(.25, .65, fbm(uv * 4. + 60., 4., 3));
    float grain = vn(uv * 512., 512.), g2 = vn(uv * 230., 230.);
    h = .5 + s * .17 * mix(.35, 1., amp) + w * .3 + grain * .035 + g2 * .03;
    col = mix(vec3(.47, .4, .29), vec3(.7, .62, .48), smoothstep(.25, .8, h) * .8 + .2 * grain);
    col *= .82 + .3 * grain * g2 + .12 * fbm(uv * 13., 13., 3);
    vec4 c = cells(uv * 60., 60.); float shell = step(.93, c.z) * smoothstep(.22, .12, c.x); col = mix(col, mix(vec3(.82, .78, .7), vec3(.2, .16, .13), step(.5, c.w)), shell * .85); h += shell * .06;
    rough = .96;` },
  crust: { bump: 4.4, src: `
    vec2 w = vec2(fbm(uv * 6., 6., 5), fbm(uv * 6. + 11., 6., 5)) - .5, w2 = vec2(fbm(uv * 22., 22., 4), fbm(uv * 22. + 5., 22., 4)) - .5;
    vec2 q = uv + w * .24 + w2 * .03; float fine = fbm(uv * 70., 70., 3);
    vec4 c = cells(q * 7., 7.), k = cells(uv * 26. + w * 3., 26.), p = cells(uv * 96., 96.);
    float turf = fbm(q * 9. + 50., 9., 6), live = smoothstep(.42, .56, fbm(uv * 7. + 30. + w * 2., 7., 6));
    float knob = 1. - smoothstep(.0, .75, k.x), pol = smoothstep(.42, .12, p.x), knobby = step(.45, c.w);
    h = turf * .5 + live * .1 + live * mix(.05, .26 * knob, knobby) + pol * .05 * live + fine * .14;
    vec3 t = c.z < .28 ? vec3(.36, .25, .115) : c.z < .5 ? vec3(.24, .25, .1) : c.z < .64 ? vec3(.31, .17, .23) : c.z < .8 ? vec3(.4, .205, .13) : vec3(.3, .29, .2);
    vec3 dead = mix(vec3(.14, .135, .075), vec3(.31, .27, .2), smoothstep(.35, .7, turf)) * (.65 + .7 * fine);
    col = mix(dead, t * (.62 + .75 * h) * (.8 + .4 * fine) + t * pol * .35, live * .85);
    float pink = smoothstep(.6, .67, fbm(uv * 13. + 80., 13., 5)); col = mix(col, vec3(.36, .18, .22) * (.5 + fine), pink * .6);
    rough = .88 - .12 * live;` },
};

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

function draw(renderer, size, fragmentShader, uniforms = {}, mip = true) {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false,
    generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: mip ? 8 : 1,
  });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader, fragmentShader: NOISE + fragmentShader, uniforms, depthTest: false }));
  renderer.setRenderTarget(rt); quad.render(renderer); renderer.setRenderTarget(null);
  quad.material.dispose(); quad.dispose();
  return rt.texture;
}

export function makeTextures(renderer, size = 1024) {
  const out = {};
  for (const [name, s] of Object.entries(SURFACES)) {
    const body = `void surface(vec2 uv, out vec3 col, out float h, out float rough) { ${s.src} }`;
    const a = draw(renderer, size, `${body} void main() { vec3 c; float h, r; surface(vUv, c, h, r); gl_FragColor = vec4(max(c, 0.), h); }`);
    const b = draw(renderer, size, `uniform sampler2D tA; ${body}
      void main() { vec3 c; float h, r; surface(vUv, c, h, r); float e = 1. / ${size}.;
        float dx = texture2D(tA, vUv + vec2(e, 0.)).a - texture2D(tA, vUv - vec2(e, 0.)).a, dy = texture2D(tA, vUv + vec2(0., e)).a - texture2D(tA, vUv - vec2(0., e)).a;
        vec3 n = normalize(vec3(-dx * ${(s.bump * size / 128).toFixed(3)}, -dy * ${(s.bump * size / 128).toFixed(3)}, 2.));
        float wide = (textureLod(tA, vUv, 4.).a + textureLod(tA, vUv, 5.5).a) * .5;
        gl_FragColor = vec4(n.xy, r, clamp(1. + (h - wide) * 3.2, .25, 1.)); }`, { tA: { value: a } });
    out[name] = { a, b };
  }
  // Bright webs where light is focused: thin lines along warped cell borders.
  out.caustic = draw(renderer, 512, `void main() { vec2 w = vec2(fbm(vUv * 5., 5., 3), fbm(vUv * 5. + 21., 5., 3)) - .5; vec2 q = vUv + w * .13;
    float a = cells(q * 7., 7.).y, b = cells(q * 12. + 5., 12.).y; float c = pow(1. - smoothstep(0., .5, a), 5.) + .45 * pow(1. - smoothstep(0., .5, b), 5.); gl_FragColor = vec4(vec3(c + .05), 1.); }`);
  return out;
}

// ---- cut-out plants and corals, drawn as branching strokes ----------------------

function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); paint(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function makeCutouts(rand) {
  const fan = canvasTexture(512, 512, (g, w, h) => {
    g.lineCap = 'round';
    const grow = (x, y, a, len, wide, n) => {
      const x2 = x + Math.cos(a) * len, y2 = y - Math.sin(a) * len;
      const v = 150 + rand() * 90; g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = wide; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + x2) / 2 + (rand() - .5) * len * .3, (y + y2) / 2, x2, y2); g.stroke();
      if (n <= 0 || Math.hypot(x2 - w / 2, y2 - h * .55) > w * .47) return;
      const k = rand() < .82 ? 2 : 3;
      for (let i = 0; i < k; i++) grow(x2, y2, a + (i - (k - 1) / 2) * (.42 + rand() * .3) + (rand() - .5) * .18, len * (.84 + rand() * .14), Math.max(1.7, wide * .8), n - 1);
    };
    for (const a of [1.57, 1.15, 2.0]) grow(w / 2, h - 2, a, 66, 13, 9);
  });
  // One wrinkled blade on the left four fifths, stem and gas bulb colours on the right.
  const kelp = canvasTexture(256, 512, (g, w, h) => {
    const W = w * .8, base = g.createLinearGradient(0, h, 0, 0); base.addColorStop(0, '#54461a'); base.addColorStop(.25, '#6f5e20'); base.addColorStop(.75, '#7f6e28'); base.addColorStop(1, '#9a8a3e'); g.fillStyle = base; g.fillRect(0, 0, W, h);
    for (let i = 0; i < 210; i++) {      // corrugations run along the blade and wander
      let x = rand() * W, y = rand() * h * 1.1; const light = rand() < .5, len = 40 + rand() * 150; g.strokeStyle = light ? `rgba(190,168,88,${.12 + rand() * .22})` : `rgba(48,32,6,${.14 + rand() * .26})`; g.lineWidth = 1.5 + rand() * 5; g.beginPath(); g.moveTo(x, y);
      for (let d = 0; d < len; d += 14) { x += (rand() - .5) * 11; y -= 14; g.lineTo(x, y); } g.stroke();
    }
    for (let i = 0; i < 9; i++) { const cx = rand() * W, cy = rand() * h * .8; for (let k = 0; k < 16; k++) { g.fillStyle = `rgba(206,204,176,${.1 + rand() * .25})`; g.beginPath(); g.arc(cx + (rand() - .5) * 34, cy + (rand() - .5) * 44, 1 + rand() * 4, 0, 7); g.fill(); } }   // crusts of tiny animals
    for (const [x, k] of [[0, 1], [W, -1]]) { const e = g.createLinearGradient(x, 0, x + 26 * k, 0); e.addColorStop(0, 'rgba(172,150,70,.6)'); e.addColorStop(1, 'rgba(172,150,70,0)'); g.fillStyle = e; g.fillRect(Math.min(x, x + 26 * k), 0, 26, h); }
    const stem = g.createLinearGradient(0, h, 0, 0); stem.addColorStop(0, '#85703a'); stem.addColorStop(.7, '#96803e'); stem.addColorStop(.8, '#b4933e'); stem.addColorStop(1, '#c2a24a'); g.fillStyle = stem; g.fillRect(W, 0, w - W, h);
  });
  const grass = canvasTexture(256, 256, (g, w, h) => {
    for (let i = 0; i < 80; i++) {
      const x = w * (.5 + (rand() - .5) * .84), lean = (rand() - .5) * 80, tall = h * (.25 + rand() * .68), b = 1.6 + rand() * 1.6, k = .7 + rand() * .45;
      g.fillStyle = `rgb(${150 * k | 0},${160 * k | 0},${84 * k | 0})`; g.beginPath(); g.moveTo(x - b, h); g.quadraticCurveTo(x - b * .7 + lean * .2, h - tall * .6, x + lean, h - tall); g.quadraticCurveTo(x + b * .7 + lean * .2, h - tall * .6, x + b, h); g.fill();
    }
  });
  return { fan, kelp, grass };
}
