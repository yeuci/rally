# games/declare

**Nothing to Declare** (working title): two to six players pack the same suitcase, with one thing in it that is
forbidden. Every bag goes through the X-ray, and the others get one tap each to point it out. Hide it well, look
closely, and collect the most points in the end.

Pass one phone around, play against bots, or mix both. Portrait, no server: seat 1 is the phone's owner, and only their
result reaches the leaderboards and achievements.

```bash
pnpm --filter @rally/game-declare dev        # http://localhost:5206 with the dev harness (fake host); ?nohost = standalone
pnpm --filter @rally/game-declare build      # -> client/dist
pnpm --filter @rally/game-declare test       # rules, bots, packing and progress unit tests (node:test)
pnpm --filter @rally/game-declare test:e2e   # Playwright through the dev harness (needs Chromium; playwright via NODE_PATH)
pnpm --filter @rally/game-declare art        # re-render the store art in art/
pnpm --filter @rally/game-declare models     # repack client/src/models from the sculptures (see Models)
pnpm --filter @rally/publish-game publish-game declare --dry-run
```

Controls: drag a thing to move it, tap it to turn it by 45°, then **Zip it up**. In the hall, tap the monitor where you
think it is. The "Point out what to hide" setting in the game menu marks the forbidden thing until you touch something.

In the Rally app, with the dev server running on a PC the phone can reach: Profile → Developer → Nothing to Declare, or
apply `docs/dev/declare-dev-rows.sql` in Supabase Studio with the IP of that PC (owner, before the real publish).

## Layout

| File                     | What                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `game.json`              | Manifest: solo mode, portrait, boards `points` and `old` (points in one match), 6 achievements. |
| `client/src/sim.ts`      | The rules and the bots; engine-free and deterministic. `test/sim.test.ts`.                      |
| `client/src/things.ts`   | What can be packed: outlines, and what the scanner takes them for.                              |
| `client/src/bag.ts`      | How things lie on each other and which one a finger is on. Looks only.                          |
| `client/src/framing.ts`  | Where the camera has to stand so that everything fits between the HUD's margins.                |
| `client/src/progress.ts` | Modes, stars, what unlocks what, the save slot.                                                 |
| `client/src/scanner.ts`  | The X-ray: adds up what a ray meets, and the screens that show it.                              |
| `client/src/scene.ts`    | What the match looks like: the table with the open case, the hall, people, bags, cameras.       |
| `client/src/actors.ts`   | The cast: how big they are, and who plays which seat.                                           |
| `client/src/room.ts`     | The hall and the table with their baked light, and the sizes shared with Blender.               |
| `client/src/models.ts`   | Loads `client/src/models/` (written by `scripts/models.ts`, not edited by hand).                |
| `client/src/main.ts`     | Seats, passing the phone, touches, HUD, results, sound, settings, Rally integration.            |
| `scripts/sculpt/`        | The sculptures: people, things, the suitcase, the hall, and the X-ray pictures.                 |

## Rules

- **A round:** everybody gets the same eight everyday things and the same forbidden one (a cactus, a crown, a
  garden gnome or a rubber chicken), and 30 s to pack them.
- **The scanner** shows every bag to all the others. One tap each, 8 s; a tap within a finger's breadth counts.
- **Points:** one for every find, one to the owner for every rival their bag fools, and one more for fooling a table of
  at least two rivals completely.
- **A match** has two rounds, or three with up to three players. Most points wins, then most finds, then who looked quicker.
- **Old Machine** opens at 2 stars. It shows no colours, and gives 20 s to pack and 6 s to look.
- **Stars** are for 3, 7 and 11 points in one match.

## Models

Everything is made for this game: people, things and suitcases are sculpted in Python with distance fields, and the hall
is modelled and lit in Blender (`tooling/clay`, which has its own README). The skeleton and the animation clips are from
KayKit's [Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0).

```bash
PYTHON=<python with bpy> games/declare/scripts/sculpt/build.sh <Knight.glb> <dir>          # all of it
PYTHON=<python with bpy> games/declare/scripts/sculpt/build.sh <Knight.glb> <dir> things   # only the things
CLAY_OUT=<dir> pnpm --filter @rally/game-declare models
```

A new thing needs an outline in `things.ts`, a sculpture that fits it in `scripts/sculpt/things.py`, and its thickness in
`bag.ts`; then bake `things`, `xray` and, for a forbidden one, `icons`.

## How it works

- **The X-ray is a real one.** Things always lie the same side up, so how much of each stuff a ray from above meets in
  them is worked out once from the sculptures (`xray.py`). In the game these pictures are added up in a small texture, and
  the screen turns the sums into colour the way light is absorbed. Two draws, and it runs while you drag.
- **Outlines decide.** The rules know things as a few thick lines each, which is enough to keep them in the case, to
  measure how much of the forbidden one shows, and to judge a tap. The sculptures are made to fit them.
- **Light:** the hall and the table have none at run time, their shading is baked. Only people, things and suitcases are
  lit, by three directional lights, one of which casts shadows. There are no full-screen effects.
- **The rules are ahead of the picture.** `sim.ts` runs on a fixed 60 Hz tick from a seed; the scene follows its events.
  The match waits only for the case to close.
- **Bots** see the forbidden thing when enough of it shows, and otherwise guess. When they pack, better ones try more
  arrangements and weigh how much shows against how many guesses would hit. They never learn where it is.
