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
 * apps/game-server/src/rooms/schema/IceState.ts with exactly these fields; keep the two in sync). Players are keyed
 * by session id. `x … floe` is all there is to a walker: pages carry on from it with the same rules (sim.ts).
 */
export interface IcePlayerView {
  name: string;
  slot: number;
  fish: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  dir: number;
  go: boolean;
  mode: number;
  until: number;
  floe: number;
  dunks: number;
  dips: number;
  /** The last action of theirs the room has dealt with. */
  seq: number;
  place: number;
  /** Is part of this round, dry or not. */
  playing: boolean;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
/** A piece that came off (`Floe`). */
export interface IceFloeView {
  at: number;
  by: string;
  /** Its cells, packed (`unpack`). */
  cells: string;
}
export interface IceStateView {
  phase: Phase;
  timer: number;
  match: number;
  round: number;
  /** Fish it takes to win. */
  fish: number;
  /** The ice: with the frame and the pieces that came off it is all a page needs to know it (`Field`). */
  seed: number;
  goAt: number;
  floes: ListLike<IceFloeView>;
  /** Frames since the round was set up: what the walkers above belong to. */
  frame: number;
  /** Who stayed dry in the last round; '' = nobody. */
  dry: string;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  players: MapLike<IcePlayerView>;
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
  round: number;
  /** Counts up from 1 in every round. */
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
  /** Saw from there to there, in somebody's name. */
  | { cmd: 'saw'; name: string; from: [number, number]; to: [number, number] }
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
