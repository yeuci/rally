# games/nap

**Do Not Disturb** (working title): the "draw a line to save the dog" advert as a party game. A bear cub is asleep, a
swarm is on its way, and everyone gets the same scene and the same ink: draw one line, and it turns solid and falls
into place. **Less ink every round.** Portrait, PlayCanvas, server-authoritative (apps/game-server `NapRoom`, rules in
`@rally/game-nap-server`).

## How to play

- **Draw:** one line with your finger. The pen slides along walls, never through them. Not happy? Draw again: a new
  line replaces the old one until the time (14 s) is up. **Done** when you are; once everyone is, the swarm comes.
- **The swarm** lasts eight seconds. Bees fly at the cub, feel their way along whatever is in between, squeeze through
  any gap wider than a bee, and push. Some stages drop **acorns**, which are heavy.
- **Points:** 100 for a round slept through, and up to 50 for the ink you saved. Woken up, you get up to 40 for how
  long it lasted. The last round counts twice.
- **Six rounds**, two from each of three tiers of stages (12 stages, each also in a mirror). In the last round there is
  60% of the first round's ink, which is still 5–30% more than each stage needs.
- **The others' boards** run live above yours. While people draw you only see that they have.
- **Rooms:** quick play fills up with bots to four players, and one leaves for every person who joins. A private room
  has no bots and waits for **Start the match**. Whoever joins during a swarm plays from the next round.

In simulated bot matches (60 per size) bots sleep through about 70% of the rounds, matches last around two minutes, and
no seat wins more than its share.

## The physics, and why no bee is ever sent

`server/src/sim.ts` is a small 2D rigid-body simulation: the line is one body made of points, the scenery is boxes, and
bees and acorns are discs that bounce off it. It takes about a millisecond per board and swarm.

The room steps every board and decides. It sends only the stage, a seed and the lines, once everyone has drawn, and
each page replays all boards from them. For that both must agree **to the last bit**, so the simulation has a fixed
step, a seeded PRNG, and nothing but + − × ÷ and `Math.sqrt`, which IEEE 754 rounds the same everywhere. `Math.sin` or
`**` may differ between engines: never use them in `sim.ts` or `line.ts` (a test looks). Replays are compared with the
server's result in the rules tests, the room test and the e2e.

- **Lines** are points 0.2 apart in whole hundredths. The page draws with the server's own `Pen`; the server checks
  what arrives with `checkLine` and cuts it at the first point in a wall, at a jump, or where the ink ends.
- **The swarm is a secret** until everyone has drawn: each round's seed is a fresh random number, not made from the
  room id or the round before.
- **Bandwidth:** 0.6 KB/s per client with eight players (`NapRoom.test.ts`).

## Results

Each finished match goes to `reportMatchResult`, then every person gets a `result` message. Boards: `wins` (total) and
`score` (best match; only for those who were there from the first round). A shared first place has no winner.
Achievements: `first_win`, `deep_sleep`, `thrifty`, `hard_hat`, `light_sleeper`, `sole_snorer`. Bots are left out.

## Run it

```bash
pnpm dev:server                             # Colyseus on :2567, server v9
pnpm --filter @rally/game-nap dev           # Vite + dev harness on :5203
pnpm --filter @rally/game-nap-server test   # the rules, the physics, every stage
pnpm --filter @rally/game-nap test          # the pad, replays, results
pnpm --filter @rally/game-nap test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-nap art           # re-render the store art
```

- **Chrome:** `http://localhost:5203/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Do Not Disturb, or apply `docs/dev/nap-dev-rows.sql` with
  the IP of the PC serving it.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?nohost&art=1` (a whole match on the page, no server: the store art).
  With `RALLY_DEV_RULES=1` on the game server, `window.__nap.dev({ cmd: … })` sends `bots`, `freeze`, `rules` (with
  `stage` for one stage only) and `timer`.

**A new stage** goes into `server/src/stages.ts` with a `hint`, a line that works. The bots draw it unsteadily, the ink
is worked out from it, and a test checks that it holds and that without a line the cub always wakes.

## Release

The room needs game server v9: deploy the server before publishing the game.

## Layout

| Path                           | What                                                      |
| ------------------------------ | --------------------------------------------------------- |
| `server/src/stages.ts`         | The twelve stages.                                        |
| `server/src/line.ts`           | The pen, and the check of lines from outside.             |
| `server/src/sim.ts`            | One board: the line, the bees, the acorns. Deterministic. |
| `server/src/match.ts`          | Rounds, points, places, achievements.                     |
| `server/src/bots.ts`           | Bots with an unsteady hand.                               |
| `client/src/pad.ts`            | Your paper: strokes, ink, sending.                        |
| `client/src/boards.ts`         | Replays every board from what the server sent.            |
| `client/src/scene.ts`          | Your board in 3D; `meshes.ts` has every shape.            |
| `client/src/minis.ts`          | The others' boards, small.                                |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, the finger, sounds, HUD.                  |
| `client/src/local.ts`          | Dev only: a match without a server.                       |
