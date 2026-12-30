import { MAPS } from '../shared/maps.js';
import { ORDERS, RULES, forward, mastBlock } from '../shared/sim.js';
import { Ocean } from './gfx/ocean.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { Hud, deg } from './hud.js';
import { Sound } from './audio.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const store = { get: (k, d) => localStorage.getItem('subhunt-' + k) ?? d, set: (k, v) => localStorage.setItem('subhunt-' + k, v) };
const sound = new Sound(), hud = new Hud(), LEVELS = ['high', 'medium', 'low'];
const VERSION = $('meta[name=version]').content, AGAIN = 'subhunt-again';
let ocean, game = null, room = null, map = 0, online = true, creak = 20, beep = 0, contacts = new Set(), hurt = 0, tubes = 2, seats = 2;

// ---- start-up --------------------------------------------------------------------
const SOUNDING = 'Please wait. Sounding the sea floor';
function loading(text, part = 0) { $('#loading').hidden = !text; $('#loading p').textContent = text ?? ''; $('#loading b').style.width = part * 100 + '%'; }
loading(SOUNDING);
await new Promise((r) => setTimeout(r, 30));
try { ocean = new Ocean($('#view')); } catch (e) { console.error(e); loading(null); $('#menuError').textContent = "SubHunt needs WebGL 2, which this browser or graphics card isn't providing. Try an up-to-date Chrome, Edge or Firefox."; throw e; }

function guessQuality() {
  const gl = ocean.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), name = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '';
  return /SwiftShader|Basic Render|llvmpipe/i.test(name) ? 'low' : /NVIDIA|GeForce|RTX|Radeon RX|Arc\(TM\) [AB]|Apple M/i.test(name) ? 'high' : 'medium';
}
function setQuality(q) { ocean.pipeline.scale = 1; ocean.pipeline.setQuality(q); labels(); }
function labels() { $$('[data-act=quality]').forEach((b) => (b.textContent = `Graphics: ${ocean.pipeline.name}`)); $$('[data-act=sound]').forEach((b) => (b.textContent = `Sound: ${sound.volume}`)); }
setQuality(LEVELS.includes(store.get('quality')) ? store.get('quality') : guessQuality());

$('#name').value = store.get('name', '');
$('#maps').replaceChildren(...MAPS.map((m, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.append(m.name, Object.assign(document.createElement('small'), { textContent: m.blurb })); b.onclick = () => pickMap(i); return b; }));
let sceneLoad = Promise.resolve();
const loadScene = (i) => (sceneLoad = sceneLoad.catch(() => {}).then(async () => { if (ocean.world?.index === i) return; loading(SOUNDING); await new Promise((r) => setTimeout(r, 20)); await ocean.load(i, (p) => loading(SOUNDING, p)); loading(null); }));
function pickMap(i) { map = i; [...$('#maps').children].forEach((b, n) => b.setAttribute('aria-checked', n === i)); if (!game && !net.wanted) loadScene(i); }

// ---- server messages ----------------------------------------------------------------
const net = new Net({
  link(up) { online = up; if (game) hud.hold('link', up ? null : 'Connection lost. Reconnecting…'); },
  err({ msg, why }) {
    // The game was updated while this page was open: fetch the new page and carry on with what was asked.
    if (why === 'old' && !renewed) { sessionStorage.setItem(AGAIN, JSON.stringify(asked)); return location.reload(); }
    if (why === 'password' && asking) return askPassword(asking, msg);
    const was = !!game; toMenu(); $('#menuError').textContent = msg === 'gone' ? 'That game has ended.' : msg; if (was || msg === 'gone' || !$('#inviteBox').hidden) history.replaceState(null, '', location.pathname); $('#create').disabled = $('#solo').disabled = false; invite(null);
  },
  async joined(m) {
    asking = null; $('#ask').close();
    try { await loadScene(m.map); if (net.wanted) board(m); } catch (e) {      // give the seat back, so the others aren't left waiting for us
      console.error(e); loading(null); net.leave(); toMenu(); $('#menuError').textContent = "This page couldn't get your submarine ready. Reload it and join again."; $('#create').disabled = $('#solo').disabled = false; return;
    }
    net.send({ t: 'ready' });
  },
  room: onRoom,
  s(m) { game?.onSnapshot(m); },
  ev(m) { if (game) onEvent(m); },
});

