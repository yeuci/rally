/** Simulation rate; the room patches clients at 20 Hz. */
export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
export const PATCH_MS = 50;
/** Sticks a client sends per second at most, and what the server accepts. */
export const INPUT_HZ = 20;
export const MAX_INPUTS_PER_SECOND = 30;
export const INPUT_DEADZONE = 0.06;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
/** Quick-play rooms are topped up with bots to this many crowds. */
export const BOT_FILL = 5;

/** One colour per slot (also the players' names' colours). */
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

// --- the track: x = across (0 = middle), y = distance run ---------------------------------------------
export const TRACK_HALF = 7;
export const ROWS = 12;
export const ROW_GAP = 15;
export const FIRST_ROW = 24;
/** Where the track ends and the ring begins. */
export const TRACK_LENGTH = FIRST_ROW + ROWS * ROW_GAP;
export const RING_RADIUS = 13;
export const RING_MIN_RADIUS = 3.2;
/** The ring's middle: the track's corners just touch its edge. */
export const RING_Y = TRACK_LENGTH + 11;

// --- crowds ---------------------------------------------------------------------------------------------
export const START_COUNT = 10;
export const MAX_COUNT = 400;
/** Running speed of a tiny and of a huge crowd: a big crowd is slower, so it finds more gates already taken. */
export const RUN_FAST = 8.8;
export const RUN_SLOW = 6.7;
/** Sideways speed on the track. */
export const STEER_SPEED = 8.5;
export const RING_FAST = 7;
export const RING_SLOW = 4.6;
/** Count at which a crowd is as slow as it gets. */
export const SLOWEST_AT = 220;

/** Bonus for the first, second and third crowd into the ring. */
export const ARRIVAL_BONUS = [15, 10, 5] as const;

// --- the fight -------------------------------------------------------------------------------------------
/** Runners both sides lose per second while two crowds touch: a base plus a share of the smaller one. */
export const CLASH_BASE = 6;
export const CLASH_SHARE = 0.9;
export const SHRINK_DELAY = 5;
export const SHRINK_TIME = 26;
/** Bonus pads in the ring: one every this many seconds, each worth a little more than the last. */
export const ORB_EVERY = 2.4;
export const ORB_COUNT = 16;

export const COUNTDOWN_TIME = 3;
/** Between the last arrival and the fight. */
export const READY_TIME = 2;
export const FIGHT_LIMIT = 60;
export const OVER_TIME = 8;
