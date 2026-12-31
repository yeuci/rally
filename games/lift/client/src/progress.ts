import { type ModeId, MAX_SEATS, MODE_RULES } from './sim.ts';

/**
 * Progress across matches: each mode rates a match 0–3 stars by the weight you squeezed in, a mode's stars are its best
 * match's, and stars added up across modes unlock the next one. Pure (no DOM, no save): main.ts keeps it in the save
 * slot.
 */

export type SeatChoice = 'human' | 'easy' | 'normal' | 'hard';
/** The order a tap on a seat goes through. */
export const SEAT_CHOICES: readonly SeatChoice[] = ['human', 'easy', 'normal', 'hard'];
export const DEFAULT_SEATS: readonly SeatChoice[] = ['human', 'normal', 'easy', 'normal'];

export interface ModeDef {
  id: ModeId;
  title: string;
  /** One line for the mode picker. */
  blurb: string;
  /** Leaderboard (game.json) its matches are submitted to. */
  board: string;
  /** Weight squeezed in, in kg, for ★, ★★, ★★★. */
  stars: readonly [number, number, number];
  /** Total stars needed to play it. */
  unlockAt: number;
}

export const MODES: readonly ModeDef[] = [
  {
    id: 'classic',
    title: 'Classic',
    blurb: 'Watch the dial and the cable',
    board: 'carried',
    stars: [200, 450, 800],
    unlockAt: 0,
  },
  {
    id: 'blind',
    title: 'Broken Dial',
    blurb: `Only the cable tells. ${MODE_RULES.blind.turnSeconds} s a turn`,
    board: 'blind',
    stars: [200, 450, 800],
    unlockAt: 2,
  },
];

export const MODE_IDS = MODES.map((m) => m.id);
export type Bests = Record<ModeId, number>;
export const modeDef = (id: ModeId): ModeDef => MODES.find((m) => m.id === id)!;

/** Stars (0–3) for `kg` squeezed in during one match of `mode`. */
export const starsFor = (mode: ModeId, kg: number) => modeDef(mode).stars.filter((s) => kg >= s).length;

/** All the stars earned so far: each mode's best match. */
export const totalStars = (bests: Bests) => MODES.reduce((n, m) => n + starsFor(m.id, bests[m.id]), 0);

export const isUnlocked = (mode: ModeId, bests: Bests) => totalStars(bests) >= modeDef(mode).unlockAt;

/** Modes that `after` unlocks and `before` did not. */
export const newlyUnlocked = (before: Bests, after: Bests): ModeDef[] =>
  MODES.filter((m) => !isUnlocked(m.id, before) && isUnlocked(m.id, after));

/** The save slot (`progress`). */
export interface Progress {
  bests: Bests;
  played: number;
  wins: number;
  mode: ModeId;
  /** Who sat where last time; seat 0 is always the phone's owner. */
  seats: SeatChoice[];
  version: 1;
}

/** A stored slot (or nothing, or nonsense) as a valid `Progress`. */
export function parseProgress(raw: unknown): Progress {
  const r = (raw ?? {}) as Partial<Record<string, unknown>>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const b = (r.bests ?? {}) as Partial<Record<string, unknown>>;
  const seats =
    Array.isArray(r.seats) && r.seats.length >= 2 && r.seats.length <= MAX_SEATS
      ? r.seats.map((s: unknown, i): SeatChoice =>
          i === 0 ? 'human' : SEAT_CHOICES.includes(s as SeatChoice) ? (s as SeatChoice) : 'normal',
        )
      : [...DEFAULT_SEATS];
  return {
    bests: { classic: num(b.classic), blind: num(b.blind) },
    played: num(r.played),
    wins: num(r.wins),
    mode: MODE_IDS.includes(r.mode as ModeId) ? (r.mode as ModeId) : 'classic',
    seats,
    version: 1,
  };
}

/** "★★☆" for 0–3 stars. */
export const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
