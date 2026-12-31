import {
  RING_FAST,
  RING_RADIUS,
  RING_SLOW,
  RING_Y,
  RUN_FAST,
  RUN_SLOW,
  SLOWEST_AT,
  STEER_SPEED,
  TRACK_HALF,
  TRACK_LENGTH,
} from './constants.ts';
import { clamp, type Vec2 } from './common.ts';

export interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Runners in the crowd. */
  n: number;
}

/** Radius of a crowd of `n`, in track units. */
export const crowdRadius = (n: number) => 0.32 + 0.145 * Math.sqrt(Math.min(n, 260));

const heavy = (n: number) => Math.min(1, n / SLOWEST_AT);
export const runSpeed = (n: number) => RUN_FAST + (RUN_SLOW - RUN_FAST) * heavy(n);
export const ringSpeed = (n: number) => RING_FAST + (RING_SLOW - RING_FAST) * heavy(n);

/** How quickly a crowd takes up its new speed (1/s). */
const RESPONSE = 14;

/**
 * One step of a crowd: on the track it always runs forward and the stick steers; past the finish it moves freely
 * inside the ring. The server's step and the client's prediction of your own crowd are this same function.
 */
export function moveCrowd(m: Mover, stick: Vec2, dt: number, ringR = RING_RADIUS): void {
  const k = 1 - Math.exp(-RESPONSE * dt);
  if (m.y < TRACK_LENGTH) {
    m.vx += (stick.x * STEER_SPEED - m.vx) * k;
    m.vy = runSpeed(m.n);
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    const lim = TRACK_HALF - Math.min(1.6, crowdRadius(m.n) * 0.6);
    if (Math.abs(m.x) > lim) {
      m.x = clamp(m.x, -lim, lim);
      m.vx = 0;
    }
    return;
  }
  const s = ringSpeed(m.n);
  m.vx += (stick.x * s - m.vx) * k;
  m.vy += (-stick.y * s - m.vy) * k;
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  // Never back onto the track, never out of the ring.
  m.y = Math.max(m.y, TRACK_LENGTH);
  const dx = m.x,
    dy = m.y - RING_Y;
  const d = Math.hypot(dx, dy);
  const lim = Math.max(0.5, ringR - crowdRadius(m.n) * 0.5);
  if (d > lim) {
    m.x = (dx / d) * lim;
    m.y = Math.max(TRACK_LENGTH, RING_Y + (dy / d) * lim);
  }
}
