import {
  BODY,
  CELL,
  CRUMB,
  DEEP,
  DRIFT,
  DRIFT_FRAMES,
  FRAME_HZ,
  GAP,
  GAP_FRAMES,
  GX,
  GZ,
  HEAL,
  SHORE_X,
  SHORE_Z,
  THAW_BITE,
  THAW_EVERY,
  THAW_FROM,
  THAW_LEAVES,
  WIDE,
} from './constants.ts';

/**
 * The ice itself: a grid of cells, what stands on it, and the pieces that came off. It follows from the seed, the
 * frame and the list of pieces alone, by nothing but sums, products and roots: every phone gets the same.
 */

/** Whole numbers in, the same number in [0, 1) out, on every phone. */
export function chance(seed: number, a: number, b: number, c = 0): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export const DIRS = 64;
/** The ways one can go: 0 = right (+x), then round by +z. Rounded, since no two engines agree on the last bit of a sine. */
export const DIR: readonly (readonly [number, number])[] = Array.from({ length: DIRS }, (_, i) => {
  const a = (i / DIRS) * Math.PI * 2;
  return [Math.round(Math.cos(a) * 1e4) / 1e4, Math.round(Math.sin(a) * 1e4) / 1e4] as const;
});
export const dirOf = (x: number, z: number) => (Math.round((Math.atan2(z, x) / (Math.PI * 2)) * DIRS) + DIRS) % DIRS;

export const cellAt = (x: number, z: number): number => {
  const i = Math.floor((x + WIDE / 2) / CELL);
  const j = Math.floor((z + DEEP / 2) / CELL);
  return i < 0 || j < 0 || i >= GX || j >= GZ ? -1 : j * GX + i;
};
export const cellX = (n: number) => ((n % GX) + 0.5) * CELL - WIDE / 2;
export const cellZ = (n: number) => (Math.floor(n / GX) + 0.5) * CELL - DEEP / 2;

export type ThingKind = 'igloo' | 'tent' | 'snowman' | 'fir';
/** How much room each takes up. */
const THINGS: readonly (readonly [ThingKind, number])[] = [
  ['igloo', 0.95],
  ['tent', 0.8],
  ['snowman', 0.42],
  ['fir', 0.34],
  ['fir', 0.34],
  ['fir', 0.34],
];
/** Something solid. It floats away with the ice it stands on. */
export interface Thing {
  kind: ThingKind;
  x: number;
  z: number;
  r: number;
  turn: number;
}

/** A piece that came off. */
export interface Floe {
  id: number;
  /** The frame it came off in. */
  at: number;
  /** Who made the last cut; '' = the sun. */
  by: string;
  cells: readonly number[];
  /** Its middle, and the way it floats. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Server only: how many went under with it. */
  sunk: number;
}
/** How far a piece has floated `frames` after it came off. */
export function drifted(frames: number): number {
  const t = Math.max(0, frames);
  // The crack opens with a jolt; then it gathers way for a while.
  const jolt = (Math.min(t, GAP_FRAMES) / GAP_FRAMES) * GAP;
  const slow = Math.min(t, DRIFT_FRAMES);
  return jolt + ((slow * slow) / (2 * DRIFT_FRAMES) + Math.max(0, t - DRIFT_FRAMES)) * (DRIFT / FRAME_HZ);
}

/** Cells as text: runs of neighbours, `start.length`, in base 36. */
export function pack(cells: readonly number[]): string {
  const sorted = [...cells].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let n = 1;
    while (sorted[i + n] === sorted[i]! + n) n++;
    out.push(`${sorted[i]!.toString(36)}.${n.toString(36)}`);
    i += n;
  }
  return out.join(' ');
}
export function unpack(text: string): number[] {
  const out: number[] = [];
  for (const run of text ? text.split(' ') : []) {
    const [start, n] = run.split('.').map((v) => parseInt(v, 36));
    for (let i = 0; i < n!; i++) out.push(start! + i);
  }
  return out;
}

const SIDES = [-1, 1, -GX, GX] as const;
/** The cells next to one, by their sides. The outermost ring of the grid is always water, so none is out of it. */
const next = (n: number, k: number) => n + SIDES[k]!;

export class Field {
  readonly seed: number;
  readonly goAt: number;
  /** 1 = ice. */
  readonly ice = new Uint8Array(GX * GZ);
  readonly things: Thing[] = [];
  readonly floes: Floe[] = [];
  /** Cells of ice left, and bites the sun has taken. */
  mass = 0;
  bites = 0;
  /** Goes up whenever some of it goes. */
  version = 0;
  /** Where the middle of what is left was when it last changed. */
  cx = 0;
  cz = 0;
  /** The frame each cell was last cut in, 0 = never, and by whom (server only). */
  readonly cut = new Uint32Array(GX * GZ);
  readonly cutter: string[] = [];
  private readonly mark = new Uint16Array(GX * GZ);
  private readonly stack = new Int32Array(GX * GZ);

