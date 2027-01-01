# games/stitch

**Stitched Up** (working title): sew a monster out of junk and farm animals, then watch it fight the monsters your
friends sewed while they were away. Win, and you may copy a limb you tore off, with its owner's name on it.

One player at a time, portrait, no game server: friends' monsters come from a save slot friends can read
(`rally.save.friends`, see `docs/architecture.md`). Without friends, or in an app without that method, the regulars of
the fair are enough.

```bash
pnpm --filter @rally/game-stitch dev        # http://localhost:5211 with the dev harness (fake host); ?nohost = standalone
pnpm --filter @rally/game-stitch build      # -> client/dist
pnpm --filter @rally/game-stitch test       # rules, runs, advice, saving and sharing (node:test)
pnpm --filter @rally/game-stitch test:e2e   # Playwright through the dev harness (needs Chromium; playwright via NODE_PATH)
pnpm --filter @rally/game-stitch art        # re-render the store art in art/
pnpm --filter @rally/game-stitch models     # repack client/src/models from the sculptures (see Models)
pnpm --filter @rally/publish-game publish-game stitch --dry-run
```

Two players on one PC: open `?name=ann` and `?name=ben`. In the dev harness every other name of the browser is a friend.
(One's own save is shared between the names there; only what friends see is kept apart.)

Controls: drag a part onto a socket, swipe across the seam to sew (or "Sew it for me"). Tap a part to read about it, or,
on the monster, to sew it tighter. Drop it on "Unravel it" to get thread back. Tap the card for a look at the next one.

In the Rally app, with the dev server running on a PC the phone can reach: Profile → Developer → Stitched Up, or apply
`docs/dev/stitch-dev-rows.sql` in Supabase Studio with the IP of that PC (owner, before the real publish). Friends'
monsters need the migration `20270101000100_friends_saves.sql` and an app that knows `save.friends`.

## Layout

| File                    | What                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `game.json`             | Manifest: solo mode, portrait, board `points` (one run), 9 achievements.                     |
| `client/src/rules.ts`   | A fight: bodies, parts, seams, and what happens, from a seed. Engine-free and deterministic. |
| `client/src/rivals.ts`  | The five regulars of the fair, and how they sew.                                             |
| `client/src/run.ts`     | Seven fights and the bench between them, as plain data; the three fairs; who waits when.     |
| `client/src/advice.ts`  | What the bench says: previews, remarks, the first lesson.                                    |
| `client/src/saved.ts`   | Progress, and what friends get to see: packing it, and checking what comes in.               |
| `client/src/bench.ts`   | The bench: monster, shelves, dragging, the needle, the wall.                                 |
| `client/src/bout.ts`    | Shows a fight that is already decided.                                                       |
| `client/src/monster.ts` | A sewn monster that is alive. `part.ts`: one part of it. `looks.ts`: where things sit.       |
| `client/src/skin.ts`    | Two shaders: bending like rubber hose, and a great many of one thing in one draw.            |
| `client/src/stage.ts`   | Light, camera, flying bits. `places.ts`: the baked barn and ring. `shapes.ts`: small meshes. |
| `client/src/main.ts`    | Screens, touches, settings, Rally integration. `labels.ts`: words that belong to a place.    |
| `client/src/models.ts`  | Loads `client/src/models/` (written by `scripts/models.ts`, not edited by hand).             |
| `scripts/sculpt/`       | The sculptures (`bodies.py`, `parts.py`), both places (`places.py`) and the HUD's pictures.  |

## Rules

- **A monster** is a body (bathtub, armchair, pumpkin) with sockets high, in the middle and low. 19 parts fit on them.
- **A part strikes at its own height** and hits whatever hangs there first. Every blow wears that part's seam; when the
  seam goes, the part flies off with what it could do. Where nothing hangs, the stuffing comes out. Out of stuffing:
  beaten.
- **Seams** hold longer with more stitches (up to five). Two of the same part become one bigger one, up to size 3.
- **Weight:** legs carry so much. More than that, or enough shoving, and the monster falls over and lies there.
- **Neighbours:** animals quarrel (both faster, both torn), a clock makes its neighbours strike, a bell frightens animals
  into striking. An accordion has a socket on its end; what sits there reaches further, and goes when it goes.
- **A run** is seven fights with three hearts. Before each one the card shows who is next and what they have where. Thread
  buys parts, stitches and other offers.
- **Who waits:** friends' monsters in up to four of the fights (nobody more than twice), one's own of last time in the
  fourth, the regulars in the rest.
- **Three fairs.** Five wins in a run open the next one. At the County Show and the Grand Final the regulars have more
  thread, and bring what does best against the monster they saw last.
- **Points:** ten times the number of every fight won, 20 for every heart left after the seventh, times 1, 2 or 3 by fair.

Played by a bot that tries things out, a run has about 6.5 wins at the Village Fair, 5.5 at the County Show and 3.6 at
the Grand Final. One that never looks at the card gets about 4.2, 2.7 and 1.5.

## Friends

After every fight the game writes what it sewed for each round, and how it met friends' monsters, to the slot
`friends-monsters` (well under its 8 KB). When a friend opens the game it reads those slots: the monsters wait in their
run, and "Ben beat your Bubbles and copied its goose" is on the first screen.

- **Nothing of it is trusted.** `readFriends` takes only known parts on sockets that exist, and only monsters somebody
  could have paid for by that round. Names of monsters are numbers in a list, so there is no free text.
- **No names go out.** Whose limb something is travels as a short tag made from the user's id. Only somebody who knows the
  id can tell, which is why a monster that sees its own limb on another shouts "That's my goose!".

## Models

Everything is made for this game: sculpted in Python with distance fields, the places modelled and lit in Blender
(`tooling/clay`, which has its own README).

```bash
PYTHON=<python with bpy> games/stitch/scripts/sculpt/build.sh <dir>          # all of it
PYTHON=<python with bpy> games/stitch/scripts/sculpt/build.sh <dir> parts    # only the parts
CLAY_OUT=<dir> pnpm --filter @rally/game-stitch models
```

A new part needs its numbers in `rules.ts`, a sculpture in `scripts/sculpt/parts.py` that grows along z from its seam, its
entry in `looks.ts` (how long it is, how much of it is neck, where its eyes are), a voice in `sound.ts`, and a picture
(`build.sh <dir> icons`).

## How it works

- **The fight is over before it is shown.** `fight()` returns everything that happens with its time; `bout.ts` plays that
  back, draws every blow back a moment before it lands, and slows down when something comes off. A run that was left in the
  middle of a fight shows the same one again.
- **Nothing has a skeleton.** Parts are stiff sculptures that a vertex shader bends and stretches along their neck; the
  same sums run on the processor for what sits on them (eyes, the next part). Springs do the rest.
- **Draws:** eyes, lids, ruffs, stitches, buttons and hens are one draw each, however many there are. Two full monsters in
  the ring take about 65 draws, and about 0.4 ms a frame of script on a PC.
- **Light** in both places is baked. Only what moves is lit, by three directional lights, one of which casts shadows.
