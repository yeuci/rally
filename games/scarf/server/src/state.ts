import type { Phase } from './match.ts';
import type { Action } from './sim.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

export interface ListLike<V> {
  readonly length: number;
  forEach(fn: (value: V, index: number) => void): void;
}

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/ScarfState.ts with exactly these fields; keep the two in sync). Players are keyed
 * by session id. `x … thief` is all there is to a runner: pages carry on from it with the same rules (sim.ts).
 */
export interface ScarfPlayerView {
  name: string;
  slot: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  dir: number;
  go: boolean;
  /** Metres of scarf. */
  length: number;
  dashAt: number;
  prey: string;
  thief: string;
  /** Where the end of it lies, now and then: pages drag their own along and put it right by this. */
  ex: number;
  ez: number;
  /** The last action of theirs the room has dealt with. */
  seq: number;
  place: number;
  /** Is on the square. */
  playing: boolean;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
export interface ScarfStateView {
  phase: Phase;
  timer: number;
  match: number;
  /** The wool: with how often each ball has been taken it says where they all lie (`Square.ball`, `Square.golden`). */
  seed: number;
  goAt: number;
  taken: ListLike<number>;
  gold: number;
  /** Frames since the match was set up: what the runners above belong to. */
  frame: number;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  players: MapLike<ScarfPlayerView>;
}

export const ClientMessage = {
  /** `ActionMessage`. At most `MAX_ACTIONS_PER_SECOND`. */
  act: 'act',
  /** `{ username }`: display name from the launch context; only accepted for guests. */
  profile: 'profile',
  /** Private rooms: start the match. */
  start: 'start',
  /** Dev and test servers only (`DevCommand`). */
  dev: 'dev',
} as const;
export const ServerMessage = {
  /** `ResultMessage`, to each player of a finished match, once. */
  result: 'result',
} as const;

export type ActionMessage = {
  match: number;
  /** Counts up from 1 in every match. */
  seq: number;
  /** The frame the player's own page did it in. */
  at: number;
} & Action;

export type DevCommand =
  | { cmd: 'bots'; n: number }
  | { cmd: 'freeze'; on: boolean }
  | { cmd: 'rules'; rules: Record<string, unknown> }
  /** Put somebody somewhere, standing. */
  | { cmd: 'place'; name: string; x: number; z: number }
  | { cmd: 'length'; name: string; metres: number }
  /** Seconds left in this phase (only while that match runs, when it names one). */
  | { cmd: 'timer'; secs: number; match?: number };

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
