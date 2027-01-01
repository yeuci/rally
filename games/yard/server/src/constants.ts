/** The street moves on at this rate, and the room takes `FRAMES_PER_TICK` frames each time it wakes up. */
export const FRAME_HZ = 60;
export const TICK_HZ = 30;
export const FRAMES_PER_TICK = FRAME_HZ / TICK_HZ;
export const PATCH_MS = 50;

export const MAX_PLAYERS = 6;
/** Quick-play rooms are topped up with bots to this many players. */
export const BOT_FILL = 4;
export const PALETTE = ['#ff4f5e', '#2f8dff', '#ffb81f', '#2cc275', '#a56bff', '#ff7bc0'] as const;

// --- the match ---------------------------------------------------------------------------------------------------
export const READY_TIME = 3;
export const PLAY_TIME = 120;
export const OVER_TIME = 12;
/** For the last so many seconds it snows harder. */
export const STORM_TIME = 35;

// --- the ground (metres) -----------------------------------------------------------------------------------------
export const CELL = 0.25;
/** The turning circle: a small island, the road, and the kerb where the gardens begin. */
export const ISLAND = 1.05;
export const KERB = 3.4;
/** Every garden has this many square metres, however many there are. */
export const GARDEN = 40;
/** A plough can drive so far off the grass, to get behind the snow. */
export const VERGE = 0.85;

// --- snow: a unit is half a centimetre on one cell ------------------------------------------------------------------
export const UNIT_CM = 0.5;
/** What one unit weighs: 0.3 litres of it, wet. */
export const UNIT_KG = 0.08;
export const HIGHEST = 250;
export const START_DEPTH = 14;
/** Steeper than this (units from one cell to the next), it slides. */
export const SLOPE = 20;
/** Units a second that fall on every cell, and in the storm. */
export const FALL = 0.05;
export const STORM_FALL = 0.16;

// --- the plough --------------------------------------------------------------------------------------------------
export const SPEED = 4.1;
export const GRIP = 0.11;
/** In steps of `TURN`, every frame. */
export const TURNING = 12;
/** Half as wide as the blade, and from where to where before the middle of the plough it scrapes. */
export const BLADE = 0.8;
export const BLADE_FROM = 0.45;
export const BLADE_TO = 0.95;
/** So much slower for every unit that lies before the blade. */
export const HEAVY = 1 / 1700;
/** How close two can get, and how wide one is next to a thing. */
export const ROOM = 1.2;
export const BODY = 0.6;

// --- heaving it over the fence -------------------------------------------------------------------------------------
export const HEAVE_WAIT = 5 * FRAME_HZ;
/** Not worth it for less, and no more than this at once. */
export const HEAVE_LEAST = 150;
export const HEAVE_MOST = 1500;
/** How far it flies from the middle of the plough, how long that takes, and how wide it lands. */
export const HEAVE_FAR = 4.4;
export const HEAVE_FRAMES = 36;
export const HEAVE_WIDE = 0.8;
/** Whoever is under it is stuck for so long, and cannot be stuck again for a while. */
export const BURY = 1.05;
export const STUCK_FRAMES = 80;
export const STUCK_WAIT = 5 * FRAME_HZ;

// --- salt ----------------------------------------------------------------------------------------------------------
export const SALT_FIRST = 16 * FRAME_HZ;
export const SALT_EVERY = 20 * FRAME_HZ;
/** So many units melt. */
export const SALT = 3000;
export const PICK = 1.0;

// --- the council's plough ----------------------------------------------------------------------------------------------
/** Round the island once in so many frames, at this distance from the middle. */
export const LAP = 28 * FRAME_HZ;
export const LANE = 2.3;
export const COUNCIL_BODY = 0.72;
/** It throws the snow so far beyond the kerb, at least and at most. */
export const THROW_FROM = 0.5;
export const THROW_TO = 3.1;

/** How far ahead of the server's clock an action may be dated, in frames: it then happens there exactly when it did on
 * the player's phone. */
export const MAX_LEAD = 18;
export const MAX_ACTIONS_PER_SECOND = 24;
