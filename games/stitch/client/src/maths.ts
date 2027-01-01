import { type Quat, Vec3 } from 'playcanvas';

/** Small sums the whole game shares. Angles are radians. */

export const DEG = 180 / Math.PI;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ease = (t: number) => t * t * (3 - 2 * t);
/** How far to go in `dt` when one goes `rate` of the way in a second, whatever the frame rate. */
export const toward = (dt: number, rate: number) => 1 - Math.exp(-rate * dt);

export const X = new Vec3(1, 0, 0);
export const Y = new Vec3(0, 1, 0);
export const Z = new Vec3(0, 0, 1);

export const turnAbout = (out: Quat, axis: Vec3, angle: number) => out.setFromAxisAngle(axis, angle * DEG);
/** About its own x, then its own y, then its own z. */
export function euler(out: Quat, x: number, y: number, z: number): Quat {
  const [cx, cy, cz] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)];
  const [sx, sy, sz] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)];
  return out.set(
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  );
}
/** The turn whose y looks along `dir`, and its z as far towards the viewer as that allows. */
export function growing(out: Quat, dir: readonly [number, number, number]): Quat {
  const y = new Vec3(...dir).normalize();
  const z = (Math.abs(y.z) > 0.97 ? Y : Z).clone();
  z.sub(y.clone().mulScalar(z.dot(y))).normalize();
  const x = new Vec3().cross(y, z);
  // The longest way round of a matrix into a quaternion, for these three axes.
  const t = x.x + y.y + z.z;
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1);
    return out.set((y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
  }
  if (x.x > y.y && x.x > z.z) {
    const s = 2 * Math.sqrt(1 + x.x - y.y - z.z);
    return out.set(0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
  }
  if (y.y > z.z) {
    const s = 2 * Math.sqrt(1 + y.y - x.x - z.z);
    return out.set((y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s);
  }
  const s = 2 * Math.sqrt(1 + z.z - x.x - y.y);
  return out.set((z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
}
