import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/NapState.ts with exactly these fields; keep the two in sync). Players are keyed by
 * session id. No bee is ever sent: every page runs the boards itself from `stage`, `mirror`, `seed` and the lines.
 */
export interface NapPlayerView {
  name: string;
  slot: number;
  points: number;
  gained: number;
  playing: boolean;
  /** Drew something this round. The line itself stays secret until the swarm comes. */
  drawn: boolean;
  ready: boolean;
  /** `encodeLine`; empty while everyone draws. */
  line: string;
  /** The step they woke up in (server); −1 = asleep. */
  woke: number;
  slept: number;
  place: number;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
export interface NapStateView {
  phase: Phase;
  timer: number;
  match: number;
  round: number;
  rounds: number;
  stage: number;
  mirror: boolean;
  seed: number;
  ink: number;
  /** The server tick in which the swarm was let go. */
  swarmAt: number;
  /** Steps the swarm lasts. */
  swarmSteps: number;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  tick: number;
  players: MapLike<NapPlayerView>;
}

export const ClientMessage = {
  /** `DrawMessage`: your line so far, for the round it belongs to. At most `MAX_DRAWS_PER_SECOND`. */
  draw: 'draw',
  /** `ReadyMessage`: done drawing, or not after all. */
  ready: 'ready',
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

export interface DrawMessage {
  round: number;
  /** `encodeLine`. */
  line: string;
}
export interface ReadyMessage {
  round: number;
  ready: boolean;
}

export type DevCommand =
  | { cmd: 'bots'; n: number }
  | { cmd: 'freeze'; on: boolean }
  | { cmd: 'rules'; rules: Record<string, unknown> }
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
