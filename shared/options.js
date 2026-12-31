// What can be chosen when a game is created. The first value of each is the usual one. The menu is built from this list,
// and the server accepts nothing that is not in it.
export const OPTIONS = {
  mode: { label: 'Game', values: { battle: 'All against all', teams: 'Two against two', treasure: 'Treasure hunt' } },
  fill: { label: 'Computer captains', values: { none: 'None', easy: 'Easy', normal: 'Normal', hard: 'Hard' } },
  ships: { label: 'Surface ships', values: { none: 'None', destroyer: 'A destroyer', convoy: 'An escorted convoy' } },
  time: { label: 'Time of day', values: { day: 'Day', dusk: 'Dusk', night: 'Night' } },
  weather: { label: 'Weather', values: { calm: 'Calm', storm: 'Storm' } },
};
/** The usual options with anything valid from `m` laid over them. */
export function pickOptions(m = {}) { return Object.fromEntries(Object.entries(OPTIONS).map(([k, o]) => [k, typeof m?.[k] === 'string' && Object.hasOwn(o.values, m[k]) ? m[k] : Object.keys(o.values)[0]])); }

/** Treasure hunt: artifacts needed to win, metres and m/s for picking one up, metres from home to bank it, seconds until a sunk sub is back. */
export const TREASURE = { wins: 3, reach: 20, speed: 4.2, home: 45, back: 8 };

/** Missions for one player. `rivals` are computer captains. */
export const MISSIONS = {
  gauntlet: { name: 'Run the gauntlet', brief: 'Cross the field to the green circle on your chart. Two submarines and a destroyer patrol the way. You need not fight them.', goal: 'Reach the green circle', rivals: 2, time: 600 },
  rescue: { name: 'Lost submarine', brief: 'A crippled submarine lies on the bottom, tapping on its hull. Follow the sound, then stop beside it for ten seconds. An enemy is searching for it too.', goal: 'Find the lost submarine', rivals: 1, time: 600 },
  minefield: { name: 'Out of the minefield', brief: 'Rings of mines are laid round you, closed from the surface to the sea floor. Each ring has one gap, and the gaps face different ways. A ping (Q) shows the mines within 300 m for a few seconds, but a destroyer may hear it. Get 500 m away.', goal: 'Get clear of the minefield', rivals: 0, time: 600 },
  wolfpack: { name: 'Wolf pack of one', brief: 'Three freighters are crossing with a destroyer. Sink two before they leave.', goal: 'Sink two freighters', rivals: 0, time: 600 },
  // Only in the campaign: against the usual computer captain this is an ordinary duel.
  duel: { name: 'The duel', brief: 'One enemy submarine. Sink her before your time is up.', goal: 'Sink the enemy submarine', rivals: 1, time: 600, story: true },
};
