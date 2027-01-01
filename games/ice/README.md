# games/ice

**Thin Ice** (working title): everybody on one sheet of ice, everybody with a chainsaw, for two to six players. Saw the
ice out from under the others and stay dry to the last. Portrait, PlayCanvas, server-authoritative (apps/game-server
`IceRoom`, rules in `@rally/game-ice-server`).

## How to play

- **Walk:** put a finger anywhere and drag. You go that way for as long as you hold it; the ice is slippery.
- **Saw:** the saw runs whenever you walk, and cuts just ahead of you. Cut from shore to shore, or all the way round:
  every piece but the largest breaks off. So mind which side you are on.
- **Frost:** a cut freezes over again after six seconds.
- **Jump back:** whoever is on a piece that has come off has 1.3 seconds to get back onto the big one, and less the
  less ice there is and the longer the round lasts. The ring under your feet turns red.
- **Push:** walk into somebody at the edge, and over they go.
- **The thaw:** after 24 seconds the sun eats the ice from the shore, all but a last patch.
- **Fish:** the last one dry gets the fish, three fish win the match. If the last ones go under together, nobody does.
- **Rooms:** quick play fills up with bots to four players, and one leaves for every person who joins. A private room
  has no bots and waits for **Start the match**. Whoever comes in the middle of a round watches until the next.

In simulated bot matches a round takes about 18 seconds and a match two and a half minutes, no seat wins more often than
another, and about one round in fifteen ends without a fish.

## The ice

`server/src/field.ts` is a grid of 48 × 64 cells, a quarter of a unit each. It follows from the round's seed, the frame and
the list of pieces that came off, by sums, products and roots alone, so every phone gets the same.

- A cut marks the cells under the saw's tip. Every third frame the ice is checked for what still hangs together (about
  0.01 ms); the cut goes with the piece, and its last cutter gets the credit.
- Slivers and single cells between cuts are not taken out while a cut still holds them: such a hole would not show.
- **On the wire** there are only the pieces, as runs of cells, never the cuts: pages draw those from where the saws go.
  About 2.2 KB/s per client with six on the ice (`IceRoom.test.ts`).
- `client/src/slab.ts` turns cells into a smooth slab with a rounded edge, anew whenever some of it goes.

## The rules run on both sides

The room steps `server/src/sim.ts` at 60 Hz and decides; every page walks ahead of the last patch with the same code
(`client/src/forecast.ts`), up to when something done now would arrive.

- **Your own steps** start in the frame the finger moves and are sent with that frame, and the room lets them happen in
  it. Dates more than 18 frames (300 ms) ahead are pulled in.
- **What breaks off, thaws or goes under** is only ever the server's to say: a page keeps the ice as of the last patch.
- **Where a rival turns** cannot be known in advance: they are moved to where they are by now within a tenth of a second.
- Places and speeds travel as float32 and are rounded to it in every frame (tests on both sides compare them).

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`dunks` (most rivals sent under in one match). A shared first place has no winner. Achievements: `first_win`, `bone_dry`,
`two_birds`, `lumberjack`, `wrong_side`, `wet_socks`. Bots are left out.

## Run it

```bash
pnpm dev:server                             # Colyseus on :2567, server v12
pnpm --filter @rally/game-ice dev           # Vite + dev harness on :5209
pnpm --filter @rally/game-ice-server test   # the ice, walking, sawing, the match, the bots
pnpm --filter @rally/game-ice test          # prediction over a slow line, the slab, the finger
pnpm --filter @rally/game-ice test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-ice art           # re-render the store art
pnpm --filter @rally/game-ice models        # repack client/src/models (see Models)
```

- **Chrome:** `http://localhost:5209/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one. Arrow keys and WASD work too.
- **iPhone, through the Rally shell:** Profile → Developer → Thin Ice, or apply `docs/dev/ice-dev-rows.sql` with the IP of
  the PC serving it.
- **Without a server (dev only):** `?nohost&solo` plays against three bots on the page itself; `&seed=` picks the ice.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (only bots: the store art, which draws nothing until
  `__ice.draw(true)`). With `RALLY_DEV_RULES=1` on the game server, `window.__ice.dev({ cmd: … })` sends `bots`,
  `freeze`, `rules`, `place`, `saw` and `timer`.

## Models

The cast and the things on the ice are sculpted with Python and Blender (`tooling/clay`, which has its own README).
Neither CI nor the build needs Blender: the packed results are committed. The skeleton and the clips are from KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/ice/scripts/sculpt/build.sh <Knight.glb> <dir>           # all of it
PYTHON=<python with bpy> games/ice/scripts/sculpt/build.sh <Knight.glb> <dir> things    # only the things
CLAY_OUT=<dir> pnpm --filter @rally/game-ice models
```

No clip knows how to hold a chainsaw: both hands are put on it after the animation (`armOf`, `reach` in the game kit).

## Release

The room needs game server v12: deploy the server before publishing the game.

## Layout

| Path                           | What                                                    |
| ------------------------------ | ------------------------------------------------------- |
| `server/src/field.ts`          | The ice: its shape, cuts, pieces, the thaw.             |
| `server/src/sim.ts`            | Who walks on it: sawing, pushing, getting back, splash. |
| `server/src/match.ts`          | Rounds, fish, places, achievements, dated actions.      |
| `server/src/bots.ts`           | Bots.                                                   |
| `client/src/forecast.ts`       | Ahead of the server, and back in line with it.          |
| `client/src/stick.ts`          | What a finger means, and when it is worth sending.      |
| `client/src/slab.ts`           | From cells to a slab of ice.                            |
| `client/src/sheet.ts`          | Ice, pieces, cuts and water on screen.                  |
| `client/src/scene.ts`          | People, saws, camera; `folk.ts` says who sits where.    |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, the finger, sounds, HUD.                |
| `client/src/local.ts`          | Dev only: a match without a server.                     |
| `scripts/sculpt/`              | The cast, the things, what ice and water are made of.   |
