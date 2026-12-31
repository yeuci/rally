import { DASH_COOLDOWN, DASH_SPEED, DASH_TIME, GOAL, SPEED_BIG, SPEED_SMALL } from './constants.ts';
import { collide } from './arena.ts';
import type { Command } from './common.ts';

export interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The number everyone sees. */
  n: number;
  /** Seconds of dash left, and until the next one. */
  dash: number;
  cd: number;
  /** The last dash request seen (`Command.d`). */
  d: number;
  /** Where they last headed (radians, 0 = +x, counter-clockwise): the way a dash goes with the stick let go. */
  dir: number;
}

export const radiusOf = (n: number) => 0.5 + 0.95 * Math.sqrt(Math.min(n, GOAL) / GOAL);
export const speedOf = (n: number) => SPEED_SMALL + (SPEED_BIG - SPEED_SMALL) * Math.min(1, n / GOAL);

const RESPONSE = 13;

/**
 * One step of a player: the stick sets where they are heading, a new dash request starts a dash if it is ready, walls
 * stop them. The server's step and the client's prediction of your own player are this same function.
 */
export function moveHero(m: Mover, cmd: Command, dt: number): void {
  m.cd = Math.max(0, m.cd - dt);
  m.dash = Math.max(0, m.dash - dt);
  const held = cmd.x !== 0 || cmd.y !== 0;
  if (held) m.dir = Math.atan2(-cmd.y, cmd.x);
  if (cmd.d !== m.d) {
    m.d = cmd.d;
    if (m.cd <= 0) {
      m.dash = DASH_TIME;
      m.cd = DASH_COOLDOWN;
    }
  }
  const go = held || m.dash <= 0 ? { x: cmd.x, y: -cmd.y } : { x: Math.cos(m.dir), y: Math.sin(m.dir) };
  const s = speedOf(m.n) * (m.dash > 0 ? DASH_SPEED : 1);
  const k = 1 - Math.exp(-RESPONSE * (m.dash > 0 ? 2.5 : 1) * dt);
  m.vx += (go.x * s - m.vx) * k;
  m.vy += (go.y * s - m.vy) * k;
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  collide(m, radiusOf(m.n));
}
