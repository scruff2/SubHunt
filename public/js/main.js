import { MAPS } from '../shared/maps.js';
import { OPTIONS, MISSIONS, TREASURE, pickOptions } from '../shared/options.js';
import { ORDERS, RULES, forward, mastBlock } from '../shared/sim.js';
import { Ocean } from './gfx/ocean.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { Hud, deg } from './hud.js';
import { CAMPAIGN, CHAPTERS } from '../shared/campaign.js';
import { Campaign, finished } from './campaign.js';
import { addMatch, records, forget } from './record.js';
import { Sound } from './audio.js';
import { Station } from './station.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const store = { get: (k, d) => localStorage.getItem('subhunt-' + k) ?? d, set: (k, v) => localStorage.setItem('subhunt-' + k, v) };
const sound = new Sound(), hud = new Hud(), LEVELS = ['high', 'medium', 'low'];
const VERSION = $('meta[name=version]').content, AGAIN = 'subhunt-again';
let ocean, game = null, room = null, map = 0, online = true, creak = 20, beep = 0, contacts = new Set(), hurt = 0, tubes = 2, seats = 2;

let station;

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
  s(m) { game?.onSnapshot(m); if (game) station.hear(m, m.me); },
  ev(m) { if (game) onEvent(m); },
});
station = new Station(net);

/** Puts us in our submarine, once the sea is ready. */
function board(m) {
  if (game?.net === net && game.slot === m.slot && game.world === ocean.world) return;
  game = new Game(ocean, net, m.slot); game.onBoom = (b) => onEvent({ e: 'boom', ...b }); game.gale = m.opt?.weather === 'storm'; ocean.setSky(m.opt?.time, m.opt?.weather); if (m.mission || (m.opt?.ships ?? 'none') !== 'none') ocean.prepareAbove(); net.send({ t: 'lamp', on: true }); game.onSettle = (w) => sound.settle(Math.hypot(w.x - game.eye.x, w.y - game.eye.y, w.z - game.eye.z), w === game.wrecks[game.slot] ? 0 : game.side(w.x, w.z)); contacts.clear(); station.clear(); station.toggle(false); document.body.className = 'playing'; $('#hud').hidden = false; $('#menuError').textContent = ''; $('#create').disabled = $('#solo').disabled = false;
  $('#howJoin').replaceChildren(document.createElement('span'), ...(m.password ? [' The password is ', Object.assign(document.createElement('strong'), { textContent: m.password }), '; the link works without it.'] : [])); history.replaceState(null, '', `?room=${m.code}`); hud.timed = []; hud.since = null; hud.held.clear(); if (room) onRoom(room); document.activeElement?.blur();
}

/** The menu, or the help opened from it. */
let fromMenu = false; const reading = () => $('#pause').open || (fromMenu && $('#help').open);
for (const id of ['#pause', '#help']) $(id).addEventListener('close', () => { if (reading()) return; fromMenu = false; if (game) net.send({ t: 'hold', on: false }); });

