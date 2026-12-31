// Instruments: compass, sonar scope, gauges, alerts and the chart.
import { TREASURE, MISSIONS } from '../shared/options.js';
import { ORDERS, RULES, HULLS, settledYaw, stoppingDistance, forward, mastBlock } from '../shared/sim.js';
import { HALF, LIMIT, CRUSH } from '../shared/world.js';
import { lengthOf } from '../shared/ships.js';

const $ = (s) => document.querySelector(s);
const FACE = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", sans-serif';
export const deg = (yaw) => ((-yaw * 180) / Math.PI % 360 + 360) % 360;       // compass bearing from a world angle
const RANGE = 300, GRID = 96, POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const point = (yaw) => POINTS[Math.round(deg(yaw) / 45) % 8];
const DAMAGE = [['Leak', 'leak'], ['Rudder jammed', 'jam'], ['Electrics out', 'power']];

export class Hud {
  constructor() {
    this.compass = $('#compass').getContext('2d'); this.scope = $('#scope').getContext('2d'); this.timed = []; this.held = new Map(); this.marks = new Map(); this.next = 0;
    this.patch = document.createElement('canvas'); this.patch.width = this.patch.height = GRID; this.patchCtx = this.patch.getContext('2d'); this.patchData = this.patchCtx.createImageData(GRID, GRID);
    $('#telegraph').replaceChildren(...ORDERS.map((o) => Object.assign(document.createElement('li'), { textContent: o.name })).reverse());
    $('.tubes').innerHTML = '<i><b></b></i>'.repeat(RULES.tubes) + '<span></span>'; $('[data-key=ping] .state').innerHTML = '<i><b></b></i>';
  }

  // ---- messages ---------------------------------------------------------------
  /** A passing message. It replaces any earlier one of the same kind. */
  /** Messages on show when the game stops stay, and get the rest of their time when it goes on. */
  freeze(on) { const now = performance.now(); if (on) this.since ??= now; else if (this.since) { for (const a of this.timed) a.until += now - this.since; this.since = null; } }
  say(text, kind = '', seconds = 3) { this.timed = this.timed.filter((a) => a.kind !== kind); this.timed.push({ text, kind, until: performance.now() + seconds * 1000 }); if (this.timed.length > 3) this.timed.shift(); }
  hold(key, text, kind = 'bad') { if (text) this.held.set(key, { text, kind }); else this.held.delete(key); }
  alerts() {
    const now = this.since ?? performance.now(); this.timed = this.timed.filter((a) => a.until > now); const all = [...this.held.values(), ...this.timed.filter((a) => a.kind !== 'bad' || !this.held.has('torpedo'))], key = all.map((a) => a.kind + a.text).join('|');
    if (key === this.alertKey) return; this.alertKey = key; $('#alerts').replaceChildren(...all.map((a) => Object.assign(document.createElement('div'), { textContent: a.text, className: a.kind })));
  }

  /** The corner picture of a ship that was hit: returns where on the page it goes. */
  picture(view) {
    const box = $('#lookout'), text = !view ? '' : `${view.kind === 'destroyer' ? 'Destroyer' : 'Freighter'} ${view.sunk ? 'going down' : 'hit and burning'}`; if (box.hidden !== !view) box.hidden = !view; if (!view) return null;
    if (this.seen !== text) { this.seen = text; $('#lookout figcaption').textContent = text; } const r = $('#lookout div').getBoundingClientRect(); return !r.width ? null : { ...view, left: r.left, top: r.top, wide: r.width, tall: r.height };
  }

