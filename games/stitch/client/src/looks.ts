import type { BodyId, PartId } from './rules.ts';
import type { ThingName } from './models.ts';

/** Where things sit on the sculptures (scripts/sculpt), in their own units: y up, z towards the viewer. */

type Point = readonly [number, number, number];
/** x (both sides), y, z, radius. */
type Eyes = readonly [number, number, number, number];

export interface BodyShape {
  tall: number;
  eyes: Eyes;
  lid: string;
  /** How far apart its legs are, halved. */
  hips: number;
  /** How thick it is, lying on its back. */
  deep: number;
  /** Where a part sits, and the way it grows out of there. */
  at: Readonly<Record<string, readonly [Point, Point]>>;
}
const TAIL: Point = [-1, 0.16, -0.42];
const LEGS = (y: number): readonly [Point, Point] => [
  [0, y, 0],
  [0, -1, 0],
];
export const SHAPES: Readonly<Record<BodyId, BodyShape>> = {
  tub: {
    ...{ tall: 0.92, eyes: [0.25, 0.64, 0.53, 0.17], lid: '#2a8f97', hips: 0.34, deep: 0.5 },
    at: {
      topL: [
        [-0.42, 0.95, -0.02],
        [-0.22, 1, 0.05],
      ],
      topR: [
        [0.42, 0.95, -0.02],
        [0.22, 1, 0.05],
      ],
      left: [
        [-0.78, 0.5, 0.08],
        [-1, 0.5, 0.12],
      ],
      right: [
        [0.78, 0.5, 0.08],
        [1, 0.5, 0.12],
      ],
      tail: [[-0.5, 0.22, -0.34], TAIL],
      legs: LEGS(0.09),
    },
  },
  chair: {
    ...{ tall: 1.42, eyes: [0.205, 1.06, -0.1, 0.165], lid: '#8f1f4c', hips: 0.36, deep: 0.5 },
    at: {
      top: [
        [0, 1.42, -0.34],
        [0, 1, 0.08],
      ],
      lap: [
        [0.06, 0.2, 0.55],
        [0.6, 0.62, 1],
      ],
      left: [
        [-0.8, 0.56, 0.1],
        [-1, 0.5, 0.15],
      ],
      right: [
        [0.8, 0.56, 0.1],
        [1, 0.5, 0.15],
      ],
      tail: [[-0.52, 0.24, -0.46], TAIL],
      legs: LEGS(0.07),
    },
  },
  pumpkin: {
    ...{ tall: 1.06, eyes: [0.25, 0.76, 0.56, 0.165], lid: '#c4560d', hips: 0.27, deep: 0.66 },
    at: {
      top: [
        [0.02, 1.02, -0.03],
        [0, 1, 0],
      ],
      topL: [
        [-0.5, 0.91, -0.02],
        [-0.75, 1, 0],
      ],
      topR: [
        [0.5, 0.91, -0.02],
        [0.75, 1, 0],
      ],
      nose: [
        [0.02, 0.56, 0.66],
        [0.75, 0.6, 0.85],
      ],
      tail: [[-0.5, 0.36, -0.42], TAIL],
      legs: LEGS(0.08),
    },
  },
};

export interface PartLook {
  mesh: ThingName;
  /** One on either side. */
  pair?: boolean;
  /** Length along which it bends; how much of that is neck; and how readily: 0 stiff … 1 a goose. */
  len: number;
  neck?: number;
  hose: number;
  eyes?: Eyes;
  lid?: string;
  say: string;
  /** Feathers or fluff that fly when it comes off. */
  fluff?: readonly string[];
}
export const LOOKS: Readonly<Record<PartId, PartLook>> = {
  chicken: {
    ...{ mesh: 'chicken_leg', pair: true, len: 0.62, neck: 0.6, hose: 0.6, say: 'Bawk!' },
    fluff: ['#ffffff', '#f3dcae'],
  },
  donkey: {
    ...{ mesh: 'donkey_leg', pair: true, len: 0.64, neck: 0.7, hose: 0.35, say: 'Hee-haw!' },
    fluff: ['#7a6a66', '#f0d3a0'],
  },
  pram: { mesh: 'pram', len: 0.64, hose: 0, say: 'Squeak!' },
  goose: {
    ...{ mesh: 'goose', len: 0.72, neck: 0.6, hose: 1, eyes: [0.098, 0.768, 0.165, 0.052], lid: '#d9d4c8' },
    ...{ say: 'HONK!', fluff: ['#ffffff', '#f1ece2'] },
  },
  dog: {
    ...{ mesh: 'dog', len: 0.5, neck: 0.36, hose: 0.5, eyes: [0.092, 0.575, 0.17, 0.058], lid: '#8a4518' },
    ...{ say: 'Woof!', fluff: ['#a8612b', '#f0d3a0'] },
  },
  ram: {
    ...{ mesh: 'ram', len: 0.55, neck: 0.34, hose: 0.3, eyes: [0.098, 0.535, 0.175, 0.052], lid: '#3a2a2a' },
    ...{ say: 'Baaa!', fluff: ['#fff6e2', '#efe0c0'] },
  },
  rooster: {
    ...{ mesh: 'rooster', len: 0.58, neck: 0.5, hose: 0.8, eyes: [0.098, 0.562, 0.085, 0.045], lid: '#c4560d' },
    ...{ say: 'Peck!', fluff: ['#e8632f', '#ffb04a', '#c92a1e'] },
  },
  pig: {
    ...{ mesh: 'pig', len: 0.5, neck: 0.34, hose: 0.4, eyes: [0.115, 0.505, 0.185, 0.048], lid: '#e58a8c' },
    ...{ say: 'Oink!', fluff: ['#f59a98'] },
  },
  bell: { mesh: 'bell_hook', len: 0.9, neck: 0.75, hose: 0.3, say: 'DONG!' },
  pan: { mesh: 'pan', len: 1.0, neck: 0.42, hose: 0.25, say: 'Clang!' },
  rake: { mesh: 'rake', len: 1.06, neck: 0.85, hose: 0.35, say: 'Swish!' },
  plunger: { mesh: 'plunger', len: 0.9, neck: 0.62, hose: 0.5, say: 'Plop!' },
  teapot: { mesh: 'teapot', len: 0.6, hose: 0.1, say: 'Tea time!' },
  cactus: { mesh: 'cactus', len: 0.85, neck: 0.3, hose: 0.3, say: 'Prick!' },
  umbrella: { mesh: 'umbrella_stick', len: 0.95, hose: 0.1, say: 'Fwoomp!' },
  clock: { mesh: 'clock', len: 1.0, hose: 0.12, say: 'BONG!' },
  sewing: { mesh: 'sewing', len: 0.6, hose: 0, say: 'Takatak!' },
  balloons: { mesh: 'balloons', len: 0.95, hose: 0.5, say: 'Wheee!' },
  accordion: { mesh: 'accordion', len: 0.7, hose: 0.9, say: 'Wheeze!' },
};
/** How large, by level. */
export const SIZE = [1, 1, 1.17, 1.33] as const;
/** Stands on the ground below its seam. */
export const hangs = (id: PartId) => !!LOOKS[id].pair || id === 'pram';
