// The passive sonar station: the waterfall, and the sound the crew are listening to.
import { deg } from './hud.js';
import { Plot } from './plot.js';

const $ = (s) => document.querySelector(s), FACE = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", sans-serif', ROWS = 300, STEP = 0.4;
const WHO = { sub: 'Submarine', whale: 'Whale', destroyer: 'Destroyer', freighter: 'Freighter', torpedo: 'Torpedo', mate: 'Your partner' }, PACE = ['stopped', 'moving slowly', 'at half speed', 'moving fast'];
// From silence to loud: deep water, teal, then nearly white.
const INK = [[0, 2, 14, 20], [0.16, 5, 40, 48], [0.4, 18, 112, 108], [0.68, 122, 214, 178], [1, 246, 255, 238]], SHADES = Array.from({ length: 36 }, (_, i) => { const v = i / 35; let k = 1; while (v > INK[k][0]) k++; const a = INK[k - 1], b = INK[k], t = (v - a[0]) / (b[0] - a[0]); return [1, 2, 3].map((j) => a[j] + (b[j] - a[j]) * t); });
const roundTo = (v, n) => Math.round(v / n) * n;

export class Station {
  constructor(net) {
    this.net = net; this.open = false; this.plot = new Plot(); this.sheet = document.createElement('canvas'); this.pen = null; this.cv = $('#fall'); this.beat = $('#beat'); this.clear();
    const at = (e) => { const r = this.cv.getBoundingClientRect(); return (((e.clientX - r.left) / r.width) * 360 + 180) % 360; };
    this.cv.onpointerdown = (e) => { this.point(at(e)); e.preventDefault(); }; this.cv.onpointermove = (e) => { this.over = at(e); }; this.cv.onpointerleave = () => { this.over = null; };
  }
  clear() { this.sheet.width = 1; this.pen = null; this.beam = null; this.n = null; this.plot.clear(); this.fix = null; this.level = null; this.over = null; }
  toggle(on = !this.open) { this.open = on; $('#station').hidden = !on; document.body.classList.toggle('listening', on); }
  /** Puts the headphones on a compass bearing. */
  point(d) { this.net.send({ t: 'listen', b: (-d * Math.PI) / 180 }); this.asked = d; this.plot.clear(); this.fix = null; this.n = null; }

  /** What the server says we can hear; `s` is our own boat. */
  hear(m, s) {
    if (!m.wf) return; const n = m.wf.length;
    if (!this.pen) { this.sheet.width = n; this.sheet.height = ROWS; this.pen = this.sheet.getContext('2d', { willReadFrequently: false }); this.pen.fillStyle = '#020e14'; this.pen.fillRect(0, 0, n, ROWS); this.row = this.pen.createImageData(n, 1); }
    this.pen.drawImage(this.sheet, 0, 1); for (let i = 0; i < n; i++) { const c = SHADES[parseInt(m.wf[(i + n / 2) % n], 36)], o = i * 4; for (let k = 0; k < 3; k++) this.row.data[o + k] = c[k]; this.row.data[o + 3] = 255; } this.pen.putImageData(this.row, 0, 0);      // north in the middle
    const b = (this.beam = m.bm ?? null); if (!b) { this.level = null; return; } this.asked = null;
    this.level = Array.from(b.s, (c) => parseInt(c, 36) / 35).map((v, i) => { const was = this.level?.[i] ?? v; return was + (v - was) * 0.35; });
    if (b.n !== this.n) { this.n = b.n; this.plot.clear(); this.fix = null; } if (!b.n) return;
    if (b.q >= 0.3) this.plot.add(m.k / 30, s.x, s.z, b.b, 0.022 / Math.sqrt(Math.max(0.3, Math.min(4, b.q)))); if (m.k % 30 === 0) this.fix = this.plot.solve(m.k / 30, b.w);
  }

  /** The worked-out position, for the scope and the chart: { x, z, r }. */
  get mark() { const f = this.beam?.n && this.fix; return f ? { x: f.x, z: f.z, r: Math.max(18, f.err), w: this.beam.w } : null; }
  /** What comes through the headphones, for Sound.frame. */
  get sound() { const b = this.beam; if (!this.open || !b) return null; let top = 0; this.level.forEach((v, i) => { if (v > this.level[top] + 0.02) top = i; }); return { tone: b.t, beat: this.level[top] > 0.28 ? (top + 0.5) * STEP : 0, on: !!b.n }; }

