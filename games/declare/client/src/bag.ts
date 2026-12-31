import { type Spot, distanceTo, samples, thingDef } from './things.ts';
import type { Packed } from './sim.ts';

/** How things lie on each other, and which one a finger is on. Pure. */

/** How thick each sculpture is. */
export const THICK: Readonly<Record<Packed['name'], number>> = {
  pan: 0.27,
  teapot: 0.64,
  wrench: 0.17,
  clock: 0.31,
  book: 0.31,
  ham: 0.57,
  baguette: 0.3,
  teddy: 0.56,
  duck: 0.55,
  bottle: 0.39,
  flipflop: 0.3,
  goggles: 0.22,
  brush: 0.31,
  shirt: 0.27,
  cactus: 0.56,
  crown: 0.54,
  gnome: 0.55,
  chicken: 0.4,
};
/** They squash a little: this much of a thing holds up the next. */
const FIRM = 0.6;

const overlap = (a: Packed, b: Packed): boolean => {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 2.1) return false;
  const c = Math.cos(a.angle);
  const s = Math.sin(a.angle);
  const def = thingDef(b.name);
  return samples(thingDef(a.name)).some(([x, y]) => distanceTo(def, b, a.x + x * c - y * s, a.y + x * s + y * c) <= 0);
};

/** The height each thing of a bag lies at (the last one is on top). */
export function heights(bag: readonly Packed[]): number[] {
  const out: number[] = [];
  bag.forEach((item, i) => {
    let h = 0;
    for (let j = 0; j < i; j++) if (overlap(item, bag[j]!)) h = Math.max(h, out[j]! + THICK[bag[j]!.name] * FIRM);
    out.push(h);
  });
  return out;
}

/** A line of sight: where it crosses the bottom of the case, and how far it moves for every unit up. */
export interface Sight {
  x: number;
  y: number;
  dx: number;
  dy: number;
}
export const at = (s: Sight, height: number) => ({ x: s.x + s.dx * height, y: s.y + s.dy * height });

/** The thing under a finger: the topmost it touches, else the nearest within reach. */
export function under(sight: Sight, bag: readonly Packed[], lying: readonly number[], reach = 0.22): number | null {
  let best: number | null = null;
  let near = reach;
  for (let i = bag.length - 1; i >= 0; i--) {
    const item = bag[i]!;
    const p = at(sight, lying[i]! + THICK[item.name] * 0.6);
    const d = distanceTo(thingDef(item.name), item satisfies Spot, p.x, p.y);
    if (d <= 0.02) return item.id;
    if (d < near) {
      near = d;
      best = item.id;
    }
  }
  return best;
}
