import type { Phase } from './match.ts';

export interface MapLike<V> {
  get(key: string): V | undefined;
  forEach(fn: (value: V, key: string) => void): void;
  readonly size: number;
}

/**
 * The room's synchronized state as the client sees it (the Colyseus schema is
 * apps/game-server/src/rooms/schema/SurgeState.ts with exactly these fields; keep the two in sync).
 * Player keys are session ids (`bot:<n>` for bots).
 */
export interface SurgePlayerView {
  name: string;
  /** Colour and lane; effects name crowds by slot. */
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Runners. */
  n: number;
  /** Index into `STATUSES`. */
  status: number;
  /** Size on reaching the ring (0 before), and the final place (0 until the match is over). */
  entered: number;
  place: number;
  connected: boolean;
  guest: boolean;
  bot: boolean;
  /** Sequence number of the last input the server applied. */
  ack: number;
}

export interface SurgeStateView {
  phase: Phase;
  timer: number;
  match: number;
  /** Seed and gates per row: `buildTrack(seed, panels)` / `buildOrbs(seed)` give the client the whole track. */
  seed: number;
  panels: number;
  /** One character a gate: the slot that took it, or '.'. */
  taken: string;
  /** Bitmask of the pads lying in the ring. */
  orbs: number;
  /** Seconds since the start gun, in ticks (drives the saws). */
  clock: number;
  ring: number;
  winner: string;
  code: string;
  isPrivate: boolean;
  maxPlayers: number;
  tick: number;
  players: MapLike<SurgePlayerView>;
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

/** Effects, players by slot. */
export type FxEvent =
  | { k: 'gate'; p: number; g: number; d: number }
  | { k: 'saw'; p: number; d: number }
  | { k: 'arrive'; p: number; place: number; d: number }
  | { k: 'orb'; p: number; o: number; d: number }
  | { k: 'out'; p: number; by: number }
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
