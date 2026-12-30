// Instruments: compass, sonar scope, gauges, alerts and the chart.
import { ORDERS, RULES, settledYaw, stoppingDistance, forward, mastBlock } from '../shared/sim.js';
import { HALF, LIMIT, CRUSH } from '../shared/world.js';
import { lengthOf } from '../shared/ships.js';

const $ = (s) => document.querySelector(s);
const FACE = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", sans-serif';
export const deg = (yaw) => ((-yaw * 180) / Math.PI % 360 + 360) % 360;       // compass bearing from a world angle
const RANGE = 300, GRID = 96;

export class Hud {
  constructor() {
    this.compass = $('#compass').getContext('2d'); this.scope = $('#scope').getContext('2d'); this.timed = []; this.held = new Map(); this.marks = new Map(); this.next = 0;
    this.patch = document.createElement('canvas'); this.patch.width = this.patch.height = GRID; this.patchCtx = this.patch.getContext('2d'); this.patchData = this.patchCtx.createImageData(GRID, GRID);
    $('#telegraph').replaceChildren(...ORDERS.map((o) => Object.assign(document.createElement('li'), { textContent: o.name })).reverse());
    $('.tubes').innerHTML = '<i><b></b></i>'.repeat(RULES.tubes) + '<span></span>'; $('[data-key=ping] .state').innerHTML = '<i><b></b></i>';
  }

  // ---- messages ---------------------------------------------------------------
  /** A passing message. It replaces any earlier one of the same kind. */
  say(text, kind = '', seconds = 3) { this.timed = this.timed.filter((a) => a.kind !== kind); this.timed.push({ text, kind, until: performance.now() + seconds * 1000 }); if (this.timed.length > 3) this.timed.shift(); }
  hold(key, text, kind = 'bad') { if (text) this.held.set(key, { text, kind }); else this.held.delete(key); }
  alerts() {
    const now = performance.now(); this.timed = this.timed.filter((a) => a.until > now); const all = [...this.held.values(), ...this.timed.filter((a) => a.kind !== 'bad' || !this.held.has('torpedo'))], key = all.map((a) => a.kind + a.text).join('|');
    if (key === this.alertKey) return; this.alertKey = key; $('#alerts').replaceChildren(...all.map((a) => Object.assign(document.createElement('div'), { textContent: a.text, className: a.kind })));
  }

  // ---- every frame ------------------------------------------------------------
  update(game, camera) {
    const m = game.latest; if (!m) return; const s = game.shown, w = game.world;
    document.body.classList.toggle('ghost', game.ghost); this.placeMarks(game, m, camera);
    if (game.ghost) { for (const k of ['aground', 'shoal', 'edge', 'rock', 'crush', 'torpedo']) this.hold(k, null); this.danger = null; this.alerts(); this.clock(m); $('#watching b').textContent = this.players?.[game.watch]?.name ?? ''; return; }
    this.drawCompass(game, m, s); this.alerts();
    const now = performance.now(); if (now < this.next) return; this.next = now + 66;
    this.drawScope(game, m, s);
    const depth = Math.round(-s.y); $('#depth b').textContent = depth; $('#depth').className = s.y < CRUSH ? 'bad' : '';
    const under = s.y - 2.2 - w.floorBelow(s.x, s.y, s.z), shoal = w.sandAt(s.x, s.z) > 0.3 && under < 12;
    $('#keel').textContent = under < 60 ? `${Math.max(0, under).toFixed(0)} m under the keel` : 'Deep water below'; $('#keel').className = under < 8 ? 'bad' : '';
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
    m.tubes.forEach((t, i) => { const el = $('.tubes').children[i]; el.className = t === 0 ? 'full' : ''; el.firstChild.style.width = (t < 0 ? 0 : 100 * (1 - t / RULES.reload)) + '%'; });
    $('.tubes span').textContent = `+${m.res}`; const p = $('[data-key=ping] .state i'); p.className = m.pw ? '' : 'full'; p.firstChild.style.width = 100 * (1 - m.pw / RULES.pingCooldown) + '%';
    $('[data-key=mine] .state').textContent = `${m.mines} left`; $('[data-key=decoy] .state').textContent = `${m.decoys} left`;
    const [up, held, wait] = m.mast, block = mastBlock(s), mast = $('[data-key=mast] .state'), label = up ? '<i><b></b></i>' : wait > 0 ? `Wait ${Math.ceil(wait)} s` : block === 'deep' ? 'Too deep' : block === 'fast' ? 'Too fast' : 'Ready';
    if (this.mastText !== label) mast.innerHTML = this.mastText = label; if (up) mast.querySelector('b').style.width = 100 * held / RULES.mastTime + '%';
    for (const [k, off] of [['mast', !up && (wait > 0 || !!block)], ['fire', !m.tubes.includes(0)], ['ping', m.pw > 0], ['mine', !m.mines], ['decoy', !m.decoys]]) $(`[data-key=${k}]`).classList.toggle('off', off);
    this.clock(m);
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
    g.font = `600 22px ${FACE}`; g.textAlign = 'left';
    for (const c of m.c) {
      if (c.x === undefined) { const rel = Math.atan2(Math.sin(c.b) * rx + Math.cos(c.b) * rz, Math.sin(c.b) * fx + Math.cos(c.b) * fz); g.fillStyle = `rgba(255,138,92,${0.16 + 0.16 * c.q})`; g.beginPath(); g.moveTo(C, C); g.arc(C, C, R, rel - Math.PI / 2 - 0.15, rel - Math.PI / 2 + 0.15); g.fill(); }
      else { const [a, b] = dot(c.x, c.z, 9, '#ff6a4a'); g.fillStyle = '#ffd9cc'; const rise = c.y - s.y; g.fillText(Math.abs(rise) > 12 ? (rise > 0 ? '▲' : '▼') + Math.round(Math.abs(rise)) : '', a + 13, b + 8); }
    }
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
    // Once an enemy is in sight, mark the sub itself rather than the last sonar fix.
    for (const c of m.c) if (c.x !== undefined) { const p = game.behind(c) ?? c; put(c.id, 'foe', p.x, p.y, p.z, `${c.id}, ${far(p)}`); }
    (game.torpedoes ?? []).forEach((t, i) => { if (!t.mine && !game.ghost) put('t' + i, 'torp', t.x, t.y, t.z, far(t)); });
    for (const [id, el] of this.marks) if (!seen.has(id)) { el.remove(); this.marks.delete(id); }
  }

