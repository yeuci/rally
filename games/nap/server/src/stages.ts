import { INK_BY_ROUND } from './constants.ts';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Hive {
  x: number;
  y: number;
  /** Bees in it, and seconds between them. */
  n: number;
  every: number;
}
export interface Acorn {
  x: number;
  y: number;
  /** Seconds into the swarm when it lets go. */
  at: number;
}
export interface Stage {
  id: number;
  name: string;
  /** 1–3: matches go from the easy ones to the hard ones. */
  tier: number;
  boxes: readonly Box[];
  sleeper: { x: number; y: number };
  hives: readonly Hive[];
  acorns: readonly Acorn[];
  /** A line that works: for the bots, for the tests, and for the ink. */
  hint: readonly (readonly [number, number])[];
  /** Ink in the first round. */
  ink: number;
}

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const GROUND = box(-6, -2, 6, 1);
const hive = (x: number, y: number, n = 12, every = 0.12): Hive => ({ x, y, n, every });
/** Half an ellipse from the left foot to the right one. */
const dome = (x: number, y: number, w: number, h: number): [number, number][] =>
  Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (1 - i / 12);
    return [round(x + Math.cos(a) * w), round(y + Math.sin(a) * h)];
  });
const round = (v: number) => Math.round(v * 100) / 100;

type Draft = Omit<Stage, 'id' | 'ink' | 'acorns'> & { acorns?: Acorn[]; spare?: number };
const DRAFTS: Draft[] = [
  {
    name: 'Meadow',
    tier: 1,
    boxes: [GROUND],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(-2.5, 10.8)],
    hint: dome(0, 1.15, 1.5, 1.9),
  },
  {
    name: 'The hollow',
    tier: 1,
    boxes: [box(-6, -2, -1.5, 4), box(1.5, -2, 6, 4), box(-1.5, -2, 1.5, 1)],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(1.5, 11)],
    hint: [
      [-2.6, 4.15],
      [2.6, 4.15],
    ],
    spare: 1.3,
  },
  {
    name: 'The ledge',
    tier: 1,
    boxes: [box(-2.4, 4, 2.4, 4.7)],
    sleeper: { x: 0, y: 5.45 },
    hives: [hive(3, 11)],
    hint: dome(0, 4.85, 1.6, 1.9),
  },
  {
    name: 'Against the wall',
    tier: 1,
    boxes: [GROUND, box(-6, 1, -3, 7)],
    sleeper: { x: -2.1, y: 1.75 },
    hives: [hive(3, 10.5)],
    hint: [
      [-2.85, 3.6],
      [-1.9, 3.3],
      [-1, 2.4],
      [-0.75, 1.15],
      [0.4, 1.15],
    ],
  },
  {
    name: 'The cave',
    tier: 2,
    boxes: [GROUND, box(-6, 1, -3.2, 4.6), box(-3.2, 3.9, 0.6, 4.6)],
    sleeper: { x: -2, y: 1.75 },
    hives: [hive(3.4, 9)],
    hint: [
      [-0.9, 4.75],
      [0.8, 4.78],
      [0.85, 1.15],
      [1.6, 1.15],
    ],
  },
  {
    name: 'The stump',
    tier: 2,
    boxes: [GROUND, box(-1, 1, 1, 2.6)],
    sleeper: { x: 0, y: 3.35 },
    hives: [hive(-4, 7.5, 7), hive(4, 7.5, 7)],
    hint: [
      [-1.35, 1.15],
      [-1.3, 3.6],
      [-0.8, 4.5],
      [0, 4.75],
      [0.8, 4.5],
      [1.3, 3.6],
      [1.35, 1.15],
    ],
    spare: 1.05,
  },
  {
    name: 'Acorn season',
    tier: 2,
    boxes: [GROUND],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(-3.8, 9.5, 7)],
    acorns: [
      { x: 0.25, y: 12.4, at: 0.6 },
      { x: -0.4, y: 12.4, at: 2.2 },
      { x: 0.5, y: 12.4, at: 3.8 },
      { x: -0.1, y: 12.4, at: 5.4 },
    ],
    hint: [
      [-1.9, 1.15],
      [-1.2, 2.3],
      [0, 3.3],
      [1.2, 2.3],
      [1.9, 1.15],
    ],
  },
  {
    name: 'The chimney',
    tier: 2,
    boxes: [GROUND, box(-1.9, 1, -1.2, 6), box(1.2, 3.1, 1.9, 6)],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(-3.6, 8.5, 6), hive(4, 6, 6)],
    hint: [
      [-1.8, 6.15],
      [2.1, 6.2],
      [2.1, 1.15],
      [2.6, 1.15],
    ],
    spare: 1.15,
  },
  {
    name: 'The high chair',
    tier: 3,
    boxes: [GROUND, box(-0.9, 5, 0.9, 5.5), box(-0.2, 1, 0.2, 5)],
    sleeper: { x: 0, y: 6.25 },
    hives: [hive(-3.8, 11, 7), hive(3.8, 2.5, 6, 0.2)],
    hint: [
      [-1.15, 4.3],
      [-1.15, 6.4],
      [-0.7, 7.4],
      [0, 7.65],
      [0.7, 7.4],
      [1.15, 6.4],
      [1.15, 4.3],
    ],
    spare: 1.05,
  },
  {
    name: 'The alley',
    tier: 3,
    boxes: [GROUND, box(-6, 1, -2, 3.4), box(2, 1, 6, 5.2)],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(-3.8, 9, 8), hive(3.8, 9, 8)],
    acorns: [{ x: 0.2, y: 12.4, at: 3 }],
    hint: [
      [-2.7, 3.55],
      [-1.7, 3.6],
      [1.85, 3.6],
      [1.85, 5],
    ],
    spare: 1.15,
  },
  {
    name: 'The attic',
    tier: 3,
    boxes: [box(-6, 3, 1.8, 3.6), box(-3.4, 6.2, 6, 6.8), box(3.6, 3, 6, 6.2)],
    sleeper: { x: -0.6, y: 4.35 },
    hives: [hive(-3.9, 10.5, 8), hive(2.7, 1.2, 8)],
    hint: [
      [-2.6, 3.75],
      [-2, 4.6],
      [-1.4, 5.6],
      [-0.6, 5.85],
      [0.2, 5.6],
      [0.8, 4.6],
      [1.2, 3.75],
    ],
  },
  {
    name: 'Rush hour',
    tier: 3,
    boxes: [GROUND, box(-3.4, 1, -2.6, 1.7), box(2.6, 1, 3.4, 1.7)],
    sleeper: { x: 0, y: 1.75 },
    hives: [hive(-3.8, 6, 9, 0.08), hive(3.8, 6, 9, 0.08)],
    acorns: [
      { x: -0.3, y: 12.4, at: 1.5 },
      { x: 0.4, y: 12.4, at: 4 },
    ],
    hint: dome(0, 1.15, 1.7, 2.1),
  },
];

