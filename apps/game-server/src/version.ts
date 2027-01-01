/**
 * Bumped when the server gains something a game may rely on; the host refuses `session.join` while the server is
 * below the manifest's `server.minVersion` (architecture §6), and the shell's server browser hides older rooms.
 *
 * - 1: M3 phase 1 (rooms, join codes, `/rooms`, guests).
 * - 2: M3 phase 2: server-written results and Sumo's `result` message (games/sumo `server.minVersion` 2), 60 s grace.
 * - 3: the `overrun` room (games/overrun `server.minVersion` 3).
 * - 4: the `gunrun` room (games/gunrun `server.minVersion` 4).
 * - 5: the `northdale` and `sushi` rooms (games/northdale and games/sushi `server.minVersion` 5).
 * - 6: the `surge` room (games/surge `server.minVersion` 6).
 * - 7: the `outnumber` room (games/outnumber `server.minVersion` 7).
 * - 8: the `keep` room (games/keep `server.minVersion` 8).
 * - 9: the `nap` room (games/nap `server.minVersion` 9).
 * - 10: the `golf` room (games/golf `server.minVersion` 10).
 * - 11: the `stairs` room (games/stairs `server.minVersion` 11).
 * - 12: the `ice` room (games/ice `server.minVersion` 12).
 * - 13: the `scarf` room (games/scarf `server.minVersion` 13).
 * - 14: the `yard` room (games/yard `server.minVersion` 14).
 */
export const SERVER_VERSION = 14;
