# games/golf

**Everybody Tees Off** (working title): mini-golf without turns. Two to eight players putt at the same time on the same
hole, the first ball in gets the most points, and balls knock each other about. Six holes a match, drawn from eight, all
in one little village. Portrait, PlayCanvas, server-authoritative (apps/game-server `GolfRoom`, rules in
`@rally/game-golf-server`).

## How to play

- **Putt:** pull back anywhere on the screen and let go; the further, the harder. The dots show where the ball will go.
  Slide back to where you started to call it off.
- **No turns:** as soon as your ball slows down, hit it again.
- **Points:** 10, 8, 6, 5, 4, 3, 2, 1 by the order in which the balls get in, 3 more for a hole in one. Once somebody is
  in, the others have 25 seconds. The last hole counts double.
- **The holes** have a mill that sweeps the grass, a pond with a bridge, a hill with the cup on top, sheep, flour, a belt
  that carries balls along, and mushrooms that kick them. Each has three places for the cup.
- **The front row:** whoever has the fewest points starts nearest to the hole.
- **Rooms:** quick play fills up with bots to four players, and one leaves for every person who joins. A private room
  has no bots and waits for **Start the match**. Whoever joins during a hole plays along at once.

In simulated bot matches a match takes just under three minutes, 96% of the balls get in, and over 300 matches no seat
earned more points than another.

## The physics, and why your putt does not wait for the server

`server/src/sim.ts` has the balls, the kerbs and everything on the grass. The room steps it at 60 Hz and decides; every
page steps the same code ahead of the last patch (`client/src/forecast.ts`), up to when a putt made now would arrive.

- **Your own putt** starts in the frame you let go. It is sent with the step it happened in, and the room lets it happen
  in that very step, so both get the same roll. Dates more than 18 steps (300 ms) ahead are pulled in.
- **A rival's putt** cannot be known in advance: their ball is moved to where it is by now within about a tenth of a
  second.
- A ball is seven numbers that travel as float32, and the physics rounds them to float32 in every step. So a page carries
  on from exactly what the room has (tests on both sides compare the results bit for bit).
- **Bandwidth:** 1.7 KB/s per client with eight balls on the go (`GolfRoom.test.ts`).

**Bots** roll nine putts in their head with the same physics, take the best, and then their hand shakes.

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`score` (best match; only for those who were there from the first hole). A shared first place has no winner.
Achievements: `first_win`, `ace`, `hat_trick`, `assist`, `water_hazard`, `last_second`. Bots are left out.

## Run it

```bash
pnpm dev:server                              # Colyseus on :2567, server v10
pnpm --filter @rally/game-golf dev           # Vite + dev harness on :5207
pnpm --filter @rally/game-golf-server test   # the rules, the physics, every hole, the bots
pnpm --filter @rally/game-golf test          # prediction over a slow line, aiming, results
pnpm --filter @rally/game-golf test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-golf art           # re-render the store art
pnpm --filter @rally/game-golf models        # repack client/src/models (see Models)
```

- **Chrome:** `http://localhost:5207/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Everybody Tees Off, or apply `docs/dev/golf-dev-rows.sql`
  with the IP of the PC serving it.
- **Without a server (dev only):** `?nohost&solo` plays against three bots on the page itself; `&hole=0…7` picks one.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (only bots: the store art). With `RALLY_DEV_RULES=1` on
  the game server, `window.__golf.dev({ cmd: … })` sends `bots`, `freeze`, `rules` (with `hole` for one hole only),
  `place` and `timer`.

## Models

Golfers, props and villages are sculpted and lit with Python and Blender (`tooling/clay`, which has its own README).
Neither CI nor the build needs Blender: the packed results are committed. The skeleton and the clips are from KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/golf/scripts/sculpt/build.sh <Knight.glb> <dir>         # all of it
PYTHON=<python with bpy> games/golf/scripts/sculpt/build.sh <Knight.glb> <dir> pond    # one hole
CLAY_OUT=<dir> pnpm --filter @rally/game-golf models
```

- **A hole** is a few numbers in `server/src/holes.ts`. `village.py` builds it from the same numbers, puts a village round
  it, and bakes the light of an afternoon sun into one picture. What the camera can never see (it only looks one way) is
  left out, more than half of the triangles.
- **A new hole:** add it there, run the rules tests (they check that every cup can be reached and nothing gets out), bake
  it with `build.sh`, pack.
- **On the phone** only one village is in memory as light; the next one is fetched while a hole is played.
- **Shadows** of balls and golfers fall on the baked grass through a shadow catcher, from the same sun.

## Release

The room needs game server v10: deploy the server before publishing the game.

## Layout

| Path                             | What                                                        |
| -------------------------------- | ----------------------------------------------------------- |
| `server/src/holes.ts`            | The eight holes, and what moves on them.                    |
| `server/src/sim.ts`              | The balls: rolling, bouncing, knocking, sinking.            |
| `server/src/match.ts`            | Holes, points, places, achievements, dated putts.           |
| `server/src/bots.ts`, `route.ts` | Bots, and the way to the cup.                               |
| `client/src/forecast.ts`         | Ahead of the server, and back in line with it.              |
| `client/src/aim.ts`              | A pull of the finger as a putt.                             |
| `client/src/scene.ts`            | Golfers, balls, trails, camera; `stance.ts` holds the club. |
| `client/src/course.ts`           | One hole and its village; the flag, the mill, the ducks.    |
| `client/src/main.ts`, `hud.ts`   | Netcode wiring, the finger, sounds, HUD.                    |
| `client/src/local.ts`            | Dev only: a match without a server.                         |
| `scripts/sculpt/`                | Golfers, props, moving things, villages.                    |