function onRoom(m) {
  const before = room; room = m; if (!game) return; const me = game.slot, others = m.players.filter((p, i) => p && i !== me), teams = m.opt?.mode === 'teams', ours = (n) => n === me || (teams && n !== null && n % 2 === me % 2), [foe] = others, crowd = m.seats > 2, names = (list) => new Intl.ListFormat('en').format(list.map((p) => p.name));
  game.teams = teams; ocean.colours(teams); game.paused = m.paused; game.freeze(!!m.held); hud.freeze(!!m.held); $('#pause p').textContent = m.alone ? 'The game is paused.' : 'The match keeps running.'; if (m.alone && !m.held && reading()) net.send({ t: 'hold', on: true }); hud.names(m, me); $('#lobby').hidden = m.phase !== 'waiting'; $('#practice').hidden = m.phase !== 'practice'; $('#result').hidden = m.phase !== 'matchEnd';
  if (m.phase === 'countdown' && !(before?.phase === 'countdown' && before.round === m.round)) { if (before?.round !== m.round || before?.phase !== 'play') { game.newRound(); station.clear(); sound.klaxon(); } }
  if (m.phase === 'countdown' || m.phase === 'matchEnd') game.stopReel(); if (m.phase === 'matchEnd' && before && before.phase !== 'matchEnd' && m.players[me]) note(m, me, others, ours);
  if (m.phase === 'waiting' && before?.phase !== 'waiting') game.newRound();
  if (m.chapter != null && m.left) try { finished(captain(), m.chapter, m.left); } catch (e) { console.warn('The campaign could not be saved', e); }
  if (m.phase === 'waiting') showLobby(m, me);
  hud.hold('paused', m.paused ? `${others.find((p) => !p.connected)?.name ?? 'Your opponent'} lost the connection. Waiting for them…` : null, '');
  if (m.phase === 'roundEnd') {
    const { winner, reason } = m.last, won = ours(winner); const why = { enemy: won ? 'Enemy destroyed' : 'You were hit', ram: won ? 'You rammed them under' : 'They rammed you under', rock: won ? 'They wrecked on the rocks' : 'You wrecked on the rocks', pressure: won ? 'The deep crushed them' : 'The deep crushed your hull', time: won ? 'Time: your hull was stronger' : 'Time: their hull was stronger', charge: won ? 'The destroyer sank them' : "The destroyer's depth charges sank you", ship: won ? 'They ran into a ship' : 'You ran into a ship' }[reason];
    const artifacts = `${TREASURE.wins} artifacts brought home`, special = reason === 'convoy' ? (m.guard === null ? 'By freighters sunk' : won === ours(m.guard) ? 'The convoy got through' : 'The convoy is lost') : reason === 'treasure' ? artifacts : reason === 'time' && m.opt?.mode === 'treasure' ? 'Time: by artifacts brought home' : null;
    if (m.mission) hud.banner(won ? (m.chapter != null ? 'Chapter complete' : 'Mission complete') : 'Mission failed', outcome(m, won, reason));
    else if (special) hud.banner(winner === null ? 'Round drawn' : won ? (teams ? 'Your team wins the round' : 'Round won') : teams ? 'They win the round' : crowd ? `${m.players[winner]?.name ?? 'Nobody'} wins the round` : 'Round lost', special);
    else if (teams) hud.banner(winner === null ? 'Round drawn' : won ? 'Your team wins the round' : 'They win the round', reason === 'time' ? 'Time ran out' : winner === null ? 'No one was left afloat' : won ? 'Both enemies are down' : 'You are both down');
    else if (crowd) hud.banner(winner === null ? 'Round drawn' : won ? 'Round won' : `${m.players[winner]?.name ?? 'Nobody'} wins the round`, reason === 'time' ? (winner === null ? 'Time ran out with hulls equal' : 'Time: strongest hull') : winner === null ? 'No one was left afloat' : 'Last submarine afloat');
    else hud.banner(winner === null ? 'Round drawn' : won ? 'Round won' : 'Round lost', winner === null ? (reason === 'time' ? 'Time ran out with both hulls equal' : 'You sank each other') : why);
  } else if (m.phase !== 'countdown') hud.banner(null);
  if (m.phase === 'matchEnd') {
    const { winner, reason } = m.result, won = ours(winner); $('#result h2').textContent = winner === null ? 'A draw' : won ? 'Victory' : crowd && !teams ? `${m.players[winner]?.name ?? 'Nobody'} wins` : 'Defeat'; $('#result p').textContent = reason === 'left' ? (crowd ? 'Everyone else left the game.' : 'Your opponent left the game.') : winner === null ? (crowd ? 'No captain got the better of the rest.' : 'Neither captain got the better of the other.') : won ? 'The sea is yours.' : teams ? 'They hunted you both down.' : crowd ? 'The rest of you are on the sea floor.' : 'They hunted you down.';
    if (m.mission) { $('#result h2').textContent = won ? (m.chapter != null ? 'Chapter complete' : 'Mission complete') : 'Mission failed'; $('#result p').textContent = won && m.chapter != null ? CHAPTERS[m.chapter].won : outcome(m, won, reason); }
    const t = $('#result table'), rows = [['Torpedoes fired', 'fired'], ['Hits', 'hits'], ['Damage dealt', 'damage'], ['Longest hit, m', 'longest'], ...(m.opt?.ships !== 'none' || m.mission ? [['Ships sunk', 'ships']] : [])]; t.replaceChildren(); if (foe || m.mission) for (const row of m.mission ? [['', 'You'], ...rows.map(([n, k]) => [n, m.players[me].stats[k]]), ...(m.left ? [['Hull left', m.left.hull + '%'], ['Torpedoes left', m.left.torpedoes]] : [])] : [['', 'You', ...others.map((p) => p.name)], ['Rounds won', m.players[me].wins, ...others.map((p) => p.wins)], ...rows.map(([n, k]) => [n, m.players[me].stats[k], ...others.map((p) => p.stats[k])])]) { const tr = t.insertRow(); for (const c of row) tr.insertCell().textContent = c; }
    const b = $('#rematch'); b.textContent = m.mission ? (!won ? 'Try again' : m.chapter == null ? 'Play it again' : m.chapter + 1 < CHAPTERS.length ? 'Next chapter' : 'Finish') : !foe ? 'Wait for another opponent' : crowd ? (m.players[me].rematch ? `Waiting for ${names(others.filter((p) => !p.rematch))}` : 'Rematch') : m.players[me].rematch ? `Waiting for ${foe.name}` : foe.rematch && !foe.bot ? `Accept ${foe.name}'s rematch` : 'Rematch'; b.disabled = !!foe && m.players[me].rematch; b.onclick = won && m.chapter != null ? () => { acts.leave(); campaign.open(captain()); } : again;
  }
}
/** How a mission ended, in words. */
function outcome(m, won, reason) {
  if (won) return { gauntlet: 'You slipped through.', rescue: 'You found her in time. Help is on its way.', minefield: 'You are clear of the mines.', wolfpack: 'Two freighters are on the bottom.', duel: 'She is on the bottom.' }[m.mission];
  return { time: 'You ran out of time.', away: 'Too many freighters got away.', rock: 'You wrecked on the rocks.', pressure: 'The deep crushed your hull.', charge: "The destroyer's depth charges sank you.", ship: 'You ran into a ship.', left: 'The mission was broken off.' }[reason] ?? 'Your submarine was sunk.';
}
/** Writes a finished match into the captain's record. */
function note(m, me, others, ours) { const p = m.players[me], { winner } = m.result; try { addMatch(p.name, { won: winner !== null && ours(winner), computer: others.length > 0 && others.every((q) => q.bot), mission: m.mission, stats: p.stats }); } catch (e) { console.warn('The record could not be saved', e); } }