  constructor(seed: number, goAt: number) {
    this.seed = seed >>> 0;
    this.goAt = goAt;
    for (let n = 0; n < this.ice.length; n++) this.ice[n] = this.within(cellX(n), cellZ(n)) ? 1 : 0;
    // Should the sea have cut it in two: only the larger part was ever there.
    const [main, ...rest] = this.pieces(0);
    for (const cells of rest) for (const n of cells) this.ice[n] = 0;
    this.mass = main!.length;
    this.centre();
    this.furnish();
  }

  /** Whether the sea has left this spot: an oval with bays. */
  private within(x: number, z: number): boolean {
    if (Math.abs(x) > WIDE / 2 - CELL || Math.abs(z) > DEEP / 2 - CELL) return false;
    const [ax, az] = [Math.abs(x) / SHORE_X, Math.abs(z) / SHORE_Z];
    // Soft noise, a knot every two units.
    const [u, v] = [(x + 8) / 2, (z + 10) / 2];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const ease = (t: number) => t * t * (3 - 2 * t);
    const [fu, fv] = [ease(u - i), ease(v - j)];
    const knot = (a: number, b: number) => chance(this.seed, a, b, 500);
    const top = knot(i, j) * (1 - fu) + knot(i + 1, j) * fu;
    const low = knot(i, j + 1) * (1 - fu) + knot(i + 1, j + 1) * fu;
    return ax * ax * ax + az * az * az < 0.78 + (top * (1 - fv) + low * fv) * 0.34;
  }

