import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/** Positions and velocities travel as whole hundredths of a unit (two bytes each). */
export const POS_SCALE = 100;

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/OutnumberState.ts with exactly these fields; keep the two in sync).
 * Player keys are session ids (`bot:<n>` for bots); stray keys are their ids.
 */
export interface OutnumberPlayerView {
  name: string;
  slot: number;
  /** × `POS_SCALE`, like `y`, `vx` and `vy`. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  n: number;
  /** Index into `STATUSES`. */
  status: number;
  /** Tenths of a second until they are back. */
  respawn: number;
  protect: boolean;
  /** Ticks of dash left and until the next one, and the last dash request the server saw. */
  dash: number;
  cd: number;
  d: number;
  /** Heading, in 1/256 turns. */
  dir: number;
  bites: number;
  place: number;
  connected: boolean;
  guest: boolean;
  bot: boolean;
  /** Sequence number of the last input the server applied. */
  ack: number;
}
export interface OutnumberStrayView {
  x: number;
  y: number;
  n: number;
  kind: number;
}

export interface OutnumberStateView {
  phase: Phase;
  timer: number;
  match: number;
  winner: string;
  /** Tenths of a second until the next flip, and left of this one. */
  flipIn: number;
  flip: number;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  tick: number;
  players: MapLike<OutnumberPlayerView>;
  strays: MapLike<OutnumberStrayView>;
}

export const ClientMessage = {
  /** `InputMessage`: stick, dash count and sequence. At most `INPUT_HZ` a second, on change. */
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

/** Effects, players by slot (-1 = a stray), positions × `POS_SCALE`. */
export type FxEvent =
  | { k: 'eat'; by: number; p: number; x: number; y: number; d: number }
  | { k: 'dash'; p: number }
  | { k: 'spawn'; p: number }
  | { k: 'flip'; on: boolean }
  | { k: 'phase'; phase: Phase }
  | { k: 'win'; p: number };
export interface FxBatch {
  /** The server tick they happened in. */
  t: number;
  e: FxEvent[];
}

export type DevCommand =
  | { cmd: 'bots'; n: number }
  | { cmd: 'freeze'; on: boolean }
  | { cmd: 'rules'; rules: Record<string, unknown> }
  | { cmd: 'place'; name?: string; x?: number; y?: number; n?: number };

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
