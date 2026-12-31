/** Simulation rate; the room patches clients at 20 Hz. */
export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
export const PATCH_MS = 50;
/** Inputs a client sends per second at most, and what the server accepts. */
export const INPUT_HZ = 20;
export const MAX_INPUTS_PER_SECOND = 30;
export const INPUT_DEADZONE = 0.08;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 6;

/** One colour per slot. */
export const PALETTE = [
  '#ff5a4d',
  '#2f8dff',
  '#ffb81f',
  '#2cc275',
  '#9a6bff',
  '#ff6fb8',
  '#16c5d0',
  '#ff8a2b',
] as const;

/** Everyone starts with this number; nobody ever drops below it. */
export const START_NUMBER = 5;
/** Reaching this wins at once. */
export const GOAL = 100;

// --- movement (units, seconds) ------------------------------------------------------------------------
/** Half the side of the square arena. */
export const ARENA_HALF = 22;
/** Speed at number 0 and at the goal: the bigger the number, the slower. */
export const SPEED_SMALL = 7.4;
export const SPEED_BIG = 5.4;
export const DASH_SPEED = 2.3;
export const DASH_TIME = 0.3;
export const DASH_COOLDOWN = 5;

// --- being eaten -----------------------------------------------------------------------------------------
/** Eating anything is worth this share of its number; a player who is eaten loses as much. */
export const BITE_SHARE = 0.5;
export const RESPAWN_TIME = 2;
/** After coming back: nobody can eat you, and you can eat nobody. */
export const PROTECT_TIME = 1.8;

// --- the flip: for a few seconds lower numbers eat higher ones ---------------------------------------------
/** Seconds of normal play before each flip, how long it lasts, and how long before it everyone is warned. */
export const FLIP_EVERY = 20;
export const FLIP_TIME = 6;
export const FLIP_WARNING = 3;

// --- strays: creatures nobody plays ----------------------------------------------------------------------
export interface StrayKind {
  /** How many are kept in the arena. */
  count: number;
  min: number;
  max: number;
  speed: number;
}
/** Small ones run from you, middling ones wander, big ones guard their corner and come for anyone lower. */
export const STRAYS: readonly StrayKind[] = [
  { count: 10, min: 1, max: 3, speed: 3.4 },
  { count: 4, min: 4, max: 9, speed: 1.6 },
  { count: 3, min: 14, max: 28, speed: 4.4 },
];
export const STRAY_RESPAWN = 5;
export const GUARD_SIGHT = 6;

export const COUNTDOWN_TIME = 3;
export const MATCH_TIME = 150;
export const OVER_TIME = 8;
