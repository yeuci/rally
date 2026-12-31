/**
 * The holes. Everything the rules know about them is here, and the models are built from the same numbers
 * (scripts/holes.ts hands them to scripts/sculpt/village.py), so a change here needs that hole baked again. Only the
 * cups are not part of the models: they can be moved freely.
 *
 * x goes right, z towards whoever plays: the tee is near z = 0 and the way leads to negative z.
 */
export type Point = readonly [x: number, z: number];
/** x, z of the middle, then width and depth. */
export type Area = readonly [x: number, z: number, w: number, d: number];

export interface Spinner {
  x: number;
  z: number;
  /** Length of an arm, and arms all round. */
  reach: number;
  arms: number;
  /** Radians a second. */
  speed: number;
}
/** Somebody who walks from `a` to `b` and back. */
export interface Walker {
  a: Point;
  b: Point;
  r: number;
  /** Seconds there and back, and how far into that they start (0…1). */
  period: number;
  phase: number;
}
export interface Hole {
  id: number;
  key: string;
  name: string;
  hint: string;
  /** 1 easy … 3 hard; a match goes from easy to hard. */
  level: 1 | 2 | 3;
  tee: Point;
  /** Three places for the cup, one is drawn for each match. */
  cups: readonly [Point, Point, Point];
  /** Clockwise as seen from above. */
  outline: readonly Point[];
  /** Solid blocks. */
  blocks: readonly Area[];
  /** Round things: x, z, radius, and how hard they push back. */
  posts: readonly (readonly [x: number, z: number, r: number, kick: number])[];
  /** Hills: x, z, height, radius. */
  hills: readonly (readonly [x: number, z: number, h: number, r: number])[];
  water: readonly Area[];
  bridges: readonly Area[];
  sand: readonly Area[];
  /** Strips that carry a ball along: an area and which way it pushes. */
  belts: readonly { area: Area; push: Point }[];
  spinner: Spinner | null;
  walkers: readonly Walker[];
}

const none = {
  blocks: [],
  posts: [],
  hills: [],
  water: [],
  bridges: [],
  sand: [],
  belts: [],
  spinner: null,
  walkers: [],
} as const;

