/**
 * How the passengers pile up in the cabin: a small position-based solver in one plane (x across, y up), engine-free.
 * Only for show, the rules never look at it. Every body is a capsule: two points (feet and head) held a fixed distance
 * apart, with a radius. Bodies stand in one of three rows, front to back, so neighbours overlap a little on screen and
 * the pile reads as a crowd.
 */

export interface PileBox {
  /** Half the inner width of the cabin. */
  half: number;
  height: number;
}

export interface PileBody {
  id: number;
  radius: number;
  /** Feet to head, sole to crown. */
  tall: number;
  /** 0 = back, 1 = middle, 2 = front. */
  row: number;
  /** Middle of the body, and its lean in radians (0 = upright, positive = to the left). */
  x: number;
  y: number;
  angle: number;
  /** How hard it is squeezed, 0…1, smoothed. */
  press: number;
}

interface Body extends PileBody {
  /** Feet and head points: position and previous position. */
  p: [number, number, number, number];
  q: [number, number, number, number];
  heavy: number;
  squeeze: number;
  /** The lean it tries to get back to: most stand, some end up across the others, a few upside down. */
  pose: number;
}

const STEP = 1 / 120;
const GRAVITY = -14;
const ITERATIONS = 10;
/** People give: contacts start inside the radii, and are only pushed apart part of the way each pass. */
const GIVE = 0.9;
/** The same between two rows. */
const GIVE_ROWS = 0.7;
const DAMPING = 0.985;
/** How hard legs (or arms) push back towards the pose, per radian. */
const BRACE = 60;

export class Pile {
  readonly bodies: PileBody[] = [];
  readonly box: PileBox;
  /** In free fall: nothing pulls anybody down. */
  weightless = false;
  private readonly random: () => number;
  private carry = 0;
  private added = 0;

  constructor(box: PileBox, random: () => number) {
    this.box = box;
    this.random = random;
  }

  /** Where the pile is lowest for a body of `radius`: the spot (x) and the height of what lies there. */
  gap(radius: number): { x: number; top: number } {
    const reach = this.box.half - radius;
    let best = { x: 0, top: Infinity };
    for (let i = 0; i <= 8; i++) {
      const x = -reach + (2 * reach * i) / 8;
      let top = 0;
      for (const b of this.bodies as Body[]) {
        for (const e of [0, 2] as const) {
          if (Math.abs(b.p[e] - x) < b.radius + radius * 0.6) top = Math.max(top, b.p[e + 1]! + b.radius);
        }
      }
      // Near the middle, when it makes no difference.
      top += Math.abs(x) * 0.02;
      if (top < best.top) best = { x, top };
    }
    return best;
  }

  /** Someone lands on the pile at `x`, with a random lean, pressed down. */
  add(id: number, radius: number, tall: number, x: number): PileBody {
    const luck = this.random();
    const side = this.random() < 0.5 ? -1 : 1;
    const crowd = Math.min(1, this.bodies.length / 5);
    const pose =
      (luck < 1 - 0.55 * crowd ? 0.22 : luck < 1 - 0.13 * crowd ? 1.2 : 2.9) * side * (0.6 + this.random() * 0.4);
    const lean = pose * 0.7;
    const half = tall / 2 - radius;
    const { top } = this.gap(radius);
    const y = Math.min(this.box.height - radius - half * 0.4, top + tall / 2);
    const sx = -Math.sin(lean) * half;
    const sy = Math.cos(lean) * half;
    const p: Body['p'] = [x - sx, y - sy, x + sx, y + sy];
    const down = 5 * STEP;
    const body: Body = {
      id,
      radius,
      tall,
      row: this.added++ % 3,
      x,
      y,
      angle: lean,
      press: 0,
      p,
      q: [p[0], p[1] + down, p[2], p[3] + down],
      heavy: radius * radius,
      squeeze: 0,
      pose,
    };
    (this.bodies as Body[]).push(body);
    return body;
  }

  remove(id: number): PileBody | null {
    const i = this.bodies.findIndex((b) => b.id === id);
    return i < 0 ? null : this.bodies.splice(i, 1)[0]!;
  }

  clear() {
    this.bodies.length = 0;
    this.carry = 0;
  }

  /** A knock through the whole cabin (a strand has gone): everyone hops by `up` units a second. */
  jolt(up: number) {
    for (const b of this.bodies as Body[]) {
      const side = (this.random() - 0.5) * up * 0.5;
      b.q[0] -= side * STEP;
      b.q[2] += side * STEP;
      b.q[1] -= up * STEP;
      b.q[3] -= up * STEP;
    }
  }

