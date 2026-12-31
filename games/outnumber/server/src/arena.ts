import { ARENA_HALF } from './constants.ts';
import type { Vec2 } from './common.ts';

/** An axis-aligned block: centre and half sizes. */
export interface Block {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

/** The arena's walls: the same from every side, so no corner is better than another. */
export const BLOCKS: readonly Block[] = [
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: sx * 5, y: sy * 5, hw: 1.3, hh: 1.3 }))),
  ...[-1, 1].map((s) => ({ x: 0, y: s * 12, hw: 4.5, hh: 0.9 })),
  ...[-1, 1].map((s) => ({ x: s * 12, y: 0, hw: 0.9, hh: 4.5 })),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: sx * 13.6, y: sy * 14.5, hw: 3.2, hh: 0.9 }))),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: sx * 15.9, y: sy * 11.6, hw: 0.9, hh: 3.8 }))),
];

/** Eight places to come (back) in, round the edge. */
export const SPAWNS: readonly Vec2[] = Array.from({ length: 8 }, (_, i) => {
  const a = ((i + 0.5) / 8) * Math.PI * 2;
  return { x: Math.cos(a) * 20.3, y: Math.sin(a) * 20.3 };
});

/** Push a circle out of the walls and back inside the arena; it slides along whatever it hits. */
export function collide(p: { x: number; y: number }, r: number): void {
  for (const b of BLOCKS) {
    const dx = p.x - b.x,
      dy = p.y - b.y;
    const cx = Math.max(-b.hw, Math.min(b.hw, dx)),
      cy = Math.max(-b.hh, Math.min(b.hh, dy));
    const ex = dx - cx,
      ey = dy - cy;
    const d = Math.hypot(ex, ey);
    if (d >= r) continue;
    if (d > 1e-6) {
      p.x += (ex / d) * (r - d);
      p.y += (ey / d) * (r - d);
    } else if (b.hw - Math.abs(dx) < b.hh - Math.abs(dy)) p.x = b.x + (dx < 0 ? -1 : 1) * (b.hw + r);
    else p.y = b.y + (dy < 0 ? -1 : 1) * (b.hh + r);
  }
  const lim = ARENA_HALF - r;
  p.x = Math.max(-lim, Math.min(lim, p.x));
  p.y = Math.max(-lim, Math.min(lim, p.y));
}

/** True when a circle of radius `r` stands clear of every wall. */
export function isFree(x: number, y: number, r: number): boolean {
  if (Math.abs(x) > ARENA_HALF - r || Math.abs(y) > ARENA_HALF - r) return false;
  return BLOCKS.every((b) => {
    const ex = Math.max(0, Math.abs(x - b.x) - b.hw),
      ey = Math.max(0, Math.abs(y - b.y) - b.hh);
    return Math.hypot(ex, ey) > r;
  });
}

/** True when the straight line a–b crosses no wall (bots do not chase what they cannot see). */
export function sees(ax: number, ay: number, bx: number, by: number): boolean {
  return BLOCKS.every((b) => {
    let t0 = 0,
      t1 = 1;
    for (const [p, d, c, h] of [
      [ax, bx - ax, b.x, b.hw],
      [ay, by - ay, b.y, b.hh],
    ] as const) {
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(p - c) > h) return true;
        continue;
      }
      const u = (c - h - p) / d,
        v = (c + h - p) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 > t1;
  });
}
