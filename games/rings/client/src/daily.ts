import { DAILY } from './puzzles.ts';

/** The calendar and the points. Days are UTC, like the daily leaderboard (00:00 UTC). */

const DAY_MS = 86_400_000;
/** Puzzle no. 1: Monday 28 December 2026. */
const FIRST_DAY = Date.UTC(2026, 11, 28);

/** The number of the puzzle of the day at `now` (ms since 1970), from 1. Before the first day it is 1. */
export function puzzleNumber(now: number): number {
  return Math.max(1, Math.floor((now - FIRST_DAY) / DAY_MS) + 1);
}
/** After the last one the list starts again; it is whole weeks, so Sundays stay hard. */
export const dailyText = (no: number): string => DAILY[(no - 1) % DAILY.length]!;
export const msToNext = (now: number): number => FIRST_DAY + puzzleNumber(now) * DAY_MS - now;

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const weekday = (no: number): string => WEEKDAYS[(no - 1) % 7]!;
export const isSunday = (no: number): boolean => (no - 1) % 7 === 6;

export const MOVE_COST = 40;
/** The clock only separates people with as many moves: a point per ten seconds, never as much as a move. */
export const TIME_COST_MAX = MOVE_COST - 1;
const EXTRA_MAX = 22;

/** 1000 for the fewest moves possible, 40 less for each move more. */
export function points(moves: number, par: number, seconds: number): number {
  const extra = Math.min(EXTRA_MAX, Math.max(0, moves - par));
  return 1000 - extra * MOVE_COST - Math.min(TIME_COST_MAX, Math.floor(seconds / 10));
}

export interface Progress {
  version: 1;
  /** The daily puzzle being played, or played last. 0 = none yet. */
  day: number;
  /** `Puzzle.state`, moves and seconds so far. */
  state: string;
  moves: number;
  seconds: number;
  /** Points once solved; the first go counts, there is no second. */
  points: number | null;
  /** The points still have to reach the leaderboard. */
  unsent: boolean;
  streak: number;
  bestStreak: number;
  /** The last daily puzzle solved. */
  solvedDay: number;
  solved: number;
  /** Fewest moves so far in each practice level. */
  practice: number[];
}
export const FRESH: Progress = {
  version: 1,
  day: 0,
  state: '',
  moves: 0,
  seconds: 0,
  points: null,
  unsent: false,
  streak: 0,
  bestStreak: 0,
  solvedDay: 0,
  solved: 0,
  practice: [],
};

export function parseProgress(raw: unknown): Progress {
  const r = (raw ?? {}) as Partial<Record<keyof Progress, unknown>>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return {
    version: 1,
    day: num(r.day),
    state: typeof r.state === 'string' ? r.state.slice(0, 16) : '',
    moves: num(r.moves),
    seconds: num(r.seconds),
    points: typeof r.points === 'number' && r.points > 0 ? num(r.points) : null,
    unsent: r.unsent === true,
    streak: num(r.streak),
    bestStreak: num(r.bestStreak),
    solvedDay: num(r.solvedDay),
    solved: num(r.solved),
    practice: Array.isArray(r.practice) ? r.practice.slice(0, 500).map(num) : [],
  };
}

/** The days in a row as of today: over as soon as a whole day was missed. */
export const streakNow = (p: Progress, today: number): number => (p.solvedDay >= today - 1 ? p.streak : 0);

/** Start the puzzle of `day`, unless it is already under way. */
export function openDay(p: Progress, day: number): void {
  if (p.day === day) return;
  Object.assign(p, { day, state: '', moves: 0, seconds: 0, points: null, unsent: false });
}

/*
 * What follows runs inside `save.update`, and once more on top of whatever another device wrote in the meantime. So it
 * takes the day it is about, and leaves alone a save that is about another one.
 */

/** Where the go at `day`'s puzzle stands. */
export function keepDay(p: Progress, day: number, go: Pick<Progress, 'state' | 'moves' | 'seconds'>): void {
  if (p.day === day && p.points === null) Object.assign(p, go);
}

/** The day's puzzle is solved. Only the first time counts. */
export function finishDay(p: Progress, day: number, moves: number, seconds: number, par: number): void {
  if (p.day !== day || p.points !== null) return;
  p.points = points(moves, par, seconds);
  p.moves = moves;
  p.seconds = Math.floor(seconds);
  p.state = '';
  p.unsent = true;
  p.solved += 1;
  p.streak = p.solvedDay === p.day - 1 ? p.streak + 1 : 1;
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  p.solvedDay = p.day;
}

/** The points of `day` reached the board, or came too late for it. */
export function sentDay(p: Progress, day: number): void {
  if (p.day === day) p.unsent = false;
}

/** Practice level `level` solved in `moves`. */
export function finishLevel(p: Progress, level: number, moves: number): void {
  const best = [...p.practice];
  for (let i = best.length; i <= level; i++) best[i] = 0;
  best[level] = Math.min(best[level] || Infinity, moves);
  p.practice = best;
}