  // ---- every frame ------------------------------------------------------------
  update(game, camera) {
    const m = game.latest; if (!m) return; const s = game.shown, w = game.world;
    document.body.classList.toggle('ghost', game.ghost); document.body.classList.toggle('replay', !!game.reel); document.body.classList.toggle('scoped', game.scoped);
    if (game.reel) { for (const el of this.marks.values()) el.remove(); this.marks.clear(); this.alerts(); return; }
    if (game.scoped) this.eyepiece(game); this.goal(game, m);
    this.placeMarks(game, m, camera);
    if (game.ghost) { for (const k of ['aground', 'shoal', 'edge', 'rock', 'crush', 'torpedo']) this.hold(k, null); this.danger = null; this.alerts(); this.clock(m); $('#watching b').textContent = this.players?.[game.watch]?.name ?? ''; return; }
    this.drawCompass(game, m, s); this.alerts();
    const now = performance.now(); if (now < this.next) return; this.next = now + 66;
    this.drawScope(game, m, s);
    const depth = Math.round(-s.y); $('#depth b').textContent = depth; $('#depth').className = s.y < CRUSH ? 'bad' : '';
    const under = s.y - 2.2 - w.floorBelow(s.x, s.y, s.z), shoal = w.sandAt(s.x, s.z) > 0.3 && under < 12;
    $('#keel').textContent = under < 60 ? `${Math.max(0, under).toFixed(0)} m under the keel` : 'Deep water below'; $('#keel').className = under < 8 ? 'bad' : '';
    const [u, v] = w.flowAt(s.x, s.y, s.z), drift = Math.hypot(u, v); $('#flow').textContent = drift > 0.25 ? `Current ${drift.toFixed(1)} m/s to the ${point(Math.atan2(u, v))}` : '';
    const stop = stoppingDistance(s), ahead = 26 + stop, ax = s.x + Math.sin(s.yaw) * ahead, az = s.z + Math.cos(s.yaw) * ahead, bar = Math.abs(s.speed) > 1.4 && w.sandAt(ax, az) > 0.4 && w.topAt(ax, az) > s.y - 5;
    this.hold('aground', s.stuck > 0 ? 'Aground! Full astern (S) and rise (↓)' : null); this.hold('shoal', !(s.stuck > 0) && (shoal || bar) ? 'Sandbar: slow down or rise' : null, 'warn');
    const edge = Math.max(Math.abs(s.x) > LIMIT - 70 ? Math.sin(s.yaw) * Math.sign(s.x * s.speed) : 0, Math.abs(s.z) > LIMIT - 70 ? Math.cos(s.yaw) * Math.sign(s.z * s.speed) : 0) > 0.05;
    this.hold('edge', edge && !(s.stuck > 0) ? 'Edge of the battleground: turn back' : null, 'warn');
    const go = forward(s.yaw - s.yr, s.pitch), reach = 20 + stop * 1.15, rock = !edge && !shoal && !bar && s.speed > 4 && w.raycast(s.x, s.y, s.z, s.x + go[0] * reach, s.y + go[1] * reach, s.z + go[2] * reach, 3) < reach;
    this.hold('rock', rock ? 'Rock ahead: slow down' : null, 'warn');
    for (const [id, v, a, b] of [['rudder', s.rd, 'left', 'right'], ['planes', s.pl, 'dive', 'rise']]) {
      const n = Math.abs(v) < 0.03 ? 0 : v, bar = $('#' + id); bar.style.left = 50 + Math.min(0, n) * 50 + '%'; bar.style.width = Math.abs(n) * 50 + '%'; $(`#${id}Word`).textContent = n === 0 ? 'centred' : n < 0 ? a : b;
    }
    this.hold('crush', s.y < CRUSH ? 'Hull is being crushed. Rise!' : null);
    const hot = game.torpedoes?.filter((t) => !t.mine && Math.hypot(t.x - s.x, t.y - s.y, t.z - s.z) < 300 && (t.hot || t.d[0] * (s.x - t.x) + t.d[1] * (s.y - t.y) + t.d[2] * (s.z - t.z) > 0)) ?? [];   // ones that have gone past are no threat
    this.hold('torpedo', hot.length ? `Torpedo ${hot.some((t) => t.hot) ? 'homing on you' : 'in the water'}` : null); this.danger = hot.length ? Math.min(...hot.map((t) => Math.hypot(t.x - s.x, t.y - s.y, t.z - s.z))) : null;
    [...$('#telegraph').children].forEach((li, i) => li.classList.toggle('on', ORDERS.length - 1 - i === game.order));
    const n = m.noise; $('#noise').style.width = Math.min(100, n * 90) + '%'; $('#noise').style.background = n < 0.3 ? 'var(--good)' : n < 0.62 ? 'var(--brass)' : 'var(--bad)'; $('#noiseWord').textContent = n < 0.3 ? 'You are quiet' : n < 0.62 ? 'You can be heard' : 'You are loud';
    const hull = Math.ceil(m.hull); $('#hull span b').textContent = hull + '%'; $('#hullBar').style.width = hull + '%'; $('#hullBar').style.background = hull > 60 ? 'var(--good)' : hull > 30 ? 'var(--brass)' : 'var(--bad)';
    const faults = (m.fx ?? []).flatMap((t, i) => (t > 0 ? [`${DAMAGE[i][0]}: ${Math.ceil(t / (Math.abs(s.speed) <= RULES.mastSpeed ? 2 : 1))} s`] : [])).join('|'); if (faults !== this.faults) { this.faults = faults; $('#faults').replaceChildren(...(faults ? faults.split('|') : []).map((t) => Object.assign(document.createElement('li'), { textContent: t }))); } document.body.classList.toggle('dark', m.fx?.[2] > 0);
    m.tubes.forEach((t, i) => { const el = $('.tubes').children[i]; el.className = t === 0 ? 'full' : ''; el.firstChild.style.width = (t < 0 ? 0 : 100 * (1 - t / RULES.reload)) + '%'; });
    $('.tubes span').textContent = `+${m.res}`; const p = $('[data-key=ping] .state i'); p.className = m.pw ? '' : 'full'; p.firstChild.style.width = 100 * (1 - m.pw / RULES.pingCooldown) + '%';
    $('[data-key=mine] .state').textContent = `${m.mines} left`; $('[data-key=decoy] .state').textContent = `${m.decoys} left`;
    const [up, held, wait] = m.mast, block = mastBlock(s), mast = $('[data-key=mast] .state'), label = up ? '<i><b></b></i>' : wait > 0 ? `Wait ${Math.ceil(wait)} s` : block === 'deep' ? 'Too deep' : block === 'fast' ? 'Too fast' : 'Ready';
    if (this.mastText !== label) mast.innerHTML = this.mastText = label; if (up) mast.querySelector('b').style.width = 100 * held / RULES.mastTime + '%';
    $('[data-key=scope] .state').textContent = m.pv ? 'Up' : block === 'deep' ? 'Too deep' : block === 'fast' ? 'Too fast' : 'Ready';
    for (const [k, off] of [['scope', !m.pv && !!block], ['mast', !up && (wait > 0 || !!block)], ['fire', !m.tubes.includes(0)], ['ping', m.pw > 0], ['mine', !m.mines], ['decoy', !m.decoys]]) $(`[data-key=${k}]`).classList.toggle('off', off);
    this.clock(m);
  }
  /** The ring, the cross-hairs and the bearing in the periscope. */
  eyepiece(game) {
    const t = game.tube, cv = $('#eyepiece'), g = cv.getContext('2d'), S = Math.round(Math.min(innerWidth, innerHeight) * 0.96); if (cv.width !== S) cv.width = cv.height = S; g.clearRect(0, 0, S, S); const C = S / 2, head = deg(t.yaw), px = S / (42 / t.power * 1.05), text = 'rgba(236,246,242,.9)';
    g.strokeStyle = g.fillStyle = text; g.lineWidth = 1.5; g.shadowColor = 'rgba(0,10,16,.9)'; g.shadowBlur = 4; g.beginPath(); g.moveTo(C, S * 0.33); g.lineTo(C, S * 0.66); g.moveTo(S * 0.06, C); g.lineTo(S * 0.94, C); for (let i = -8; i <= 8; i++) if (i) { const d = i * S * 0.05, l = i % 2 ? 7 : 13; g.moveTo(C + d, C - l); g.lineTo(C + d, C + l); if (Math.abs(i) < 4) { g.moveTo(C - l, C + d); g.lineTo(C + l, C + d); } } g.stroke();
    g.font = `600 ${Math.max(15, S * 0.022)}px ${FACE}`; g.textAlign = 'center'; const step = t.power > 4 ? 1 : t.power > 2 ? 2 : 5;
    for (let d = Math.ceil((head - 18) / step) * step; d <= head + 18; d += step) { const x = C + (d - head) * px; if (Math.abs(x - C) > S * 0.22) continue; g.fillRect(x - 0.75, S * 0.675, 1.5, d % (step * 2) ? 7 : 12); if (d % (step * 2) === 0) g.fillText(String(((d % 360) + 360) % 360).padStart(3, '0'), x, S * 0.72); }
    // Where our own bow points, or which way to turn the periscope to find it.
    const bow = (deg(game.shown.yaw) - head + 540) % 360 - 180, out = Math.abs(bow * px) > S * 0.22, bx = C + (out ? Math.sign(bow) * S * 0.235 : bow * px), by = S * 0.655; g.fillStyle = '#eda83a'; g.beginPath(); if (out) { const k = Math.sign(bow); g.moveTo(bx + k * 11, by); g.lineTo(bx - k * 3, by - 8); g.lineTo(bx - k * 3, by + 8); } else { g.moveTo(bx, by + 10); g.lineTo(bx - 8, by - 4); g.lineTo(bx + 8, by - 4); } g.fill(); g.fillText('Bow', bx, by - 12); g.fillStyle = text;
    g.textAlign = 'left'; g.fillText(`${t.power.toFixed(1)}×`, C - S * 0.31, S * 0.72); g.shadowBlur = 0;
    $('#wash').style.opacity = 0.8 * (game.ocean.above?.wash ?? 0);
  }

