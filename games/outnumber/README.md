# games/outnumber

**Outnumber** (working title): the "level 1 vs level 100" advert as a game between real people. Everyone in the arena
wears a number: eat anyone lower, run from anyone higher, reach 100 first. **Every 20 seconds it flips**, and for six
seconds the small eat the big. Portrait, PlayCanvas, server-authoritative (apps/game-server `OutnumberRoom`, rules in
`@rally/game-outnumber-server`).

## How to play

- **Run:** drag anywhere on the screen. The higher your number, the bigger and slower you are.
- **Eat:** run into someone with a lower number. You gain half of it, they lose half (never below 5) and come back two
  seconds later, protected for a moment. Equal numbers shoulder each other aside.
- **Labels are relative to you:** blue round = food, red square = it eats you, grey = neither.
- **Dash:** the button, a second finger, or Space. A short burst, then five seconds to reload.
- **The flip:** announced three seconds ahead, then lower numbers eat higher ones for six seconds. A 6 that catches a
  50 takes 25.
- **Strays:** creatures nobody plays. White ones with ears are easy food and run away, violet ones wander, dark ones
  with eyebrows guard the middle and come for anyone lower. The flip does not change them.
- **Winning:** first to 100, or the highest number after 2:30.
- **Rooms:** quick play fills up with bots to six players, and one makes room for every person who joins, during
  a match once it is over. A private room has no bots and waits for **Start the match**. Whoever joins during a match plays in the next.

In simulated bot matches (24 per size) every match ended by reaching 100, after 47–128 s, 80 s on average. With four or
more players the leader at 35 s went on to win 6–10 of the 24; before the flip was added it was 17–18.

## Netcode

The server steps `OutnumberMatch` at a fixed 30 Hz and patches at 20 Hz. Every random decision comes from a seeded PRNG.

- **Input** is `{ x, y, d, s }`: stick, dash counter, sequence, at most 20 a second. The dash is a counter, not an
  event, so one pressed inside the rate window is sent with the next message.
- **You** are predicted with the server's own `moveHero`, dash included. Everyone else and the strays are interpolated
  on the server's timeline (game-kit `RenderClock`, `SnapshotBuffer`). Players who are down are left out of the
  snapshots, so nobody glides from where they were eaten to where they come back.
- **Bites are decided on the server** at the positions it has.
- **Bandwidth:** 2.7 KB/s per client with eight players and the strays (`OutnumberRoom.test.ts`).

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`streak` (the most players eaten in a row without being eaten). Achievements: `first_win`, `century`, `untouched`,
`hungry`, `payback`, `fast_food`. Bots are left out of results.

## Run it

```bash
pnpm dev:server                                   # Colyseus on :2567, server v7
pnpm --filter @rally/game-outnumber dev           # Vite + dev harness on :5201
pnpm --filter @rally/game-outnumber-server test   # the rules
pnpm --filter @rally/game-outnumber test          # prediction, input, results
pnpm --filter @rally/game-outnumber test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-outnumber art           # re-render the store art
```

- **Chrome:** `http://localhost:5201/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Outnumber, or apply `docs/dev/outnumber-dev-rows.sql` with
  the IP of the PC serving it.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?predict=0` (yourself interpolated like the others), `?nohost&art=1` (a
  whole match on the page, no server: the store art). With `RALLY_DEV_RULES=1` on the game server,
  `window.__outnumber.dev({ cmd: … })` sends `bots`, `freeze`, `rules` and `place`.

## Release

The room needs game server v7: deploy the server before publishing the game.

## Layout

| Path                           | What                                                              |
| ------------------------------ | ----------------------------------------------------------------- |
| `server/src/arena.ts`          | Walls, spawn points, collision, line of sight.                    |
| `server/src/move.ts`           | Size, speed, dash and movement (server and prediction).           |
| `server/src/match.ts`          | Phases, the flip, who eats whom, strays, standings, achievements. |
| `server/src/bots.ts`           | The bots.                                                         |
| `client/src/scene.ts`          | The arena, the creatures and their animation, camera.             |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, effects, labels, HUD.                             |
| `client/src/predict.ts`        | Prediction of your player.                                        |
| `client/src/local.ts`          | Dev only: a match without a server.                               |
