/** The ice moves on at this rate, and the room takes `FRAMES_PER_TICK` frames each time it wakes up. */
export const FRAME_HZ = 60;
export const TICK_HZ = 30;
export const FRAMES_PER_TICK = FRAME_HZ / TICK_HZ;
export const PATCH_MS = 50;

export const MAX_PLAYERS = 6;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 4;
export const PALETTE = ['#ff4f5e', '#2f8dff', '#ffb81f', '#2cc275', '#a56bff', '#ff7bc0'] as const;

// --- the match ---------------------------------------------------------------------------------------------------
/** The last one dry gets a fish. Whoever has this many wins … */
export const FISH = 3;
/** … and after this many rounds it ends in any case. */
export const MAX_ROUNDS = 7;
export const READY_TIME = 3;
/** By then the sun has long taken the last of it. */
export const PLAY_TIME = 75;
export const SCORE_TIME = 4;
export const OVER_TIME = 11;

// --- the ice, in cells -------------------------------------------------------------------------------------------
export const CELL = 0.25;
export const GX = 48;
export const GZ = 64;
export const WIDE = GX * CELL;
export const DEEP = GZ * CELL;
/** Half the floe, give or take what the sea has gnawed off. */
export const SHORE_X = 5.75;
export const SHORE_Z = 7.7;

// --- the saw -----------------------------------------------------------------------------------------------------
/** A cut freezes over after so many frames. */
export const HEAL = 6 * FRAME_HZ;
/** The blade is this far ahead of whoever holds it. */
export const REACH = 0.75;
/** Every so many frames the ice finds out whether it still hangs together. */
export const SCAN = 3;
/** A piece of fewer cells crumbles: nothing to stand on. */
export const CRUMB = 40;
/** On a piece that has come off: this long to get back, … */
export const RIDE_FRAMES = 78;
/** … less and less of it once the sun is out, `frames` after the start, and when there is little ice left to get to. */
export const rideFrames = (frames: number, mass: number) =>
  Math.max(
    14,
    Math.min(
      RIDE_FRAMES - Math.floor((Math.max(0, frames - THAW_FROM) / FRAME_HZ) * 3.2),
      Math.floor(14 + Math.max(0, mass - 40) * 0.3),
    ),
  );

// --- the sun -----------------------------------------------------------------------------------------------------
/** From here on, in frames after the start, it gnaws at the shore … */
export const THAW_FROM = 24 * FRAME_HZ;
/** … every so many frames … */
export const THAW_EVERY = 30;
/** … taking this share of it. */
export const THAW_BITE = 0.5;
/** It leaves the last of it, in cells, to be fought over. */
export const THAW_LEAVES = 150;

// --- walking -----------------------------------------------------------------------------------------------------
/** Units a second, and with cold feet on a piece that floats away. */
export const SPEED = 2.9;
export const HURRY = 3.4;
/** It is slippery: this share of the way to where they want to go, every frame. */
export const GRIP = 0.11;
/** How close two can get, and how wide one is next to a thing. */
export const ROOM = 0.66;
export const BODY = 0.3;
/** How fast a piece floats away, and the frames until it does. */
export const DRIFT = 0.85;
export const DRIFT_FRAMES = 30;
/** The crack springs open by this much, in so many frames. */
export const GAP = 0.2;
export const GAP_FRAMES = 10;

/** How far ahead of the server's clock an action may be dated, in frames: it then happens there exactly when it did on
 * the player's phone. */
export const MAX_LEAD = 18;
export const MAX_ACTIONS_PER_SECOND = 24;