export const lengthOf = (points: readonly (readonly [number, number])[]) => {
  let n = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]![0] - points[i - 1]![0],
      dy = points[i]![1] - points[i - 1]![1];
    n += Math.sqrt(dx * dx + dy * dy);
  }
  return n;
};

/** In the last round there is `spare` times what the hint needs. */
export const STAGES: readonly Stage[] = DRAFTS.map(({ spare = 1.12, acorns = [], ...d }, id) => ({
  ...d,
  id,
  acorns,
  ink: round((lengthOf(d.hint) * spare) / INK_BY_ROUND[INK_BY_ROUND.length - 1]!),
}));

/** The same stage seen in a mirror. */
export function mirrored(s: Stage): Stage {
  return {
    ...s,
    boxes: s.boxes.map((b) => box(-b.x1, b.y0, -b.x0, b.y1)),
    sleeper: { x: -s.sleeper.x, y: s.sleeper.y },
    hives: s.hives.map((h) => ({ ...h, x: -h.x })),
    acorns: s.acorns.map((a) => ({ ...a, x: -a.x })),
    hint: s.hint.map(([x, y]) => [-x, y] as const),
  };
}
export const stageAt = (id: number, mirror: boolean): Stage => {
  const s = STAGES[id] ?? STAGES[0]!;
  return mirror ? mirrored(s) : s;
};
