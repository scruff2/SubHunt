// All sound is synthesised, except the sonar operator's voice (public/sound).
// Small speakers play almost nothing below 250 Hz, so every deep sound here also has a part above that.
const VOICE = 0.48, LEVELS = { full: 0.9, low: 0.35, off: 0 }, rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Sound {
  constructor() { const v = localStorage.getItem('subhunt-sound'); this.volume = v in LEVELS ? v : localStorage.getItem('subhunt-muted') === '1' ? 'off' : 'full'; this.wait = 0; }

  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext()), node = (kind, o) => { const n = c['create' + kind](); for (const k in o) n[k].value = o[k]; return n; }; this.node = node;
    this.out = node('Gain', { gain: LEVELS[this.volume] }); const soft = c.createWaveShaper(); soft.curve = Float32Array.from({ length: 2049 }, (_, i) => 0.95 * Math.tanh((i / 1024 - 1) * 3)); // rounds off peaks instead of crackling
    this.out.connect(node('DynamicsCompressor', { threshold: -12, ratio: 8, attack: 0.004, release: 0.3 })).connect(node('Gain', { gain: 1 / 3 })).connect(soft).connect(c.destination);
    // Long, dark echo: a synthetic impulse response.
    const len = c.sampleRate * 3.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.22; d[i] = lp * (1 - i / len) ** 2.6; } }
    this.echo = c.createConvolver(); this.echo.buffer = ir; this.echo.connect(node('Gain', { gain: 0.9 })).connect(this.out);
    // Overdrive gives deep thumps the overtones that let a small speaker suggest them.
    this.grit = node('Gain', { gain: 1 }); const shape = c.createWaveShaper(); shape.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3)); this.grit.connect(shape).connect(node('BiquadFilter', { frequency: 1500 })).connect(node('Gain', { gain: 0.6 })).connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const n = this.noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    // These run all the time; frame() sets how loud they are, and they fade out by themselves if it stops being called.
    this.bed = node('Gain', { gain: 1 }); this.bed.connect(this.out);
    this.sea = this.loop('lowpass', 480, 0.4, 0.07); this.flow = this.loop('bandpass', 650, 0.5); this.valve = this.loop('bandpass', 1400, 0.6);
    const swell = node('Oscillator', { frequency: 0.11 }); swell.connect(node('Gain', { gain: 0.02 })).connect(this.sea.g.gain); swell.start();
    this.motor = node('Gain', { gain: 0 }); this.tract = node('BiquadFilter', { frequency: 500 }); this.motor.connect(this.tract).connect(this.bed);
    this.hum = [1, 1.503, 2.01, 6.02].map((k) => { const o = node('Oscillator', { frequency: 34 * k }); o.type = 'sawtooth'; o.connect(node('Gain', { gain: k > 5 ? 0.1 : 0.3 / k })).connect(this.motor); o.start(); return { o, k }; });
    this.leak = this.loop('highpass', 2100, 0.6); this.storm = this.loop('lowpass', 260, 0.5); this.rain = this.loop('highpass', 3800, 0.4);
    this.screw = this.propeller(720); this.enemy = this.propeller(900);
    // The sonar operator's headphones: low, middling and high noise, all beating together.
    const chop = node('Gain', { gain: 0.6 }), beat = node('Oscillator', { frequency: 2 }), depth = node('Gain', { gain: 0 }), out = node('Gain', { gain: 0 }); beat.connect(depth).connect(chop.gain); beat.start(); chop.connect(out).connect(this.bed);
    this.phones = { beat, depth, out, bands: [[260, 1.6], [820, 1.1], [2700, 1.3]].map(([f, q]) => { const l = this.loop('bandpass', f, q); l.pan.disconnect(); l.pan.connect(chop); return l; }) };
    this.fish = [0, 1, 2].map(() => {   // torpedo motors
      const g = node('Gain', { gain: 0 }), pan = node('StereoPanner'), os = [1, 1.51, 2.98].map((k, i) => { const o = node('Oscillator', { frequency: 620 * k }); o.type = 'sawtooth'; o.connect(node('Gain', { gain: [0.4, 0.25, 0.12][i] })).connect(g); o.start(); return { o, k }; });
      g.connect(node('BiquadFilter', { frequency: 2600 })).connect(pan).connect(this.bed); return { g, pan, os };
    });
  }

  loop(type, frequency, Q, level = 0) {
    const s = this.ctx.createBufferSource(), f = this.node('BiquadFilter', { frequency, Q }), g = this.node('Gain', { gain: level }), pan = this.node('StereoPanner');
    f.type = type; s.buffer = this.noise; s.loop = true; s.connect(f).connect(g).connect(pan).connect(this.bed); s.start(0, Math.random()); return { f, g, pan };
  }
  /** Blades beating the water: noise that swells and fades as each one passes. */
  propeller(freq) {
    const p = this.loop('bandpass', freq, 0.8), chop = this.node('Gain', { gain: 0.5 }), beat = this.node('Oscillator', { frequency: 2 });
    p.f.disconnect(); p.f.connect(chop).connect(p.g); beat.connect(this.node('Gain', { gain: 0.5 })).connect(chop.gain); beat.start(); return { ...p, beat };
  }
  next() {
    this.volume = { full: 'low', low: 'off', off: 'full' }[this.volume]; localStorage.setItem('subhunt-sound', this.volume);
    this.start(); this.out.gain.value = LEVELS[this.volume]; this.ping(true);
  }

  /** Sets every continuous sound from what is happening now; pass null when no match is on. */
  frame(s, dt) {
    if (!this.ctx || (this.wait -= dt) > 0) return; this.wait = 0.05;
    const t = this.ctx.currentTime, set = (p, x, ease = 0.2) => p.setTargetAtTime(x, t, ease), v = s ? clamp(Math.abs(s.speed) / 15.4, 0, 1) : 0, turn = s ? clamp(Math.abs(s.speed) / 3 - 0.05, 0, 1) : 0;
    // A hidden or covered window stops drawing, sometimes without telling the page. Without this the last sounds would play on for ever.
    const bed = this.bed.gain; bed.cancelScheduledValues(t); bed.setTargetAtTime(1, t, 0.1); bed.setTargetAtTime(0, t + 0.8, 0.25);
    // At the listening station our own machinery is kept out of the headphones.
    const ear = s?.beam, own = ear ? 0.35 : 1, ph = this.phones; set(ph.out.gain, ear ? 1.35 : 0, 0.15); if (ear) { ph.bands.forEach((l, i) => set(l.g.gain, ear.tone[i] * [1.25, 0.8, 0.5][i], 0.15)); set(ph.depth.gain, ear.beat ? 0.4 : 0, 0.3); if (ear.beat) set(ph.beat.frequency, ear.beat, 0.4); }
    set(this.motor.gain, own * (!s ? 0 : 0.035 + turn * 0.115 + v * 0.2)); set(this.tract.frequency, 620 + v * 1000); for (const h of this.hum) set(h.o.frequency, (32 + v * 44) * h.k);
    set(this.screw.g.gain, own * turn * (0.03 + v * 0.42)); set(this.screw.beat.frequency, 0.8 + v * 6.5); set(this.flow.g.gain, v * v * 0.3); set(this.flow.f.frequency, 450 + v * 700);
    // Tanks: air hisses when she blows them to rise, water rumbles in when she floods them to dive.
    set(this.valve.g.gain, !s?.valve ? 0 : s.valve > 0 ? 0.03 : 0.06, s?.valve ? 0.25 : 0.4); if (s?.valve) set(this.valve.f.frequency, s.valve > 0 ? 2300 : 750);
    // Water spurting in; and in a storm, the seas overhead, fading as she goes deeper.
    set(this.leak.g.gain, s?.leak ? 0.045 + 0.03 * Math.random() : 0, 0.12); const gale = s?.gale ? Math.exp((s.up ?? -40) / 45) : 0; set(this.storm.g.gain, gale * (0.5 + 0.35 * Math.sin(t * 0.9) * Math.sin(t * 0.37)), 0.5); set(this.rain.g.gain, gale * gale * 0.07, 0.4);
    // Below 1 she was found by ping, not by ear.
    const c = s?.contact?.q >= 1 ? s.contact : null; set(this.enemy.g.gain, c ? clamp((c.q - 0.75) * 0.34, 0.13, 0.75) * c.turn * (ear ? 0.3 : 1) : 0, 0.4); if (c) { set(this.enemy.pan.pan, c.pan); set(this.enemy.beat.frequency, s.warship ? 7 : 2.6 + c.q); }
    this.fish.forEach((f, i) => { const q = s?.torpedoes[i]; set(f.g.gain, q ? 0.42 * Math.exp(-q.d / 130) * (q.mine ? 0.7 : 1.3) : 0, 0.08); if (q) { set(f.pan.pan, q.pan, 0.08); for (const o of f.os) set(o.o.frequency, 620 * o.k * q.pitch, 0.08); } });
    if (!s) return;
    // Snapping shrimp crackle around coral, and now and then something large calls far off.
    if (Math.random() < s.reef * 0.5) this.burst(rnd(3500, 6500), 2500, 0.018, rnd(0.02, 0.09) * s.reef, { type: 'bandpass', q: 2, pan: rnd(-0.9, 0.9), echo: 0.1 });
    if (Math.random() < 0.05 / 70) this.whale();
  }

  join(node, pan, echo) { let n = node; if (pan) n = n.connect(this.node('StereoPanner', { pan: clamp(pan, -1, 1) })); n.connect(this.out); if (echo) n.connect(this.node('Gain', { gain: echo })).connect(this.echo); }
  tone(freq, to, dur, level, { type = 'sine', echo = 0.5, delay = 0, pan = 0, grit = false, attack = 0.008 } = {}) {
    if (!this.ctx) return; const t = this.ctx.currentTime + delay, o = this.node('Oscillator'); let g = this.node('Gain', { gain: 0 }); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g); if (grit) { g.connect(this.grit); g = g.connect(this.node('Gain', { gain: 0.35 })); } this.join(g, pan, echo); o.start(t); o.stop(t + dur + 0.05);
  }
  burst(freq, to, dur, level, { type = 'lowpass', q = 0.7, echo = 0.5, delay = 0, pan = 0, attack = 0.004 } = {}) {
    if (!this.ctx) return; const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.node('BiquadFilter', { Q: q }), g = this.node('Gain', { gain: 0 }); s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f).connect(g); this.join(g, pan, echo); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  /** Air breaking up into bubbles: lots of little rising chirps. */
  gurgle(count, secs, level, { delay = 0, pan = 0 } = {}) { for (let i = 0; i < count; i++) { const f = rnd(260, 1100), d = rnd(0.05, 0.13); this.tone(f, f * rnd(1.3, 2), d, level * rnd(0.3, 1), { echo: 0.25, delay: delay + secs * Math.random() ** 1.5, pan: pan + rnd(-0.25, 0.25), attack: 0.012 }); } }
  /** Steel under load: a wavering scrape ringing through the hull. */
  groan(level, { delay = 0, pan = 0, dur = rnd(1.2, 2.4), pitch = rnd(0.8, 1.3) } = {}) {
    if (!this.ctx) return; level *= 0.24; const t = this.ctx.currentTime + delay, o = this.node('Oscillator'), g = this.node('Gain', { gain: 0 }); o.type = 'sawtooth';
    const N = 24, curve = new Float32Array(N); let w = 0; for (let i = 0; i < N; i++) { w = w * 0.7 + rnd(-9, 9); curve[i] = (88 - 26 * i / N + w) * pitch; } o.frequency.setValueCurveAtTime(curve, t, dur);
    for (const [f, Q, k] of [[310, 9, 1.5], [690, 12, 1.4], [1240, 14, 0.9]]) o.connect(this.node('BiquadFilter', { frequency: f * pitch, Q })).connect(this.node('Gain', { gain: k })).connect(g);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.3); g.gain.linearRampToValueAtTime(level * 0.6, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur); this.join(g, pan, 0.8); o.start(t); o.stop(t + dur + 0.05);
  }
  clunk(level, { delay = 0, pan = 0 } = {}) { this.burst(1600, 240, 0.16, level, { echo: 0.4, delay, pan }); for (const f of [173, 412, 655]) this.tone(f, f * 0.96, 0.3, level * 0.35, { type: 'triangle', echo: 0.4, delay, pan }); }

  ping(own, pan = 0) { this.tone(own ? 1180 : 930, own ? 1150 : 900, own ? 1.1 : 1.5, own ? 0.2 : 0.26, { echo: 1.4, pan }); }
  echoBack(pan = 0) { this.tone(1160, 1140, 0.5, 0.16, { echo: 1.2, delay: 0.35, pan }); }
  /** One recorded phrase, fetched the first time it is needed. */
  clip(name) {
    this.clips ??= new Map();
    if (!this.clips.has(name)) this.clips.set(name, fetch(`sound/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((b) => this.ctx.decodeAudioData(b)).catch(() => { this.clips.delete(name); return null; }));
    return this.clips.get(name);
  }
  /** The sonar operator on the intercom: a narrow, slightly overdriven voice between two clicks. A new report cuts off the last. */
  async report(names) {
    this.hush(); if (!this.ctx || this.volume === 'off') return;
    const c = this.ctx, mine = (this.voice = {}), earliest = c.currentTime + 0.95, clips = await Promise.all(names.map((n) => this.clip(n)));
    if (this.voice !== mine || clips.includes(null) || c.currentTime > earliest + 3) return;      // too late to be of use
    const node = this.node, line = (mine.line = node('Gain', { gain: 1 })), start = Math.max(earliest, c.currentTime + 0.05); let at = start + 0.14;
    const drive = c.createWaveShaper(); drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.4) * 0.8);
    const low = node('BiquadFilter', { frequency: 420, Q: 0.8 }), high = node('BiquadFilter', { frequency: 2900, Q: 0.9 }), body = node('BiquadFilter', { frequency: 1500, Q: 0.8, gain: 5 }); low.type = 'highpass'; high.type = 'lowpass'; body.type = 'peaking';
    line.connect(low).connect(drive).connect(body).connect(high); this.join(high.connect(node('Gain', { gain: VOICE })), 0, 0.12);
    mine.sources = clips.map((b) => { const s = c.createBufferSource(); s.buffer = b; s.connect(line); s.start(at); at += b.duration + 0.16; return s; });
    const hiss = c.createBufferSource(), level = node('Gain', { gain: 0.02 }); hiss.buffer = this.noise; hiss.loop = true; hiss.connect(level).connect(line); hiss.start(start); hiss.stop(at); mine.sources.push(hiss);
    for (const t of [start, at - 0.03]) this.burst(2300, 1500, 0.035, 0.2, { type: 'bandpass', q: 1.2, echo: 0.1, delay: t - c.currentTime });
  }
  hush() { const v = this.voice; this.voice = null; if (v?.line) { v.line.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); for (const s of v.sources) s.stop(this.ctx.currentTime + 0.15); } }
  launch() { this.clunk(0.4); this.burst(2600, 350, 0.9, 0.6, { delay: 0.05 }); this.tone(150, 60, 0.5, 0.4, { grit: true, delay: 0.05 }); this.gurgle(22, 1.3, 0.09, { delay: 0.2 }); }
  /** Far blasts lose their crack and arrive later, as they do in water. */
  boom(distance, pan = 0) {
    const k = Math.exp(-distance / 260), delay = distance / 1500, at = { delay, pan };
    this.burst(700 + 4300 * k * k, 300, 0.25 + 0.3 * k, 0.12 + 1.2 * k * k, { ...at, echo: 0.8 }); this.burst(900 + 1500 * k, 150, 1.4 + 2 * k, 0.16 + 0.9 * k * k, { ...at, echo: 1 });
    this.tone(120, 34, 1.3, 0.06 + 0.84 * k * k, { ...at, grit: true }); this.gurgle(Math.round(26 * k), 2.6, 0.08 * k, { delay: delay + 0.5, pan });
  }
  hit() { this.burst(3200, 160, 0.9, 1); this.tone(110, 38, 0.8, 0.8, { grit: true }); for (const f of [183, 331, 507, 912]) this.tone(f, f * 0.95, 1.8, 0.13, { type: 'triangle', echo: 0.9 }); this.groan(0.3, { delay: 0.7 }); }
  bump() { this.burst(1500, 180, 0.6, 0.7); this.tone(120, 60, 0.6, 0.4, { grit: true }); this.groan(0.25, { delay: 0.15, dur: 0.9 }); }
  sand() { this.burst(1500, 420, 1.9, 0.45, { echo: 0.3, attack: 0.15 }); this.groan(0.14, { delay: 0.4 }); }
  alarm() { this.tone(740, 740, 0.13, 0.22, { type: 'square', echo: 0.15 }); this.tone(590, 590, 0.13, 0.22, { type: 'square', echo: 0.15, delay: 0.16 }); }
  creak() { this.groan(rnd(0.14, 0.26), { pan: rnd(-0.6, 0.6) }); if (Math.random() < 0.4) this.clunk(0.12, { delay: rnd(0.6, 1.6), pan: rnd(-0.6, 0.6) }); }
  contact(pan = 0) { this.tone(660, 660, 0.16, 0.3, { echo: 0.6, pan }); this.tone(880, 880, 0.2, 0.26, { echo: 0.6, pan, delay: 0.14 }); }
  mast(up) { this.tone(up ? 210 : 330, up ? 330 : 210, 1.1, 0.16, { type: 'triangle', echo: 0.2, attack: 0.1 }); this.burst(1100, 1500, 1.1, 0.09, { type: 'bandpass', q: 1.5, echo: 0.2, attack: 0.1 }); this.clunk(0.25, { delay: 1.1 }); }
  radio(pan = 0) { this.burst(2400, 2000, 0.8, 0.05, { type: 'bandpass', q: 1, echo: 0 }); [880, 880, 1175, 880].forEach((f, i) => this.tone(f, f, 0.1, 0.24, { echo: 0.2, delay: 0.1 + i * 0.13, pan })); }
  supply() { this.clunk(0.3); this.clunk(0.25, { delay: 0.35 }); this.burst(1800, 2600, 1.2, 0.1, { type: 'bandpass', echo: 0.3, delay: 0.2, attack: 0.3 }); }
  klaxon() { for (let i = 0; i < 2; i++) this.tone(310, 420, 0.42, 0.18, { type: 'sawtooth', echo: 0.4, delay: i * 0.55 }); }
  loaded() { this.clunk(0.7); this.burst(1200, 600, 0.35, 0.35, { delay: 0.18 }); }
  mine() { this.clunk(0.7); this.gurgle(18, 0.9, 0.16, { delay: 0.1 }); }
  decoy() { this.burst(3200, 1100, 1.8, 0.24, { type: 'bandpass', attack: 0.05 }); this.gurgle(40, 2.2, 0.08); }
  sinking(distance, pan = 0) { const k = Math.exp(-distance / 300); this.gurgle(110, 8, 0.07 + 0.12 * k, { delay: 0.4, pan }); this.burst(900, 320, 7, 0.08 + 0.2 * k, { type: 'bandpass', delay: 0.8, pan, attack: 1.5 }); for (const delay of [1.2, 4.4, 6.3, 8.5]) this.groan(0.1 + 0.3 * k, { delay, pan, dur: 2.2, pitch: rnd(0.65, 1) }); }
  settle(distance, pan = 0) { const k = Math.exp(-distance / 260); this.burst(700, 130, 1.6, 0.15 + 0.5 * k, { pan }); this.tone(105, 40, 0.8, 0.1 + 0.4 * k, { grit: true, pan }); this.groan(0.08 + 0.2 * k, { delay: 0.3, pan }); }
  /** A pipe lets go, the steering gear jams, or the electrics spit. */
  damage(kind) { if (kind === 'leak') { this.burst(4200, 1600, 1.6, 0.4, { type: 'highpass', echo: 0.2 }); this.gurgle(26, 1.5, 0.09); } else if (kind === 'jam') { this.clunk(0.6); this.groan(0.32, { delay: 0.1, dur: 1.4, pitch: 1.5 }); } else for (let i = 0; i < 9; i++) this.burst(rnd(3000, 7000), 1500, 0.04, rnd(0.1, 0.3), { type: 'bandpass', q: 1.5, delay: rnd(0, 0.9) ** 1.4, echo: 0.1 }); }
  mended() { this.clunk(0.28); this.tone(520, 520, 0.12, 0.14, { delay: 0.25, echo: 0.2 }); this.tone(780, 780, 0.16, 0.13, { delay: 0.38, echo: 0.2 }); }
  /** Someone knocking on a hull, three slow and three quick. */
  tapping(level, pan) { [0, 0.55, 1.1, 1.75, 2, 2.25].forEach((delay) => { for (const f of [410, 987, 1630]) this.tone(f, f * 0.98, 0.28, level * 0.3, { type: 'triangle', echo: 1.1, delay, pan }); this.burst(2400, 900, 0.05, level * 0.5, { delay, pan, echo: 0.6 }); }); }
  splash(distance, pan) { const k = Math.exp(-distance / 260); this.burst(1500, 420, 0.5, 0.1 + 0.4 * k, { pan, echo: 0.4 }); this.gurgle(14, 1.1, 0.03 + 0.09 * k, { pan, delay: 0.1 }); }
  shoal(pan) { for (let i = 0; i < 7; i++) this.burst(rnd(900, 1900), 700, 0.09, 0.11, { type: 'bandpass', q: 1, delay: i * 0.055 + rnd(0, 0.03), pan, echo: 0.3 }); }
  scope(up) { this.tone(up ? 160 : 230, up ? 230 : 160, 0.8, 0.13, { type: 'triangle', echo: 0.15, attack: 0.08 }); this.clunk(0.2, { delay: 0.8 }); }
  treasure() { [660, 880, 1108, 1320].forEach((f, i) => this.tone(f, f, 0.5, 0.12, { delay: i * 0.09, echo: 0.8 })); }
  whale() { const f = rnd(260, 380), pan = rnd(-0.8, 0.8); this.tone(f, f * 1.5, 1.8, 0.035, { echo: 2.2, attack: 0.7, pan }); this.tone(f * 1.45, f * 0.8, 2.4, 0.03, { echo: 2.2, attack: 0.8, delay: 2.1, pan }); }
}