/** Puts us in our submarine, once the sea is ready. */
function board(m) {
  if (game?.net === net && game.slot === m.slot && game.world === ocean.world) return;
  game = new Game(ocean, net, m.slot); game.onBoom = (b) => onEvent({ e: 'boom', ...b }); game.onSettle = (w) => sound.settle(Math.hypot(w.x - game.eye.x, w.y - game.eye.y, w.z - game.eye.z), w === game.wrecks[game.slot] ? 0 : game.side(w.x, w.z)); contacts.clear(); document.body.className = 'playing'; $('#hud').hidden = false; $('#menuError').textContent = ''; $('#create').disabled = $('#solo').disabled = false;
  $('#howJoin').replaceChildren(document.createElement('span'), ...(m.password ? [' The password is ', Object.assign(document.createElement('strong'), { textContent: m.password }), '; the link works without it.'] : [])); history.replaceState(null, '', `?room=${m.code}`); hud.timed = []; hud.held.clear(); if (room) onRoom(room); document.activeElement?.blur();
}

function onRoom(m) {
  const before = room; room = m; if (!game) return; const me = game.slot, others = m.players.filter((p, i) => p && i !== me), [foe] = others, crowd = m.seats > 2, names = (list) => new Intl.ListFormat('en').format(list.map((p) => p.name));
  game.paused = m.paused; hud.names(m, me); $('#lobby').hidden = m.phase !== 'waiting'; $('#practice').hidden = m.phase !== 'practice'; $('#result').hidden = m.phase !== 'matchEnd';
  if (m.phase === 'countdown' && !(before?.phase === 'countdown' && before.round === m.round)) { if (before?.round !== m.round || before?.phase !== 'play') { game.newRound(); sound.klaxon(); } }
  if (m.phase === 'waiting' && before?.phase !== 'waiting') game.newRound();
  if (m.phase === 'waiting') showLobby(m, me);
  hud.hold('paused', m.paused ? `${others.find((p) => !p.connected)?.name ?? 'Your opponent'} lost the connection. Waiting for them…` : null, '');
  if (m.phase === 'roundEnd') {
    const { winner, reason } = m.last, won = winner === me; const why = { enemy: won ? 'Enemy destroyed' : 'You were hit', ram: won ? 'You rammed them under' : 'They rammed you under', rock: won ? 'They wrecked on the rocks' : 'You wrecked on the rocks', pressure: won ? 'The deep crushed them' : 'The deep crushed your hull', time: won ? 'Time: your hull was stronger' : 'Time: their hull was stronger' }[reason];
    if (crowd) hud.banner(winner === null ? 'Round drawn' : won ? 'Round won' : `${m.players[winner]?.name ?? 'Nobody'} wins the round`, reason === 'time' ? (winner === null ? 'Time ran out with hulls equal' : 'Time: strongest hull') : winner === null ? 'No one was left afloat' : 'Last submarine afloat');
    else hud.banner(winner === null ? 'Round drawn' : won ? 'Round won' : 'Round lost', winner === null ? (reason === 'time' ? 'Time ran out with both hulls equal' : 'You sank each other') : why);
  } else if (m.phase !== 'countdown') hud.banner(null);
  if (m.phase === 'matchEnd') {
    const { winner, reason } = m.result, won = winner === me; $('#result h2').textContent = winner === null ? 'A draw' : won ? 'Victory' : crowd ? `${m.players[winner]?.name ?? 'Nobody'} wins` : 'Defeat'; $('#result p').textContent = reason === 'left' ? (crowd ? 'Everyone else left the game.' : 'Your opponent left the game.') : winner === null ? (crowd ? 'No captain got the better of the rest.' : 'Neither captain got the better of the other.') : won ? 'The sea is yours.' : crowd ? 'The rest of you are on the sea floor.' : 'They hunted you down.';
    const t = $('#result table'); t.replaceChildren(); if (foe) for (const row of [['', 'You', ...others.map((p) => p.name)], ['Rounds won', m.players[me].wins, ...others.map((p) => p.wins)], ...[['Torpedoes fired', 'fired'], ['Hits', 'hits'], ['Damage dealt', 'damage']].map(([n, k]) => [n, m.players[me].stats[k], ...others.map((p) => p.stats[k])])]) { const tr = t.insertRow(); for (const c of row) tr.insertCell().textContent = c; }
    const b = $('#rematch'); b.textContent = !foe ? 'Wait for another opponent' : crowd ? (m.players[me].rematch ? `Waiting for ${names(others.filter((p) => !p.rematch))}` : 'Rematch') : m.players[me].rematch ? `Waiting for ${foe.name}` : foe.rematch ? `Accept ${foe.name}'s rematch` : 'Rematch'; b.disabled = !!foe && m.players[me].rematch;
  }
}

