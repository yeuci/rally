import type { Putt } from '@rally/game-golf-server';

/** Pull back anywhere, let go: the ball goes the other way. Pure; CSS px in, a putt out. */

/** Less than this is a tap, and pulling back to it calls the putt off. */
export const SLACK = 14;
/** All of the strength, from here on. */
export const FULL = 165;

export interface Pull extends Putt {
  power: number;
}

/** What a pull from (x0, y0) to (x, y) means; null = nothing yet. The camera always looks along −z. */
export function pull(x0: number, y0: number, x: number, y: number, full = FULL): Pull | null {
  const dx = x0 - x;
  // The hole is seen at an angle: a finger's way up the screen is longer on the grass than one across it.
  const dz = (y0 - y) * LEAN;
  const l = Math.hypot(x0 - x, y0 - y);
  if (l < SLACK) return null;
  const n = Math.hypot(dx, dz);
  // Gentle at first, for the short ones.
  const power = Math.min(1, (l - SLACK * 0.5) / (full - SLACK * 0.5)) ** 1.25;
  return { dx: dx / n, dz: dz / n, power: Math.max(0.03, power) };
}
/** 1 / sin of how steeply the camera looks down. */
export const LEAN = 1.24;
