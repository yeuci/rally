import { BODY } from './constants.ts';

/**
 * The market square and what stands on it. scripts/sculpt/market.py builds it with the same numbers: change them
 * together.
 */

/** Half as wide and as deep as it is. */
export const WIDE = 11;
export const DEEP = 13;

export type SolidKind = 'tree' | 'lamp' | 'stall' | 'snowman' | 'barrel' | 'well' | 'bench';
export interface Solid {
  kind: SolidKind;
  x: number;
  z: number;
  /** Round: how far it reaches. */
  r: number;
  /** Square: half its width and depth (0 = it is round). */
  w: number;
  d: number;
}
const round = (kind: SolidKind, x: number, z: number, r: number): Solid => ({ kind, x, z, r, w: 0, d: 0 });
const square = (kind: SolidKind, x: number, z: number, w: number, d: number): Solid => ({ kind, x, z, r: 0, w, d });

export const SOLIDS: readonly Solid[] = [
  round('tree', 0, 0, 1.5),
  round('lamp', -4.8, 4.6, 0.26),
  round('lamp', 4.8, 4.6, 0.26),
  round('lamp', -4.8, -4.8, 0.26),
  round('lamp', 4.8, -4.8, 0.26),
  round('well', 0, 8.2, 0.95),
  round('snowman', 7.9, 10.4, 0.55),
  round('barrel', 8.3, -10.6, 0.55),
  round('barrel', -7.9, 10.9, 0.55),
  square('bench', 0, -6.6, 1.0, 0.34),
  square('stall', -10, 7, 0.95, 1.8),
  square('stall', -10, 1, 0.95, 1.8),
  square('stall', -10, -5, 0.95, 1.8),
  square('stall', 10, 6, 0.95, 1.8),
  square('stall', 10, 0, 0.95, 1.8),
  square('stall', 10, -6, 0.95, 1.8),
  square('stall', -4.6, -12, 1.8, 0.95),
  square('stall', 4.6, -12, 1.8, 0.95),
];

/** Out of whatever stands there, by `body` more than it reaches, and onto the square. */
export function around(x: number, z: number, body = BODY): [number, number] {
  x = Math.max(-WIDE + body, Math.min(WIDE - body, x));
  z = Math.max(-DEEP + body, Math.min(DEEP - body, z));
  for (const s of SOLIDS) {
    const [dx, dz] = [x - s.x, z - s.z];
    if (s.r) {
      const near = s.r + body;
      const d2 = dx * dx + dz * dz;
      if (d2 >= near * near) continue;
      const d = Math.sqrt(d2);
      // Right in the middle there is no way out: any will do.
      const [ux, uz] = d > 1e-6 ? [dx / d, dz / d] : [1, 0];
      x = s.x + ux * near;
      z = s.z + uz * near;
    } else {
      const ox = s.w + body - Math.abs(dx);
      const oz = s.d + body - Math.abs(dz);
      if (ox <= 0 || oz <= 0) continue;
      // The stalls stand right at the edge: out of them is always inwards.
      const out = (v: number, c: number, by: number, most: number) => {
        const side = v < c ? -1 : 1;
        return v + side * by > most - body || v + side * by < body - most
          ? c - side * (by + side * (v - c))
          : v + side * by;
      };
      if (ox < oz) x = out(x, s.x, ox, WIDE);
      else z = out(z, s.z, oz, DEEP);
    }
  }
  return [x, z];
}
/** Whether there is room for somebody (or something) this big. */
export function free(x: number, z: number, body: number): boolean {
  const [ax, az] = around(x, z, body);
  return ax === x && az === z;
}
/** Whether anything stands between two places. */
export function blocked(x0: number, z0: number, x1: number, z1: number): boolean {
  const [dx, dz] = [x1 - x0, z1 - z0];
  const l2 = dx * dx + dz * dz;
  for (const s of SOLIDS) {
    if (s.r) {
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((s.x - x0) * dx + (s.z - z0) * dz) / l2)) : 0;
      const [ex, ez] = [x0 + dx * t - s.x, z0 + dz * t - s.z];
      if (ex * ex + ez * ez < s.r * s.r) return true;
      continue;
    }
    // Through a box: the part of the way that is between its sides, both ways.
    let [from, to] = [0, 1];
    for (const [a, v, c, h] of [
      [x0, dx, s.x, s.w],
      [z0, dz, s.z, s.d],
    ] as const) {
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(a - c) >= h) to = -1;
        continue;
      }
      const [p, q] = [(c - h - a) / v, (c + h - a) / v];
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    }
    if (from < to) return true;
  }
  return false;
}

/** Whole numbers in, the same number in [0, 1) out, on every phone. */
export function chance(seed: number, a: number, b: number, c = 0): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
/** Where ball of wool `slot` lies after having been taken `taken` times. */
export function ballAt(seed: number, slot: number, taken: number): { x: number; z: number } {
  for (let t = 0; ; t++) {
    const x = (chance(seed, slot, taken, t * 2) * 2 - 1) * (WIDE - 1);
    const z = (chance(seed, slot, taken, t * 2 + 1) * 2 - 1) * (DEEP - 1);
    if (t > 60 || free(x, z, 0.5)) return { x, z };
  }
}
/** The golden one, which comes now on one side of the tree, now on another. */
export function goldAt(seed: number, n: number): { x: number; z: number } {
  const spots = [
    { x: 0, z: 2.7 },
    { x: 2.7, z: 0 },
    { x: 0, z: -2.7 },
    { x: -2.7, z: 0 },
  ];
  return spots[Math.floor(chance(seed, 900, n) * 4)]!;
}

export const DIRS = 64;
/** The ways one can go: 0 = right (+x), then round by +z. Rounded, since no two engines agree on the last bit of a sine. */
export const DIR: readonly (readonly [number, number])[] = Array.from({ length: DIRS }, (_, i) => {
  const a = (i / DIRS) * Math.PI * 2;
  return [Math.round(Math.cos(a) * 1e4) / 1e4, Math.round(Math.sin(a) * 1e4) / 1e4] as const;
});
export const dirOf = (x: number, z: number) => (Math.round((Math.atan2(z, x) / (Math.PI * 2)) * DIRS) + DIRS) % DIRS;
