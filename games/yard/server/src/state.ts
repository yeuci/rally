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
 * apps/game-server/src/rooms/schema/YardState.ts with exactly these fields; keep the two in sync). Players are keyed
 * by session id. `x … salt` is all there is to a plough: pages carry on from it with the same rules (sim.ts). The snow
 * itself comes in messages of its own, each just before the patch of the same frame (relay.ts).
 */
export interface YardPlayerView {
  name: string;
  slot: number;
  /** Has a garden in this match, and which. */
  playing: boolean;
  garden: number;
  x: number;
  z: number;
  v: number;
  head: number;
  want: number;
  go: boolean;
  heaveAt: number;
  hx: number;
  hz: number;
  flying: number;
  stuckAt: number;
  salt: number;
  /** The last action of theirs the room has dealt with. */
  seq: number;
  /** When the match is over: their place, how deep it lies (cm), the kilos they left elsewhere, who left most here. */
  place: number;
  depth: number;
  sent: number;
  giver: string;
  given: number;
  connected: boolean;
  bot: boolean;
  guest: boolean;
}
export interface YardStateView {
  phase: Phase;
  timer: number;
  match: number;
  gardens: number;
  seed: number;
  goAt: number;
  stormAt: number;
  /** Frames since the match was set up: what the ploughs above belong to. */
  frame: number;
  /** A sack of salt: where, and the frame it came in (0 = there is none). */
  sackAt: number;
  sackX: number;
  sackZ: number;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  players: MapLike<YardPlayerView>;
}

export const ClientMessage = {
  /** `ActionMessage`. At most `MAX_ACTIONS_PER_SECOND`. */
  act: 'act',
  /** All of the snow, please. */
  snow: 'snow',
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
  /** Bytes: see relay.ts. */
  snow: 'snow',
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
  /** Put somebody somewhere, standing, looking that way (of `TURN`). */
  | { cmd: 'place'; name: string; x: number; z: number; head?: number }
  /** So deep (units) everywhere in somebody's garden. */
  | { cmd: 'depth'; name: string; units: number }
  | { cmd: 'salt'; x: number; z: number }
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
