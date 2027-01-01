/** The square moves on at this rate, and the room takes `FRAMES_PER_TICK` frames each time it wakes up. */
export const FRAME_HZ = 60;
export const TICK_HZ = 30;
export const FRAMES_PER_TICK = FRAME_HZ / TICK_HZ;
export const PATCH_MS = 50;

export const MAX_PLAYERS = 6;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 5;
export const PALETTE = ['#ff4f5e', '#2f8dff', '#ffb81f', '#2cc275', '#a56bff', '#ff7bc0'] as const;

// --- the match ---------------------------------------------------------------------------------------------------
export const READY_TIME = 3;
export const PLAY_TIME = 90;
export const OVER_TIME = 11;

// --- running -----------------------------------------------------------------------------------------------------
/** Units a second; a unit is a metre of scarf. */
export const SPEED = 4.5;
/** A long scarf is heavy: this much slower for every metre, and at most so much. */
export const WEIGHT = 0.007;
export const HEAVIEST = 0.22;
/** This share of the way to where they want to go, every frame. */
export const GRIP = 0.16;
/** Pulling at somebody's scarf slows a thief down to this share. */
export const HAUL = 0.78;
export const DASH_SPEED = 8.8;
export const DASH_FRAMES = 22;
/** From one dash to the next. */
export const DASH_WAIT = 4 * FRAME_HZ;
/** How close two can get, and how wide one is next to a thing. */
export const ROOM = 0.72;
export const BODY = 0.32;

// --- the scarf ---------------------------------------------------------------------------------------------------
/** Metres, at the start, at least, and at most. */
export const START_LENGTH = 5;
export const SHORTEST = 3;
export const LONGEST = 60;
/** The end is caught from this close … */
export const CATCH = 0.85;
/** … and the thread snaps when it gets longer than this. */
export const THREAD = 3.6;
/** Nobody can hold on to it for longer, in frames. */
export const GRASP = 130;
/** Metres a second that unravel, and what of it the thief gets. */
export const UNRAVEL = 4;
export const KEPT = 0.9;
/** After a thread has snapped: until this thief can catch another, and until this scarf can be caught again. */
export const CATCH_WAIT = 60;
export const SAFE_FRAMES = 150;

// --- wool --------------------------------------------------------------------------------------------------------
export const BALLS = 12;
export const BALL_LENGTH = 1.2;
export const PICK = 0.75;
/** Every so often a golden one lies under the tree. */
export const GOLD_EVERY = 22 * FRAME_HZ;
export const GOLD_LENGTH = 5;

/** In frames divisible by this the room tells where everybody's end lies. */
export const ENDS_EVERY = 12;
/** How far ahead of the server's clock an action may be dated, in frames: it then happens there exactly when it did on
 * the player's phone. */
export const MAX_LEAD = 18;
export const MAX_ACTIONS_PER_SECOND = 24;