  advance(dt: number) {
    this.carry = Math.min(0.1, this.carry + dt);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      this.step();
    }
  }

  private step() {
    const bodies = this.bodies as Body[];
    for (const b of bodies) {
      b.squeeze = 0;
      brace(b);
      for (let k = 0; k < 4; k++) {
        const v = (b.p[k]! - b.q[k]!) * DAMPING;
        b.q[k] = b.p[k]!;
        b.p[k]! += v + (k % 2 && !this.weightless ? GRAVITY * STEP * STEP : 0);
      }
    }
    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) this.push(bodies[i]!, bodies[j]!);
      }
      for (const b of bodies) {
        hold(b);
        this.walls(b);
      }
    }
    for (const b of bodies) {
      const [ax, ay, bx, by] = b.p;
      b.x = (ax + bx) / 2;
      b.y = (ay + by) / 2;
      b.angle = Math.atan2(ax - bx, by - ay);
      b.press += (Math.min(1, b.squeeze / (b.radius * 1.2)) - b.press) * 0.04;
    }
  }

  private walls(b: Body) {
    const { half, height } = this.box;
    for (const e of [0, 2] as const) {
      const x = Math.max(-half + b.radius, Math.min(half - b.radius, b.p[e]));
      b.squeeze += Math.abs(x - b.p[e]);
      b.p[e] = x;
      const y = b.p[e + 1]!;
      if (y < b.radius) {
        b.p[e + 1] = b.radius;
        // Shoes grip the floor.
        b.q[e]! += (b.p[e] - b.q[e]!) * 0.3;
      } else if (y > height - b.radius) {
        b.squeeze += y - height + b.radius;
        b.p[e + 1] = height - b.radius;
      }
    }
  }

  private push(a: Body, b: Body) {
    const reach = (a.radius + b.radius) * (a.row === b.row ? GIVE : GIVE_ROWS);
    if (Math.abs(a.p[0] + a.p[2] - b.p[0] - b.p[2]) > 2 * reach + a.tall + b.tall) return;
    const [s, t] = closest(a.p, b.p);
    let dx = a.p[0] + (a.p[2] - a.p[0]) * s - b.p[0] - (b.p[2] - b.p[0]) * t;
    let dy = a.p[1] + (a.p[3] - a.p[1]) * s - b.p[1] - (b.p[3] - b.p[1]) * t;
    let d = Math.hypot(dx, dy);
    if (d >= reach) return;
    if (d < 1e-5) {
      dx = a.id < b.id ? 1e-3 : -1e-3;
      dy = 1e-3;
      d = Math.hypot(dx, dy);
    }
    const depth = (reach - d) * 0.45;
    const total = a.heavy + b.heavy;
    shift(a, s, (dx / d) * depth * (b.heavy / total) * 2, (dy / d) * depth * (b.heavy / total) * 2);
    shift(b, t, (-dx / d) * depth * (a.heavy / total) * 2, (-dy / d) * depth * (a.heavy / total) * 2);
    a.squeeze += depth;
    b.squeeze += depth;
  }
}

/** Move the point at `s` (0 = feet, 1 = head) by (x, y), sharing it between both ends. */
function shift(b: Body, s: number, x: number, y: number) {
  const k = 1 / ((1 - s) * (1 - s) + s * s);
  b.p[0] += x * (1 - s) * k;
  b.p[1] += y * (1 - s) * k;
  b.p[2] += x * s * k;
  b.p[3] += y * s * k;
}

/** Lean back towards the pose: a push on the head one way and on the feet the other. */
function brace(b: Body) {
  const half = b.tall / 2 - b.radius;
  let off = b.pose - b.angle;
  off = Math.max(-1, Math.min(1, off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI));
  const k = off * BRACE * half * STEP * STEP;
  const c = Math.cos(b.angle) * k;
  const s = Math.sin(b.angle) * k;
  b.p[2] -= c;
  b.p[3] -= s;
  b.p[0] += c;
  b.p[1] += s;
}

/** Feet and head stay their distance apart. */
function hold(b: Body) {
  const want = b.tall - 2 * b.radius;
  const dx = b.p[2] - b.p[0];
  const dy = b.p[3] - b.p[1];
  const d = Math.hypot(dx, dy) || 1e-6;
  const k = (0.5 * (d - want)) / d;
  b.p[0] += dx * k;
  b.p[1] += dy * k;
  b.p[2] -= dx * k;
  b.p[3] -= dy * k;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The nearest points of two segments [x0, y0, x1, y1], as shares along each. */
export function closest(a: readonly number[], b: readonly number[]): [number, number] {
  const ux = a[2]! - a[0]!;
  const uy = a[3]! - a[1]!;
  const vx = b[2]! - b[0]!;
  const vy = b[3]! - b[1]!;
  const wx = a[0]! - b[0]!;
  const wy = a[1]! - b[1]!;
  const A = ux * ux + uy * uy;
  const B = ux * vx + uy * vy;
  const C = vx * vx + vy * vy;
  const D = ux * wx + uy * wy;
  const E = vx * wx + vy * wy;
  if (A < 1e-9 && C < 1e-9) return [0, 0];
  if (A < 1e-9) return [0, clamp01(E / C)];
  if (C < 1e-9) return [clamp01(-D / A), 0];
  const den = A * C - B * B;
  let s = den > 1e-9 ? clamp01((B * E - C * D) / den) : 0.5;
  const t = clamp01((B * s + E) / C);
  s = clamp01((B * t - D) / A);
  return [s, t];
}
