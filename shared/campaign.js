// The campaign: the solo missions told as one story, in one submarine. What is left of her at the end of a chapter is
// what she starts the next one with, plus whatever the supply boat could spare. Server and page both read this.
import { RULES } from './sim.js';

export const CAMPAIGN = {
  name: 'The Long Patrol', blurb: 'Five chapters in one submarine. Damage and torpedoes carry over from each to the next.',
  end: 'At first light the minesweepers open the channel, and boat after boat comes out to meet you. The crew of the Heron line the rail of the first one. You signal the shore: Kestrel, returning from patrol. Then you go below and sleep for two days.',
};

/** `mission` is one of options.js, `map` a battleground, `rival` the name of the enemy captain's boat, `gift` the torpedoes
 * that come aboard at the end. `won` is read once it is over. */
export const CHAPTERS = [
  { title: 'The locked harbour', mission: 'minefield', map: 0, time: 'day', weather: 'calm',
    story: 'War came in the night, and so did a minelayer. The anchorage on the Coral Shelf is sealed, with the whole flotilla asleep inside it. Only your boat, the Kestrel, has a crew aboard and her engines warm. The mines are laid in rings, from the surface to the bottom, but a minelayer needs a way out too: each ring has one gap. A ping will show you the mines around you. It will also tell the destroyer waiting outside that somebody is awake.',
    won: 'The last mine slides by and there is open water ahead. An hour later the radio room picks up a faint signal. Your sister boat, the Heron, is overdue.' },
  { title: 'Someone is knocking', mission: 'rescue', map: 2, time: 'dusk', weather: 'calm', gift: 4,      // each freighter in the next chapter takes three hits
    story: 'The Heron went down among the Cathedral Seamounts. Nobody expected survivors, but a fishing boat has heard hammering from below. Follow the sound and stop beside her, so the divers can bring her crew across. An enemy boat has heard it too.',
    won: 'Thirty-one men come aboard, wet and shaking, and the divers bring up four of the Heron\'s torpedoes. Her captain says one raider did this, a black boat called the Moray. He also has her orders: three freighters are bringing her fuel through Blackwater Trench.' },
  { title: 'Cut the fuel', mission: 'wolfpack', map: 1, time: 'day', weather: 'storm',
    story: 'Without fuel, the Moray has to come home. The three freighters are crossing Blackwater Trench in a storm, with a destroyer beside them. Sink two before they get away. The weather will hide some of your noise, and some of theirs.',
    won: 'Two columns of smoke lean over in the wind. The Moray is short of fuel now, and she knows who to blame. Every enemy ship for a hundred miles has been told to look for you.' },
  { title: 'Past the drowned city', mission: 'gauntlet', map: 3, time: 'night', weather: 'calm',
    story: 'The only way home is over Atlantis, and they are waiting there: two submarines and a destroyer. It is night, and you have the crew of the Heron asleep in the torpedo room. You have nothing to prove. Put out the lamp, go slowly, and reach the green circle.',
    won: 'The last sound of propellers fades astern. The Heron\'s crew go ashore by launch, and their captain shakes your hand. Then a coast watcher calls in: a black submarine, on the surface, heading for the Coral Shelf.' },
  { title: 'The Moray', mission: 'duel', map: 0, time: 'dusk', weather: 'calm', rival: 'Moray',
    story: 'She has used the last of her fuel to come here. The flotilla is still shut in behind the mines, and by morning she will have sunk it at anchor. There is nobody else to stop her. You know this shelf better than she does. Find the Moray and sink her.',
    won: 'One long groan of metal, and then nothing. The Moray is on the bottom, a few miles from the anchorage where all this began.' },
];

const FULL = RULES.tubes + RULES.reserve, BREAKS = ['leak', 'jam', 'power'], whole = (v, top, least = 0) => (Number.isFinite(v) ? Math.min(top, Math.max(least, Math.round(v))) : top);
/** A submarine as she leaves the yard. */
export const FRESH = { hull: 100, torpedoes: FULL, mines: RULES.mines, decoys: RULES.decoys, broken: [] };
/** What the supply boat can spare. She has time to hand over one of them. */
export const SUPPLIES = {
  hull: { label: 'Repair the hull', gain: '+40%, and mends anything broken' }, torpedoes: { label: 'Load torpedoes', gain: '+4' }, small: { label: 'Mines and decoys', gain: 'All of them' },
};

/** Makes sense of whatever was sent or stored: a boat that is afloat and no better than new. */
export function trim(c) {
  if (!c || typeof c !== 'object') return { ...FRESH, broken: [] };
  return { hull: whole(c.hull, 100, 1), torpedoes: whole(c.torpedoes, FULL), mines: whole(c.mines, RULES.mines), decoys: whole(c.decoys, RULES.decoys), broken: Array.isArray(c.broken) ? BREAKS.filter((k) => c.broken.includes(k)) : [] };
}
/** The boat after the supply boat has been alongside. Mending the hull mends what is broken too. */
export function stocked(c, pick) {
  const b = trim(c);
  if (pick === 'hull') { b.hull = Math.min(100, b.hull + 40); b.broken = []; } else if (pick === 'torpedoes') b.torpedoes = Math.min(FULL, b.torpedoes + 4); else if (pick === 'small') { b.mines = RULES.mines; b.decoys = RULES.decoys; }
  return b;
}
/** The boat a chapter hands on: what was left of her, with any gift aboard. */
export function handed(chapter, left) { const b = trim(left); b.torpedoes = Math.min(FULL, b.torpedoes + (CHAPTERS[chapter].gift ?? 0)); return b; }
/** The supply she is shortest of. */
export function shortest(c) { const b = trim(c), short = { hull: b.hull / 100, torpedoes: b.torpedoes / FULL, small: 0.3 + 0.7 * (b.mines + b.decoys) / (RULES.mines + RULES.decoys) }; return Object.keys(short).sort((x, y) => short[x] - short[y])[0]; }

/** What is left of a player's boat, and the other way round: puts it aboard a freshly fitted one. */
export const remains = (p) => ({ hull: Math.max(1, Math.round(p.hull)), torpedoes: p.tubes.filter((t) => t >= 0).length + p.reserve, mines: p.mines, decoys: p.decoys, broken: BREAKS.filter((k) => p[k] > 0) });
export function board(p, c) {
  Object.assign(p, { hull: c.hull, mines: c.mines, decoys: c.decoys, tubes: p.tubes.map((_, i) => (i < c.torpedoes ? 0 : -1)), reserve: Math.max(0, c.torpedoes - p.tubes.length) }); for (const k of c.broken) p[k] = RULES[k];
}
