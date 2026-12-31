import { BALL, KERB } from './constants.ts';
import { type Hole, type Point, inArea, inOutline, isWet } from './holes.ts';

/** How far it is to the cup from anywhere on a hole, the way a ball has to go: for the bots, and for the tests. */

const CELL = 0.25;

export class Route {
  private readonly x0: number;
  private readonly z0: number;
  private readonly w: number;
  private readonly h: number;
  private readonly far: Float32Array;

  constructor(hole: Hole, cup: Point) {
    const xs = hole.outline.map((p) => p[0]);
    const zs = hole.outline.map((p) => p[1]);
    this.x0 = Math.min(...xs);
    this.z0 = Math.min(...zs);
    this.w = Math.ceil((Math.max(...xs) - this.x0) / CELL) + 1;
    this.h = Math.ceil((Math.max(...zs) - this.z0) / CELL) + 1;
    const { w, h } = this;
    const open = new Uint8Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) open[j * w + i] = free(hole, this.x0 + i * CELL, this.z0 + j * CELL) ? 1 : 0;
    const far = new Float32Array(w * h).fill(Infinity);
    const start = this.cell(cup[0], cup[1]);
    far[start] = 0;
    // Shortest ways first: buckets by distance.
    const buckets: number[][] = [[start]];
    for (let k = 0; k < buckets.length; k++) {
      for (const at of buckets[k] ?? []) {
        if (Math.floor(far[at]! / CELL) < k) continue;
        const i = at % w;
        const j = (at - i) / w;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const [a, b] = [i + di, j + dj];
            if (a < 0 || b < 0 || a >= w || b >= h) continue;
            const next = b * w + a;
            if (!open[next]) continue;
            const d = far[at]! + (di && dj ? Math.SQRT2 : 1) * CELL;
            if (d >= far[next]! - 1e-6) continue;
            far[next] = d;
            (buckets[Math.floor(d / CELL)] ??= []).push(next);
          }
      }
    }
    this.far = far;
  }

  private cell(x: number, z: number) {
    const i = Math.min(this.w - 1, Math.max(0, Math.round((x - this.x0) / CELL)));
    const j = Math.min(this.h - 1, Math.max(0, Math.round((z - this.z0) / CELL)));
    return j * this.w + i;
  }

  /** The way to the cup from there; from beside the grass, the nearest way. */
  from(x: number, z: number): number {
    const at = this.cell(x, z);
    if (this.far[at]! < Infinity) return this.far[at]!;
    let best = Infinity;
    for (let r = 1; r < 5 && best === Infinity; r++)
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          const d = this.far[this.cell(x + i * CELL, z + j * CELL)]!;
          if (d < best) best = d + r * CELL;
        }
    return best;
  }

  /** The way itself, as places `every` cells apart, the cup last. */
  path(x: number, z: number, every = 4): Point[] {
    const out: Point[] = [];
    let at = this.cell(x, z);
    for (let n = 0; n < 4000 && this.far[at]! > 0; n++) {
      const i = at % this.w;
      const j = (at - i) / this.w;
      let next = at;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const [a, b] = [i + di, j + dj];
          if (a < 0 || b < 0 || a >= this.w || b >= this.h) continue;
          if (this.far[b * this.w + a]! < this.far[next]!) next = b * this.w + a;
        }
      if (next === at) break;
      at = next;
      if (n % every === every - 1) out.push([this.x0 + (at % this.w) * CELL, this.z0 + Math.floor(at / this.w) * CELL]);
    }
    return out;
  }
}

/** Room for a ball there: on the grass, dry, and clear of everything that stands still. */
function free(hole: Hole, x: number, z: number): boolean {
  if (!inOutline(x, z, hole.outline)) return false;
  const { outline } = hole;
  const gap = BALL + KERB;
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i]!;
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
    if ((x - ax - t * (bx - ax)) ** 2 + (z - az - t * (bz - az)) ** 2 < gap * gap) return false;
  }
  for (const [bx, bz, w, d] of hole.blocks) if (inArea(x, z, [bx, bz, w + 2 * BALL, d + 2 * BALL])) return false;
  for (const [px, pz, r] of hole.posts) if ((x - px) ** 2 + (z - pz) ** 2 < (r + BALL) ** 2) return false;
  if (hole.spinner && (x - hole.spinner.x) ** 2 + (z - hole.spinner.z) ** 2 < 0.36) return false;
  // A ball in the water's edge is in the water.
  for (const [dx, dz] of [
    [0, 0],
    [0.15, 0],
    [-0.15, 0],
    [0, 0.15],
    [0, -0.15],
  ] as const)
    if (isWet(hole, x + dx, z + dz)) return false;
  return true;
}
