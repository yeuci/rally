import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/StairsState.ts with exactly these fields; keep the two in sync). Players are keyed
 * by session id. `s … leaps` is all there is to a climber: pages carry on from it with the same rules (sim.ts).
 */
export interface StairsPlayerView {
  name: string;
  slot: number;
  bells: number;
  s: number;
  x: number;
  mode: number;
  until: number;
  to: number;
  tx: number;
  n: number;
  held: boolean;
  cause: number;
  falls: number;
  leaps: number;
  /** The last action of theirs the room has dealt with. */
  seq: number;
  /** The highest step of this round. */
  best: number;
  place: number;
  /** Is on this staircase. */
  playing: boolean;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
export interface StairsStateView {
  phase: Phase;
  timer: number;
  match: number;
  round: number;
  /** Bells it takes to win. */
  bells: number;
  /** The staircase: with the frame it is all a page needs to know what comes down it (`Stairs`). */
  seed: number;
  goAt: number;
  washed: number;
  waveAt: number;
  /** Frames since the round was set up: what the climbers above belong to. */
  frame: number;
  /** Whose bell the last round was; '' = nobody's. */
  ringer: string;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  players: MapLike<StairsPlayerView>;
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
} & ({ kind: 'grip'; on: boolean } | { kind: 'leap'; n: number; dx: number });

export type DevCommand =
  | { cmd: 'bots'; n: number }
  | { cmd: 'freeze'; on: boolean }
  | { cmd: 'rules'; rules: Record<string, unknown> }
  /** Put somebody on a step, standing. */
  | { cmd: 'place'; name: string; s: number; x: number }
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
