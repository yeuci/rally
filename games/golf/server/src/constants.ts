/** The physics steps at this rate, and the room takes `STEPS_PER_TICK` of them each time it wakes up. */
export const STEP_HZ = 60;
export const STEP = 1 / STEP_HZ;
export const TICK_HZ = 30;
export const STEPS_PER_TICK = STEP_HZ / TICK_HZ;
export const PATCH_MS = 50;

export const MAX_PLAYERS = 8;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 4;
export const PALETTE = [
  '#ff5a4d',
  '#2f8dff',
  '#ffb81f',
  '#2cc275',
  '#a56bff',
  '#ff7bc0',
  '#19b8c9',
  '#ff8a3d',
] as const;

// --- the match ---------------------------------------------------------------------------------------------------
/** Holes in a match, out of those in holes.ts. */
export const ROUNDS = 6;
/** A look at the hole before anyone may putt. */
export const READY_TIME = 3.2;
/** At most this long on one hole. */
export const PLAY_TIME = 75;
/** Once somebody is in, the others have this long. */
export const CLOSING_TIME = 25;
export const SCORE_TIME = 4.5;
export const OVER_TIME = 11;
/** By the order in which they get in; nothing for those who do not. */
export const PLACE_POINTS: readonly number[] = [10, 8, 6, 5, 4, 3, 2, 1];
/** For a hole in one, on top. */
export const ACE_POINTS = 3;
/** The last hole counts this often. */
export const LAST_ROUND = 2;

// --- the balls ---------------------------------------------------------------------------------------------------
export const BALL = 0.2;
/** Half the width of the kerb round a hole. */
export const KERB = 0.17;
export const CUP = 0.3;
/** Fastest putt, units a second. */
export const MAX_SPEED = 13;
/** Rolling friction: what grass takes off the speed every second, and what sand does. */
export const GRASS = 2.3;
export const SAND = 9;
/** A share of the speed lost every second besides. */
export const DRAG = 0.14;
/** How hard slopes pull. */
export const GRAVITY = 9;
/** On anything flatter than this a slow ball stays where it is. */
export const HOLD = 0.24;
export const BOUNCE = 0.72;
/** A ball this slow may be hit again. */
export const READY_SPEED = 0.8;
/** Any faster and it jumps over the cup. */
export const SINK_SPEED = 7;
/** After a bath the ball waits this many steps. */
export const DRIP_STEPS = 60;
/** How far ahead of the server's clock a putt may be dated, in steps: it then happens there exactly when it did on the
 * player's phone. */
export const MAX_LEAD = 18;
export const MAX_PUTTS_PER_SECOND = 8;
/** Whoever was bumped by a rival this lately was helped, or drowned, by them. */
export const BLAME_STEPS = 240;