/** Who is aboard while a game fills up, and what happens next. */
function showLobby(m, me) {
  const here = m.players.filter(Boolean), host = m.players[m.host], crowd = m.seats > 2;
  const late = here.find((p) => !p.ready);
  $('#lobby h2').textContent = !crowd && here.length > 1 && late ? `${late.name} is coming aboard` : crowd ? `${here.length} of ${m.seats} captains aboard` : 'Waiting for your opponent';
  $('#aboard').replaceChildren(...(crowd ? m.players.flatMap((p, i) => (p ? [Object.assign(document.createElement('li'), { className: 't' + i, textContent: p.name + (i === me ? ' (you)' : !p.connected ? ' (reconnecting)' : p.ready ? '' : ' (getting ready)') })] : [])) : []));
  $('#howJoin span').textContent = `Send ${crowd ? 'the others' : 'them'} the link, or tell them to pick your game in the lobby.`;
  const mine = m.host === me; $('#startNow').hidden = !crowd || !mine || here.length < 2; $('#startNow').disabled = !!late; $('#startNow').textContent = late ? `Waiting for ${late.name}` : `Start with ${here.length}`;
  $('#lobby .quiet').firstChild.textContent = crowd && !mine && host ? `${host.name} can start before everyone is here. Meanwhile, try the controls: ` : `The sea is yours until ${crowd ? 'the battle starts' : 'they arrive'}. Try the controls: `;
}
const digits = (yaw) => String(Math.round(deg(yaw)) % 360).padStart(3, '0'), bearing = (yaw) => digits(yaw) + '°';
/** Where something lies as seen from the bridge. */
function off(yaw, own) {
  const r = (deg(yaw) - deg(own) + 540) % 360 - 180, a = Math.abs(r), hand = r > 0 ? 'starboard' : 'port';
  return a < 8 ? 'dead ahead' : a > 172 ? 'dead astern' : a < 70 ? `off the ${hand} bow` : a <= 110 ? `on the ${hand} beam` : `off the ${hand} quarter`;
}
const reach = (d) => 'r' + Math.max(50, Math.min(600, Math.round(d / 50) * 50));       // the clip that speaks a range
function onEvent(e) {
  const s = game.shown, ear = game.eye, near = (o) => Math.hypot(o.x - ear.x, o.y - ear.y, o.z - ear.z), crowd = room?.seats > 2, named = (n) => room?.players[n]?.name ?? 'Someone', side = (o) => game.side(o.x, o.z);
  switch (e.e) {
    case 'boom': ocean.explosion(e.x, e.y, e.z, e.s, e.glow); sound.boom(near(e), near(e) > 15 ? side(e) : 0); break;
    case 'launch': { sound.launch(); const f = forward(s.yaw, s.pitch); ocean.effects.bubbles(s.x + f[0] * 15, s.y + f[1] * 15, s.z + f[2] * 15, 90, 2, 9, 0.6); break; }
    case 'incoming': hud.say('Torpedo launch heard', 'bad', 2.5); sound.alarm(); break;
    case 'ping': ocean.ping(e.own ? 0 : 1, e.own, e.x, e.y, e.z); sound.ping(e.own, e.own ? 0 : side(e)); if (!e.own) hud.say('Enemy ping: they are looking for you', 'bad'); break;
    case 'echo':
      if (e.none) { hud.say('Sonar: no contact', '', 3); sound.report(['none']); break; }
      sound.echoBack(); if (e.more) {
        const all = [e, ...e.more]; hud.say(`Sonar: ${all.length} contacts. ${all.map((c) => `${bearing(c.b)} ${c.d} m`).join(', ')}`, 'good', 9);
        sound.report(['n' + all.length, 'b' + digits(e.b), reach(e.d), ...e.more.map((c) => 'b' + digits(c.b))]); break;
      }
      hud.say(`Sonar: contact bearing ${bearing(e.b)}, ${e.d} m, ${off(e.b, s.yaw)}`, 'good', 7);
      sound.report(['conn', 'b' + digits(e.b), reach(e.d)]); break;
    case 'hit': sound.hit(); hurt = 1; ocean.shake = 3; break;
    case 'scored': hud.say('Hit!', 'good', 2.5); break;
    case 'target': hud.say(`Hit! Target hull at ${e.hull}%`, 'good', 3); break;
    case 'newtarget': game.replaced(e.slot); game.radio = null; hud.say('New target nearby. Ping (Q) to find it.', '', 5); break;
    case 'bump': sound.bump(); hurt = Math.max(hurt, 0.4); ocean.shake = Math.max(ocean.shake, 1.2); hud.say('Struck rock', 'bad', 2); break;
    case 'rammed': sound.hit(); hurt = Math.max(hurt, 0.6); ocean.shake = Math.max(ocean.shake, 2); hud.say('Collision!', 'bad', 2); break;
    case 'aground': sound.sand(); ocean.shake = 1; ocean.effects.silt(s.x, s.y - 3, s.z, 26, 6, 10, [0.7, 0.62, 0.45]); break;
    case 'afloat': sound.sand(); hud.say('Free of the sand', 'good'); break;
    case 'mastup': sound.mast(true); hud.say(`Mast up. Hold for ${RULES.mastTime} seconds`, '', 3.5); break;
    case 'mastdown': sound.mast(false); if (e.why === 'deep' || e.why === 'fast') hud.say(`Mast lowered: too ${e.why}`, '', 3); break;
    case 'enemymast': sound.radio(game.sideOf(e.b)); hud.say(`Enemy radio mast up, bearing ${bearing(e.b)}`, 'bad', 4); break;
    case 'radio': sound.radio(); if (e.none) { hud.say('Radio: no enemy reported', '', 4); break; }
      game.radio = { x: e.x, z: e.z, until: performance.now() / 1000 + RULES.radioShow }; hud.say(`Radio: enemy near bearing ${bearing(Math.atan2(e.x - s.x, e.z - s.z))}, about ${Math.round(Math.hypot(e.x - s.x, e.z - s.z) / 50) * 50} m`, 'good', 7); break;
    case 'minelaid': sound.mine(); break;
    case 'decoy': sound.decoy(); break;
    case 'supply': sound.supply(); hud.say('Supplies aboard: hull repaired, weapons restocked', 'good', 3.5); break;
    case 'sweep': sound.klaxon(); hud.say(crowd ? 'All submarines revealed' : 'Both submarines revealed', '', 3); break;
    case 'sunk': game.onSunk(e); sound.sinking(near(e), e.slot === game.slot ? 0 : side(e)); if (crowd && room.phase === 'play') { tellSunk(e, named); break; } if (e.slot !== game.slot && room?.phase === 'waiting') break; if (room?.phase === 'practice' && e.slot !== game.slot) hud.say('Target destroyed', 'good', 4); else if (['waiting', 'practice'].includes(room?.phase)) hud.say('Your sub was lost. A new one is ready.', '', 4); break;
    case 'left': hud.say(`${e.name} left the game`, '', 4); break;
  }
}
function tellSunk(e, named) {
  const me = game.slot, own = e.slot === me, by = e.by === null || e.by === e.slot ? null : e.by, how = { rock: 'wrecked on the rocks', pressure: 'crushed by the deep' }[e.why];
  hud.say(own ? `You were ${how ?? (by === null ? 'sunk by your own weapon' : `sunk by ${named(by)}`)}` : by === me ? `You sank ${named(e.slot)}` : `${named(e.slot)} was ${how ?? (by === null ? 'sunk by their own weapon' : `sunk by ${named(by)}`)}`, own ? 'bad' : by === me ? 'good' : '', 6);
}

