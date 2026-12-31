# SubHunt

An online submarine battle in 3D for two to four players, or one against the computer, played in the browser. Reefs, sandbars, trenches, caves, seamounts,
shipwrecks and a sunken city to hide in; sonar, a radio mast, torpedoes, mines and decoys to hunt with.

**Play it at [buracao.com/subhunt](https://buracao.com/subhunt/).** Nothing to install.

![A submarine passing an old wooden shipwreck, its ribs showing where planks have gone](docs/images/wreck.jpg)

| | |
| --- | --- |
| ![A submarine sailing between the two halves of a sunken freighter](docs/images/freighter.jpg) Between the halves of a freighter | ![A submarine coming up to a sunken Greek temple](docs/images/temple.jpg) The temple of Atlantis |
| ![A submarine passing a giant bronze trident on the sea floor](docs/images/trident.jpg) Poseidon's trident | ![A submarine passing over a coral reef with its headlamp on](docs/images/reef.jpg) Over the reef |
| ![A submarine coming out of a dark cave, lamps lit](docs/images/cave.jpg) Out of a cave | ![A submarine leaving a rock passage for open water](docs/images/tunnel.jpg) Slipping out to open water |
| ![A sinking submarine lit by an explosion, pouring out bubbles](docs/images/sinking.jpg) A kill over the reef | ![The game screen after a sonar ping, with two enemies marked](docs/images/play.jpg) Two contacts after a ping |
| ![A whale passing just above a submarine in blue water](docs/images/whale.jpg) Hiding beside a whale | ![A destroyer and two freighters against a dusk sky, low over the waves](docs/images/periscope.jpg) A convoy through the periscope at dusk |
| ![A destroyer's hull seen from below, dropping two depth charges towards a submarine](docs/images/charges.jpg) A destroyer drops depth charges | ![A golden amphora on the sand beside a wooden shipwreck](docs/images/artifact.jpg) An artifact by a wreck |

## How to play

One player creates a game for 2, 3 or 4, with a password if they like. The others pick it from the list of games, or open the invite link.
**Play alone** offers a campaign, a still target to learn the controls on, a computer captain (easy, normal or hard) and four missions: run a
patrolled gauntlet, find a lost submarine by its tapping, find the gaps in a ringed minefield, or attack a convoy.

The campaign, *The Long Patrol*, links the missions into a story of five chapters, one submarine all the way. Her damage, torpedoes,
mines and decoys carry over, and between chapters a supply boat can spare one thing: hull repairs, torpedoes, or mines and decoys.
A failed chapter can be tried again. Progress is kept in your browser under your captain's name.

Two players fight a duel. With 3 or 4 it is all against all: the last submarine afloat wins the round, and anyone sunk
watches the rest. The first to win two rounds takes the match.

**More options** changes the game:

| Option | Choices |
| --- | --- |
| Game | All against all, two against two, or a treasure hunt: bring artifacts home from the wrecks |
| Computer captains | Fill the empty seats |
| Surface ships | A destroyer that hunts everyone with depth charges, or an escorted convoy to sink. Hit one and a small picture shows her burn, and go down over about a minute |
| Time and weather | Day, dusk or night; calm or storm |

You can hunt without giving yourself away. The listening station (`Z`) draws every sound as a line moving down the screen, on the
bearing it comes from. Click a line to listen to it, and the crew name it: submarine, whale, destroyer, freighter or torpedo. Steer across the
bearing and then turn, and they work out how far off it is. A decoy sounds almost like a submarine, but its beat is too regular.

Things to know at sea: currents run through the trenches and canals; whales look like submarines on sonar; hard hits cause leaks, jam
the rudder or knock out the electrics until repaired; and each round ends with the last torpedo's run, seen from behind it. Your record
(wins, sinkings, hit rate, longest hit) is kept in your browser under your captain's name.

There are four battlegrounds, each 2.4 km across, and each with ten old shipwrecks: freighters broken in half, some with room
to sail between the halves, wooden sailing ships and small trawlers.

| Battleground | What to expect |
| --- | --- |
| Coral Shelf | Wide reefs to hide in, cut by a winding trench |
| Blackwater Trench | An abyss splits the map; a rock gate blocks the middle |
| Cathedral Seamounts | Thirteen hollow mountains, every one with a way through |
| Atlantis | A drowned city ringed by canals, with a temple and a pyramid to sail through |

Each also hides three little villages: a cottage in a giant pineapple, a crab diner under an upturned boat, a smiling sponge and a sleeping starfish.

Rock, ruins, wrecks and villages are solid: they stop submarines and torpedoes, and hide you from sonar. The chart (`M`) shows them all.

<img src="docs/images/chart.jpg" width="440" alt="The chart of Atlantis: ring canals round the temple, sandbars in gold, caves as dashed lines, supplies in green, currents as arrows and the ten shipwrecks in brown">

![A submarine passing a sunken trawler overgrown with coral](docs/images/trawler.jpg)

| Key | Action |
| --- | --- |
| `W` `S` | Speed up, slow down |
| `A` `D` or `←` `→` | Turn; once sunk, switch which player you watch |
| `↓` `↑` or `R` `F` | Rise, dive |
| `Space` | Fire a homing torpedo |
| `Q` | Sonar ping: finds enemies, and tells them where you are |
| `Z` | Listening station: hear, name and track others without giving yourself away |
| `E` | Lay a mine behind you |
| `X` | Drop a decoy |
| `C` | Raise or lower the radio mast |
| `P` | Raise or lower the periscope, in shallow water |
| `L` `M` | Lamp, chart |
| Mouse, `V` | Drag to look around, wheel to zoom; `V` resets the view |
| `K` | Watch the last hit again, or stop the replay |
| `H` | Help |
| `Esc` | Menu. In a game you play alone, it also pauses everything |

## Run it on this computer or your home network

You need [Node.js](https://nodejs.org) 18 or later.

```
npm install
npm start
```

Open the address it prints. Others on your network can join at the network address shown.

## How it fits together

| Folder | What it does |
| --- | --- |
| `shared/` | The sea floor (`world.js`, `maps.js`), ruins (`ruins.js`), shipwrecks (`ships.js`), villages (`village.js`) and submarine motion (`sim.js`). `options.js` lists the game options and missions, `campaign.js` the story. Server and browser run the same code. |
| `server/` | `room.js` runs a match: weapons, sonar, rounds. `captain.js` is the computer captain, `fleet.js` the ships, `listen.js` what the listening station hears, `nature.js` the whales and fish, `quests.js` treasure and missions, `minefield.js` the rings of mines. `index.js` serves the page and connects players. |
| `public/js/gfx/` | Rendering with Three.js. All textures and models are generated in code. |
| `public/js/` | Controls and prediction (`game.js`), instruments (`hud.js`), the listening station (`station.js`, `plot.js`), sound (`audio.js`), menus (`main.js`). |
| `tests/` | `npm test` |

The server decides everything. While you are still fighting, it only sends you what your sonar or eyes could detect, so a modified
browser can't reveal a hidden enemy. Someone already sunk in a match of 3 or 4 is sent everything, so they can watch.

**Tuning:** how the submarine handles is in `HANDLING` (`shared/sim.js`); weapon and round settings are in `RULES` (`shared/sim.js`) and at the top of `server/room.js`.
Battlegrounds are lists of shelves, trenches, mountains, caves, sandbars and wrecks in `shared/maps.js`. The buildings of Atlantis are in `shared/ruins.js`, the lines of the wrecks in `shared/ships.js`, the villages in `shared/village.js`.

The sonar operator's voice is recorded with a free speech model; see [VOICE.md](VOICE.md).

To host it at buracao.com/subhunt, see [DEPLOY.md](DEPLOY.md).

## License

[MIT](LICENSE). Three.js and ws, which the game uses, are MIT too.
