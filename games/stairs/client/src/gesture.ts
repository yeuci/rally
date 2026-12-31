import { MAX_LEAP, MAX_SIDE } from '@rally/game-stairs-server';

/**
 * One finger: down = hold on, up the screen = a leap, the further the more steps. Pure; CSS px and ms in, what it means
 * out.
 */

/** Less than this is still a finger that holds on. */
export const SLACK = 24;
/** Every so many px more is a step more. */
export const PER_STEP = 42;
/** A tap shorter than this is a single step. */
export const TAP_MS = 220;

export interface Leap {
  n: number;
  dx: number;
}

/** What the finger that went down at (x0, y0) means at (x, y): a leap in the making, or null = holding on. */
export function leapOf(
  x0: number,
  y0: number,
  x: number,
  y: number,
  unitsPerPx: number,
  perStep = PER_STEP,
): Leap | null {
  const up = y0 - y;
  const side = x - x0;
  // Sideways alone moves over, with a single step.
  if (up < SLACK && Math.abs(side) < SLACK * 1.5) return null;
  // Pulled down: changed their mind.
  if (up < -SLACK) return null;
  const n = Math.max(1, Math.min(MAX_LEAP, 1 + Math.floor((up - SLACK) / perStep)));
  return { n, dx: Math.max(-MAX_SIDE, Math.min(MAX_SIDE, side * unitsPerPx)) };
}

/** A finger that went up again without having moved. */
export const isTap = (ms: number, moved: number) => ms < TAP_MS && moved < SLACK / 2;