  private furnish() {
    THINGS.forEach(([kind, r], k) => {
      for (let t = 0; t < 40; t++) {
        const x = (chance(this.seed, k, t, 1) * 2 - 1) * (SHORE_X - 1);
        const z = (chance(this.seed, k, t, 2) * 2 - 1) * (SHORE_Z - 1);
        // Near the shore, where they are in nobody's way at the start.
        const far = (x * x) / (SHORE_X * SHORE_X) + (z * z) / (SHORE_Z * SHORE_Z);
        if (far < 0.42 || !this.clear(x, z, r)) continue;
        if (this.things.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + r + 1.1)) continue;
        this.things.push({ kind, x, z, r, turn: chance(this.seed, k, t, 3) });
        return;
      }
    });
  }
  /** Ice all round. */
  clear(x: number, z: number, r: number): boolean {
    for (let i = 0; i < 8; i++) {
      const d = DIR[i * 8]!;
      if (!this.on(x + d[0] * r, z + d[1] * r)) return false;
    }
    return this.on(x, z);
  }
  on(x: number, z: number): boolean {
    const n = cellAt(x, z);
    return n >= 0 && this.ice[n] === 1;
  }
  /** Whether a thing is still there. */
  stands(t: Thing): boolean {
    return this.on(t.x, t.z);
  }
  /** Out of whatever stands there. */
  around(x: number, z: number): [number, number] {
    for (const t of this.things) {
      const [dx, dz] = [x - t.x, z - t.z];
      const near = t.r + BODY;
      const d2 = dx * dx + dz * dz;
      if (d2 >= near * near || d2 < 1e-9 || !this.stands(t)) continue;
      const d = Math.sqrt(d2);
      x = t.x + (dx / d) * near;
      z = t.z + (dz / d) * near;
    }
    return [x, z];
  }

  // --- sawing ----------------------------------------------------------------------------------------------------
  /** Whether a cell was cut and has not frozen over yet. */
  open(n: number, frame: number): boolean {
    const at = this.cut[n]!;
    return at > 0 && frame - at < HEAL;
  }
  saw(x0: number, z0: number, x1: number, z1: number, frame: number, by: string) {
    const steps = Math.max(1, Math.ceil((Math.hypot(x1 - x0, z1 - z0) / CELL) * 4));
    for (let i = 0; i <= steps; i++) {
      const n = cellAt(x0 + ((x1 - x0) * i) / steps, z0 + ((z1 - z0) * i) / steps);
      if (n < 0 || !this.ice[n]) continue;
      this.cut[n] = frame;
      this.cutter[n] = by;
    }
  }
  /** What hangs together, the largest first; `frame` > 0: cuts keep apart. */
  private pieces(frame: number): number[][] {
    const { ice, mark, stack } = this;
    mark.fill(0);
    const list: number[][] = [];
    for (let s = 0; s < ice.length; s++) {
      if (!ice[s] || mark[s] || (frame && this.open(s, frame))) continue;
      const id = list.length + 1;
      const cells: number[] = [];
      let top = 0;
      stack[top++] = s;
      mark[s] = id;
      while (top) {
        const n = stack[--top]!;
        cells.push(n);
        for (let k = 0; k < 4; k++) {
          const q = next(n, k);
          if (!ice[q] || mark[q] || (frame && this.open(q, frame))) continue;
          mark[q] = id;
          stack[top++] = q;
        }
      }
      list.push(cells);
    }
    return list.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  }
  /** Break off whatever no longer hangs on the largest piece. Returns what came off. */
  split(frame: number): Floe[] {
    const [main, ...rest] = this.pieces(frame);
    if (!main || !rest.length) return [];
    const out: Floe[] = [];
    // Slush: a few cells where cuts cross, or a sliver between two next to each other. Nobody would see such a hole,
    // so they stay until the cuts have frozen over. Only what has water all round it goes.
    const id = (cells: number[]) => this.mark[cells[0]!]!;
    const body = (cells: number[]) => cells.some((n) => SIDES.every((_, k) => this.mark[next(n, k)] === id(cells)));
    const whole = rest.filter(body);
    const held = (n: number) => SIDES.some((_, k) => this.ice[next(n, k)] && this.open(next(n, k), frame));
    const slush = rest.filter((cells) => !body(cells) && !cells.some(held)).flat();
    for (const cells of slush.length ? [...whole, slush] : whole) {
      // The cut goes with the piece, and whoever made the last of it gets the credit.
      const all = new Set(cells);
      let last = 0;
      let by = '';
      for (const n of cells)
        for (let k = 0; k < 8; k++) {
          const q = k < 4 ? next(n, k) : n + [-GX - 1, -GX + 1, GX - 1, GX + 1][k - 4]!;
          if (!this.ice[q] || !this.open(q, frame)) continue;
          all.add(q);
          if (this.cut[q]! <= last) continue;
          last = this.cut[q]!;
          by = this.cutter[q] ?? '';
        }
      out.push(this.breakOff([...all], frame, by));
    }
    return out;
  }
  private take(cells: readonly number[]) {
    for (const n of cells) {
      this.mass -= this.ice[n]!;
      this.ice[n] = 0;
      this.cut[n] = 0;
    }
    this.version++;
  }
  /** Take a piece out. On a page: one the server has told of. */
  breakOff(cells: readonly number[], at: number, by: string): Floe {
    this.take(cells);
    this.centre();
    let [x, z] = [0, 0];
    // The same order on both sides, for the same sum.
    const sorted = [...cells].sort((a, b) => a - b);
    for (const n of sorted) {
      x += cellX(n);
      z += cellZ(n);
    }
    x /= sorted.length;
    z /= sorted.length;
    const [dx, dz] = [x - this.cx, z - this.cz];
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    const floe = { id: this.floes.length, at, by, cells: sorted, x, z, dx: dx / d, dz: dz / d, sunk: 0 };
    this.floes.push(floe);
    return floe;
  }
  private centre() {
    let [x, z, n] = [0, 0, 0];
    for (let i = 0; i < this.ice.length; i++)
      if (this.ice[i]) {
        x += cellX(i);
        z += cellZ(i);
        n++;
      }
    this.cx = n ? x / n : 0;
    this.cz = n ? z / n : 0;
  }

  // --- the sun ---------------------------------------------------------------------------------------------------
  /** When it takes its `k`th bite. */
  biteAt(k: number): number {
    return this.goAt + THAW_FROM + k * THAW_EVERY;
  }
  /** Every bite up to this frame. Returns whether there was one. */
  thaw(frame: number): boolean {
    let any = false;
    for (; this.biteAt(this.bites) <= frame; this.bites++) {
      if (this.mass <= THAW_LEAVES) continue;
      const gone: number[] = [];
      for (let n = 0; n < this.ice.length; n++) {
        if (!this.ice[n] || chance(this.seed, n, this.bites, 7) > THAW_BITE) continue;
        for (let k = 0; k < 4; k++)
          if (!this.ice[next(n, k)]) {
            gone.push(n);
            break;
          }
      }
      this.take(gone);
      any = true;
    }
    return any;
  }
  /** Too small to stand on once it is off. */
  static crumbles(floe: Floe): boolean {
    return floe.cells.length < CRUMB;
  }
}
