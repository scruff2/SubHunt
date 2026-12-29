# SubHunt

A two-player online submarine duel in 3D, played in the browser. Reefs, sandbars, trenches, caves and seamounts
to hide in; sonar, a radio mast, torpedoes, mines and decoys to hunt with.

## Play on this computer or your home network

```
npm install
npm start
```

Open the address it prints. To learn the controls, pick **Practice alone** and hunt a stationary target.
 One player creates a game, with a password if they like. The other picks it from the list of games, or opens the invite link.

## How it fits together

| Folder | What it does |
| --- | --- |
| `shared/` | The sea floor (`world.js`, `maps.js`) and submarine motion (`sim.js`). Server and browser run the same code. |
| `server/` | `room.js` runs a match: weapons, sonar, rounds. `index.js` serves the page and connects players. |
| `public/js/gfx/` | Rendering with Three.js. All textures and models are generated in code. |
| `public/js/` | Controls and prediction (`game.js`), instruments (`hud.js`), sound (`audio.js`), menus (`main.js`). |
| `tests/` | `npm test` |

The server decides everything and only sends a player what their sonar or eyes could detect, so a modified
browser can't reveal a hidden enemy.

**Tuning:** how the submarine handles is in `HANDLING` (`shared/sim.js`); weapon and round settings are in `RULES` (`shared/sim.js`) and at the top of `server/room.js`.
Battlegrounds are lists of shelves, trenches, mountains, caves and sandbars in `shared/maps.js`.

The sonar operator's voice is recorded with a free speech model; see [VOICE.md](VOICE.md).

To host it at buracao.com/subhunt, see [DEPLOY.md](DEPLOY.md).
