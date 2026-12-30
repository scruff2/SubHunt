// Each captain's record, kept in this browser under the name they play by.
const KEY = 'subhunt-record', BLANK = { people: 0, peopleWon: 0, computer: 0, computerWon: 0, fired: 0, struck: 0, sunk: 0, ships: 0, longest: 0, missions: [] };
function all() { try { const r = JSON.parse(localStorage.getItem(KEY)); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }

/** Every captain's record on this computer, the busiest first. */
export const records = () => Object.entries(all()).map(([name, r]) => ({ name, ...BLANK, ...r })).sort((a, b) => b.people + b.computer - a.people - a.computer);

/** Adds a finished match. `stats` are the server's figures; `mission` is the id of a mission, if it was one. */
export function addMatch(name, { won, computer, mission, stats }) {
  const book = all(), r = { ...BLANK, ...(Object.hasOwn(book, name) ? book[name] : {}) }; r.missions = [...r.missions];
  if (mission) { if (won && !r.missions.includes(mission)) r.missions.push(mission); } else { const k = computer ? 'computer' : 'people'; r[k]++; if (won) r[k + 'Won']++; }
  for (const k of ['fired', 'struck', 'sunk', 'ships']) r[k] += stats[k] ?? 0; r.longest = Math.max(r.longest, stats.longest ?? 0);
  Object.defineProperty(book, name, { value: r, enumerable: true, configurable: true, writable: true }); localStorage.setItem(KEY, JSON.stringify(book)); return r;
}
export const forget = () => localStorage.removeItem(KEY);