  // ---- match state --------------------------------------------------------------
  names(room, slot) {
    this.players = room.players; const others = room.players.map((_, i) => i).filter((i) => i !== slot); $('#nameL').replaceChildren(); $('#nameR').replaceChildren();
    [slot, ...others].forEach((i) => {
      const p = room.players[i]; if (!p || room.phase === 'practice') return; const box = document.createElement('div'); $(i === slot ? '#nameL' : '#nameR').append(box);
      if (room.seats > 2 && ['play', 'roundEnd'].includes(room.phase) && !p.afloat) box.className = 'sunk'; const lost = room.seats > 2 && !p.connected ? '(reconnecting) ' : '', pips = document.createElement('span'); pips.className = 't' + i;
      for (let n = 0; n < RULES.winsNeeded; n++) pips.append(Object.assign(document.createElement('span'), { className: 'pip' + (n < p.wins ? ' on' : '') })); const name = document.createTextNode(` ${p.name} ${lost}`); if (i === slot) box.append(name, pips); else box.append(pips, name);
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
      if (w.solids) { c.fillStyle = '#f3ecd9'; c.strokeStyle = 'rgba(4,20,28,.75)'; c.lineWidth = 1; for (const s of w.solids.filter((s) => !s.ship).sort((a, b) => a.y - b.y)) { c.beginPath(); if (s.hx === undefined && s.k !== 'log') c.arc(...P(s.x, s.z), Math.max(1.6, (s.r / (2 * HALF)) * S), 0, 7); else { const a = s.hx ?? s.r, b = s.hz; for (const [u, v] of [[-a, -b], [a, -b], [a, b], [-a, b]]) c.lineTo(...P(s.x + u * s.c + v * s.s, s.z - u * s.s + v * s.c)); c.closePath(); } c.fill(); c.stroke(); } } c.strokeStyle = '#ffe9b8'; c.lineWidth = 4; c.setLineDash([11, 8]); for (const t of w.tunnels) { c.beginPath(); t.pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...P(p[0], p[2]))); c.stroke(); }
    }
    g.drawImage(this.sheet, 0, 0); const P = (x, z) => [((HALF - x) / (2 * HALF)) * S, ((HALF - z) / (2 * HALF)) * S], m = game.latest; g.lineWidth = 3; g.strokeStyle = '#04141c';
    const disc = (x, z, r, c) => { g.beginPath(); g.arc(...P(x, z), r, 0, 7); g.fillStyle = c; g.fill(); g.stroke(); }; w.crates.forEach((c, i) => m.cr[i] && disc(c.x, c.z, 9, '#6df0ae')); for (const c of m.c) if (c.x !== undefined) disc(c.x, c.z, 12, '#ff5a3c');
    const radio = game.report; if (radio) { g.save(); g.globalAlpha = radio.fade; g.fillStyle = 'rgba(255,90,60,.28)'; g.strokeStyle = '#ff5a3c'; g.lineWidth = 4; g.setLineDash([12, 9]); g.beginPath(); g.arc(...P(radio.x, radio.z), (RULES.radioRadius / (2 * HALF)) * S, 0, 7); g.fill(); g.stroke(); g.restore(); }
    for (const q of m.mn) disc(q[1], q[3], 6, q[4] ? '#eda83a' : '#ff3b1f'); g.save(); g.translate(...P(s.x, s.z)); g.rotate(-s.yaw); g.beginPath(); g.moveTo(0, -22); g.lineTo(13, 16); g.lineTo(0, 8); g.lineTo(-13, 16); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.restore();
  }
}