/** Who is aboard while a game fills up, and what happens next. */
function showLobby(m, me) {
  const here = m.players.filter(Boolean), host = m.players[m.host], crowd = m.seats > 2;
  const late = here.find((p) => !p.ready);
  $('#lobby h2').textContent = !crowd && here.length > 1 && late ? `${late.name} is coming aboard` : crowd ? `${here.length} of ${m.seats} captains aboard` : 'Waiting for your opponent';
  $('#aboard').replaceChildren(...(crowd ? m.players.flatMap((p, i) => (p ? [Object.assign(document.createElement('li'), { className: 't' + (m.opt?.mode === 'teams' ? i % 2 : i), textContent: p.name + (i === me ? ' (you)' : !p.connected ? ' (reconnecting)' : p.ready ? '' : ' (getting ready)') })] : [])) : []));
  $('#howJoin span').textContent = `Send ${crowd ? 'the others' : 'them'} the link, or tell them to pick your game in the lobby.`;
  const mine = m.host === me, teams = m.opt?.mode === 'teams', filled = m.opt && m.opt.fill !== 'none', spare = m.seats - here.length; $('#startNow').hidden = !mine || !(filled || (crowd && !teams && here.length > 1)); $('#startNow').disabled = !!late;
  $('#startNow').textContent = late ? `Waiting for ${late.name}` : filled ? `Start with ${spare} computer captain${spare > 1 ? 's' : ''}` : `Start with ${here.length}`; $('#swap').hidden = !teams || !m.players.some((p, i) => !p && i % 2 !== me % 2);
  if (teams) $('#lobby h2').textContent += `: you are ${me % 2 ? 'blue' : 'orange'}`;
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
    case 'boom': ocean.explosion(e.x, e.y, e.z, e.s, e.glow, e.inside); sound.boom(near(e), near(e) > 15 ? side(e) : 0); break;
    case 'launch': { sound.launch(); const f = forward(s.yaw, s.pitch); ocean.effects.bubbles(s.x + f[0] * 15, s.y + f[1] * 15, s.z + f[2] * 15, 90, 2, 9, 0.6); break; }
    case 'incoming': hud.say('Torpedo launch heard', 'bad', 2.5); sound.alarm(); break;
    case 'ping': ocean.ping(e.own ? 0 : 1, e.own, e.x, e.y, e.z); sound.ping(e.own, e.own ? 0 : side(e)); if (!e.own) hud.say(e.ship ? 'Destroyer pinging: it is looking for submarines' : 'Enemy ping: they are looking for you', 'bad'); break;
    case 'echo':
      if (e.none) { hud.say('Sonar: no contact', '', 3); sound.report(['none']); break; }
      sound.echoBack(); if (e.more) {
        const all = [e, ...e.more]; hud.say(`Sonar: ${all.length} contacts. ${all.map((c) => `${bearing(c.b)} ${c.d} m`).join(', ')}`, 'good', 9);
        // Up to three are read out. With more, he gives the nearest, and the screen lists the rest.
        sound.report(all.length > 3 ? ['conn', 'b' + digits(e.b), reach(e.d)] : ['n' + all.length, 'b' + digits(e.b), reach(e.d), ...e.more.map((c) => 'b' + digits(c.b))]); break;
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
    case 'radio': sound.radio(); if (e.ship) { hud.say(`Radio: convoy near bearing ${bearing(Math.atan2(e.x - s.x, e.z - s.z))}, about ${Math.round(Math.hypot(e.x - s.x, e.z - s.z) / 50) * 50} m`, 'good', 7); game.radio = { x: e.x, z: e.z, until: performance.now() / 1000 + RULES.radioShow }; break; } if (e.none) { hud.say('Radio: no enemy reported', '', 4); break; }
      game.radio = { x: e.x, z: e.z, until: performance.now() / 1000 + RULES.radioShow }; hud.say(`Radio: enemy near bearing ${bearing(Math.atan2(e.x - s.x, e.z - s.z))}, about ${Math.round(Math.hypot(e.x - s.x, e.z - s.z) / 50) * 50} m`, 'good', 7); break;
    case 'minelaid': sound.mine(); break;
    case 'decoy': sound.decoy(); break;
    case 'supply': sound.supply(); hud.say('Supplies aboard: hull repaired, weapons restocked', 'good', 3.5); break;
    case 'sweep': sound.klaxon(); hud.say(crowd ? 'All submarines revealed' : 'Both submarines revealed', '', 3); break;
    case 'sunk': game.onSunk(e); sound.sinking(near(e), e.slot === game.slot ? 0 : side(e)); if ((crowd || room?.opt?.mode === 'treasure') && !room.mission && room.phase === 'play') { tellSunk(e, named); if (e.slot === game.slot && room.opt.mode === 'treasure') hud.say(`A new submarine is ready in ${TREASURE.back} seconds`, '', 6); break; } if (e.slot !== game.slot && room?.phase === 'waiting') break; if (room?.phase === 'practice' && e.slot !== game.slot) hud.say('Target destroyed', 'good', 4); else if (['waiting', 'practice'].includes(room?.phase)) hud.say('Your sub was lost. A new one is ready.', '', 4); break;
    case 'damage': sound.damage(e.k); ocean.shake = Math.max(ocean.shake, 0.8); hud.say({ leak: 'Leak! The noise gives you away', jam: 'Rudder jammed: she turns badly', power: 'Electrics damaged: sonar and lamp failing' }[e.k] + '. Go slow to repair faster', 'bad', 5); break;
    case 'mended': sound.mended(); hud.say({ leak: 'Leak stopped', jam: 'Rudder free again', power: 'Electrics repaired' }[e.k], 'good', 3); break;
    case 'fish': ocean.life.startle(e.i); if (e.b !== undefined) { sound.shoal(game.sideOf(e.b)); hud.say(`Fish startled, bearing ${bearing(e.b)}: something passed them`, '', 5); } break;
    case 'scope': sound.scope(!!e.up); if (e.up) hud.say('Periscope up. Drag to turn it, wheel to zoom', '', 4); else if (e.why) hud.say(`Periscope lowered: too ${e.why}`, '', 3); break;
    case 'charges': { const d = Math.hypot(e.x - s.x, e.z - s.z); sound.splash(d, side(e)); hud.say(d < 90 ? 'Depth charges overhead!' : `Depth charges dropped, bearing ${bearing(Math.atan2(e.x - s.x, e.z - s.z))}`, d < 90 ? 'bad' : '', 4); break; }
    case 'shiphit': game.onShipHit(e); hud.say(`${e.kind === 'destroyer' ? 'Destroyer' : 'Freighter'} hit and on fire`, 'good', 4); break;
    case 'shipsunk': game.onShipSunk(e); sound.sinking(Math.hypot(e.x - ear.x, ear.y, e.z - ear.z), side(e)); hud.say(`${e.kind === 'destroyer' ? 'Destroyer' : 'Freighter'} sunk${e.by === null ? '' : e.by === game.slot ? ' by you' : ` by ${named(e.by)}`}`, e.by === game.slot || game.friend(e.by) ? 'good' : '', 5); break;
    case 'taken': if (e.slot === game.slot) { sound.treasure(); hud.say('Artifact aboard. Take it home', 'good', 5); } else hud.say(`${named(e.slot)} picked up an artifact`, game.friend(e.slot) ? 'good' : 'bad', 5); break;
    case 'banked': if (e.slot === game.slot || game.friend(e.slot)) sound.treasure(); hud.say(e.slot === game.slot ? 'Artifact safely home' : `${named(e.slot)} brought an artifact home`, e.slot === game.slot || game.friend(e.slot) ? 'good' : 'bad', 5); break;
    case 'dropped': hud.say(e.slot === game.slot ? 'Your artifact went down with you' : `${named(e.slot)}'s artifact is on the bottom`, e.slot === game.slot ? 'bad' : 'good', 5); break;
    case 'back': game.replaced(e.slot); if (e.slot === game.slot) { game.order = 1; hud.say('New submarine ready', 'good', 4); } break;
    case 'tapping': sound.tapping(e.q, game.sideOf(e.b)); hud.say(`Tapping heard ${e.q > 0.75 ? 'close by' : e.q > 0.4 ? 'some way off' : 'far off'}, bearing ${bearing(e.b)}`, '', 6); break;
    case 'replay': game.lastReel = e; if (e.offer) hud.say('Press K to watch the hit from the torpedo', '', 7); else if (room?.phase === 'roundEnd') game.play(e); break;
    case 'left': hud.say(`${e.name} left the game`, '', 4); break;
  }
}
function tellSunk(e, named) {
  const me = game.slot, own = e.slot === me, by = e.by === null || e.by === e.slot ? null : e.by, how = { rock: 'wrecked on the rocks', pressure: 'crushed by the deep', charge: "sunk by the destroyer's depth charges", ship: 'sunk by running into a ship' }[e.why];
  hud.say(own ? `You were ${how ?? (by === null ? 'sunk by your own weapon' : `sunk by ${named(by)}`)}` : by === me ? `You sank ${named(e.slot)}` : `${named(e.slot)} was ${how ?? (by === null ? 'sunk by their own weapon' : `sunk by ${named(by)}`)}`, own ? 'bad' : by === me ? 'good' : '', 6);
}

