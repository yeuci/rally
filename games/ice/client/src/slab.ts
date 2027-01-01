import { CELL, DEEP, GX, GZ, WIDE } from '@rally/game-ice-server';

/**
 * The shape of a piece of ice, made of its cells: a smooth outline, a rounded edge and a side that goes down into the
 * water. Pure; the scene hands the numbers to the GPU.
 */

export interface Shape {
  positions: number[];
  normals: number[];
  /** Across and along the ice, one unit each: the picture is laid out by the material. */
  uvs: number[];
  /** RGBA, 0 … 255. */
  colors: number[];
  indices: number[];
}

const NX = GX + 1;
const NZ = GZ + 1;
/** How thick the ice looks, and how round its edge is. */
export const THICK = 0.55;
const BEVEL = 0.07;
const TOP = [255, 255, 255, 255];
const RIM = [214, 240, 252, 255];
const FOOT = [96, 190, 222, 255];

/** How much ice there is round every corner of the grid, 0 … 1. `soft`: how often it is smoothed over. */
export function corners(has: (cell: number) => boolean, soft = 2): Float32Array {
  let v: Float32Array = new Float32Array(NX * NZ);
  for (let j = 0; j < GZ; j++)
    for (let i = 0; i < GX; i++) {
      if (!has(j * GX + i)) continue;
      const n = j * NX + i;
      for (const q of [n, n + 1, n + NX, n + NX + 1]) v[q]! += 0.25;
    }
  for (let k = 0; k < soft; k++) {
    const next = new Float32Array(NX * NZ);
    for (let j = 1; j < NZ - 1; j++)
      for (let i = 1; i < NX - 1; i++) {
        const n = j * NX + i;
        next[n] = v[n]! * 0.5 + (v[n - 1]! + v[n + 1]! + v[n - NX]! + v[n + NX]!) * 0.125;
      }
    v = next;
  }
  return v;
}

/** The slab over `cells`, its origin at (x0, z0). */
export function slab(has: (cell: number) => boolean, x0 = 0, z0 = 0): Shape {
  const v = corners(has);
  const out: Shape = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
  const put = (x: number, y: number, z: number, n: readonly [number, number, number], c: readonly number[]) => {
    out.positions.push(x - x0, y, z - z0);
    out.normals.push(...n);
    out.uvs.push(x, z);
    out.colors.push(...c);
    return out.positions.length / 3 - 1;
  };
  const UP = [0, 1, 0] as const;
  const X = (i: number) => i * CELL - WIDE / 2;
  const Z = (j: number) => j * CELL - DEEP / 2;
  const at = new Map<number, number>();
  /** On the outline: where, which way is out, and the three vertices below it. */
  const rim = new Map<number, { x: number; z: number; nx: number; nz: number; down?: [number, number, number] }>();

  const corner = (n: number) => {
    let q = at.get(n);
    if (q === undefined) at.set(n, (q = put(X(n % NX), 0, Z(Math.floor(n / NX)), UP, TOP)));
    return q;
  };
  const slope = (n: number, step: number) => (v[n + step] ?? 0) - (v[n - step] ?? 0);
  /** Where the outline crosses the line from corner `a` to `b`; the key tells it from all others. */
  const cross = (a: number, b: number) => {
    const key = NX * NZ + Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
    let q = at.get(key);
    if (q !== undefined) return q;
    const t = (0.5 - v[a]!) / (v[b]! - v[a]!);
    const x = X(a % NX) + (X(b % NX) - X(a % NX)) * t;
    const z = Z(Math.floor(a / NX)) + (Z(Math.floor(b / NX)) - Z(Math.floor(a / NX))) * t;
    let nx = -(slope(a, 1) * (1 - t) + slope(b, 1) * t);
    let nz = -(slope(a, NX) * (1 - t) + slope(b, NX) * t);
    const l = Math.hypot(nx, nz) || 1;
    [nx, nz] = [nx / l, nz / l];
    at.set(key, (q = put(x, 0, z, UP, TOP)));
    rim.set(q, { x, z, nx, nz });
    return q;
  };
  const below = (q: number) => {
    const r = rim.get(q)!;
    const { x, z, nx, nz } = r;
    const [ox, oz] = [x + nx * BEVEL, z + nz * BEVEL];
    return (r.down ??= [
      put(x, 0, z, [nx * 0.45, 0.89, nz * 0.45], TOP),
      put(ox, -BEVEL, oz, [nx * 0.92, 0.39, nz * 0.92], RIM),
      put(ox, -THICK, oz, [nx, 0, nz], FOOT),
    ]);
  };

  for (let j = 0; j < GZ; j++)
    for (let i = 0; i < GX; i++) {
      const n = j * NX + i;
      const ring = [n, n + 1, n + NX + 1, n + NX];
      const inside = ring.map((q) => v[q]! > 0.5);
      if (!inside.includes(true)) continue;
      const poly: number[] = [];
      for (let k = 0; k < 4; k++) {
        const l = (k + 1) % 4;
        if (inside[k]) poly.push(corner(ring[k]!));
        if (inside[k] !== inside[l]) poly.push(cross(ring[k]!, ring[l]!));
      }
      // Seen from above the ring runs clockwise: the other way round faces up.
      for (let k = 2; k < poly.length; k++) out.indices.push(poly[0]!, poly[k]!, poly[k - 1]!);
      for (let k = 0; k < poly.length; k++) {
        const [a, b] = [poly[k]!, poly[(k + 1) % poly.length]!];
        if (!rim.has(a) || !rim.has(b) || a === b) continue;
        const [p, q] = [below(a), below(b)];
        for (const [u, d] of [
          [0, 1],
          [1, 2],
        ] as const)
          out.indices.push(p[u]!, q[u]!, q[d]!, p[u]!, q[d]!, p[d]!);
      }
    }
  return out;
}
