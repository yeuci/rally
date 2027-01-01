import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/GolfState.ts with exactly these fields; keep the two in sync). Players are keyed by
 * session id. `x … strokes` is all there is to a ball: pages carry on from it with the same physics (sim.ts).
 */
export interface GolfPlayerView {
  name: string;
  slot: number;
  points: number;
  gained: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  safeX: number;
  safeZ: number;
  frozen: number;
  sunk: boolean;
  strokes: number;
  /** In as the first, second … on this hole; 0 = not in. */
  order: number;
  /** The last putt of theirs the room has dealt with. */
  seq: number;
  place: number;
  /** Has a ball on this hole. */
  playing: boolean;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
export interface GolfStateView {
  phase: Phase;
  timer: number;
  match: number;
  round: number;
  rounds: number;
  hole: number;
  cup: number;
  /** The hole after this one; -1 = none. */
  next: number;
  /** Steps since the hole was opened: what the balls above belong to. */
  step: number;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  players: MapLike<GolfPlayerView>;
}

export const ClientMessage = {
  /** `PuttMessage`. At most `MAX_PUTTS_PER_SECOND`. */
  putt: 'putt',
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

export interface PuttMessage {
  round: number;
  /** Counts up from 1 on every hole. */
  seq: number;
  /** The step the player's own page hit the ball in. */
  at: number;
  dx: number;
  dz: number;
  /** 0…1. */
  power: number;
}

export type DevCommand =
  | { cmd: 'bots'; n: number }
  | { cmd: 'freeze'; on: boolean }
  | { cmd: 'rules'; rules: Record<string, unknown> }
  /** Put somebody's ball somewhere, at rest. */
  | { cmd: 'place'; name: string; x: number; z: number }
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
