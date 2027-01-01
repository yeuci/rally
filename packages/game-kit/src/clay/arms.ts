import { type Entity, Quat, Vec3 } from 'playcanvas';

/**
 * Hands where a tool is: no clip knows where that will be, so the arms are posed after the engine has played its clip.
 * Run this after the animation of the frame.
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
