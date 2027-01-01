/** The staircase moves on at this rate, and the room takes `STEPS_PER_TICK` frames each time it wakes up. */
export const FRAME_HZ = 60;
export const TICK_HZ = 30;
export const FRAMES_PER_TICK = FRAME_HZ / TICK_HZ;
export const PATCH_MS = 50;

export const MAX_PLAYERS = 6;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 4;
export const PALETTE = ['#ff4f5e', '#2f8dff', '#ffb81f', '#2cc275', '#a56bff', '#ff7bc0'] as const;

// --- the match ---------------------------------------------------------------------------------------------------
/** Whoever has rung the bell this often wins … */
export const BELLS = 3;
/** … and after this many rounds it ends in any case. */
export const MAX_ROUNDS = 7;
export const READY_TIME = 3;
/** Then the bell goes to whoever is highest. */
export const PLAY_TIME = 60;
export const SCORE_TIME = 4.5;
export const OVER_TIME = 11;

// --- the staircase -----------------------------------------------------------------------------------------------
/** The bell hangs on this step; 0 is the floor, where nobody falls any further. */
export const TOP = 40;
export const LANES = 5;
export const LANE = 1.1;
/** How far to the side anybody gets. */
export const EDGE = (LANES * LANE) / 2 - 0.4;

// --- leaping, in frames and steps --------------------------------------------------------------------------------
export const MAX_LEAP = 3;
/** A leap over `n` steps takes this long. */
export const leapFrames = (n: number) => 20 + n * 7;
/** Sideways, at most this far in one leap. */
export const MAX_SIDE = 2.4;
/** A long leap onto soap: this long to grab hold. */
export const wobbleFrames = (n: number) => 34 - n * 3;
/** Holding on after a wobble costs this much. */
export const STEADY_FRAMES = 24;
/** Back on one's feet after a fall. */
export const UP_FRAMES = 30;
/** Steps lost: by slipping after a leap over `n`, … */
export const slipFall = (n: number) => 4 + 2 * n;
/** … under the wave, to a duck, and to somebody else who comes tumbling down. */
export const WAVE_FALL = 10;
export const DUCK_FALL = 7;
export const BOWL_FALL = 6;

/** How close somebody has to be to be bowled over: to the side, and in steps. */
export const BOWL_SIDE = 1.05;
export const BOWL_STEPS = 0.55;
/** A tumble rolls on this much further for everybody it takes along, … */
export const ROLL_ON = 2;
/** … and swerves towards whoever is in the way, at most this far, if they are no more than so many steps below. */
export const SWERVE = 2;
export const SWERVE_STEPS = 9;
/** Nobody stands closer to anybody than this. */
export const ROOM = 0.72;

// --- what comes down ---------------------------------------------------------------------------------------------
/** Steps a second. */
export const WAVE_SPEED = 7.5;
/** The wave gathers this many steps behind the bell. */
export const STEP_FROM = 5;
export const WAVE_FROM = TOP + STEP_FROM;
export const WAVE_TO = -3;
export const DUCK_SPEED = 5.2;
export const DUCK_FROM = TOP + 1;
export const DUCK_SIDE = 0.78;

/** How far ahead of the server's clock an action may be dated, in frames: it then happens there exactly when it did on
 * the player's phone. */
export const MAX_LEAD = 18;
export const MAX_ACTIONS_PER_SECOND = 24;
