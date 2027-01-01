import { type Quat, Vec3 } from 'playcanvas';

/**
 * Putting: both hands on the club, its head behind the ball, and a swing as far back as the player pulls. No clip does
 * that, so the arms are posed here, after the engine has played its clip: run this after the animation of the frame.
 */

/** The rotation whose −y is `down` and whose z is closest to `face`. */
export function clubRotation(down: Vec3, face: Vec3, out: Quat): Quat {
  const y = down.clone().mulScalar(-1).normalize();
  const x = new Vec3().cross(y, face);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const z = new Vec3().cross(x, y);
  // Column vectors to a quaternion.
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

/** How far the club is turned from the ball, radians, `t` seconds after the ball was hit from `back`. */
export function swingAt(t: number, back: number): number {
  const hit = 0.05;
  if (t < hit) return -back * (1 - t / hit);
  const k = Math.min(1, (t - hit) / 0.16);
  const over = 0.5 + back * 0.75;
  const rest = Math.max(0, Math.min(1, (t - 0.34) / 0.22));
  return over * (1 - (1 - k) ** 2) * (1 - rest * rest * (3 - 2 * rest));
}
