# games/rings

**Unlink** (working title): the "rotate the rings" advert as a daily puzzle. Rings with a gap hang linked in a tangle.
Turn one and its neighbours turn the other way; line the gaps up and they slip apart. **One puzzle a day, the same for
everyone**, with today's points of your friends next to yours. Portrait, solo, no server.

```bash
pnpm --filter @rally/game-rings dev        # http://localhost:5204 with the dev harness (fake host); ?nohost = standalone
pnpm --filter @rally/game-rings build      # -> client/dist
pnpm --filter @rally/game-rings test       # the rules, every puzzle, the calendar and points (node:test)
pnpm --filter @rally/game-rings test:e2e   # Playwright through the dev harness (needs Chromium; playwright via NODE_PATH)
pnpm --filter @rally/game-rings art        # re-render the store art in art/
pnpm --filter @rally/publish-game publish-game rings --dry-run
```

Controls: drag around a ring, or tap it and use the two arrows. Keys: Tab chooses, the arrow keys turn.

In the Rally app, with the dev server running on a PC the phone can reach: Profile → Developer → Unlink, or apply
`docs/dev/rings-dev-rows.sql` in Supabase Studio with the IP of that PC (owner, before the real publish).

## Rules

- A turn is **12 notches**. Turning a ring a notch is one move, and turns every ring it is linked with a notch the other
  way.
- Two linked rings cross in two places. Their link is **open** while a gap of either ring is on one of them: the bar
  between the two goes green. A ring whose links are all open slips off, which can free the next one.
- **The puzzle of the day** gets harder from Monday (4 rings, 4 moves) to Sunday (7 rings, 8 moves). The fewest moves
  possible is shown from the start.
- **The first go counts.** Its moves and time are saved with every move, so closing the game does not undo anything, and
  _Start over_ puts the rings back but keeps the moves. Once solved, the shortest way can be watched.
- **Points:** 1000 for the fewest moves possible, 40 less for each move more. The clock takes a point every ten seconds,
  39 at most: it separates equals and never outweighs a move.
- **Practice** has 60 levels from two rings up, without points.

## The calendar

A day starts at 00:00 UTC, because the `daily` leaderboard does. No. 1 is Monday 28 December 2026 (`daily.ts`). The
day comes from the phone's clock. The points go to the server's day, so a puzzle finished after midnight counts for the
days in a row, but its points are not sent: they do not belong on the new board. Points that could not be sent are sent
a little later, or at the next start on the same day. When the save does not load, the puzzle of the day waits until it
does: a second go would look like the first.

`client/src/puzzles.ts` holds 728 puzzles (104 weeks), then the list starts again. `scripts/make-puzzles.ts` writes it:
random tangles, solved breadth first, kept when the shortest solution is as long as that weekday asks. It takes a
minute. **Once published, only raise `WEEKS`**, which adds puzzles at the end: any
other change gives people on different versions different puzzles on the same day.

As in any solo game, the score comes from the phone. The board limits it to 1000 a minute, and the solutions are in the
bundle for whoever goes looking.

## Layout

| File                      | What                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `game.json`               | Manifest: solo mode, portrait, board `daily` (resets every day), six achievements.                |
| `client/src/rings.ts`     | The rules, the puzzle as text, and the solver; engine-free. `test/rings.test.ts`.                 |
| `client/src/daily.ts`     | The calendar, the points, and what is saved.                                                      |
| `client/src/puzzles.ts`   | The puzzles (generated).                                                                          |
| `client/src/scene.ts`     | PlayCanvas: each ring is one mesh that weaves around its neighbours and is bent anew as it turns. |
| `client/src/main.ts`      | The finger, the cards, the leaderboard, sound, Rally integration.                                 |
| `client/src/geo.ts`       | Merges vertex-coloured shapes into one mesh.                                                      |
| `client/src/lowfx.ts`     | Dev-only `?lowfx=1` for the e2e: CI renders WebGL in software.                                    |
| `scripts/make-puzzles.ts` | Writes `puzzles.ts`.                                                                              |
| `scripts/art.ts`          | Renders the store art.                                                                            |

Dev only: `__rings.travel(days)` in the console moves the calendar.
