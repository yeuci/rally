/** The room steps the match at this rate; boards take `STEPS_PER_TICK` physics steps in each. */
export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
export const PATCH_MS = 50;
export const STEP_HZ = 60;
export const STEPS_PER_TICK = STEP_HZ / TICK_HZ;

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
export const ROUNDS = 6;
export const DRAW_TIME = 14;
/** How long the swarm lasts; whoever sleeps through it made it. */
export const SWARM_TIME = 8;
export const SWARM_STEPS = SWARM_TIME * STEP_HZ;
export const SCORE_TIME = 4.5;
export const OVER_TIME = 11;
/** Share of a stage's ink in each round. */
export const INK_BY_ROUND: readonly number[] = [1, 0.92, 0.84, 0.76, 0.68, 0.6];

export const SLEPT_POINTS = 100;
/** For all of the ink saved, on top. */
export const INK_POINTS = 50;
/** For those who woke up, by how long they slept. */
export const HELD_POINTS = 40;
/** The last round counts this often. */
export const LAST_ROUND = 2;

// --- the paper ---------------------------------------------------------------------------------------------------
/** A stage is x −5…5, y 0…13, y up. */
export const HALF_WIDTH = 5;
export const HEIGHT = 13;
export const LINE_RADIUS = 0.11;
/** Points of a line lie this far apart; ink is measured in the same units. */
export const SPACING = 0.2;
export const MIN_POINTS = 3;
export const MAX_INK = 24;
export const MAX_DRAWS_PER_SECOND = 30;

export const SLEEPER_RADIUS = 0.75;
export const BEE_RADIUS = 0.17;
export const ACORN_RADIUS = 0.3;
