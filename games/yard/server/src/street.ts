import { BODY, CELL, GARDEN, ISLAND, KERB, VERGE } from './constants.ts';

/**
 * The cul-de-sac: a turning circle with an island in the middle, and the gardens round it like slices of a cake, so that
 * everybody has two neighbours. Garden 0 is towards us (+z), then on towards +x. Ground is counted in square cells.
 */

/** Headings: 0 = right (+x), then round by +z. Rounded, since no two engines agree on the last bit of a sine. */
export const TURN = 1024;
export const DIR: readonly (readonly [number, number])[] = Array.from({ length: TURN }, (_, i) => {
  const a = (i / TURN) * Math.PI * 2;
  return [Math.round(Math.cos(a) * 1e5) / 1e5, Math.round(Math.sin(a) * 1e5) / 1e5] as const;
});
export const wrap = (d: number) => ((Math.round(d) % TURN) + TURN) % TURN;
export const dirOf = (x: number, z: number) => wrap((Math.atan2(z, x) / (Math.PI * 2)) * TURN);
/** From one heading to another the short way, −TURN/2 … TURN/2. */
export const between = (from: number, to: number) => ((to - from + TURN * 1.5) % TURN) - TURN / 2;

/** Where the gardens end, for so many of them. */
export const rimOf = (gardens: number) => Math.sqrt(KERB * KERB + (GARDEN * gardens) / Math.PI);
/** The way from the middle through garden `i` of `n`. */
export const middleOf = (i: number, n: number) => wrap(TURN / 4 - (i * TURN) / n);

/** Whole numbers in, the same number in [0, 1) out, on every phone. */
export function chance(seed: number, a: number, b: number, c = 0): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Whose a cell is: a garden by number, or one of these. */
export const ROAD = 254;
export const NOWHERE = 255;

/** The ground for `gardens` gardens. */
export class Ground {
  readonly gardens: number;
  readonly rim: number;
  /** Cells to a side of the square all of it fits in. */
  readonly side: number;
  /** Whose each cell is. */
  readonly owner: Uint8Array;
  /** Every cell there is, and how many each garden has. */
  readonly cells: Uint16Array;
  readonly size: readonly number[];

  constructor(gardens: number) {
    this.gardens = gardens;
    this.rim = rimOf(gardens);
    const half = Math.ceil(this.rim / CELL);
    this.side = half * 2;
    this.owner = new Uint8Array(this.side * this.side).fill(NOWHERE);
    const cells: number[] = [];
    const size = Array.from({ length: gardens }, () => 0);
    for (let j = 0; j < this.side; j++)
      for (let i = 0; i < this.side; i++) {
        const [x, z] = [(i + 0.5 - half) * CELL, (j + 0.5 - half) * CELL];
        const r2 = x * x + z * z;
        if (r2 >= this.rim * this.rim || r2 < ISLAND * ISLAND) continue;
        const n = j * this.side + i;
        cells.push(n);
        const g = r2 < KERB * KERB ? ROAD : this.garden(x, z);
        this.owner[n] = g;
        if (g !== ROAD) size[g]!++;
      }
    this.cells = Uint16Array.from(cells);
    this.size = size;
  }

  /** In whose slice of the cake a place is. */
  garden(x: number, z: number): number {
    const a = (Math.PI / 2 - Math.atan2(z, x)) / (Math.PI * 2);
    return ((Math.round(a * this.gardens) % this.gardens) + this.gardens) % this.gardens;
  }
  /** The cell a place is on, −1 = none. */
  cell(x: number, z: number): number {
    const half = this.side / 2;
    const i = Math.floor(x / CELL) + half;
    const j = Math.floor(z / CELL) + half;
    if (i < 0 || j < 0 || i >= this.side || j >= this.side) return -1;
    const n = j * this.side + i;
    return this.owner[n] === NOWHERE ? -1 : n;
  }
  /** The middle of a cell. */
  place(n: number): { x: number; z: number } {
    const half = this.side / 2;
    return { x: ((n % this.side) + 0.5 - half) * CELL, z: (Math.floor(n / this.side) + 0.5 - half) * CELL };
  }
  /** The nearest place where snow can lie: off the island, and not over the rim. */
  onto(x: number, z: number): [number, number] {
    const r = Math.sqrt(x * x + z * z);
    const [lo, hi] = [ISLAND + CELL * 0.75, this.rim - CELL * 0.75];
    if (r >= lo && r <= hi) return [x, z];
    if (r < 1e-6) return [lo, 0];
    const k = (r < lo ? lo : hi) / r;
    return [x * k, z * k];
  }
  /** Where a plough can be: round the island, and not in the houses. */
  around(x: number, z: number): [number, number] {
    const r = Math.sqrt(x * x + z * z);
    const [lo, hi] = [ISLAND + BODY, this.rim + VERGE];
    if (r >= lo && r <= hi) return [x, z];
    if (r < 1e-6) return [lo, 0];
    const k = (r < lo ? lo : hi) / r;
    return [x * k, z * k];
  }
}

const grounds = new Map<number, Ground>();
export function groundFor(gardens: number): Ground {
  let g = grounds.get(gardens);
  if (!g) grounds.set(gardens, (g = new Ground(gardens)));
  return g;
}
