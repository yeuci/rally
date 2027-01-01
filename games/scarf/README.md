# games/scarf

**Loose Thread** (working title): the longest scarf wins, so unravel somebody else's, for two to six players on a
Christmas market. Portrait, PlayCanvas, server-authoritative (apps/game-server `ScarfRoom`, rules in
`@rally/game-scarf-server`).

## How to play

- **Run:** put a finger anywhere and drag. Your scarf trails behind you, round whatever stands in the way.
- **Catch a loose end:** touch the end of somebody else's scarf (a ring shows it) and stay close. It unravels into yours,
  four metres a second, of which you keep nine tenths.
- **Shake them off:** the thread snaps when it gets longer than 3.6 metres, when something comes between, or after two
  seconds. So dash, or run round a lamp post, the tree or the well. Nobody can catch your end again for 2.5 seconds.
- **Dash:** a short sprint, once every four seconds (also Space or Shift on a computer).
- **Wool:** a ball is worth 1.2 metres. Every 22 seconds a golden one comes to the tree, worth five.
- **Weight:** a long scarf makes you a little slower, by up to a fifth. Nobody goes below three metres.
- **The end:** after 90 seconds the longest scarf wins; as long to a tenth of a metre is a tie.
- **Rooms:** quick play fills up with bots to five players, and one leaves for every person who joins. A private room has
  no bots and waits for **Start the match**. Whoever comes in the middle joins in with five metres.

In simulated matches between five bots the winner has about 24 metres, the lead changes some 25 times, and no seat wins
more often than another.

## The scarf

`server/src/yarn.ts` is a chain of stitches, 0.3 metres apart, each dragged along by the one before it and pushed out of
what stands on the square (`server/src/square.ts`). The room has the only one that counts.

- **On the wire** a scarf is its length, and five times a second where its end lies (`ENDS_EVERY`): about 2.6 KB/s per
  client with six on the square (`ScarfRoom.test.ts`).
- **Every page drags its own** behind everybody as it shows them, and moves the end over to where the server had it in
  the same frame (`client/src/tail.ts`). At 80 ms each way the two are a hand's breadth apart (`forecast.test.ts`).
- `client/src/ribbon.ts` lays a knitted ribbon along it. The pattern and its stitches are in
  `scripts/sculpt/wool.py`, a letter to a stitch; six scarves are one material in six colours.

## The rules run on both sides

The room steps `server/src/sim.ts` at 60 Hz and decides; every page runs ahead of the last patch with the same code
(`client/src/forecast.ts`), up to when something done now would arrive.

- **Your own steps and your dash** start in the frame the finger moves and are sent with that frame, and the room lets
  them happen in it. Dates more than 18 frames (300 ms) ahead are pulled in.
- **Who catches what, and every length,** is only ever the server's to say. Wool you run over disappears at once, and
  comes back if the server never heard of it.
- **Where a rival turns** cannot be known in advance: they are moved to where they are by now within a tenth of a second.
- **Where the wool lies** follows from the match's seed and how often each ball has been taken: only that is sent.

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`length` (the longest scarf at the end of a match, in decimetres). A shared first place has no winner. Achievements:
`first_win`, `comeback`, `not_a_stitch`, `long_story`, `sticky_fingers`, `slippery`. Bots are left out.

## Run it

```bash
pnpm dev:server                               # Colyseus on :2567, server v13
pnpm --filter @rally/game-scarf dev           # Vite + dev harness on :5210
pnpm --filter @rally/game-scarf-server test   # the square, scarves, catching, the match, the bots
pnpm --filter @rally/game-scarf test          # prediction over a slow line, the ribbon, the finger
pnpm --filter @rally/game-scarf test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-scarf art           # re-render the store art
pnpm --filter @rally/game-scarf models        # repack client/src/models (see Models)
```

- **Chrome:** `http://localhost:5210/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one. Arrow keys and WASD work too.
- **iPhone, through the Rally shell:** Profile → Developer → Loose Thread, or apply `docs/dev/scarf-dev-rows.sql` with the
  IP of the PC serving it.
- **Without a server (dev only):** `?nohost&solo` plays against four bots on the page itself; `&seed=` picks the match.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (only bots: the store art, which draws nothing until
  `__scarf.draw(true)`). With `RALLY_DEV_RULES=1` on the game server, `window.__scarf.dev({ cmd: … })` sends `bots`,
  `freeze`, `rules`, `place`, `length` and `timer`.

## Models

The cast, the things and the market are sculpted with Python and Blender (`tooling/clay`, which has its own README).
Neither CI nor the build needs Blender: the packed results are committed. The skeleton and the clips are from KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/scarf/scripts/sculpt/build.sh <Knight.glb> <dir>           # all of it
PYTHON=<python with bpy> games/scarf/scripts/sculpt/build.sh <Knight.glb> <dir> market    # only the market
PYTHON=<python with bpy> games/scarf/scripts/sculpt/market.py <dir> --look 3 -4           # a picture of it instead
CLAY_OUT=<dir> pnpm --filter @rally/game-scarf models
```

- `market.py` reads what stands where out of `server/src/square.ts`: move a stall there and bake again.
- All the light on the market is baked into one picture. Only the moon is a real light, for everybody's shadow.
- The tree in the middle is a mesh of its own: it turns half transparent while somebody is behind it.

## Release

The room needs game server v13: deploy the server before publishing the game.

## Layout

| Path                           | What                                                          |
| ------------------------------ | ------------------------------------------------------------- |
| `server/src/square.ts`         | The market: what stands where, and where wool may lie.        |
| `server/src/yarn.ts`           | A scarf, dragged along.                                       |
| `server/src/sim.ts`            | Running, dashing, catching, unravelling, wool.                |
| `server/src/match.ts`          | The match, places, achievements, dated actions.               |
| `server/src/bots.ts`           | Bots.                                                         |
| `client/src/forecast.ts`       | Ahead of the server, and back in line with it.                |
| `client/src/tail.ts`           | A page's own scarf, and how it finds the server's.            |
| `client/src/ribbon.ts`         | From a line to a knitted ribbon.                              |
| `client/src/market.ts`         | The baked market, lamps, snow, the tree.                      |
| `client/src/scene.ts`          | People, scarves, wool, camera; `folk.ts` says who sits where. |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, the finger, sounds, HUD.                      |
| `client/src/local.ts`          | Dev only: a match without a server.                           |
| `scripts/sculpt/`              | The cast, the things, the wool, the market.                   |