export const HOLES: readonly Hole[] = [
  {
    ...none,
    id: 0,
    key: 'market',
    name: 'Market Lane',
    hint: 'Round the corner, off the wall',
    level: 1,
    tee: [0, 0.4],
    cups: [
      [5.4, -9.8],
      [6.2, -8.3],
      [4.4, -11.2],
    ],
    outline: [
      [-2.6, 2],
      [2.6, 2],
      [2.6, -6.6],
      [7.6, -6.6],
      [7.6, -12.5],
      [-2.6, -12.5],
    ],
    posts: [
      [-1, -4.2, 0.5, 0.6],
      [1.1, -6.6, 0.5, 0.6],
    ],
  },
  {
    ...none,
    id: 1,
    key: 'windmill',
    name: 'The Windmill',
    hint: 'Wait for the gap',
    level: 2,
    tee: [0, 0.4],
    cups: [
      [0, -14],
      [-1.6, -14.3],
      [1.7, -13.4],
    ],
    outline: [
      [-2.8, 2],
      [2.8, 2],
      [2.8, -16],
      [-2.8, -16],
    ],
    blocks: [
      [-1.95, -5.4, 1.7, 1.6],
      [1.95, -5.4, 1.7, 1.6],
    ],
    spinner: { x: 0, z: -9.8, reach: 2.25, arms: 4, speed: 1.3 },
  },
  {
    ...none,
    id: 2,
    key: 'pond',
    name: 'Duck Pond',
    hint: 'Over the bridge, or the long way round',
    level: 2,
    tee: [0, 0.4],
    cups: [
      [0, -13.6],
      [-2.6, -14],
      [2.9, -12.8],
    ],
    outline: [
      [-4.7, 2],
      [4.7, 2],
      [4.7, -15.6],
      [-4.7, -15.6],
    ],
    water: [[0, -6.4, 5.6, 5.6]],
    bridges: [[0, -6.4, 1.7, 5.6]],
    posts: [
      [-1.5, -11.6, 0.42, 0.6],
      [1.5, -11.6, 0.42, 0.6],
    ],
  },
  {
    ...none,
    id: 3,
    key: 'pudding',
    name: 'Pudding Hill',
    hint: 'Too soft and it rolls back',
    level: 3,
    tee: [0, 0.4],
    cups: [
      [0, -11],
      [0.5, -10.7],
      [-0.4, -11.4],
    ],
    outline: [
      [-3, 2],
      [3, 2],
      [3, -4.4],
      [5, -8],
      [5, -14.2],
      [-5, -14.2],
      [-5, -8],
      [-3, -4.4],
    ],
    hills: [[0, -11, 1.05, 3.6]],
    posts: [
      [-1.6, -4.6, 0.45, 0.6],
      [1.6, -4.6, 0.45, 0.6],
    ],
  },
  {
    ...none,
    id: 4,
    key: 'sheep',
    name: 'Sheep Crossing',
    hint: 'Sheep have right of way',
    level: 1,
    tee: [0, 0.4],
    cups: [
      [0, -14.6],
      [-2.2, -14.9],
      [2.4, -14.2],
    ],
    outline: [
      [-3.6, 2],
      [3.6, 2],
      [3.6, -16.4],
      [-3.6, -16.4],
    ],
    walkers: [
      { a: [-2.7, -4.6], b: [2.7, -4.6], r: 0.55, period: 6.5, phase: 0 },
      { a: [2.7, -7.8], b: [-2.7, -7.8], r: 0.55, period: 5.2, phase: 0.2 },
      { a: [-2.7, -11], b: [2.7, -11], r: 0.55, period: 5.9, phase: 0.55 },
    ],
  },
  {
    ...none,
    id: 5,
    key: 'baker',
    name: "The Baker's Dogleg",
    hint: 'Flour on the floor: it is slow',
    level: 2,
    tee: [0, 0.4],
    cups: [
      [3.2, -15.4],
      [4.4, -14.6],
      [2, -13.4],
    ],
    outline: [
      [-2.4, 2],
      [2.4, 2],
      [2.4, -3.6],
      [5.6, -3.6],
      [5.6, -17],
      [0.8, -17],
      [0.8, -8.4],
      [-2.4, -8.4],
    ],
    sand: [
      [-1, -6.9, 2.2, 2.2],
      [3.2, -11.2, 2.6, 1.9],
    ],
    posts: [[2.4, -6.2, 0.45, 0.6]],
  },
  {
    ...none,
    id: 6,
    key: 'millrace',
    name: 'The Mill Race',
    hint: 'Narrow and fast, or wide and safe',
    level: 3,
    tee: [0, 0.4],
    cups: [
      [0.6, -15],
      [2.8, -15.2],
      [3.2, -13.8],
    ],
    outline: [
      [-4.8, 2],
      [4.8, 2],
      [4.8, -16.8],
      [-4.8, -16.8],
    ],
    blocks: [[-1.9, -7.4, 0.8, 8.4]],
    belts: [{ area: [-3.55, -7.4, 2, 7.6], push: [0, -9] }],
    sand: [[1.7, -7.6, 3.6, 2.2]],
    posts: [
      [1.2, -4.2, 0.42, 0.6],
      [3.3, -4.9, 0.42, 0.6],
      [0.3, -11.6, 0.42, 0.6],
    ],
  },
  {
    ...none,
    id: 7,
    key: 'church',
    name: 'Church Green',
    hint: 'Mushrooms do not like balls',
    level: 3,
    tee: [0, 0.4],
    cups: [
      [0, -9.6],
      [-1.8, -12.6],
      [2.4, -11.8],
    ],
    outline: [
      [-2.4, 2],
      [2.4, 2],
      [2.4, -4],
      [5.2, -6.6],
      [5.2, -12.4],
      [2.6, -15.2],
      [-2.6, -15.2],
      [-5.2, -12.4],
      [-5.2, -6.6],
      [-2.4, -4],
    ],
    posts: [
      [0, -7, 0.55, 4.5],
      [-2.6, -8, 0.45, 4.5],
      [2.6, -8, 0.45, 4.5],
      [-2.7, -10.9, 0.45, 4.5],
      [1.5, -10.6, 0.45, 4.5],
      [0.3, -12.4, 0.55, 4.5],
    ],
  },
];

export const inArea = (x: number, z: number, [ax, az, w, d]: Area) =>
  Math.abs(x - ax) < w / 2 && Math.abs(z - az) < d / 2;

export function inOutline(x: number, z: number, outline: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, az] = outline[i]!;
    const [bx, bz] = outline[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/** How high the grass is there. */
export function heightAt(hole: Hole, x: number, z: number): number {
  let h = 0;
  for (const [hx, hz, high, r] of hole.hills) {
    const k = 1 - ((x - hx) * (x - hx) + (z - hz) * (z - hz)) / (r * r);
    if (k > 0) h += high * k * k;
  }
  return h;
}
export const isWet = (hole: Hole, x: number, z: number) =>
  hole.water.some((a) => inArea(x, z, a)) && !hole.bridges.some((a) => inArea(x, z, a));

/** Where each arm of a spinner points after `step` steps: radians, 0 = +x, growing towards −z. */
export const spinnerAngle = (s: Spinner, step: number, hz: number) => (s.speed * step) / hz;

/** Where a walker is, and which way they walk. */
export function walkerAt(w: Walker, step: number, hz: number): { x: number; z: number; vx: number; vz: number } {
  const t = (((step / hz / w.period + w.phase) % 1) + 1) % 1;
  // There at a steady pace, a breather, and back.
  const pause = 0.06;
  const leg = 0.5 - pause;
  const back = t >= 0.5;
  const f = Math.min(1, (back ? t - 0.5 : t) / leg);
  const k = back ? 1 - f : f;
  const v = f >= 1 ? 0 : (back ? -1 : 1) / (leg * w.period);
  const dx = w.b[0] - w.a[0];
  const dz = w.b[1] - w.a[1];
  return { x: w.a[0] + dx * k, z: w.a[1] + dz * k, vx: dx * v, vz: dz * v };
}
