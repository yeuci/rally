# games/lastking

**Last King** (working title): the "pull the pin" advert, as the party game it should have been. Two to six kings stand
in a row under one shared contraption of lava, water, gold and boulders. On your turn you pull one pin, whatever it held
pours down onto the gates above the kings, and a gate that holds too much gives way. The last king alive wins.

Pass one phone around, play against bots, or mix both. Portrait, no server: seat 1 is the phone's owner, and only their
result reaches the leaderboard and achievements.

```bash
pnpm --filter @rally/game-lastking dev        # http://localhost:5199 with the dev harness (fake host); ?nohost = standalone
pnpm --filter @rally/game-lastking build      # -> client/dist
pnpm --filter @rally/game-lastking test       # rules, determinism and bot unit tests (node:test)
pnpm --filter @rally/game-lastking test:e2e   # Playwright through the dev harness (needs Chromium; playwright via NODE_PATH)
pnpm --filter @rally/game-lastking art        # re-render the store art in art/
pnpm --filter @rally/game-lastking models     # rebuild client/src/models from the art-source release
pnpm --filter @rally/publish-game publish-game lastking --dry-run
```

Controls: tap a chamber to choose its pin, then **Pull the pin** or tap it again. The "Ask before pulling a pin" setting
in the game menu turns the second step off. Keys: arrows choose, Space / Enter pulls.

In the Rally app, with the dev server running on a PC the phone can reach: Profile → Developer → Last King, or apply
`docs/dev/lastking-dev-rows.sql` in Supabase Studio with the IP of that PC (owner, before the real publish).

## Layout

| File                   | What                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| `game.json`            | Manifest: solo mode, portrait, board `gold` (best gold haul in one match), six achievements.      |
| `client/src/sim.ts`    | The rules, the contraption and the bots; engine-free and deterministic. `test/sim.test.ts`.       |
| `client/src/scene.ts`  | PlayCanvas: castle, pins, gates, kings, boulders; lava, water, gold and stone as instanced drops. |
| `client/src/kings.ts`  | The kings' rig: clothes in the seat colour, crown, ermine, cape, helmet, moods and how they fall. |
| `client/src/models.ts` | Loads `client/src/models/` (written by `scripts/models.ts`, not edited by hand).                  |
| `client/src/geo.ts`    | Merges vertex-coloured boxes, prisms and rings into one mesh.                                     |
| `client/src/main.ts`   | Seats, turns, HUD, results, sound, settings, Rally integration.                                   |
| `client/src/lowfx.ts`  | Dev-only `?lowfx=1` for the e2e: CI renders WebGL in software.                                    |

## Rules

- **The contraption** has four rows of chambers. Every other row is shifted half a chamber, so what falls out of one
  splits over the two below it. There are 4 pins per king plus 2.
- **Gates:** a gate gives way when its chamber holds 58 cells (`GATE_CAPACITY`). It turns red as it fills and trembles
  near the limit.
- **Lava** finishes a king when 3 cells touch them (`BURNS`); fewer only singe.
- **Water** turns lava to stone, one cell for one.
- **Boulders** push loose stuff aside. A king's helmet takes the first one; the second is the end.
- **Gold** that falls to a king is theirs.
- **The last ones together:** when no king survives a flow, whoever lasted longest in it wins, then the richer one.
- **Turns** last 12 s. When the time runs out, a pin is pulled for you.
- **No pins left:** every gate opens at once. If more than one king survives, a new contraption with more lava drops in.

## Models

The kings, their horned helmet and the torches are CC0 models by [Quaternius](https://quaternius.com): the Ultimate
Animated Character Pack (Wizard, Witch, Viking, Suit and Old Classy characters, without their hats) and the Survival
Pack. `scripts/models.ts` turns them into small gzipped GLBs with the shared pipeline (`tooling/model-pipeline`), about
1,500 triangles and 45 KB a king. The castle, pins, gates, drops, boulders, crowns, ermine and capes are drawn in code.

## How it works

- **No physics engine.** The contraption is a grid of cells, and everything moves by whole cells on a fixed 60 Hz tick
  with integer arithmetic. The flow is therefore the same on every phone and at every frame rate; the tests play one
  match at 30, 60, 144 and uneven fps and compare every cell.
- **Drawing:** each drop has an id. The scene eases it towards its cell, so whole-cell steps look like falling. Each
  kind of drop is one instanced draw call.
- **Kings** say how it is going: the one whose turn it is points, one under a groaning gate runs on the spot with both
  arms up, lava leaves them charred and a boulder flat. Their crown stays on the floor.
- **Bots** pull a pin on a copy of the board, let it settle and judge the result, one pin per tick. Easy bots look at 3
  pins, normal at 8, hard at all of them. The slowest tick measured took 8.5 ms (Node on a PC).
