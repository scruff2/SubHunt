// All sound is synthesised, so there is nothing to download.
export class Sound {
  constructor() { this.muted = localStorage.getItem('subhunt-muted') === '1'; }
  start() {
    if (this.ctx) return this.ctx.resume();
    const c = (this.ctx = new AudioContext()); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8;
    const lim = c.createDynamicsCompressor(); this.out.connect(lim).connect(c.destination);
    // Long, dark echo: a synthetic impulse response.
    const len = c.sampleRate * 3.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.22; d[i] = lp * (1 - i / len) ** 2.6; } }
    this.echo = c.createConvolver(); this.echo.buffer = ir; const wet = c.createGain(); wet.gain.value = 0.9; this.echo.connect(wet).connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const n = this.noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    // Sea ambience and machinery run continuously.
    this.sea = this.loop(150, 0.09); this.flow = this.loop(420, 0);
    this.motor = c.createGain(); this.motor.gain.value = 0; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 210; this.motor.connect(lp).connect(this.out);
    this.hum = [1, 1.503, 2.01].map((k) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 34 * k; const g = c.createGain(); g.gain.value = 0.3 / k; o.connect(g).connect(this.motor); o.start(); return { o, k }; });
    const beat = c.createOscillator(), depth = c.createGain(); depth.gain.value = 0.05; beat.connect(depth).connect(this.motor.gain); beat.start(); this.blade = { beat, depth };
  }
  loop(freq, level) { const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = level; s.connect(f).connect(g).connect(this.out); s.start(); return g; }
  toggle() { this.muted = !this.muted; localStorage.setItem('subhunt-muted', this.muted ? '1' : '0'); if (this.out) this.out.gain.value = this.muted ? 0 : 0.8; return this.muted; }

  engine(speed) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = Math.min(1, Math.abs(speed) / 15.4), set = (p, x) => p.setTargetAtTime(x, t, 0.25);
    set(this.motor.gain, 0.03 + v * 0.17); for (const h of this.hum) set(h.o.frequency, (30 + v * 46) * h.k); set(this.blade.beat.frequency, 1.2 + v * 10); set(this.blade.depth.gain, v * 0.09); set(this.flow.gain, v * v * 0.16);
  }
  tone(freq, to, dur, level, type = 'sine', echo = 0.5, delay = 0) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g); g.connect(this.out);
    if (echo) { const s = c.createGain(); s.gain.value = echo; g.connect(s).connect(this.echo); } o.start(t); o.stop(t + dur + 0.05);
  }
  burst(freq, to, dur, level, echo = 0.5, q = 0.7) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f).connect(g).connect(this.out); if (echo) { const e = c.createGain(); e.gain.value = echo; g.connect(e).connect(this.echo); } s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  ping(own) { this.tone(own ? 1180 : 930, own ? 1150 : 900, own ? 1.1 : 1.5, own ? 0.2 : 0.32, 'sine', 1.4); }
  echoBack() { this.tone(1160, 1140, 0.5, 0.16, 'sine', 1.2, 0.35); }
  launch() { this.burst(1500, 160, 0.9, 0.5); this.tone(120, 45, 0.5, 0.4); }
  boom(distance) { const k = Math.exp(-distance / 260); this.burst(260 + 1500 * k * k, 40, 1.2 + 1.8 * k, 0.12 + 1.1 * k, 1); this.tone(75, 24, 1.1, 0.1 + 0.9 * k); }
  hit() { this.burst(900, 70, 0.8, 1); for (const f of [83, 131, 207]) this.tone(f, f * 0.93, 1.6, 0.16, 'triangle', 0.9); }
  bump() { this.burst(380, 60, 0.5, 0.7); this.tone(96, 70, 0.8, 0.25, 'triangle', 0.8); }
  sand() { this.burst(900, 240, 1.6, 0.4, 0.3); this.tone(58, 40, 1.2, 0.3); }
  alarm() { this.tone(740, 740, 0.13, 0.11, 'square', 0.15); this.tone(590, 590, 0.13, 0.11, 'square', 0.15, 0.16); }
  creak() { this.tone(70 + Math.random() * 60, 48 + Math.random() * 30, 1.3, 0.16, 'sawtooth', 1.2); }
  contact() { this.tone(520, 520, 0.09, 0.09, 'sine', 0.5); }
  mast(up) { this.tone(up ? 90 : 130, up ? 130 : 90, 0.9, 0.12, 'triangle', 0.3); }
  radio() { [880, 880, 1175, 880].forEach((f, i) => this.tone(f, f, 0.07, 0.09, 'sine', 0.2, i * 0.13)); }
  supply() { [392, 523, 659].forEach((f, i) => this.tone(f, f, 0.35, 0.1, 'triangle', 0.5, i * 0.1)); }
  klaxon() { for (let i = 0; i < 2; i++) this.tone(310, 420, 0.42, 0.13, 'sawtooth', 0.4, i * 0.55); }
}
