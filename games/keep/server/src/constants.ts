/** Simulation rate; the room patches clients at 20 Hz. */
export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
export const PATCH_MS = 50;
/** Inputs a client sends per second at most, and what the server accepts. */
export const INPUT_HZ = 20;
export const MAX_INPUTS_PER_SECOND = 30;
export const INPUT_DEADZONE = 0.08;

export const MAX_PLAYERS = 4;
/** One colour per slot. */
export const PALETTE = ['#ff5a4d', '#2f8dff', '#ffb81f', '#2cc275'] as const;

// --- the night ------------------------------------------------------------------------------------------
export const TOTAL_WAVES = 10;
/** Quiet before the first wave, and between two. */
export const FIRST_CALM = 10;
export const CALM_TIME = 7;
export const OVER_TIME = 12;
export const KEEP_HP = 300;
export const START_COINS = 45;

// --- heroes -------------------------------------------------------------------------------------------------
export const HERO_SPEED = 5.4;
export const HERO_RADIUS = 0.45;
export const HERO_HP = 100;
export const HERO_RANGE = 6;
export const HERO_DAMAGE = 12;
/** Seconds between two arrows. */
export const HERO_RATE = 0.45;
/** What the armoury makes of a hero's damage, by level. */
export const ARMOURY = [1, 1.5, 2.1, 3] as const;
export const HERO_REGEN = 7;
/** Seconds without a hit before healing starts. */
export const REGEN_AFTER = 3;
export const RESPAWN_TIME = 5;
/** Coins this close jump into the purse. */
export const PICKUP_RADIUS = 2;

// --- enemies -------------------------------------------------------------------------------------------------
export interface EnemyKind {
  name: string;
  hp: number;
  speed: number;
  /** Per hit; `siege` multiplies it against barricades and the keep. */
  damage: number;
  siege: number;
  /** Seconds between two hits. */
  every: number;
  radius: number;
  coins: number;
  /** What one costs a wave, and the first wave it comes in. */
  cost: number;
  from: number;
  /** Walks past heroes instead of stopping to hit them. */
  ignoresHeroes: boolean;
}
export const ENEMIES: readonly EnemyKind[] = [
  {
    name: 'Grunt',
    hp: 30,
    speed: 1.5,
    damage: 9,
    siege: 1,
    every: 1,
    radius: 0.42,
    coins: 4,
    cost: 2,
    from: 1,
    ignoresHeroes: false,
  },
  {
    name: 'Imp',
    hp: 13,
    speed: 2.7,
    damage: 5,
    siege: 0.8,
    every: 0.7,
    radius: 0.32,
    coins: 3,
    cost: 1.3,
    from: 2,
    ignoresHeroes: false,
  },
  {
    name: 'Brute',
    hp: 130,
    speed: 1.1,
    damage: 22,
    siege: 1.2,
    every: 1.4,
    radius: 0.62,
    coins: 9,
    cost: 7,
    from: 4,
    ignoresHeroes: false,
  },
  {
    name: 'Ram',
    hp: 210,
    speed: 0.95,
    damage: 16,
    siege: 3,
    every: 1.8,
    radius: 0.75,
    coins: 12,
    cost: 10,
    from: 6,
    ignoresHeroes: true,
  },
  {
    name: 'Ogre',
    hp: 750,
    speed: 0.75,
    damage: 45,
    siege: 1.6,
    every: 2,
    radius: 1.15,
    coins: 60,
    cost: 0,
    from: 5,
    ignoresHeroes: false,
  },
];
export const GRUNT = 0,
  IMP = 1,
  BRUTE = 2,
  RAM = 3,
  OGRE = 4;
/** The ogre leads these waves. */
export const OGRE_WAVES: readonly number[] = [5, 10];
/** Points a wave has to spend on enemies, alone. */
export const waveBudget = (wave: number) => 7 + wave * 3.7 + wave * wave * 0.42;
/** Each further player adds this share of enemies, and makes every one of them this much tougher (tougher ones pay no
 * more, so a full party does not simply out-earn the night). */
export const PER_PLAYER = 0.6;
export const HP_PER_PLAYER = 0.2;
export const HP_PER_WAVE = 0.07;
export const MAX_ENEMIES = 70;

// --- what stands on the pads ------------------------------------------------------------------------------------
export type PadKind = 'archer' | 'cannon' | 'frost' | 'wall' | 'mine' | 'armoury' | 'keep';
export const PAD_KINDS: readonly PadKind[] = ['archer', 'cannon', 'frost', 'wall', 'mine', 'armoury', 'keep'];
export const MAX_LEVEL = 3;
/** Price of level 1, 2 and 3. */
export const COSTS: Record<Exclude<PadKind, 'keep'>, readonly [number, number, number]> = {
  archer: [20, 45, 90],
  cannon: [35, 75, 140],
  frost: [30, 60, 110],
  wall: [15, 35, 75],
  mine: [25, 55, 100],
  armoury: [35, 80, 150],
};
export interface TowerKind {
  range: number;
  damage: readonly [number, number, number];
  /** Seconds between two shots, by level. */
  every: readonly [number, number, number];
  splash: number;
  /** Enemies hit walk at this share of their speed for `slowFor` seconds. */
  slow: number;
  slowFor: number;
}
export const TOWERS: Record<'archer' | 'cannon' | 'frost', TowerKind> = {
  archer: { range: 6, damage: [13, 22, 36], every: [0.9, 0.75, 0.6], splash: 0, slow: 1, slowFor: 0 },
  cannon: { range: 5.6, damage: [24, 44, 78], every: [1.9, 1.7, 1.5], splash: 1.5, slow: 1, slowFor: 0 },
  frost: { range: 5, damage: [4, 8, 13], every: [1.1, 1, 0.9], splash: 1.1, slow: 0.5, slowFor: 1.6 },
};
export const WALL_HP: readonly [number, number, number] = [140, 320, 650];
/** A wall below this share of its strength offers a repair before the next level, for this much per level. */
export const REPAIR_BELOW = 0.65;
export const WALL_REPAIR = 10;
/** Coins the mine adds every `MINE_EVERY` seconds, by level. */
export const MINE_YIELD: readonly [number, number, number] = [3, 7, 12];
export const MINE_EVERY = 5;
export const KEEP_REPAIR = 25;
export const KEEP_REPAIR_HP = 60;
export const PAD_RADIUS = 1.15;
/** Coins a hero on a pad pays per second (dearer things go faster, so nobody stands about). */
export const payRate = (cost: number) => Math.max(26, cost * 0.75);
