# games/stairs

**Mind the Step** (working title): a race up a staircase covered in soap, for two to six players. Whoever falls takes
everyone below with them. First to ring the bell takes the round, three bells take the match. Portrait, PlayCanvas,
server-authoritative (apps/game-server `StairsRoom`, rules in `@rally/game-stairs-server`).

## How to play

- **Leap:** flick up and let go. The longer the flick, the more steps, four at most; at an angle it goes sideways too.
  The ring shows where you land: red means soap. A tap is a single step.
- **Soap:** a single step is always safe. After a longer leap onto soap you wobble: hold on at once, or you slip.
- **Hold on:** rest a finger on the screen. You cannot be washed away or bowled over, but you do not get anywhere either.
- **The wave** comes down every few seconds and takes everybody who neither holds on nor is in the air. The dry spots
  are somewhere else afterwards.
- **Ducks**, from the second round on, stop for nobody, holding on or not: get out of their lane.
- **A tumble** swerves towards whoever is below, takes them along and rolls on further for it. It stops at somebody who
  holds on.
- **Time:** after a minute the bell goes to whoever is highest.
- **Rooms:** quick play fills up with bots to four players, and one leaves for every person who joins. A private room
  has no bots and waits for **Start the match**.

In simulated bot matches a match takes about two and a half minutes, and no seat wins more often than another.

## The rules run on both sides

`server/src/sim.ts` has the staircase and everybody on it. The room steps it at 60 Hz and decides; every page steps the
same code ahead of the last patch (`client/src/forecast.ts`), up to when something done now would arrive.

- **What comes down is known ahead of time.** Every wave, every duck and all the soap follow from the round's seed and
  the frame, so none of it is ever sent.
- **Your own leap** starts in the frame you let go, and your grip counts from the frame you touched the screen: both are
  sent with that frame, and the room lets them happen in it. Dates more than 18 frames (300 ms) ahead are pulled in.
- **What rivals do** cannot be known in advance: they are moved to where they are by now within about a tenth of a
  second. A page never lets a rival fall before the server says so: they may have grabbed hold.
- Heights and places travel as float32 and are rounded to it in every frame, so both sides get the same (tests on both
  sides compare them).
- **Bandwidth:** about 1.2 KB/s per client with six on the stairs (`StairsRoom.test.ts`).

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`climb` (fastest way to the bell in milliseconds; lower is better). A shared first place has no winner. Achievements:
`first_win`, `express`, `squeaky_clean`, `strike`, `rock`, `comeback`. Bots are left out.

## Run it

```bash
pnpm dev:server                                # Colyseus on :2567, server v11
pnpm --filter @rally/game-stairs dev           # Vite + dev harness on :5208
pnpm --filter @rally/game-stairs-server test   # the rules, the match, the bots
pnpm --filter @rally/game-stairs test          # prediction over a slow line, the finger
pnpm --filter @rally/game-stairs test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-stairs art           # re-render the store art
pnpm --filter @rally/game-stairs models        # repack client/src/models (see Models)
```

- **Chrome:** `http://localhost:5208/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Mind the Step, or apply `docs/dev/stairs-dev-rows.sql` with
  the IP of the PC serving it.
- **Without a server (dev only):** `?nohost&solo` plays against three bots on the page itself; `&seed=` picks the
  staircases.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (only bots: the store art). With `RALLY_DEV_RULES=1` on
  the game server, `window.__stairs.dev({ cmd: … })` sends `bots`, `freeze`, `rules`, `place` and `timer`.

## Models

The contestants, the things in the bathroom and the bathroom itself are sculpted and lit with Python and Blender
(`tooling/clay`, which has its own README). Neither CI nor the build needs Blender: the packed results are committed. The
skeleton and the clips are from KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/stairs/scripts/sculpt/build.sh <Knight.glb> <dir>             # all of it
PYTHON=<python with bpy> games/stairs/scripts/sculpt/build.sh <Knight.glb> <dir> bathroom    # only the room
CLAY_OUT=<dir> pnpm --filter @rally/game-stairs models
```

- `bathroom.py` has the staircase's measures (`TOP`, `LANES`, `RISE`, `RUN`) in common with the rules and
  `client/src/bathroom.ts`: change them together.
- The scenery along every ten steps is a mesh of its own, so that a phone only draws what is in sight. The suds are one
  small sculpture, drawn many times in a single draw.
- Shadows of what moves fall on the baked steps through a shadow catcher, from the same sun.

## Release

The room needs game server v11: deploy the server before publishing the game.

## Layout

| Path                           | What                                                          |
| ------------------------------ | ------------------------------------------------------------- |
| `server/src/sim.ts`            | The stairs: leaping, slipping, tumbling, the wave, the ducks. |
| `server/src/match.ts`          | Rounds, bells, places, achievements, dated actions.           |
| `server/src/bots.ts`           | Bots.                                                         |
| `client/src/forecast.ts`       | Ahead of the server, and back in line with it.                |
| `client/src/gesture.ts`        | What a finger means.                                          |
| `client/src/scene.ts`          | Contestants and camera; `contestants.ts` says who sits where. |
| `client/src/bathroom.ts`       | The room, the suds, the wave, the ducks and the bell.         |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, the finger, sounds, HUD.                      |
| `client/src/local.ts`          | Dev only: a match without a server.                           |
| `scripts/sculpt/`              | Contestants, things, the bathroom.                            |
