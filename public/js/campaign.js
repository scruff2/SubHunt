// The campaign's screen, and how far each captain has come. Progress is kept in this browser, under the name they play by.
import { CAMPAIGN, CHAPTERS, SUPPLIES, FRESH, trim, stocked, handed, shortest } from '../shared/campaign.js';
import { MAPS } from '../shared/maps.js';

const KEY = 'subhunt-campaign', $ = (s) => document.querySelector(s), BREAKS = { leak: 'a leak', jam: 'a jammed rudder', power: 'damaged electrics' };
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const all = () => { try { const r = JSON.parse(localStorage.getItem(KEY)); return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; } catch { return {}; } };
const keep = (name, value) => { const book = all(); if (value) Object.defineProperty(book, name, { value, enumerable: true, configurable: true, writable: true }); else delete book[name]; localStorage.setItem(KEY, JSON.stringify(book)); };

/** `at` is the furthest chapter reached (one past the last when it is finished); `starts` is the boat each chapter began with. */
export function progress(name) {
  const book = all(), r = Object.hasOwn(book, name) ? book[name] : null, starts = [{ ...FRESH }]; let at = 0;
  if (Array.isArray(r?.starts)) for (let i = 1; i < CHAPTERS.length && r.starts[i]; i++) starts[i] = trim(r.starts[i]);
  if (Number.isInteger(r?.at)) at = Math.min(Math.max(0, r.at), r.at >= CHAPTERS.length && starts.length === CHAPTERS.length ? CHAPTERS.length : starts.length - 1);
  return { at, starts };
}
/** Notes a finished chapter and what was left of the boat. Telling it twice changes nothing. */
export function finished(name, chapter, left) {
  const p = progress(name); if (chapter > p.at) return p; if (chapter + 1 < CHAPTERS.length) p.starts[chapter + 1] = handed(chapter, left); p.at = Math.max(p.at, chapter + 1); keep(name, p); return p;
}
export const restart = (name) => keep(name, null);

/** The dialog. `launch(chapter, carry, pick)` puts to sea. */
export class Campaign {
  constructor(launch) {
    this.launch = launch; this.box = $('#campaign'); this.box.querySelector('h2').textContent = CAMPAIGN.name;
    $('#sail').onclick = () => { this.box.close(); launch(this.shown, this.data.starts[this.shown], this.shown > 0 ? this.pick : null); };
    $('#afresh').onclick = (e) => { if (e.target.dataset.sure) { restart(this.name); this.open(this.name); } else { e.target.dataset.sure = 1; e.target.textContent = 'Lose all progress?'; } };
  }
  open(name) { this.name = name; this.data = progress(name); this.show(this.data.at); if (!this.box.open) this.box.showModal(); this.box.scrollTop = 0; if (!$('#sail').hidden) $('#sail').focus(); }

  show(n) {
    const { at, starts } = this.data, over = n >= CHAPTERS.length, c = CHAPTERS[n]; this.shown = n;
    $('#chapters').replaceChildren(...CHAPTERS.map((k, i) => { const li = el('li'), b = el('button', '', { type: 'button', disabled: i > at, onclick: () => this.show(i) }); b.append(el('b', String(i + 1)), el('span', i > at ? 'Not reached yet' : k.title)); if (i < at) b.append(el('small', 'Done')); if (i === n) b.setAttribute('aria-current', 'step'); li.append(b); return li; }));
    $('#tale h3').textContent = over ? 'Home' : `Chapter ${n + 1}: ${c.title}`; $('#tale p').textContent = over ? CAMPAIGN.end : c.story;
    $('#tale small').textContent = over ? '' : `${MAPS[c.map].name}, ${{ day: 'by day', dusk: 'at dusk', night: 'at night' }[c.time]}${c.weather === 'storm' ? ', in a storm' : ''}`;
    $('#stores').hidden = over || n === 0; $('#sail').hidden = over; $('#sail').textContent = n < at ? 'Play this chapter again' : n ? 'Put to sea' : 'Begin'; $('#again').hidden = over || n >= at || n === CHAPTERS.length - 1;
    const b = $('#afresh'); b.hidden = !at; b.textContent = 'Start over'; delete b.dataset.sure; $('#hard').hidden = over;
    if (over || !n) return;
    this.pick = shortest(starts[n]); $('#supplies').replaceChildren(...Object.entries(SUPPLIES).map(([id, k]) => { const l = el('label'), r = el('input', '', { type: 'radio', name: 'supply', value: id, checked: id === this.pick, onchange: () => { this.pick = id; this.state(starts[n]); } }); l.append(r, el('span', k.label), el('small', k.gain)); return l; })); this.state(starts[n]);
  }
  /** What the boat has now, and what she'll have with the chosen supplies aboard. */
  state(c) {
    const was = trim(c), now = stocked(c, this.pick), cell = (a, b, unit = '') => { const d = el('dd', a + unit); if (b !== a) d.append(' ', el('b', `→ ${b}${unit}`)); return d; };
    $('#boat').replaceChildren(...[['Hull', cell(was.hull, now.hull, '%')], ['Torpedoes', cell(was.torpedoes, now.torpedoes)], ['Mines', cell(was.mines, now.mines)], ['Decoys', cell(was.decoys, now.decoys)]].flatMap(([k, d]) => [el('dt', k), d]));
    $('#broken').textContent = now.broken.length ? `Still to be mended at sea: ${new Intl.ListFormat('en').format(now.broken.map((k) => BREAKS[k]))}.` : '';
  }
}
