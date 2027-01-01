# games/yard

**Not in My Yard** (working title): it has snowed, and the easiest place for your snow is next door. For two to six
players in a cul-de-sac. Portrait, PlayCanvas, server-authoritative (apps/game-server `YardRoom`, rules in
`@rally/game-yard-server`).

## How to play

- **Win:** after two minutes the least snow wins, counted as centimetres on average. As deep to a tenth of a centimetre
  is a tie. Your own garden is always the one at the bottom of your screen.
- **Drive:** put a finger anywhere and drag. Arrow keys and WASD work too.
- **Push:** the blade takes all snow along. The bigger the heap before it, the slower you are, so a wall of snow along
  your border is worth having, and a heap too big for you spills out at the sides.
- **Heave** (the button, Space or Shift): throws the heap 4.4 metres, over the fence. A ring shows where it would land.
  Whoever is under it digs for 1.3 seconds. Once every five seconds.
- **The council** goes round the turning circle, once in 28 seconds, this way or that by the match, and throws the road
  into whichever garden it passes. Snow left in the road is gone for now; whose it will be is a matter of timing.
- **Salt:** every 20 seconds a sack falls at the gate of whoever has the most snow. Whoever drives over it melts the next
  3,000 units (about a third of a garden's morning snow) instead of pushing them.
- **It keeps snowing,** and three times as hard for the last 35 seconds.
- **Rooms:** quick play fills up with bots to four players, and one leaves for every person who joins. Whoever comes in
  the middle takes over an empty house with the snow that lies there; when there is none they watch until the next match.
  A private room has no bots and waits for **Start the match**.

In simulated matches between four bots the winner has about 6.5 cm and the last one 11, the lead changes some 25 times,
half of the grass can be seen in the end, and no garden wins more often than another. Whoever does nothing ends with 17 cm
and never wins; a bot that never heaves wins about half as often as the others.

## The snow

`server/src/snow.ts` is a byte for each of up to 4,400 cells of 25 cm, in half centimetres. None is ever lost: what
leaves one cell lies on another (but for salt), and what is too steep slides.

- **All of it is whole numbers,** and headings come from a table of rounded sines, so the same things done to it give the
  same snow on every phone.
- **On the wire** (`server/src/relay.ts`): room and page both keep the snow as it was last told. Before each patch both
  let it snow and slide there by themselves, and only what differs from that is sent: the tracks of the ploughs. About
  5 KB/s per client with four on the street and 7 with six, state and all (`YardRoom.test.ts`). It goes out as bytes
  just before the patch of the same frame (`onBeforePatch`); a page that has missed some asks for all of it.
- **On screen** (`client/src/drifts.ts`) it is a small picture of heights that lifts a fine mesh in the vertex shader,
  rounded off in space and a little in time.

## The rules run on both sides

The room steps `server/src/sim.ts` at 60 Hz and decides; every page runs ahead of the last patch with the same code
(`client/src/forecast.ts`), up to when something done now would arrive. It takes the snow of the patch, and ploughs on
from there.

- **Your own plough, the snow before it and your heave** move in the frame the finger does and are sent with that frame.
  At 20, 80 and 120 ms each way the server gets the very same, snow and all (`forecast.test.ts`).
- **Where a rival turns** cannot be known in advance: they are moved to where they are by now within a tenth of a second.
- **Who gets the salt** is only ever the server's to say.

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`dumped` (the most kilos left in other gardens in a match). The last screen also says who left the most on you. A shared
first place has no winner. Achievements: `first_win`, `comeback`, `spotless`, `generous`, `special_delivery`,
`salt_of_the_earth`. Bots are left out.

## Run it

```bash
pnpm dev:server                              # Colyseus on :2567, server v14
pnpm --filter @rally/game-yard dev           # Vite + dev harness on :5212
pnpm --filter @rally/game-yard-server test   # the street, snow, pushing, heaving, the wire, the match, the bots
pnpm --filter @rally/game-yard test          # prediction over a slow line, the finger
pnpm --filter @rally/game-yard test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-yard art           # re-render the store art
pnpm --filter @rally/game-yard models        # repack client/src/models (see Models)
```

- **Chrome:** `http://localhost:5212/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Not in My Yard, or apply `docs/dev/yard-dev-rows.sql` with
  the IP of the PC serving it.
- **Without a server (dev only):** `?nohost&solo` plays against three bots on the page itself; `&seed=` picks the match.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (only bots: the store art, which draws nothing until
  `__yard.draw(true)`). With `RALLY_DEV_RULES=1` on the game server, `window.__yard.dev({ cmd: … })` sends `bots`,
  `freeze`, `rules`, `place`, `depth`, `salt` and `timer`.

## Models

The neighbours, the ploughs, the houses and everything else are sculpted with Python and Blender (`tooling/clay`, which
has its own README). Neither CI nor the build needs Blender: the packed results are committed. The skeleton and the clips
are from KayKit's [Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay
Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/yard/scripts/sculpt/build.sh <Knight.glb> <dir>          # all of it
PYTHON=<python with bpy> games/yard/scripts/sculpt/build.sh <Knight.glb> <dir> things   # only the things
CLAY_OUT=<dir> pnpm --filter @rally/game-yard models
```

- The street is put together on the page (`client/src/place.ts`), since it differs with the number of gardens. Nothing is
  baked but the creases of the models; one low sun does the rest.
- The street is turned so that one's own garden is at the bottom; camera and sun stay where they are.
- Four people with five ploughs and their houses take about 90 draws.

## Release

The room needs game server v14: deploy the server before publishing the game.

## Layout

| Path                           | What                                                            |
| ------------------------------ | --------------------------------------------------------------- |
| `server/src/street.ts`         | The ground: gardens, road, island, headings.                    |
| `server/src/snow.ts`           | How deep it lies: pouring, sliding, falling, changes as bytes.  |
| `server/src/sim.ts`            | Driving, pushing, heaving, salt, the council.                   |
| `server/src/relay.ts`          | The snow from the room to the pages.                            |
| `server/src/match.ts`          | The match, places, achievements, dated actions.                 |
| `server/src/bots.ts`           | Bots.                                                           |
| `client/src/forecast.ts`       | Ahead of the server, and back in line with it.                  |
| `client/src/drifts.ts`         | The snow on screen.                                             |
| `client/src/place.ts`          | Lawns, road, houses, fences that give way, firs, falling snow.  |
| `client/src/scene.ts`          | Ploughs, people, sprays, camera; `folk.ts` says who sits where. |
| `client/src/flock.ts`          | Many of one thing in one draw.                                  |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, the finger, sounds, HUD.                        |
| `client/src/local.ts`          | Dev only: a match without a server.                             |
| `scripts/sculpt/`              | The cast, the things, and what the ground is made of.           |
