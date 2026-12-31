import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/** Positions and velocities travel as whole hundredths of a unit; an enemy's step to the side as fiftieths. */
export const POS_SCALE = 100;
export const OFF_SCALE = 50;

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/KeepState.ts with exactly these fields; keep the two in sync). Heroes are keyed by
 * session id; enemies, pads and coins by their own ids.
 */
export interface KeepPlayerView {
  name: string;
  slot: number;
  /** × `POS_SCALE`, like `y`, `vx` and `vy`. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Where they look, in 1/256 turns. */
  dir: number;
  hp: number;
  /** Tenths of a second until they are back up; 0 = up. */
  down: number;
  kills: number;
  coins: number;
  connected: boolean;
  guest: boolean;
  /** Sequence number of the last input the server applied. */
  ack: number;
}
/** Enemies walk on rails, so one number moves them: `laneAt(lane, s / POS_SCALE, off / OFF_SCALE)`. */
export interface KeepEnemyView {
  kind: number;
  lane: number;
  s: number;
  off: number;
  /** Share of its strength left, 0–255. */
  hp: number;
  slow: boolean;
  hitting: boolean;
}
export interface KeepPadView {
  level: number;
  /** Coins paid towards the current offer. */
  paid: number;
  /** Walls: per cent of their strength. */
  strength: number;
}
export interface KeepCoinView {
  x: number;
  y: number;
  v: number;
}

export interface KeepStateView {
  phase: Phase;
  timer: number;
  match: number;
  wave: number;
  /** Waves until dawn. */
  waves: number;
  /** Enemies of this wave still to come or standing. */
  left: number;
  keep: number;
  /** The shared purse. */
  coins: number;
  score: number;
  won: boolean;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  tick: number;
  players: MapLike<KeepPlayerView>;
  enemies: MapLike<KeepEnemyView>;
  pads: MapLike<KeepPadView>;
  drops: MapLike<KeepCoinView>;
}

export const ClientMessage = {
  /** `{ x, y, s }`: stick + sequence. At most `INPUT_HZ` a second, on change. */
  input: 'input',
  /** `{ username }`: display name from the launch context; only accepted for guests. */
  profile: 'profile',
  /** Private rooms: start the match. */
  start: 'start',
  /** Dev and test servers only (`DevCommand`). */
  dev: 'dev',
} as const;
export const ServerMessage = {
  /** `FxBatch`, once per tick that had any. */
  fx: 'fx',
  /** `ResultMessage`, to each player of a finished match, once. */
  result: 'result',
} as const;

/** Effects; heroes by slot, pads and enemies by id, positions × `POS_SCALE`. */
export type FxEvent =
  /** From hero `p`, or from pad `q` when `p` is −1; it lands `n` ticks later. */
  | { k: 'shot'; p: number; q: number; e: number; n: number }
  | { k: 'kill'; e: number; kind: number; x: number; y: number }
  | { k: 'coin'; p: number; v: number }
  | { k: 'built'; q: number; level: number; repair: boolean }
  | { k: 'wallDown'; q: number }
  | { k: 'keepHit'; d: number }
  | { k: 'down'; p: number }
  | { k: 'up'; p: number }
  | { k: 'mine'; v: number }
  | { k: 'phase'; phase: Phase }
  | { k: 'end'; won: boolean };
export interface FxBatch {
  /** The server tick they happened in. */
  t: number;
  e: FxEvent[];
}

export type DevCommand =
  | { cmd: 'rules'; rules: Record<string, unknown> }
  | { cmd: 'place'; name?: string; x?: number; y?: number; hp?: number }
  | { cmd: 'set'; coins?: number; keep?: number; wave?: number }
  | { cmd: 'spawn'; kind: number; lane: number; s?: number }
  /** Seconds until the next wave. */
  | { cmd: 'calm'; secs: number }
  | { cmd: 'clear' };

/** An achievement this match unlocked (from game.json, as stored in Supabase). */
export interface UnlockedAchievement {
  key: string;
  title: string;
  icon: string | null;
}
/**
 * `ServerMessage.result`: your boards and unlocks after the match, or why there are none (`guest`: no Rally account;
 * `unavailable`: the server could not save it).
 */
export type ResultMessage =
  | {
      matchId: string;
      recorded: true;
      boards: Record<string, { score: number; rank: number }>;
      unlocked: UnlockedAchievement[];
    }
  | { matchId: string; recorded: false; reason: 'guest' | 'unavailable' };