function toMenu() {
  game = null; room = null; sound.hush(); document.body.className = 'menu'; refreshGames(); for (const id of ['#hud', '#lobby', '#practice', '#result', '#chart']) $(id).hidden = true; hud.banner(null); $('#pause').close(); document.body.classList.remove('ghost'); for (let n = 0; n < 4; n++) ocean.sub(n, null, 0); ocean.sunken([], 0); for (const k of ['torpedo', 'mine']) ocean.sweepProps(k); sound.frame(null, 1);
}

// ---- menus ---------------------------------------------------------------------------
const myName = () => { store.set('name', $('#name').value.trim()); return $('#name').value.trim(); };
let asked = null, renewed = false;
const request = (first) => { asked = first; net.seat = null; net.open({ ...first, v: VERSION }); };
const start = (practice) => { sound.start(); $('#menuError').textContent = ''; $('#create').disabled = $('#solo').disabled = true; request({ t: 'create', name: myName(), map, practice, ...(practice ? {} : { players: seats, password: $('#newPassword').value.trim() }) }); };
function pickSeats(n) { seats = n; store.set('players', n); [...$('#seats').children].forEach((b) => { const on = +b.textContent === n; b.setAttribute('aria-checked', on); }); }
[...$('#seats').children].forEach((b) => (b.onclick = () => pickSeats(+b.textContent))); pickSeats([2, 3, 4].includes(+store.get('players', 2)) ? +store.get('players', 2) : 2);
$('#startNow').onclick = (e) => { net.send({ t: 'start' }); e.target.blur(); };
$('#create').onclick = () => { if (!/^([\p{L}\p{N}]{4,10})?$/u.test($('#newPassword').value.trim())) { $('#menuError').textContent = 'The password must be 4 to 10 letters or digits.'; return $('#newPassword').focus(); } start(false); };
$('#newPassword').onkeydown = (e) => { if (e.key === 'Enter') $('#create').click(); }; $('#solo').onclick = () => start(true);
const join = (how) => { sound.start(); $('#menuError').textContent = ''; request({ t: 'join', name: myName(), ...how }); };

