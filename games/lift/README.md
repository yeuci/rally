# games/lift

**Room for One More** (working title): two to six players squeeze passengers into one lift. The cabin hangs from a cable
of five strands, nobody knows exactly how much it holds, and whoever snaps it is out. The last player in wins.

Pass one phone around, play against bots, or mix both. Portrait, no server: seat 1 is the phone's owner, and only their
result reaches the leaderboards and achievements.

```bash
pnpm --filter @rally/game-lift dev        # http://localhost:5205 with the dev harness (fake host); ?nohost = standalone
pnpm --filter @rally/game-lift build      # -> client/dist
pnpm --filter @rally/game-lift test       # rules, bots, pile and progress unit tests (node:test)
pnpm --filter @rally/game-lift test:e2e   # Playwright through the dev harness (needs Chromium; playwright via NODE_PATH)
pnpm --filter @rally/game-lift art        # re-render the store art in art/
pnpm --filter @rally/game-lift models     # repack client/src/models from the sculptures (see Models)
pnpm --filter @rally/publish-game publish-game lift --dry-run
```

Controls: tap one of the five waiting passengers, or **Stop at a floor**. The "Ask before squeezing somebody in" setting
in the game menu makes the first tap choose and the second one send. Keys: 1–5 or arrows choose, Space / Enter sends, S
stops at a floor.

In the Rally app, with the dev server running on a PC the phone can reach: Profile → Developer → Room for One More, or
apply `docs/dev/lift-dev-rows.sql` in Supabase Studio with the IP of that PC (owner, before the real publish).

## Layout

| File                       | What                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `game.json`                | Manifest: solo mode, portrait, boards `carried` and `blind` (kg in one match), 6 achievements. |
| `client/src/sim.ts`        | The rules and the bots; engine-free and deterministic. `test/sim.test.ts`.                     |
| `client/src/pile.ts`       | How the people inside lie on each other. Looks only, the rules never read it.                  |
| `client/src/progress.ts`   | Modes, stars, what unlocks what, the save slot.                                                |
| `client/src/scene.ts`      | What the match looks like: the car, the cable, the needle, the queue, leavers, camera.         |
| `client/src/actors.ts`     | The cast: one material per character, a player's colour as a uniform.                          |
| `client/src/room.ts`       | The lobby with its baked light and reflections.                                                |
| `client/src/fx.ts`         | Dust, sparks and confetti in one draw; the soft shadow under people's feet.                    |
| `client/src/models.ts`     | Loads `client/src/models/` (written by `scripts/models.ts`, not edited by hand).               |
| `client/src/main.ts`       | Seats, turns, HUD, results, sound, settings, Rally integration.                                |
| `client/src/lowfx.ts`      | Dev-only `?lowfx=1` for the e2e: CI renders WebGL in software.                                 |
| `scripts/sculpt/people.py` | The sculptures: ninja, kid, chef, knight, bear and the bellhop.                                |
| `scripts/sculpt/room.py`   | The lobby, its light and its reflections.                                                      |

## Rules

- **Passengers** weigh 1 (ninja), 2 (kid), 3 (chef), 4 (knight) and 6 (big bear), times 20 kg. You have one of each and
  get all five back once you have used them up, or when a new lift comes.
- **The limit** is secret. Each lift is rated for 20 to 30, more with more players, and holds 88 % to 118 % of that.
- **The cable** has five strands. They part at 62, 71.5, 81, 90.5 and 100 % of the real limit, so they tell more than the
  dial, which shows the load against the rated one.
- **Stop at a floor:** once per lift, instead of sending somebody, the last two passengers get out. Strands stay parted.
- **Snap:** whoever sends the passenger that parts the fifth strand is out, and a new lift comes for the others.
- **Turns** last 15 s (10 s with the Broken Dial). When the time runs out, somebody is sent for you.
- **Broken Dial** opens at 2 stars. There is no dial: only the cable tells.
- **Score:** the kilos you squeezed in without snapping the cable. 200, 450 and 800 kg are worth a star each.

## Models

Everything is made for this game. The characters are sculpted in Python with distance fields and the lobby is modelled
and lit in Blender (`tooling/clay`, which has its own README). The skeleton and the animation clips are from KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/lift/scripts/sculpt/build.sh <Knight.glb> <dir>          # all of it
PYTHON=<python with bpy> games/lift/scripts/sculpt/build.sh <Knight.glb> <dir> bear      # only the bear
CLAY_OUT=<dir> pnpm --filter @rally/game-lift models
```

A character is 5,000 to 7,500 triangles, one 1024 px colour texture and two of 512 px. All of them and the lobby are
about 3 MB together.

## How it works

- **Light:** the lobby has none at run time. Its shading is one baked light map, and brass, marble and polished wood
  mirror a baked picture of the room, projected onto its walls. Only the characters are lit, by three directional
  lights, one of which casts their shadows on each other. There are no full-screen effects.
- **Player colours:** the mask texture's red channel says where cloth takes the player's colour. That is a uniform per
  mesh, so six players share one texture set and one material per character.
- **The rules are ahead of the picture.** `sim.ts` runs on a fixed 60 Hz tick from a seed; the scene follows its events
  and phases and never decides anything. The tests play one match at different frame rates and compare the results.
- **Bots:** easy and normal ones go by the feel of the dial and the strands. Hard ones play the rest of the lift out 60
  times per choice, with limits that fit what the cable has shown so far. They never see the real limit.
