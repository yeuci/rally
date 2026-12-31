# games/keep

**Hold the Keep** (working title): the "run onto the pads and build" advert as a game for friends. One to four heroes
defend a keep through a night of ten waves, and share **one purse**: whoever stands on a circle spends everybody's
coins. Portrait, PlayCanvas, server-authoritative (apps/game-server `KeepRoom`, rules in `@rally/game-keep-server`).

## How to play

- **Walk:** drag anywhere on the screen. Heroes shoot the nearest enemy in range by themselves.
- **Coins:** beaten enemies drop them. Walk close and they are in the shared purse (top right).
- **Build:** stand on a circle and coins pour into it until it is paid. What was paid stays when you step off. Two
  heroes on one circle pay twice as fast. Stay on it and they start on the next level, up to level 3. What was paid
  towards a wall comes back when it falls.
- **Archers** shoot fast, the **cannon** hits groups, **frost** slows. **Walls** hold a lane until they break; a weak
  one offers a repair first. The **gold mine** pays every five seconds, the **armoury** makes every hero hit harder, and
  the circle beside the keep mends it. More is on offer as the waves go by.
- **Enemies** come down three lanes: grunts; imps, which run; brutes; rams, which ignore heroes and go for walls; and
  an ogre in waves 5 and 10.
- **Knocked out:** back at the keep after five seconds.
- **Dawn:** beat wave ten and the night is won. It is lost when the keep has nothing left.
- **Rooms:** quick play starts as soon as someone is in, and others join the same night at any time. A private room
  waits for **Start the night**, which one player may press alone. There are no bots.

More heroes mean more and stronger enemies. In simulated nights played by simple bots (20 per size and skill) one
player reached dawn in 3 of 20, two in 5–7, four in 8–11; lost nights usually got to wave 8 or 9. A night lasts about
seven minutes.

## Netcode

The server steps `KeepMatch` at a fixed 30 Hz and patches at 20 Hz. Every random decision comes from a seeded PRNG.

- **Input** is `{ x, y, s }`: stick and sequence, at most 20 a second.
- **You** are predicted with the server's own `moveHero`. Other heroes are interpolated on the server's timeline
  (game-kit `RenderClock`, `SnapshotBuffer`); a hero who is down is left out, so nobody glides back to the keep.
- **Enemies walk on rails**, so the room sends only how far along its lane each one is, and `laneAt` puts it on the
  field on both sides.
- **Shots** are decided when they are fired and land a few ticks later. The client draws them between what it draws.
- **Bandwidth:** 7 KB/s per client with 70 enemies on the march (`KeepRoom.test.ts`).

## Results

Each finished night goes to `reportMatchResult` with no winner (co-op), then every person gets a `result` message.
Boards: `score` (best night: the party's points) and `dawns` (nights won, total). Achievements: `first_dawn`,
`not_a_scratch`, `by_a_brick`, `architect`, `treasurer`, `ogre_slayer`. The boards and the first four are for people who
were there for at least half of the waves; coins and ogres count for whoever got them.

## Run it

```bash
pnpm dev:server                              # Colyseus on :2567, server v8
pnpm --filter @rally/game-keep dev           # Vite + dev harness on :5202
pnpm --filter @rally/game-keep-server test   # the rules
pnpm --filter @rally/game-keep test          # prediction, input, results
pnpm --filter @rally/game-keep test:e2e      # two players through a real game server (needs Chromium)
pnpm --filter @rally/game-keep art           # re-render the store art
pnpm --filter @rally/game-keep models        # rebuild client/src/models from the art-source release
```

- **Chrome:** `http://localhost:5202/?name=Alice` and another tab with `?name=Bob`. `?private` makes a private room and
  `?code=K7M2PQ` joins one.
- **iPhone, through the Rally shell:** Profile → Developer → Hold the Keep, or apply `docs/dev/keep-dev-rows.sql` with
  the IP of the PC serving it.
- **Dev-only switches:** `?lowfx=1` (the e2e), `?predict=0` (yourself interpolated like the others), `?nohost&art=1` (a
  whole night on the page played by bots, no server: the store art). With `RALLY_DEV_RULES=1` on the game server,
  `window.__keep.dev({ cmd: … })` sends `rules`, `place`, `set`, `spawn`, `calm` and `clear`.

## Models

The heroes, enemies, tower crews, trees, tents and tools are CC0 models by [Quaternius](https://quaternius.com): the
Ultimate Animated Character Pack, the Toon Shooter Game Kit and the Survival Pack. `scripts/models.ts` turns them into
small gzipped GLBs with the shared pipeline (`tooling/model-pipeline`), about 570 KB in all. Walls, towers, the keep, the
ram, bows and capes are drawn in code (`meshes.ts`).

- **Heroes** are one rigged knight in the player's colour (`heroes.ts`): the legs run while the arms aim and shoot.
- **Enemies** are **flip-books** of static poses, eight for walking and six for striking, one instanced draw per kind and
  pose: there can be seventy at once. Their weapons and helmets are built into the poses.
- **Colours** are chosen in the client, by the names of the packs' materials, so a new look needs no new models.

## Release

The room needs game server v8: deploy the server before publishing the game.

## Layout

| Path                           | What                                                            |
| ------------------------------ | --------------------------------------------------------------- |
| `server/src/constants.ts`      | Every number of the balance.                                    |
| `server/src/field.ts`          | The field, the lanes, the pads and their offers, walking.       |
| `server/src/match.ts`          | Waves, the purse, towers, enemies, heroes, results.             |
| `server/src/bots.ts`           | Bot heroes, for the balance test and the store art only.        |
| `client/src/models.ts`         | Loads `client/src/models/` (written by `scripts/models.ts`).    |
| `client/src/heroes.ts`         | The rigged knights: colours, bow, cape, animation.              |
| `client/src/meshes.ts`         | The shapes built from code: buildings, ram, bow, cape.          |
| `client/src/scene.ts`          | Field, instanced enemies, coins and shots, the sky, the camera. |
| `client/src/main.ts`, `hud.ts` | Netcode wiring, effects, pad prices, HUD and minimap.           |
| `client/src/predict.ts`        | Prediction of your hero.                                        |
| `client/src/local.ts`          | Dev only: a night without a server.                             |