// The list of games keeps itself up to date while the menu is on screen.
let asking = null, listed = '';
async function refreshGames() {
  if (game || document.hidden || $('#joinBox').hidden) return;
  let list = null; try { const r = await fetch('games', { cache: 'no-store' }); if (r.ok) list = await r.json(); } catch { /* shown below */ }
  const now = JSON.stringify(list); if (now === listed) return; listed = now;
  const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
  $('#games').replaceChildren(...(!list?.length ? [el('li', list ? 'No games yet. Create one, and it appears here for others to join.' : "Can't reach the game server. Trying again…", { className: 'quiet' })] : list.map((g) => {
    const li = el('li', ''), text = el('div', ''); text.append(el('b', g.names.join(g.seats > 2 ? ', ' : ' v ')), el('small', `${MAPS[g.map]?.name ?? ''}, ${g.open && g.seats > 2 ? `${g.names.length} of ${g.seats} aboard, ` : ''}${!g.open ? 'battle in progress' : g.locked ? 'password needed' : 'open to anyone'}`)); li.append(text);
    if (g.open) li.append(el('button', g.locked ? '🔒 Join' : 'Join', { ariaLabel: `Join ${g.names[0]}'s game`, onclick: () => (g.locked ? askPassword(g) : join({ n: g.n })) })); return li;
  })));
}
setInterval(refreshGames, 3000); document.addEventListener('visibilitychange', refreshGames);
function askPassword(g, error = '') {
  asking = g; $('#askText').textContent = `${g.names[0]}'s game has a password. Ask them for it to join.`; $('#askError').textContent = error; if (!$('#ask').open) { $('#password').value = ''; $('#ask').showModal(); } $('#password').select();
}
$('#askForm').onsubmit = (e) => { e.preventDefault(); const password = $('#password').value.trim(); if (!password) return $('#password').focus(); join({ n: asking.n, password }); };
$('#askCancel').onclick = () => $('#ask').close(); $('#ask').addEventListener('close', () => { if (!game) asking = null; });
/** Someone who followed a link sees only that game, until they ask for the rest. */
function invite(code) {
  $('#inviteBox').hidden = !code; $('#hostBox').hidden = $('#joinBox').hidden = !!code; $('#accept').onclick = () => join({ code }); refreshGames();
}
$('#decline').onclick = () => { history.replaceState(null, '', location.pathname); $('#menuError').textContent = ''; invite(null); };
$('#copy').onclick = async () => { const link = location.href; try { await navigator.clipboard.writeText(link); $('#copy').textContent = 'Link copied'; } catch { prompt('Copy this link:', link); } setTimeout(() => ($('#copy').textContent = 'Copy invite link'), 2500); };
$('#rematch').onclick = () => net.send({ t: room?.players.some((p, i) => p && i !== game.slot) ? 'rematch' : 'wait' });
const acts = {
  quality() { const q = LEVELS[(LEVELS.indexOf(ocean.pipeline.name) + 1) % 3]; store.set('quality', q); setQuality(q); }, sound() { sound.next(); labels(); }, resume() { $('#pause').close(); },
  leave() { net.leave(); history.replaceState(null, '', location.pathname); toMenu(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act],[data-open]'); if (!b) return; if (b.dataset.act) acts[b.dataset.act](); else { $('#pause').close(); $('#' + b.dataset.open).showModal(); } b.blur(); });

// ---- controls --------------------------------------------------------------------------
const HELD = ['KeyA', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], ACTION = { Space: 'fire', KeyQ: 'ping', KeyE: 'mine', KeyX: 'decoy', KeyC: 'mast' };
addEventListener('keydown', (e) => {
  if (!game || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (game.ghost && ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) { if (!e.repeat) game.switchWatch(/Left|A$/.test(e.code) ? -1 : 1); e.preventDefault(); return; }
  if (HELD.includes(e.code)) { game.keys.add(e.code); e.preventDefault(); return; }
  if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
  if (e.code === 'KeyW') game.order = Math.min(ORDERS.length - 1, game.order + 1); else if (e.code === 'KeyS') game.order = Math.max(0, game.order - 1);
  else if (ACTION[e.code]) { if (e.code === 'Space' && document.activeElement?.tagName === 'BUTTON') return; e.preventDefault(); net.send({ t: ACTION[e.code] });
    if (e.code === 'KeyC' && game.latest && !game.latest.mast[0]) { const block = mastBlock(game.shown), wait = Math.ceil(game.latest.mast[2]); if (block) hud.say(block === 'deep' ? `Mast: rise to ${RULES.mastDepth} m first` : 'Mast: slow to Silent first', '', 2.5); else if (wait) hud.say(`Mast ready in ${wait} s`, '', 1.5); }
    if (e.code === 'Space' && !game.latest?.tubes.includes(0)) hud.say(game.latest?.tubes.every((t) => t < 0) ? 'No torpedoes left. Find supplies.' : 'Reloading', '', 1.5); }
  else if (e.code === 'KeyL') game.lamp = !game.lamp; else if (e.code === 'KeyV') game.resetView(); else if (e.code === 'KeyM') $('#chart').hidden = !$('#chart').hidden; else if (e.code === 'KeyH') $('#help').showModal();
  else if (e.code === 'Escape') { if (!$('#chart').hidden) $('#chart').hidden = true; else $('#pause').showModal(); e.preventDefault(); }
});
// Browsers keep a page silent until it is touched, and a reload mid-match starts that over.
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => sound.start(), true);
addEventListener('keyup', (e) => game?.keys.delete(e.code)); addEventListener('blur', () => game?.keys.clear());
const view = $('#view');
view.onpointerdown = (e) => { if (!game) return; view.setPointerCapture(e.pointerId); game.view.held = true; sound.start(); }; view.onpointermove = (e) => { if (game?.view.held) game.drag(e.movementX, e.movementY); };
view.onpointerup = view.onpointercancel = () => { if (game) game.view.held = false; }; view.addEventListener('wheel', (e) => { game?.zoom(e.deltaY); e.preventDefault(); }, { passive: false });
document.addEventListener('visibilitychange', () => { if (document.hidden) { game?.keys.clear(); if (game) net.send({ t: 'in', s: game.seq, o: game.order, r: 0, v: 0 }); } });

// ---- the frame loop ---------------------------------------------------------------------
/** Behind the menu, a sub idles past a coral head. */
function showcase(t, dt) {
  const w = ocean.world, m = w.map.showcase, h = m ? { ...m, tall: -7 } : w.coralHeads.reduce((a, b) => (Math.hypot(a.x - w.map.shelves[0].x, a.z - w.map.shelves[0].z) < Math.hypot(b.x - w.map.shelves[0].x, b.z - w.map.shelves[0].z) ? a : b));
  const a = t * 0.045, y = Math.min(-9, Math.max(h.y + h.tall + 7, w.topAt(h.x + Math.cos(a) * 34, h.z + Math.sin(a) * 34) + 9)); showcase.y = showcase.y === undefined ? y : showcase.y + (y - showcase.y) * Math.min(1, dt * 0.7);
  const s = { x: h.x + Math.cos(a) * 34, y: showcase.y, z: h.z + Math.sin(a) * 34, yaw: -a, pitch: 0, speed: 2, yr: 0 }; ocean.sub(0, s, dt, 1); ocean.sub(1, null, dt);
  const q = a + 0.42; let cx = h.x + Math.cos(q) * 62, cz = h.z + Math.sin(q) * 62; ocean.camera.position.set(cx, Math.min(-3, Math.max(s.y - 2, w.topAt(cx, cz) + 5)), cz); ocean.camera.lookAt(s.x, s.y + 1, s.z); ocean.camera.rotateY(0.24);
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame); const ms = now - last, dt = Math.min(0.1, ms / 1000); last = now; if (!ocean.world) return;
  if (game && game.world === ocean.world) {
    game.update(dt); if (game.latest) { hud.update(game, ocean.camera); if (!$('#chart').hidden) hud.chart(game); }
    const m = game.latest, s = game.shown; sound.frame(game.heard(), dt); if (hud.danger && (beep -= dt) < 0) { sound.alarm(); beep = Math.max(0.28, Math.min(1.2, hud.danger / 170)); }
    // The hull starts to complain at 110 m, and more often the deeper she goes.
    if (s.y < -110 && (creak -= dt) < 0) { sound.creak(); creak = (4 + Math.random() * 12) * Math.max(0.6, 3.4 + s.y / 75); }
    if (m) { const ready = m.tubes.filter((x) => x === 0).length; if (ready > tubes && game.live) sound.loaded(); tubes = ready; }
    if (m) { for (const c of m.c) if (!contacts.has(c.id)) { contacts.add(c.id); sound.contact(game.sideOf(c.b)); } contacts = new Set(m.c.map((c) => c.id)); if (m.ph === 'countdown' && room?.phase === 'countdown') hud.banner(String(Math.max(1, Math.ceil(m.tm))), `Round ${room?.round ?? 1}`); }
  } else { showcase(now / 1000, dt); sound.frame(null, dt); }
  hurt *= Math.exp(-1.5 * dt); const low = game?.latest && !game.ghost && game.latest.hull < 30 ? 0.16 + 0.1 * Math.sin(now / 260) : 0; ocean.render(dt, { hurt: Math.max(hurt, low) }); ocean.pipeline.adapt();
}
requestAnimationFrame(frame);

const invited = new URLSearchParams(location.search).get('room')?.toUpperCase();
pickMap(0); invite(invited);
const again = sessionStorage.getItem(AGAIN); sessionStorage.removeItem(AGAIN);
if (again) { renewed = true; request(JSON.parse(again)); }
else if (invited && net.seat?.code === invited) net.open({ t: 'resume', ...net.seat });
if (location.hostname === 'localhost') window.subhunt = { get game() { return game; }, ocean, hud, net };
