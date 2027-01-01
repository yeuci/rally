import { type Application, Mesh, PRIMITIVE_TRIANGLES, Vec3, calculateNormals } from 'playcanvas';

/** The few shapes that are sums rather than sculptures. */

type Points = number[];
function make(app: Application, points: Points, index: number[], uvs?: number[], normals?: number[]): Mesh {
  const mesh = new Mesh(app.graphicsDevice);
  mesh.setPositions(points);
  mesh.setNormals(normals ?? calculateNormals(points, index));
  if (uvs) mesh.setUvs(0, uvs);
  mesh.setIndices(index);
  mesh.update(PRIMITIVE_TRIANGLES);
  return mesh;
}

/** A ball of radius 1; its v runs from 0 where it looks, along z, to 1 behind. */
export function eyeball(app: Application, around = 22, down = 16): Mesh {
  const [points, uvs, index]: number[][] = [[], [], []];
  for (let j = 0; j <= down; j++) {
    // Closer together in front, where the pupil is.
    const th = (j / down) ** 1.25 * Math.PI;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      points!.push(Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a), Math.cos(th));
      uvs!.push(i / around, th / Math.PI);
    }
  }
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i;
      const b = a + around + 1;
      index!.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return make(app, points!, index!, uvs, points);
}
/** The upper half of a slightly larger ball, with an inside. */
export function eyelid(app: Application, around = 20, down = 7): Mesh {
  const [points, normals, index]: number[][] = [[], [], []];
  for (const [r, out] of [
    [1.08, 1],
    [1.035, -1],
  ] as const) {
    const first = points!.length / 3;
    for (let j = 0; j <= down; j++) {
      const th = (j / down) * (Math.PI / 2);
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2;
        const n = [Math.sin(th) * Math.sin(a), Math.cos(th), Math.sin(th) * Math.cos(a)];
        points!.push(...n.map((v) => v * r));
        normals!.push(...n.map((v) => v * out));
      }
    }
    for (let j = 0; j < down; j++) {
      for (let i = 0; i < around; i++) {
        const a = first + j * (around + 1) + i;
        const b = a + around + 1;
        if (out > 0) index!.push(a, b, a + 1, b, b + 1, a + 1);
        else index!.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  // Its rim.
  const ring = (k: number) => k * (down + 1) * (around + 1) + down * (around + 1);
  for (let i = 0; i < around; i++) {
    const [a, b] = [ring(0) + i, ring(1) + i];
    index!.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return make(app, points!, index!, undefined, normals);
}

/** A rounded rod from a to b. */
function rod(points: Points, index: number[], a: Vec3, b: Vec3, r: number, sides = 6) {
  const along = new Vec3().sub2(b, a).normalize();
  const u = new Vec3().cross(along, Math.abs(along.z) > 0.9 ? Vec3.UP : Vec3.BACK).normalize();
  const w = new Vec3().cross(along, u);
  const first = points.length / 3;
  const rings = [
    [a, -0.9, 0.35],
    [a, -0.5, 0.85],
    [a, 0.2, 1],
    [b, -0.2, 1],
    [b, 0.5, 0.85],
    [b, 0.9, 0.35],
  ] as const;
  for (const [at, off, k] of rings) {
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(t) * r * k, Math.sin(t) * r * k];
      points.push(
        at.x + along.x * off * r + u.x * c + w.x * s,
        at.y + along.y * off * r + u.y * c + w.y * s,
        at.z + along.z * off * r + u.z * c + w.z * s,
      );
    }
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < sides; i++) {
      const [p, q] = [first + j * sides + i, first + j * sides + ((i + 1) % sides)];
      index.push(p, q, p + sides, q, q + sides, p + sides);
    }
  }
}
/** One cross-stitch, standing in front of the cloth. */
export function crossStitch(app: Application): Mesh {
  const [points, index]: number[][] = [[], []];
  for (const q of [-1, 1]) {
    const [x, y] = [Math.sin(0.62) * 0.088 * q, Math.cos(0.62) * 0.088];
    rod(points!, index!, new Vec3(-x, -y, 0.012), new Vec3(x, y, 0.012), 0.0175);
  }
  return make(app, points!, index!);
}

/** Turned round y from (radius, height) points. */
export function lathe(app: Application, profile: readonly (readonly [number, number])[], steps = 16): Mesh {
  const [points, index]: number[][] = [[], []];
  for (const [r, h] of profile)
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      points!.push(Math.cos(a) * r, h, Math.sin(a) * r);
    }
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < steps; i++) {
      const [p, q] = [j * steps + i, j * steps + ((i + 1) % steps)];
      index!.push(p, p + steps, q, q, p + steps, q + steps);
    }
  }
  return make(app, points!, index!);
}
export const button = (app: Application) =>
  lathe(
    app,
    [
      [0.001, 0.006],
      [0.04, 0.006],
      [0.046, 0.016],
      [0.06, 0.016],
      [0.068, 0],
      [0.06, -0.014],
      [0.001, -0.014],
    ].map(([r, h]) => [r! * 1.05, h!] as const),
  );

/** Two wings; it flaps by getting narrow. */
export function moth(app: Application): Mesh {
  const [points, index]: number[][] = [[], []];
  const wing: [number, number][] = [
    [0, 0.05],
    [0.05, 0.13],
    [0.13, 0.17],
    [0.19, 0.14],
    [0.19, 0.05],
    [0.14, 0],
    [0.12, -0.06],
    [0.07, -0.1],
    [0, -0.06],
  ];
  for (const q of [-1, 1]) {
    const first = points!.length / 3;
    for (const [x, y] of wing) points!.push(x * q, y, x * 0.25);
    for (let i = 1; i < wing.length - 1; i++) {
      // Both sides of it.
      index!.push(first, first + i, first + i + 1, first, first + i + 1, first + i);
    }
  }
  const normals = points!.map((_, i) => (i % 3 === 2 ? 1 : 0));
  return make(app, points!, index!, undefined, normals);
}
