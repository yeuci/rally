import { Mesh, MeshInstance, PRIMITIVE_TRIANGLES, type Application, type StandardMaterial } from 'playcanvas';

/** A knitted ribbon along a line, arched a little so that the light catches it. Pure numbers; `Ribbon` uploads them. */

/** Points across. */
export const ACROSS = 5;
const SIDE = [-1, -0.7, 0, 0.7, 1] as const;
const ARCH = [0, 0.8, 1, 0.8, 0] as const;
const LEAN = [-0.8, -0.42, 0, 0.42, 0.8] as const;
/** Metres of scarf to one repeat of the pattern (scripts/sculpt/wool.py), for one this wide. */
export const REPEAT = 1.15;

export interface RibbonMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Rows written. */
  rows: number;
}
export const ribbonMesh = (most: number): RibbonMesh => ({
  positions: new Float32Array(most * ACROSS * 3),
  normals: new Float32Array(most * ACROSS * 3),
  uvs: new Float32Array(most * ACROSS * 2),
  rows: 0,
});

/** Lay it along `line` (x, y, z by turns, `n` points): `wide` across and `thick` in the middle. */
export function layRibbon(out: RibbonMesh, line: ArrayLike<number>, n: number, wide: number, thick: number) {
  const most = out.positions.length / (ACROSS * 3);
  const rows = Math.min(n, most);
  out.rows = rows;
  let [sx, sz] = [1, 0];
  let run = 0;
  for (let i = 0; i < rows; i++) {
    // The way it goes, from a little further off than the next points: folds are round, not spikes.
    const a = Math.max(0, i - 2) * 3;
    const b = Math.min(rows - 1, i + 2) * 3;
    const [x, y, z] = [line[i * 3]!, line[i * 3 + 1]!, line[i * 3 + 2]!];
    const [dx, dz] = [line[b]! - line[a]!, line[b + 2]! - line[a + 2]!];
    const l = Math.hypot(dx, dz);
    // Folded back on itself it has no way to go: keep the last.
    if (l > 1e-4) {
      // And where it does double back, it turns over step by step.
      const [tx, tz] = [-dz / l, dx / l];
      const k = i === 0 ? 1 : tx * sx + tz * sz > 0.6 ? 1 : 0.45;
      const [mx, mz] = [sx + (tx - sx) * k, sz + (tz - sz) * k];
      const m = Math.hypot(mx, mz);
      if (m > 1e-4) [sx, sz] = [mx / m, mz / m];
    }
    if (i) run += Math.hypot(x - line[i * 3 - 3]!, y - line[i * 3 - 2]!, z - line[i * 3 - 1]!);
    for (let k = 0; k < ACROSS; k++) {
      const p = (i * ACROSS + k) * 3;
      const s = SIDE[k]! * wide * 0.5;
      out.positions[p] = x + sx * s;
      out.positions[p + 1] = y + ARCH[k]! * thick;
      out.positions[p + 2] = z + sz * s;
      const lean = LEAN[k]!;
      const up = Math.sqrt(1 - lean * lean);
      out.normals[p] = sx * lean;
      out.normals[p + 1] = up;
      out.normals[p + 2] = sz * lean;
      const q = (i * ACROSS + k) * 2;
      out.uvs[q] = SIDE[k]! * 0.5 + 0.5;
      out.uvs[q + 1] = run / REPEAT;
    }
  }
}

/** A curve through the points of a scarf (x, z by turns): `cuts` pieces from one to the next. Returns how many points. */
export function smooth(at: readonly number[], cuts: number, out: number[]): number {
  const n = at.length / 2;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const c = (j: number, o: number) => at[Math.max(0, Math.min(n - 1, j)) * 2 + o]!;
    const last = i === n - 1;
    for (let q = 0; q < (last ? 1 : cuts); q++) {
      const t = q / cuts;
      for (let o = 0; o < 2; o++) {
        const [p0, p1, p2, p3] = [c(i - 1, o), c(i, o), c(i + 1, o), c(i + 2, o)];
        out[k * 2 + o] =
          0.5 *
          (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3);
      }
      k++;
    }
  }
  return k;
}

/** One on screen, drawn anew in every frame. */
export class Ribbon {
  readonly instance: MeshInstance;
  private readonly mesh: Mesh;
  private readonly data: RibbonMesh;

  constructor(app: Application, material: StandardMaterial, most: number) {
    this.data = ribbonMesh(most);
    this.mesh = new Mesh(app.graphicsDevice);
    this.mesh.clear(true, false, most * ACROSS, (most - 1) * (ACROSS - 1) * 6);
    const index = new Uint16Array((most - 1) * (ACROSS - 1) * 6);
    for (let i = 0, p = 0; i < most - 1; i++)
      for (let k = 0; k < ACROSS - 1; k++) {
        const a = i * ACROSS + k;
        for (const v of [a, a + 1, a + ACROSS, a + 1, a + ACROSS + 1, a + ACROSS]) index[p++] = v;
      }
    this.mesh.setIndices(index);
    // The mesh instance reads which streams there are when it is made.
    this.upload(most);
    this.instance = new MeshInstance(this.mesh, material);
    // It is where its points are, not where its bounds were.
    this.instance.cull = false;
    this.instance.visible = false;
  }
  draw(line: ArrayLike<number>, n: number, wide: number, thick: number) {
    this.instance.visible = n > 1;
    if (n < 2) return;
    layRibbon(this.data, line, n, wide, thick);
    this.upload(this.data.rows);
    this.mesh.primitive[0]!.count = (this.data.rows - 1) * (ACROSS - 1) * 6;
  }
  private upload(rows: number) {
    const { positions, normals, uvs } = this.data;
    const n = rows * ACROSS;
    this.mesh.setPositions(positions, 3, n);
    this.mesh.setNormals(normals, 3, n);
    this.mesh.setUvs(0, uvs, 2, n);
    this.mesh.update(PRIMITIVE_TRIANGLES, false);
  }
}