function toMenu() {
  station.toggle(false); station.clear(); game = null; room = null; sound.hush(); document.body.className = 'menu'; refreshGames(); for (const id of ['#hud', '#lobby', '#practice', '#result', '#chart']) $(id).hidden = true; hud.banner(null); $('#pause').close(); document.body.classList.remove('ghost'); for (let n = 0; n < 4; n++) ocean.sub(n, null, 0); ocean.sunken([], 0); ocean.pod([], 0); ocean.fleet([], 0); ocean.scope = null; ocean.lookout = hud.picture(null); ocean.relics = []; ocean.setSky(); document.body.classList.remove('scoped', 'replay', 'dark'); for (const k of ['torpedo', 'mine', 'charge', 'relic']) ocean.sweepProps(k); sound.frame(null, 1);
}

// ---- menus ---------------------------------------------------------------------------
const myName = () => { store.set('name', $('#name').value.trim()); return $('#name').value.trim(); };
let asked = null, renewed = false;
const request = (first) => { asked = first; net.seat = null; net.open({ ...first, v: VERSION }); };
const start = (how) => { sound.start(); $('#menuError').textContent = ''; $('#create').disabled = $('#solo').disabled = true; request({ t: 'create', name: myName(), map, ...how }); };
let options = pickOptions(JSON.parse(store.get('options', '{}')));
/** The settings that make this game different from the usual one, in words. */
const unusual = (o) => Object.entries(pickOptions()).filter(([k, usual]) => o?.[k] && o[k] !== usual).map(([k]) => (k === 'fill' ? `computer captains (${o[k]})` : k === 'ships' ? `${o[k] === 'convoy' ? 'a convoy' : 'a destroyer'}` : OPTIONS[k].values[o[k]].toLowerCase()));
$('#options').replaceChildren(...Object.entries(OPTIONS).map(([k, o]) => {
  const label = document.createElement('label'), pick = document.createElement('select'); pick.append(...Object.entries(o.values).map(([v, text]) => new Option(text, v, false, options[k] === v))); label.append(o.label, pick);
  pick.onchange = () => { options[k] = pick.value; store.set('options', JSON.stringify(options)); showOptions(); }; return label;
}));
function showOptions() { const list = unusual(options); $('#more summary span').textContent = list.length ? ': ' + list.join(', ') : ''; for (const b of $('#seats').children) b.disabled = options.mode === 'teams'; pickSeats(seats); }
function pickSeats(n) { seats = n; store.set('players', n); [...$('#seats').children].forEach((b) => { const on = +b.textContent === (options.mode === 'teams' ? 4 : n); b.setAttribute('aria-checked', on); }); }
[...$('#seats').children].forEach((b) => (b.onclick = () => pickSeats(+b.textContent))); pickSeats([2, 3, 4].includes(+store.get('players', 2)) ? +store.get('players', 2) : 2); showOptions();
$('#swap').onclick = (e) => { net.send({ t: 'swap' }); e.target.blur(); };
$('#startNow').onclick = (e) => { net.send({ t: 'start' }); e.target.blur(); };
$('#create').onclick = () => { if (!/^([\p{L}\p{N}]{4,10})?$/u.test($('#newPassword').value.trim())) { $('#menuError').textContent = 'The password must be 4 to 10 letters or digits.'; return $('#newPassword').focus(); } start({ players: options.mode === 'teams' ? 4 : seats, password: $('#newPassword').value.trim(), options }); };
$('#newPassword').onkeydown = (e) => { if (e.key === 'Enter') $('#create').click(); };
for (const b of $$('[data-solo]')) b.onclick = () => { $('#alone').close(); const kind = b.dataset.solo, level = $('#skill').value, { mode, time, weather, ships } = options; store.set('skill', level); store.set('rivals', $('#rivals').value); start(kind === 'target' ? { practice: true, options: { time, weather } } : { solo: true, players: mode === 'teams' ? 4 : 1 + +$('#rivals').value, options: { mode, fill: level, time, weather, ships } }); };
const SOLO = Object.entries(MISSIONS).filter(([, k]) => !k.story);
$('#missions').replaceChildren(...SOLO.map(([id, k]) => { const b = document.createElement('button'); b.append(Object.assign(document.createElement('b'), { textContent: k.name }), Object.assign(document.createElement('small'), { textContent: k.brief })); b.onclick = () => { $('#alone').close(); store.set('skill', $('#skill').value); start({ mission: id, options: { fill: $('#skill').value, time: options.time, weather: options.weather } }); }; return b; }));
/** The name progress is kept under. */
const captain = () => $('#name').value.trim() || 'Captain 1';
const campaign = new Campaign((chapter, carry, pick) => { const fill = $('#hardness').value; store.set('skill', fill); $('#skill').value = fill; start({ chapter, carry, pick, map: CHAPTERS[chapter].map, options: { fill } }); });
$('#toCampaign b').textContent = `Campaign: ${CAMPAIGN.name}`; $('#toCampaign small').textContent = CAMPAIGN.blurb;
$('#toCampaign').onclick = () => { $('#alone').close(); $('#hardness').value = $('#skill').value; campaign.open(captain()); };
/** Fills in the captains' records. */
function showRecord() {
  const list = records(), share = (a, b) => (b ? `${a} of ${b}` : 'none'), table = document.createElement('table'); $('#forget').hidden = !list.length; $('#forget').textContent = 'Erase';
  for (const [i, row] of [['Captain', 'Won against people', 'Won against the computer', 'Submarines sunk', 'Ships sunk', 'Hit rate', 'Longest hit', 'Missions done'], ...list.map((r) => [r.name, share(r.peopleWon, r.people), share(r.computerWon, r.computer), r.sunk, r.ships, r.fired ? Math.round((100 * r.struck) / r.fired) + '%' : 'none', r.longest ? `${Math.round(r.longest)} m` : 'none', `${r.missions.filter((id) => SOLO.some(([k]) => k === id)).length} of ${SOLO.length}`])].entries()) { const tr = table.insertRow(); for (const c of row) tr.append(Object.assign(document.createElement(i ? 'td' : 'th'), { textContent: c })); }
  $('#book').replaceChildren(list.length ? table : Object.assign(document.createElement('p'), { textContent: 'Nothing yet. Finish a match and it appears here.' }));
}
$('#forget').onclick = (e) => { if (e.target.textContent === 'Erase') { e.target.textContent = 'Erase every record?'; return; } forget(); showRecord(); };
if (['easy', 'normal', 'hard'].includes(store.get('skill'))) $('#skill').value = store.get('skill'); if (['1', '2', '3'].includes(store.get('rivals'))) $('#rivals').value = store.get('rivals');
const join = (how) => { sound.start(); $('#menuError').textContent = ''; request({ t: 'join', name: myName(), ...how }); };

