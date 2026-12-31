# games/surge

**Crowd Surge** (working title): the crowd-through-the-gates advert as a race between real people. 2–8 crowds run down
one track, and **every gate works only once**: take the ×3 and nobody else gets it. Whoever is left fights it out in a
ring at the end. Portrait, PlayCanvas, server-authoritative (apps/game-server `SurgeRoom`, rules in
`@rally/game-surge-server`).

## How to play

- **The race:** your crowd of 10 runs by itself; drag left and right to steer. There are 12 rows of gates, with fewer
  gates than crowds from three players up, so somebody always misses out.
- **Gates:** `+` and `×` add runners, red `−` and `÷` take them. A gate anyone has used is gone, a red one too.
- **Big is slow:** a big crowd runs up to a quarter slower, so small crowds reach the next gates first.
- **Saws** slide across the track and take runners while they touch. Your leader always survives the track.
- **The ring:** the first three crowds in get +15, +10 and +5. When everyone is in, the fight starts: drag to move
  freely. Crowds that touch lose runners equally, so a crowd in two fights at once loses twice as fast. The ring
  shrinks, and pads in it are worth more and more runners. The last crowd standing wins.
- **Rooms:** quick play fills up with bots to five crowds, and one makes room for every person who joins, during a match
  once it is over. A private room has no bots and waits for **Start the match**. Whoever joins during a match watches it and runs in the next.

Bots play by the same rules with the same stick. In simulated matches of five bots the biggest crowd to reach the ring
wins about a third of the time; with two crowds it nearly always does.

## Netcode

The server steps `SurgeMatch` at a fixed 30 Hz and patches at 20 Hz. Every random decision comes from a seeded PRNG.

- **The track is never sent:** `seed` and `panels` are in the state, and `buildTrack` / `buildOrbs` give every client
  the same one. Used gates are one character each in `taken`; the saws follow the race clock.
- **A crowd is one position and a number.** Where each runner stands is up to the client (`scene.ts`), which draws at
  most 110 per crowd.
- **Input** is one stick, `{ x, y, s }`, at most 20 times a second. On the track the drag works like a slider
  (`steer.ts`), and the stick chases it.
- **Your own crowd** is predicted with the server's own `moveCrowd`; the others are interpolated on the server's
  timeline (game-kit `RenderClock`, `SnapshotBuffer`).
- **Bandwidth:** 2.7 KB/s per client with eight crowds racing (`SurgeRoom.test.ts`).

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`crowd` (the biggest crowd you reached the ring with). Achievements: `first_win`, `hundred`, `underdog`, `triple`,
`clean_run`, `wipeout`. Bots are left out of results.

## Run it

```bash
pnpm dev:server                               # Colyseus on :2567, server v6
pnpm --filter @rally/game-surge dev           # Vite + dev harness on :5200
pnpm --filter @rally/game-surge-server test   # the rules
pnpm --filter @rally/game-surge test          # prediction, steering, results
pnpm --filter @rally/game-surge test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-surge art           # re-render the store art
pnpm --filter @rally/game-surge models        # rebuild client/src/models from the art-source release
```

- **Chrome:** `http://localhost:5200/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Crowd Surge, or apply `docs/dev/surge-dev-rows.sql` with the
  IP of the PC serving it.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?predict=0` (your crowd interpolated like the others), `?nohost&art=1`
  (a whole match on the page, no server: the store art). With `RALLY_DEV_RULES=1` on the game server,
  `window.__surge.dev({ cmd: … })` sends `bots`, `freeze`, `rules` and `place`.

## Models

The runners, trees, tents and campfires are CC0 models by [Quaternius](https://quaternius.com): the Ultimate
Animated Character Pack, the Toon Shooter Game Kit and the Survival Pack. `scripts/models.ts` turns them into small
gzipped GLBs with the shared pipeline (`tooling/model-pipeline`), about 250 KB in all. The track, gates, saws, islands
and ring are drawn in code.

Up to 880 runners are on screen, so they are not skinned on the phone: each is a **flip-book** of static poses (ten for
the run), one instanced draw per crowd, look and pose. A runner is 300 triangles and costs what a prop costs. Hats and
clothes are the crowd's colour, because from above that is most of what one sees; the knight in front is the leader.

## Release

The room needs game server v6: deploy the server before publishing the game.

## Layout

| Path                                | What                                                         |
| ----------------------------------- | ------------------------------------------------------------ |
| `server/src/track.ts`               | The seeded track: gates, saws, ring pads.                    |
| `server/src/move.ts`                | Crowd size, speed and movement (server and prediction).      |
| `server/src/match.ts`               | Phases, gates, saws, the fight, standings, achievements.     |
| `server/src/bots.ts`                | The bots.                                                    |
| `client/src/scene.ts`               | Track, gates, ring, camera; runners as instanced draws.      |
| `client/src/models.ts`              | Loads `client/src/models/` (written by `scripts/models.ts`). |
| `client/src/main.ts`, `hud.ts`      | Netcode wiring, input, effects, HUD.                         |
| `client/src/predict.ts`, `steer.ts` | Prediction of your crowd; the drag slider.                   |
| `client/src/local.ts`               | Dev only: a match without a server.                          |
