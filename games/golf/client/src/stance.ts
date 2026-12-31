import { type Entity, Quat, Vec3 } from 'playcanvas';

/**
 * Putting: both hands on the club, its head behind the ball, and a swing as far back as the player pulls. No clip does
 * that, so the arms are posed here, after the engine has played its clip: run this after the animation of the frame.
 */

const up = new Vec3();
const from = new Vec3();
const to = new Vec3();
const elbow = new Vec3();
const bend = new Vec3();
const turn = new Quat();

/** Turn a bone so that its child `end` lies towards `target`. */
function point(bone: Entity, end: Entity, target: Vec3) {
  from.sub2(end.getPosition(), bone.getPosition()).normalize();
  to.sub2(target, bone.getPosition()).normalize();
  turn.setFromDirections(from, to);
  bone.setRotation(turn.mul(bone.getRotation()));
}

export interface Arm {
  upper: Entity;
  lower: Entity;
  hand: Entity;
}
export function armOf(body: Entity, side: 'l' | 'r'): Arm | null {
  const find = (name: string) => body.findByName(`${name}.${side}`) as Entity | null;
  const [upper, lower, hand] = [find('upperarm'), find('lowerarm'), find('hand')];
  return upper && lower && hand ? { upper, lower, hand } : null;
}

/** Bring the hand to `target`, the elbow bent towards `pole`. */
export function reach({ upper, lower, hand }: Arm, target: Vec3, pole: Vec3) {
  const s = upper.getPosition().clone();
  const a = lower.getPosition().distance(s);
  const b = hand.getPosition().distance(lower.getPosition());
  up.sub2(target, s);
  const d = Math.min(up.length(), (a + b) * 0.999);
  up.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  // The part of the pole that is square to the arm.
  bend.copy(pole).sub(elbow.copy(up).mulScalar(up.dot(pole)));
  if (bend.lengthSq() < 1e-6) bend.set(0, -1, 0);
  bend.normalize();
  elbow.copy(s).add(up.clone().mulScalar(x)).add(bend.mulScalar(h));
  point(upper, lower, elbow);
  point(lower, hand, target);
}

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