  /** One line under the clock for whatever else there is to win by. */
  goal(game, m) {
    let text = ''; const mine = (n) => n === game.slot || game.friend(n);
    if (m.sc) { const load = m.ar.some((q) => q[4] === 1 && q[5] === game.slot), sum = (own) => m.sc.reduce((a, n, i) => a + (this.players?.[i] && mine(i) === own ? n : 0), 0), best = Math.max(0, ...m.sc.filter((_, i) => this.players?.[i] && !mine(i))); text = `Artifacts home: ${game.teams ? 'your team' : 'you'} ${sum(true)}, ${game.teams ? `them ${sum(false)}` : this.players?.filter(Boolean).length > 2 ? `best of the others ${best}` : `them ${best}`}. First to ${TREASURE.wins} wins${load ? '. Take yours home!' : ''}`; }
    else if (m.ms) { const k = MISSIONS[m.ms.id]; text = k.goal + (m.ms.x !== undefined ? `, ${Math.round(Math.abs(m.ms.id === 'minefield' ? Math.max(0, m.ms.r - Math.hypot(m.ms.x - game.shown.x, m.ms.z - game.shown.z)) : Math.hypot(m.ms.x - game.shown.x, m.ms.z - game.shown.z) - m.ms.r))} m to go` : '') + (m.cv ? `: ${m.cv[1]} sunk` : '') + (m.ms.hold > 0 ? `. Stay beside it: ${Math.round(m.ms.hold * 100)}%` : ''); }
    else if (m.cv) text = `${this.guard === null || this.guard === undefined ? 'Sink the most freighters' : mine(this.guard) ? 'Defend the convoy: keep two of three afloat' : 'Attack the convoy: sink two of three'}. ${m.cv[1]} sunk`;
    if (text !== this.goalText) { this.goalText = text; $('#goal').textContent = text; $('#goal').hidden = !text; }
  }

