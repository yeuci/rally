/**
 * What goes into a suitcase. A thing's outline, seen from above, is a handful of capsules (thick line segments) in case
 * units; the sculptures are made to fit them. The rules use the outlines only: to keep things inside the case, to tell
 * what lies over what in the X-ray, and to decide whether a tap found the forbidden thing.
 */

/** The inside of a suitcase; its middle is (0, 0), +y is towards the lid. */
export const CASE = { w: 4.4, h: 3 } as const;

/** What the scanner colours it by: food and paper orange, plastic green, metal blue. */
export type Stuff = 'organic' | 'plastic' | 'metal';

/** A line from (ax, ay) to (bx, by), `r` thick on either side. */
export type Capsule = readonly [ax: number, ay: number, bx: number, by: number, r: number];

export interface ThingDef {
  label: string;
  stuff: Stuff;
  outline: readonly Capsule[];
}

const thing = (label: string, stuff: Stuff, ...outline: Capsule[]): ThingDef => ({ label, stuff, outline });

export const THINGS = {
  pan: thing('Frying pan', 'metal', [-0.3, 0, -0.3, 0, 0.5], [0.2, 0, 0.92, 0, 0.09]),
  teapot: thing('Teapot', 'metal', [0, 0, 0, 0, 0.44], [0.4, 0.02, 0.72, 0.26, 0.1], [-0.42, 0, -0.58, 0, 0.18]),
  wrench: thing('Wrench', 'metal', [-0.5, 0, 0.5, 0, 0.09], [0.62, 0, 0.62, 0, 0.2], [-0.6, 0, -0.6, 0, 0.17]),
  clock: thing(
    'Alarm clock',
    'metal',
    [0, 0, 0, 0, 0.4],
    [-0.27, 0.36, -0.27, 0.36, 0.15],
    [0.27, 0.36, 0.27, 0.36, 0.15],
  ),
  book: thing(
    'Book',
    'organic',
    [-0.24, -0.38, -0.24, 0.38, 0.14],
    [0, -0.38, 0, 0.38, 0.14],
    [0.24, -0.38, 0.24, 0.38, 0.14],
  ),
  ham: thing('Ham', 'organic', [-0.2, 0, 0.08, 0, 0.36], [0.3, 0, 0.72, 0, 0.09]),
  baguette: thing('Baguette', 'organic', [-0.85, 0, 0.85, 0, 0.17]),
  teddy: thing(
    'Teddy',
    'organic',
    [0, -0.18, 0, -0.18, 0.32],
    [0, 0.3, 0, 0.3, 0.25],
    [-0.36, -0.02, 0.36, -0.02, 0.12],
    [-0.2, -0.5, 0.2, -0.5, 0.13],
  ),
  duck: thing(
    'Rubber duck',
    'plastic',
    [-0.12, -0.08, 0.1, -0.08, 0.32],
    [0.26, 0.28, 0.26, 0.28, 0.2],
    [0.45, 0.26, 0.5, 0.26, 0.07],
  ),
  bottle: thing('Shampoo', 'plastic', [0, -0.3, 0, 0.18, 0.24], [0, 0.42, 0, 0.55, 0.1]),
  flipflop: thing('Flip-flop', 'plastic', [0, -0.45, 0, 0.42, 0.22]),
  goggles: thing(
    'Swimming goggles',
    'plastic',
    [-0.32, 0, -0.32, 0, 0.27],
    [0.32, 0, 0.32, 0, 0.27],
    [-0.1, 0.02, 0.1, 0.02, 0.07],
  ),
  brush: thing('Hairbrush', 'plastic', [0, 0.18, 0, 0.42, 0.22], [0, -0.1, 0, -0.68, 0.08]),
  shirt: thing(
    'Folded shirt',
    'organic',
    [-0.32, -0.42, -0.32, 0.42, 0.18],
    [0, -0.42, 0, 0.42, 0.18],
    [0.32, -0.42, 0.32, 0.42, 0.18],
  ),
} as const satisfies Record<string, ThingDef>;