// The list of games keeps itself up to date while the menu is on screen.
let asking = null, listed = '';
async function refreshGames() {
  if (game || document.hidden || $('#joinBox').hidden) return;
  let list = null; try { const r = await fetch('games', { cache: 'no-store' }); if (r.ok) list = await r.json(); } catch { /* shown below */ }
  const now = JSON.stringify(list); if (now === listed) return; listed = now;
  const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
  $('#games').replaceChildren(...(!list?.length ? [el('li', list ? 'No games yet. Create one, and it appears here for others to join.' : "Can't reach the game server. Trying again…", { className: 'quiet' })] : list.map((g) => {
    const li = el('li', ''), text = el('div', ''); text.append(el('b', g.names.join(g.seats > 2 ? ', ' : ' v ')), el('small', `${MAPS[g.map]?.name ?? ''}, ${g.mode !== 'battle' ? OPTIONS.mode.values[g.mode].toLowerCase() + ', ' : ''}${g.open && g.seats > 2 ? `${g.names.length} of ${g.seats} aboard, ` : ''}${!g.open ? 'battle in progress' : g.locked ? 'password needed' : 'open to anyone'}`)); li.append(text);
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
/** Another go. With nobody else left in an ordinary match, that means waiting for someone. */
const again = () => net.send({ t: room?.mission || room?.players.some((p, i) => p && i !== game.slot) ? 'rematch' : 'wait' }); $('#rematch').onclick = again;
const acts = {
  quality() { const q = LEVELS[(LEVELS.indexOf(ocean.pipeline.name) + 1) % 3]; store.set('quality', q); setQuality(q); }, sound() { sound.next(); labels(); }, resume() { $('#pause').close(); },
  leave() { net.leave(); history.replaceState(null, '', location.pathname); toMenu(); invite(null); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act],[data-open]'); if (!b) return; if (b.dataset.act) acts[b.dataset.act](); else { fromMenu = $('#pause').open && b.dataset.open === 'help'; $('#pause').close(); if (b.dataset.open === 'record') showRecord(); const box = $('#' + b.dataset.open); box.showModal(); box.scrollTop = 0; } b.blur(); });

// ---- controls --------------------------------------------------------------------------
const HELD = ['KeyA', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], ACTION = { Space: 'fire', KeyQ: 'ping', KeyE: 'mine', KeyX: 'decoy', KeyC: 'mast', KeyP: 'scope' };
addEventListener('keydown', (e) => {
  if (!game || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (game.ghost && ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) { if (!e.repeat) game.switchWatch(/Left|A$/.test(e.code) ? -1 : 1); e.preventDefault(); return; }
  if (HELD.includes(e.code)) { game.keys.add(e.code); e.preventDefault(); return; }
  if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
  if (e.code === 'KeyW') game.order = Math.min(ORDERS.length - 1, game.order + 1); else if (e.code === 'KeyS') game.order = Math.max(0, game.order - 1);
  else if (ACTION[e.code]) { if (e.code === 'Space' && document.activeElement?.tagName === 'BUTTON') return; e.preventDefault(); net.send({ t: ACTION[e.code] });
    if (e.code === 'KeyC' && game.latest && !game.latest.mast[0]) { const block = mastBlock(game.shown), wait = Math.ceil(game.latest.mast[2]); if (block) hud.say(block === 'deep' ? `Mast: rise to ${RULES.mastDepth} m first` : 'Mast: slow to Silent first', '', 2.5); else if (wait) hud.say(`Mast ready in ${wait} s`, '', 1.5); }
    if (e.code === 'KeyP' && game.latest && !game.latest.pv) { const block = mastBlock(game.shown); if (block) hud.say(block === 'deep' ? `Periscope: rise to ${RULES.mastDepth} m first` : 'Periscope: slow to Silent first', '', 2.5); }
    if (e.code === 'Space' && !game.latest?.tubes.includes(0)) hud.say(game.latest?.tubes.every((t) => t < 0) ? 'No torpedoes left. Find supplies.' : 'Reloading', '', 1.5); }
  else if (e.code === 'KeyL') { game.lamp = !game.lamp; net.send({ t: 'lamp', on: game.lamp }); } else if (e.code === 'KeyK') { if (game.reel) game.stopReel(); else if (game.lastReel && ['practice', 'roundEnd', 'matchEnd'].includes(game.phase)) game.play(game.lastReel); } else if (e.code === 'KeyV') game.resetView(); else if (e.code === 'KeyZ') { if (game.latest && !game.scoped && !game.reel) station.toggle(); else if (game.scoped) hud.say('Lower the periscope (P) to listen', '', 2.5); } else if (e.code === 'KeyM') $('#chart').hidden = !$('#chart').hidden; else if (e.code === 'KeyH') $('#help').showModal();
  else if (e.code === 'Escape') { if (!$('#chart').hidden) $('#chart').hidden = true; else if (station.open) station.toggle(false); else { $('#pause').showModal(); net.send({ t: 'hold', on: true }); } e.preventDefault(); }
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
  const { sub: s, eye } = ocean.world.stageAt(t * 0.045); ocean.sub(0, s, dt, 1); ocean.sub(1, null, dt);
  ocean.camera.position.set(eye.x, eye.y, eye.z); ocean.camera.lookAt(s.x, s.y + 1, s.z); ocean.camera.rotateY(0.24);
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame); const ms = now - last, dt = Math.min(0.1, ms / 1000); last = now; if (!ocean.world) return; const go = game?.held ? 0 : dt;
  if (game && game.world === ocean.world) {
    if (station.open && (game.ghost || game.reel || game.scoped)) station.toggle(false); game.trace = game.ghost ? null : station.mark; game.tuned = station.beam?.n && !game.ghost ? station.beam.b : null;
    game.update(go); ocean.lookout = hud.picture(game.lookout); if (game.latest) { hud.update(game, ocean.camera); if (!$('#chart').hidden) hud.chart(game); station.draw(game.shown); }
    const m = game.latest, s = game.shown; sound.frame(game.held ? null : { ...game.heard(), beam: station.sound }, dt); if (hud.danger && (beep -= go) < 0) { sound.alarm(); beep = Math.max(0.28, Math.min(1.2, hud.danger / 170)); }
    // The hull starts to complain at 110 m, and more often the deeper she goes.
    // A battered one does so anywhere.
    const weak = m && m.hull > 0 && m.hull < 45; if ((s.y < -110 || weak) && go && (creak -= go) < 0) { sound.creak(); creak = (4 + Math.random() * 12) * Math.min(s.y < -110 ? Math.max(0.6, 3.4 + s.y / 75) : 9, weak ? 0.6 + m.hull / 40 : 9); }
    if (m) { const ready = m.tubes.filter((x) => x === 0).length; if (ready > tubes && game.live) sound.loaded(); tubes = ready; }
    if (m) { for (const c of m.c) if (!contacts.has(c.id)) { contacts.add(c.id); sound.contact(game.sideOf(c.b)); } contacts = new Set(m.c.map((c) => c.id)); if (m.ph === 'countdown' && room?.phase === 'countdown') hud.banner(String(Math.max(1, Math.ceil(m.tm))), room?.chapter != null ? `Chapter ${room.chapter + 1}: ${CHAPTERS[room.chapter].title}` : room?.mission ? MISSIONS[room.mission].name : `Round ${room?.round ?? 1}`); }
  } else { showcase(now / 1000, dt); sound.frame(null, dt); }
  hurt *= Math.exp(-1.5 * dt); const low = game?.latest && !game.ghost && game.latest.hull < 30 ? 0.16 + 0.1 * Math.sin(now / 260) : 0; ocean.render(go, { hurt: Math.max(hurt, low) }); ocean.pipeline.adapt();
}
requestAnimationFrame(frame);

const invited = new URLSearchParams(location.search).get('room')?.toUpperCase();
pickMap(0); invite(invited);
const redo = sessionStorage.getItem(AGAIN); sessionStorage.removeItem(AGAIN);
if (redo) { renewed = true; request(JSON.parse(redo)); }
else if (invited && net.seat?.code === invited) net.open({ t: 'resume', ...net.seat });
if (location.hostname === 'localhost') window.subhunt = { get game() { return game; }, ocean, hud, net, station };