  clock(m) {
    const c = $('#clock'); c.hidden = m.ph !== 'play'; const t = Math.max(0, Math.ceil(m.tm)); c.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; c.className = t <= RULES.sweepTime ? 'late' : '';
  }

  drawCompass(game, m, s) {
    const g = this.compass, W = 1040, H = 104, head = deg(s.yaw), px = W / 130; g.clearRect(0, 0, W, H); g.textAlign = 'center'; g.lineCap = 'round'; g.shadowColor = 'rgba(0,10,16,.9)'; g.shadowBlur = 6;
    for (let d = Math.ceil((head - 65) / 5) * 5; d <= head + 65; d += 5) {
      const x = W / 2 + (d - head) * px, b = ((d % 360) + 360) % 360, big = b % 45 === 0, fade = 1 - Math.abs(d - head) / 68; g.globalAlpha = Math.max(0, fade) ** 0.6; g.strokeStyle = '#ece7d8'; g.lineWidth = big ? 3 : 2; g.beginPath(); g.moveTo(x, 48); g.lineTo(x, b % 15 ? 56 : 64); g.stroke();
      if (b % 15 === 0) { g.fillStyle = '#ece7d8'; g.font = `${big ? 600 : 400} ${big ? 31 : 22}px ${FACE}`; g.fillText(big ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][b / 45] : b, x, 96); }
    }
    const pin = (yaw, color, label) => { let d = deg(yaw) - head; d -= 360 * Math.round(d / 360); const off = Math.abs(d) > 63, x = W / 2 + Math.max(-63, Math.min(63, d)) * px; g.globalAlpha = 1; g.fillStyle = color; g.beginPath(); if (off) { const k = Math.sign(d); g.moveTo(x + k * 14, 26); g.lineTo(x - k * 6, 12); g.lineTo(x - k * 6, 40); } else { g.moveTo(x, 44); g.lineTo(x - 13, 20); g.lineTo(x + 13, 20); } g.fill(); g.font = `600 22px ${FACE}`; if (!off) g.fillText(label, x, 15); };
    for (const c of m.c) pin(c.x === undefined ? c.b : Math.atan2(c.x - s.x, c.z - s.z), '#ff8a5c', c.id);
    if (game.tuned !== null && game.tuned !== undefined) pin(game.tuned, '#ffd27a', 'Sound');
    const radio = game.report; if (radio) pin(Math.atan2(radio.x - s.x, radio.z - s.z), '#ffc9a8', 'Radio');
    for (const t of game.torpedoes ?? []) if (!t.mine) pin(Math.atan2(t.x - s.x, t.z - s.z), '#ff3b1f', '!');
    // Where the bow will come to rest if the rudder is released now.
    let swing = deg(settledYaw(s)) - head; swing -= 360 * Math.round(swing / 360); g.globalAlpha = 1;
    if (Math.abs(swing) > 1) { const x = W / 2 + Math.max(-63, Math.min(63, swing)) * px; g.strokeStyle = '#eda83a'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, 54); g.lineTo(x, 54); g.moveTo(x, 44); g.lineTo(x, 64); g.stroke(); }
    g.fillStyle = '#eda83a'; g.beginPath(); g.moveTo(W / 2, 48); g.lineTo(W / 2 - 8, 60); g.lineTo(W / 2 + 8, 60); g.fill();
  }

  /** Bow-up view of the rock at our own depth, with everything we can hear or see. */
  drawScope(game, m, s) {
    const g = this.scope, C = 240, R = 226, w = game.world, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), rx = -fz, rz = fx, D = this.patchData.data;
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = ((i + 0.5) / GRID * 2 - 1) * RANGE, b = (1 - (j + 0.5) / GRID * 2) * RANGE, x = s.x + rx * a + fx * b, z = s.z + rz * a + fz * b, o = (j * GRID + i) * 4, out = Math.abs(x) > HALF || Math.abs(z) > HALF;
      const f = out ? -5 : w.sample(x, s.y, z), wall = f < 0, drop = Math.min(1, Math.max(0, (s.y - w.topAt(x, z)) / 130)), sand = !wall && w.sandAt(x, z) > 0.4, edge = Math.max(0, 1 - Math.abs(f) / 5);
      const c = wall ? [64, 92, 88] : sand ? [92, 82, 50] : [12 + 26 * (1 - drop), 44 + 32 * (1 - drop), 54 + 24 * (1 - drop)]; D[o] = c[0] + 95 * edge; D[o + 1] = c[1] + 105 * edge; D[o + 2] = c[2] + 90 * edge; D[o + 3] = 226;
    }
    this.patchCtx.putImageData(this.patchData, 0, 0); g.clearRect(0, 0, 480, 480); g.save(); g.beginPath(); g.arc(C, C, R, 0, 7); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(this.patch, C - R, C - R, R * 2, R * 2);
    g.strokeStyle = 'rgba(206,226,222,.2)'; g.lineWidth = 2; for (const r of [100, 200]) { g.beginPath(); g.arc(C, C, (r / RANGE) * R, 0, 7); g.stroke(); }
    const at = (x, z) => { const dx = x - s.x, dz = z - s.z; return [C + ((dx * rx + dz * rz) / RANGE) * R, C - ((dx * fx + dz * fz) / RANGE) * R]; }, rim = (x, y) => { const d = Math.hypot(x - C, y - C), k = d > R - 14 ? (R - 14) / d : 1; return [C + (x - C) * k, C + (y - C) * k]; };
    const dot = (x, z, r, color, ring) => { const [a, b] = rim(...at(x, z)); g.beginPath(); g.arc(a, b, r, 0, 7); if (ring) { g.strokeStyle = color; g.lineWidth = 4; g.stroke(); } else { g.fillStyle = color; g.fill(); } return [a, b]; };
    w.crates.forEach((c, i) => { if (m.cr[i] && Math.hypot(c.x - s.x, c.z - s.z) < RANGE) dot(c.x, c.z, 6, '#8fe3bd'); }); for (const q of m.mn) dot(q[1], q[3], 6, q[4] ? '#8fe3bd' : '#ff3b1f', true); for (const q of m.dc) dot(q[1], q[3], 5, '#ece7d8', true);
    const radio = game.report; if (radio) {
      const [a, b] = at(radio.x, radio.z), r = (RULES.radioRadius / RANGE) * R; g.globalAlpha = radio.fade; g.fillStyle = 'rgba(255,138,92,.2)'; g.strokeStyle = '#ff8a5c'; g.lineWidth = 3; g.setLineDash([9, 7]); g.beginPath(); g.arc(a, b, r, 0, 7); g.fill(); g.stroke(); g.setLineDash([]);
      if (Math.hypot(a - C, b - C) > R + r) dot(radio.x, radio.z, 8, '#ff8a5c', true); g.globalAlpha = 1;
    }
    // Where the listening station puts the sound it follows, or just the way it lies.
    if (game.tuned !== null && game.tuned !== undefined) { const t = game.trace, [a, b] = t ? at(t.x, t.z) : at(s.x + Math.sin(game.tuned) * 2 * RANGE, s.z + Math.cos(game.tuned) * 2 * RANGE); g.strokeStyle = '#ffd27a'; g.lineWidth = 2; g.setLineDash([4, 8]); g.beginPath(); g.moveTo(C, C); g.lineTo(a, b); g.stroke(); g.setLineDash([]); if (t) { g.lineWidth = 3; g.beginPath(); g.arc(a, b, (t.r / RANGE) * R, 0, 7); g.stroke(); if (Math.hypot(a - C, b - C) > R + (t.r / RANGE) * R) dot(t.x, t.z, 8, '#ffd27a', true); } }
    g.font = `600 22px ${FACE}`; g.textAlign = 'left';
    for (const c of m.c) {
      if (c.x === undefined) { const rel = Math.atan2(Math.sin(c.b) * rx + Math.cos(c.b) * rz, Math.sin(c.b) * fx + Math.cos(c.b) * fz); g.fillStyle = `rgba(255,138,92,${0.16 + 0.16 * c.q})`; g.beginPath(); g.moveTo(C, C); g.arc(C, C, R, rel - Math.PI / 2 - 0.15, rel - Math.PI / 2 + 0.15); g.fill(); }
      else { const [a, b] = dot(c.x, c.z, 9, '#ff6a4a'); g.fillStyle = '#ffd9cc'; const rise = c.y - s.y; g.fillText(Math.abs(rise) > 12 ? (rise > 0 ? '▲' : '▼') + Math.round(Math.abs(rise)) : '', a + 13, b + 8); }
    }
    for (const f of game.foes.values()) if (game.friend(f.slot)) dot(f.x, f.z, 8, '#8fe3bd');
    for (const q of m.ar ?? []) if (q[4] === 0 && Math.hypot(q[1] - s.x, q[3] - s.z) < RANGE) dot(q[1], q[3], 7, '#ffd257'); if (m.hm && m.ar.some((q) => q[4] === 1 && q[5] === game.slot)) dot(m.hm[0], m.hm[1], 9, '#8fe3bd', true); if (m.ms?.x !== undefined && m.ms.id !== 'minefield') dot(m.ms.x, m.ms.z, 9, '#8fe3bd', true);
    for (const h of game.ships ?? []) { const [a, b] = at(h.x, h.z), l = (HULLS[h.kind].half / RANGE) * R, r = Math.atan2(Math.sin(h.yaw) * rx + Math.cos(h.yaw) * rz, Math.sin(h.yaw) * fx + Math.cos(h.yaw) * fz); g.save(); g.translate(a, b); g.rotate(r); g.fillStyle = h.ours ? '#8fe3bd' : '#ff6a4a'; g.beginPath(); g.ellipse(0, 0, l * 0.2, l, 0, 0, 7); g.fill(); g.restore(); }
    for (const q of m.dch ?? []) dot(q[1], q[3], 4, '#ff3b1f');
    for (const t of game.torpedoes ?? []) dot(t.x, t.z, 6, t.mine ? '#eda83a' : '#ff3b1f');
    g.restore(); g.strokeStyle = 'rgba(206,226,222,.45)'; g.lineWidth = 3; g.beginPath(); g.arc(C, C, R, 0, 7); g.stroke();
    g.fillStyle = '#ece7d8'; g.beginPath(); g.ellipse(C, C, 5, 14, 0, 0, 7); g.fill();
  }

  placeMarks(game, m, camera) {
    const seen = new Set(), s = game.shown, W = innerWidth, H = innerHeight;
    const put = (id, cls, x, y, z, text) => {
      const v = camera.position.clone().set(x, y, z).project(camera); if (v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.92) return; seen.add(id); let el = this.marks.get(id);
      if (!el) { el = document.createElement('div'); el.append(document.createElement('span')); $('#marks').append(el); this.marks.set(id, el); } el.className = cls; el.firstChild.textContent = text; el.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px)`;
    };
    const far = (o) => Math.round(Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z)) + ' m';
    if (game.ghost) for (const f of game.foes.values()) put('p' + f.slot, 'name t' + f.slot, f.x, f.y + 9, f.z, this.players?.[f.slot]?.name ?? '');
    else for (const f of game.foes.values()) if (game.friend(f.slot)) put('p' + f.slot, 'mate', f.x, f.y + 8, f.z, `${this.players?.[f.slot]?.name ?? 'Partner'}, ${far(f)}`);
    // Things in plain sight, or that we have been told of.
    if (!game.ghost) {
      for (const h of game.ships ?? []) if (Math.hypot(h.x - s.x, h.z - s.z) < 420) put('h' + h.id, h.ours ? 'mate' : 'foe', h.x, 2, h.z, `${h.kind === 'destroyer' ? 'Destroyer' : 'Freighter'}, ${far({ ...h, y: 0 })}`);
      for (const h of game.whales ?? []) if (Math.hypot(h.x - s.x, h.y - s.y, h.z - s.z) < 190) put('w' + h.id, 'plain', h.x, h.y + 3, h.z, `${h.id}: whale`);
      const load = (m.ar ?? []).some((q) => q[4] === 1 && q[5] === game.slot); if (!load) for (const q of m.ar ?? []) if (q[4] === 0) { const d = Math.hypot(q[1] - s.x, q[2] - s.y, q[3] - s.z); if (d < 330) put('a' + q[0], 'gold', q[1], q[2] + 2, q[3], `Artifact, ${Math.round(d)} m`); }
      if (load) put('home', 'mate', m.hm[0], s.y, m.hm[1], `Home, ${Math.round(Math.hypot(m.hm[0] - s.x, m.hm[1] - s.z))} m`); if (m.ms?.x !== undefined && m.ms.id !== 'minefield') put('goal', 'mate', m.ms.x, s.y, m.ms.z, `Way out, ${Math.round(Math.hypot(m.ms.x - s.x, m.ms.z - s.z))} m`);
      if (game.lost) put('lost', 'mate', game.lost.x, game.lost.y + 4, game.lost.z, `Lost submarine, ${far(game.lost)}`);
    }
    // Once an enemy is in sight, mark the sub itself rather than the last sonar fix.
    for (const c of m.c) if (c.x !== undefined && !(game.ships ?? []).some((h) => h.contact === c.id) && !(game.whales ?? []).some((h) => h.id === c.id)) { const p = (/^S/.test(c.id) && game.behind(c)) || c; put(c.id, 'foe', p.x, p.y, p.z, `${c.id}, ${far(p)}`); }
    (game.torpedoes ?? []).forEach((t, i) => { if (!t.mine && !game.ghost) put('t' + i, 'torp', t.x, t.y, t.z, far(t)); });
    for (const [id, el] of this.marks) if (!seen.has(id)) { el.remove(); this.marks.delete(id); }
  }

  // ---- match state --------------------------------------------------------------
  names(room, slot) {
    this.players = room.players; this.guard = room.guard; const others = room.players.map((_, i) => i).filter((i) => i !== slot); $('#nameL').replaceChildren(); $('#nameR').replaceChildren();
    [slot, ...others].forEach((i) => {
      const p = room.players[i]; if (!p || room.phase === 'practice' || (room.mission && i !== slot)) return; const box = document.createElement('div'); const ours = i === slot || (room.opt?.mode === 'teams' && i % 2 === slot % 2); $(ours ? '#nameL' : '#nameR').append(box);
      if (room.seats > 2 && ['play', 'roundEnd'].includes(room.phase) && !p.afloat) box.className = 'sunk'; const lost = room.seats > 2 && !p.connected ? '(reconnecting) ' : '', pips = document.createElement('span'); pips.className = 't' + (room.opt?.mode === 'teams' ? i % 2 : i);
      for (let n = 0; n < (room.mission ? 0 : RULES.winsNeeded); n++) pips.append(Object.assign(document.createElement('span'), { className: 'pip' + (n < p.wins ? ' on' : '') })); const name = document.createTextNode(` ${p.name} ${lost}`); if (ours) box.append(name, pips); else box.append(pips, name);
    });
  }
  banner(title, text) { $('#banner').hidden = !title; $('#banner h2').textContent = title ?? ''; $('#banner p').textContent = text ?? ''; }

  chart(game) {
    const cv = $('#chart canvas'), S = cv.width, g = cv.getContext('2d'), w = game.world, s = game.shown;
    if (this.chartFor !== w) {
      this.chartFor = w; this.sheet = document.createElement('canvas'); this.sheet.width = this.sheet.height = S; const c = this.sheet.getContext('2d'), img = c.createImageData(S, S), stops = [[-300, 6, 24, 44], [-200, 14, 52, 78], [-130, 30, 90, 112], [-80, 74, 138, 142], [-45, 142, 180, 160], [-10, 222, 214, 178]];
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const x = HALF - (i / S) * 2 * HALF, z = HALF - (j / S) * 2 * HALF, y = w.topAt(x, z); let q = 1; while (q < stops.length - 1 && y > stops[q][0]) q++; const a = stops[q - 1], b = stops[q], t = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
        const light = 1 + Math.max(-0.45, Math.min(0.45, (w.topAt(x - 5, z - 5) - w.topAt(x + 5, z + 5)) * 0.03)), line = Math.abs(((y % 25) + 25) % 25 - 12.5) > 12.5 - Math.min(2.4, 0.35 + Math.hypot(w.topAt(x + 3, z) - y, w.topAt(x, z + 3) - y) * 0.25) ? 0.8 : 1, sand = w.sandAt(x, z), o = (j * S + i) * 4;
        for (let k = 0; k < 3; k++) img.data[o + k] = ((a[k + 1] + (b[k + 1] - a[k + 1]) * t) * (1 - sand * 0.5) + [236, 205, 128][k] * sand * 0.5) * light * line; img.data[o + 3] = 255;
      }
      c.putImageData(img, 0, 0); const P = (x, z) => [((HALF - x) / (2 * HALF)) * S, ((HALF - z) / (2 * HALF)) * S];
      for (const s of w.ships ?? []) { c.save(); c.translate(...P(s.x, s.z)); c.rotate(-s.yaw); const l = Math.max(10, (lengthOf(s) / 2 / HALF) * S * 0.62), b = Math.max(4, l * 0.26); c.beginPath(); c.moveTo(0, -l); c.quadraticCurveTo(b, -l * 0.45, b, 0); c.lineTo(b * 0.75, l); c.lineTo(-b * 0.75, l); c.lineTo(-b, 0); c.quadraticCurveTo(-b, -l * 0.45, 0, -l); c.closePath(); c.fillStyle = '#c9743d'; c.strokeStyle = '#1c0f08'; c.lineWidth = 2; c.fill(); c.stroke(); c.restore(); }
      if (w.solids) { c.fillStyle = '#f3ecd9'; c.strokeStyle = 'rgba(4,20,28,.75)'; c.lineWidth = 1; for (const s of w.solids.filter((s) => !s.ship).sort((a, b) => a.y - b.y)) { c.beginPath(); if (s.hx === undefined && s.k !== 'log') c.arc(...P(s.x, s.z), Math.max(1.6, (s.r / (2 * HALF)) * S), 0, 7); else { const a = s.hx ?? s.r, b = s.hz; for (const [u, v] of [[-a, -b], [a, -b], [a, b], [-a, b]]) c.lineTo(...P(s.x + u * s.c + v * s.s, s.z - u * s.s + v * s.c)); c.closePath(); } c.fill(); c.stroke(); } } c.strokeStyle = '#ffe9b8'; c.lineWidth = 4; c.setLineDash([]); c.save(); c.strokeStyle = c.fillStyle = 'rgba(214, 240, 255, .5)'; c.lineWidth = 2;
      // Currents: an arrow every so often along each stream.
      for (let x = -LIMIT + 60; x < LIMIT; x += 62) for (let z = -LIMIT + 60; z < LIMIT; z += 62) { let f = [0, 0]; for (const y of [-30, -110, -150, -200]) if (w.sample(x, y, z) > 6) { const q = w.flowAt(x, y, z); if (Math.hypot(...q) > Math.hypot(...f)) f = [...q]; } if (Math.hypot(...f) < 0.8) continue; const [a, b] = P(x, z), t = Math.atan2(-f[1], -f[0]); c.save(); c.translate(a, b); c.rotate(t); c.beginPath(); c.moveTo(-9, 0); c.lineTo(8, 0); c.moveTo(3, -4); c.lineTo(9, 0); c.lineTo(3, 4); c.stroke(); c.restore(); }
      c.restore(); c.strokeStyle = '#ffe9b8'; c.lineWidth = 4; c.setLineDash([11, 8]); for (const t of w.tunnels) { c.beginPath(); t.pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...P(p[0], p[2]))); c.stroke(); }
    }
    g.drawImage(this.sheet, 0, 0); const P = (x, z) => [((HALF - x) / (2 * HALF)) * S, ((HALF - z) / (2 * HALF)) * S], m = game.latest; g.lineWidth = 3; g.strokeStyle = '#04141c';
    const disc = (x, z, r, c) => { g.beginPath(); g.arc(...P(x, z), r, 0, 7); g.fillStyle = c; g.fill(); g.stroke(); }; w.crates.forEach((c, i) => m.cr[i] && disc(c.x, c.z, 9, '#6df0ae')); for (const c of m.c) if (c.x !== undefined) disc(c.x, c.z, 12, '#ff5a3c');
    const circle = (x, z, r, c) => { g.save(); g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); g.arc(...P(x, z), Math.max(9, (r / (2 * HALF)) * S), 0, 7); g.stroke(); g.restore(); }; if (m.hm) circle(m.hm[0], m.hm[1], TREASURE.home, '#6df0ae'); if (m.ms?.x !== undefined) circle(m.ms.x, m.ms.z, m.ms.r, '#6df0ae');
    for (const q of m.ar ?? []) if (q[4] === 0) { const [a, b] = P(q[1], q[3]); g.beginPath(); g.moveTo(a, b - 13); g.lineTo(a + 10, b); g.lineTo(a, b + 13); g.lineTo(a - 10, b); g.closePath(); g.fillStyle = '#ffd257'; g.fill(); g.stroke(); } if (game.lost) disc(game.lost.x, game.lost.z, 10, '#6df0ae'); for (const h of game.ships ?? []) disc(h.x, h.z, 10, h.ours ? '#6df0ae' : '#ff5a3c');
    for (const f of game.foes.values()) if (game.friend(f.slot)) disc(f.x, f.z, 11, '#bfe9d6');
    const radio = game.report; if (radio) { g.save(); g.globalAlpha = radio.fade; g.fillStyle = 'rgba(255,90,60,.28)'; g.strokeStyle = '#ff5a3c'; g.lineWidth = 4; g.setLineDash([12, 9]); g.beginPath(); g.arc(...P(radio.x, radio.z), (RULES.radioRadius / (2 * HALF)) * S, 0, 7); g.fill(); g.stroke(); g.restore(); }
    if (game.trace) { circle(game.trace.x, game.trace.z, game.trace.r, '#ffd27a'); disc(game.trace.x, game.trace.z, 5, '#ffd27a'); }
    for (const q of m.mn) disc(q[1], q[3], 6, q[4] ? '#8fe3bd' : '#ff3b1f'); g.save(); g.translate(...P(s.x, s.z)); g.rotate(-s.yaw); g.beginPath(); g.moveTo(0, -22); g.lineTo(13, 16); g.lineTo(0, 8); g.lineTo(-13, 16); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.restore();
  }
}