/** One of these is in everybody's bag, a different one each round. */
export const FORBIDDEN = {
  cactus: thing(
    'Cactus',
    'plastic',
    [0, -0.5, 0, 0.42, 0.19],
    [-0.19, -0.05, -0.42, -0.02, 0.1],
    [-0.42, 0, -0.42, 0.25, 0.1],
    [0.19, 0.1, 0.4, 0.14, 0.1],
    [0.4, 0.14, 0.4, 0.38, 0.1],
  ),
  crown: thing(
    'Crown',
    'metal',
    [-0.4, -0.22, 0.4, -0.22, 0.13],
    [-0.42, -0.1, -0.5, 0.3, 0.09],
    [0, -0.1, 0, 0.36, 0.11],
    [0.42, -0.1, 0.5, 0.3, 0.09],
  ),
  gnome: thing('Garden gnome', 'organic', [0, -0.34, 0, -0.1, 0.3], [0, 0.18, 0, 0.18, 0.21], [0, 0.36, 0, 0.72, 0.09]),
  chicken: thing(
    'Rubber chicken',
    'plastic',
    [0, -0.05, 0, 0.1, 0.22],
    [0, 0.3, 0.06, 0.62, 0.1],
    [-0.1, -0.25, -0.16, -0.72, 0.07],
    [0.1, -0.25, 0.16, -0.72, 0.07],
  ),
} as const satisfies Record<string, ThingDef>;

export type ThingName = keyof typeof THINGS;
export type ForbiddenName = keyof typeof FORBIDDEN;
export const THING_NAMES = Object.keys(THINGS) as ThingName[];
export const FORBIDDEN_NAMES = Object.keys(FORBIDDEN) as ForbiddenName[];
export const thingDef = (name: ThingName | ForbiddenName): ThingDef =>
  name in THINGS ? THINGS[name as ThingName] : FORBIDDEN[name as ForbiddenName];

/** Where a thing lies: its middle in the case and how far it is turned (radians, counter-clockwise). */
export interface Spot {
  x: number;
  y: number;
  angle: number;
}

/** How far a point is outside the thing's outline (negative: inside it). */
export function distanceTo(def: ThingDef, at: Spot, px: number, py: number): number {
  const c = Math.cos(at.angle);
  const s = Math.sin(at.angle);
  const x = (px - at.x) * c + (py - at.y) * s;
  const y = (py - at.y) * c - (px - at.x) * s;
  let best = Infinity;
  for (const [ax, ay, bx, by, r] of def.outline) {
    const dx = bx - ax;
    const dy = by - ay;
    const long = dx * dx + dy * dy;
    const t = long ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t) - r);
  }
  return best;
}

/** The nearest spot at which all of the thing is inside the case. */
export function inside(def: ThingDef, at: Spot): Spot {
  const c = Math.cos(at.angle);
  const s = Math.sin(at.angle);
  let left = 0;
  let right = 0;
  let down = 0;
  let up = 0;
  for (const [ax, ay, bx, by, r] of def.outline) {
    for (const [x, y] of [
      [ax, ay],
      [bx, by],
    ] as const) {
      const px = x * c - y * s;
      const py = x * s + y * c;
      left = Math.min(left, px - r);
      right = Math.max(right, px + r);
      down = Math.min(down, py - r);
      up = Math.max(up, py + r);
    }
  }
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return {
    x: clamp(at.x, -CASE.w / 2 - left, CASE.w / 2 - right),
    y: clamp(at.y, -CASE.h / 2 - down, CASE.h / 2 - up),
    angle: at.angle,
  };
}

/** Points spread over a thing's outline, in its own frame: what is looked at to tell how much of it shows. */
export function samples(def: ThingDef): readonly (readonly [number, number])[] {
  let points = SAMPLES.get(def);
  if (!points) {
    const all: [number, number][] = [];
    const at = { x: 0, y: 0, angle: 0 };
    for (let x = -1.05; x <= 1.05; x += 0.14)
      for (let y = -1.05; y <= 1.05; y += 0.14) if (distanceTo(def, at, x, y) <= 0) all.push([x, y]);
    SAMPLES.set(def, (points = all));
  }
  return points;
}
const SAMPLES = new Map<ThingDef, readonly (readonly [number, number])[]>();