  words(s) {
    const b = this.beam, fast = Math.abs(s.speed) > 8.7; if (!b) return ['Pick a trace', 'Click a bright line to listen to it.', fast ? 'Slow down to hear more.' : ''];
    const at = `${String(Math.round(deg(b.b)) % 360).padStart(3, '0')}°`; if (!b.n) return [at, 'Nothing clear on this bearing.', fast ? 'Slow down to hear more.' : 'Click a bright line to listen to it.'];
    const who = b.w ? WHO[b.w] + (b.v === undefined ? '' : `, ${PACE[b.v]}`) : b.q === 0 ? 'Trace lost' : b.q < 0.45 ? 'Too faint to name' : 'Listening…', d = this.fix && Math.hypot(this.fix.x - s.x, this.fix.z - s.z);
    return [at, who, b.q === 0 ? '' : this.fix ? `About ${roundTo(d, 10)} m away, give or take ${Math.max(10, roundTo(this.fix.err, 10))}` : b.w === 'torpedo' || b.w === 'mate' ? '' : Math.abs(s.speed) < 1 ? 'Get moving to work out how far.' : 'Distance not known yet. Steer across the bearing, then turn.'];
  }

  draw(s) {
    if (!this.open) return; const now = performance.now(); if (now < (this.next ?? 0)) return; this.next = now + 50;
    const [at, who, far] = this.words(s); for (const [id, t] of [['#heardAt', at], ['#heardWho', who], ['#heardFar', far]]) if ($(id).textContent !== t) $(id).textContent = t; $('#heardWho').className = this.beam?.w === 'torpedo' ? 'bad' : '';
    const cv = this.cv, r = cv.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * k), H = Math.round(r.height * k); if (!W) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d'), top = 24 * k, X = (d) => (((((d + 180) % 360) + 360) % 360) / 360) * W; g.fillStyle = '#020e14'; g.fillRect(0, 0, W, H); if (this.pen) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(this.sheet, 0, top, W, H - top); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; for (let d = -180; d < 180; d += 15) { const x = X(d), big = d % 45 === 0; g.fillStyle = big ? 'rgba(236,231,216,.95)' : 'rgba(206,226,222,.4)'; if (big && d > -180) { g.font = `600 ${13 * k}px ${FACE}`; g.fillText({ '-135': 'SW', '-90': 'W', '-45': 'NW', 0: 'N', 45: 'NE', 90: 'E', 135: 'SE' }[d], x, 9 * k); } g.fillRect(x - k / 2, top - (big ? 6 : 4) * k, k, (big ? 6 : 4) * k); }
    const line = (d, c, w, dash) => { g.strokeStyle = c; g.lineWidth = w * k; g.setLineDash(dash ?? []); g.beginPath(); g.moveTo(X(d), top); g.lineTo(X(d), H); g.stroke(); g.setLineDash([]); }, head = deg(s.yaw);
    // Our own bow, and the arc behind us that our propeller drowns out.
    g.fillStyle = '#ece7d8'; g.beginPath(); g.moveTo(X(head), top + 9 * k); g.lineTo(X(head) - 6 * k, top); g.lineTo(X(head) + 6 * k, top); g.fill(); line(head, 'rgba(236,231,216,.28)', 1, [3 * k, 5 * k]);
    g.font = `400 ${11 * k}px ${FACE}`; g.fillStyle = 'rgba(206,226,222,.6)'; const back = X(head + 180); g.fillText('astern', Math.max(20 * k, Math.min(W - 20 * k, back)), H - 9 * k);
    if (this.over !== null && this.over !== undefined) { line(this.over, 'rgba(237,168,58,.4)', 1); const x = X(this.over); g.fillStyle = 'rgba(255,214,150,.9)'; g.textAlign = x > W - 40 * k ? 'right' : 'left'; g.fillText(`${String(Math.round(this.over) % 360).padStart(3, '0')}°`, x + (x > W - 40 * k ? -6 : 6) * k, H - 24 * k); }
    const aim = this.asked ?? (this.beam ? deg(this.beam.b) : null); if (aim !== null) { const x = X(aim); g.fillStyle = '#eda83a'; g.beginPath(); g.moveTo(x, top + 1); g.lineTo(x - 6 * k, top - 9 * k); g.lineTo(x + 6 * k, top - 9 * k); g.fill(); for (const o of [-7, 7]) { g.strokeStyle = 'rgba(237,168,58,.75)'; g.lineWidth = k; g.beginPath(); g.moveTo(x + o * k, top); g.lineTo(x + o * k, H); g.stroke(); } }
    this.drawBeat(k);
  }

  /** The beat of the propeller: slow on the left, fast on the right. Each kind of ship has its own pattern of lines. */
  drawBeat(k) {
    const cv = this.beat, r = cv.getBoundingClientRect(), W = Math.round(r.width * k), H = Math.round(r.height * k); if (!W) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d'); g.fillStyle = '#020e14'; g.fillRect(0, 0, W, H); const L = this.level; if (!L) return;
    const w = W / L.length; L.forEach((v, i) => { const h = v * (H - 6 * k), c = SHADES[Math.min(35, Math.round((0.25 + v * 0.75) * 35))]; g.fillStyle = `rgb(${c.map(Math.round)})`; g.fillRect(i * w + k * 0.5, H - h, Math.max(1, w - k), h); });
  }
}
