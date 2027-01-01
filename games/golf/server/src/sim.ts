import {
  BALL,
  BLAME_STEPS,
  BOUNCE,
  CUP,
  DRAG,
  DRIP_STEPS,
  GRASS,
  GRAVITY,
  HOLD,
  KERB,
  MAX_SPEED,
  READY_SPEED,
  SAND,
  SINK_SPEED,
  STEP,
  STEP_HZ,
} from './constants.ts';
import { type Hole, type Point, heightAt, inArea, isWet, spinnerAngle, walkerAt } from './holes.ts';

/**
 * The balls of one hole. The room steps this and decides; every page steps the same code ahead of what the room last
 * said, so a putt starts under the finger. For that a ball is nothing but the numbers below, which travel as 32-bit
 * floats and are rounded to them here in every step.
 */
export interface Ball {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Where it was last hit from, and goes back to after a bath. */
  safeX: number;
  safeZ: number;
  /** Dripping: it cannot be hit, and nothing moves it, until this step. */
  frozen: number;
  /** In the cup. */
  sunk: boolean;
  strokes: number;
  /** Which rival's ball touched it last, and when. The room's own, never sent. */
  touched: string;
  touchedAt: number;
}

export type SimEvent =
  | { type: 'putt'; id: string; dx: number; dz: number; power: number }
  | { type: 'wall'; id: string; hard: number }
  /** Against something that pushes back or moves. */
  | { type: 'bump'; id: string; hard: number; post: number }
  | { type: 'clack'; id: string; other: string; hard: number }
  | { type: 'splash'; id: string; x: number; z: number; by: string }
  | { type: 'sink'; id: string; by: string };

export interface Putt {
  /** Which way, any length, and how hard, 0…1. */
  dx: number;
  dz: number;
  power: number;
}

const round32 = Math.fround;
/** Steps are taken in halves, so that nothing is ever fast enough to pass through a kerb or a ball. */
const HALVES = 2;
const DT = STEP / HALVES;

export const speedOf = (power: number) => MAX_SPEED * Math.min(1, Math.max(0, power));
export const newBall = (id: string, [x, z]: Point): Ball => ({
  id,
  x: round32(x),
  z: round32(z),
  vx: 0,
  vz: 0,
  safeX: round32(x),
  safeZ: round32(z),
  frozen: 0,
  sunk: false,
  strokes: 0,
  touched: '',
  touchedAt: -BLAME_STEPS,
});

interface Wall {
  ax: number;
  az: number;
  ex: number;
  ez: number;
  l2: number;
  /** How far the ball's middle stays away. */
  gap: number;
}
const walls = new Map<Hole, readonly Wall[]>();
/** The kerb, and the four sides of every block. */
function wallsOf(hole: Hole): readonly Wall[] {
  let list = walls.get(hole);
  if (list) return list;
  const make = (points: readonly Point[], gap: number) =>
    points.map(([ax, az], i): Wall => {
      const [bx, bz] = points[(i + 1) % points.length]!;
      return { ax, az, ex: bx - ax, ez: bz - az, l2: (bx - ax) ** 2 + (bz - az) ** 2, gap };
    });
  list = [
    ...make(hole.outline, BALL + KERB),
    ...hole.blocks.flatMap(([x, z, w, d]) =>
      make(
        [
          [x - w / 2, z - d / 2],
          [x + w / 2, z - d / 2],
          [x + w / 2, z + d / 2],
          [x - w / 2, z + d / 2],
        ],
        BALL,
      ),
    ),
  ];
  walls.set(hole, list);
  return list;
}

export class Green {
  readonly hole: Hole;
  readonly cup: Point;
  /** Steps since the hole was opened: the mill and the sheep go by it. */
  step = 0;
  readonly balls: Ball[] = [];
  events: SimEvent[] = [];

  constructor(hole: Hole, cup: number) {
    this.hole = hole;
    this.cup = hole.cups[cup] ?? hole.cups[0];
  }

  ball(id: string): Ball | undefined {
    return this.balls.find((b) => b.id === id);
  }

  /** Always in the same order, here and on every page: it decides which knock comes first. */
  add(b: Ball) {
    const i = this.balls.findIndex((o) => o.id > b.id);
    this.balls.splice(i < 0 ? this.balls.length : i, 0, b);
  }

  canPutt(b: Ball): boolean {
    return !b.sunk && this.step >= b.frozen && b.vx * b.vx + b.vz * b.vz < READY_SPEED * READY_SPEED;
  }
  putt(b: Ball, { dx, dz, power }: Putt): boolean {
    const l = Math.sqrt(dx * dx + dz * dz);
    if (!this.canPutt(b) || !(l > 1e-6) || !(power > 0)) return false;
    const v = speedOf(power);
    b.vx = round32((dx / l) * v);
    b.vz = round32((dz / l) * v);
    b.safeX = b.x;
    b.safeZ = b.z;
    b.strokes++;
    b.touched = '';
    b.touchedAt = this.step - BLAME_STEPS;
    this.events.push({ type: 'putt', id: b.id, dx: dx / l, dz: dz / l, power });
    return true;
  }

  /** One step of everything. `events` collects what happened; whoever reads them empties the list. */
  advance() {
    this.step++;
    for (let i = 0; i < HALVES; i++) {
      const at = this.step - 1 + (i + 1) / HALVES;
      for (const b of this.balls) if (!b.sunk && this.step >= b.frozen) this.roll(b, at);
      this.collide();
    }
    for (const b of this.balls) {
      b.x = round32(b.x);
      b.z = round32(b.z);
      b.vx = round32(b.vx);
      b.vz = round32(b.vz);
    }
  }

  private roll(b: Ball, at: number) {
    const { hole } = this;
    // Slopes.
    if (hole.hills.length) {
      const e = 0.05;
      const gx = (heightAt(hole, b.x + e, b.z) - heightAt(hole, b.x - e, b.z)) / (2 * e);
      const gz = (heightAt(hole, b.x, b.z + e) - heightAt(hole, b.x, b.z - e)) / (2 * e);
      const steep = Math.sqrt(gx * gx + gz * gz);
      if (steep > HOLD || b.vx !== 0 || b.vz !== 0) {
        b.vx -= gx * GRAVITY * DT;
        b.vz -= gz * GRAVITY * DT;
      }
    }
    for (const { area, push } of hole.belts) {
      if (!inArea(b.x, b.z, area)) continue;
      b.vx += push[0] * DT;
      b.vz += push[1] * DT;
    }
    // What the ground takes.
    let v = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
    if (v > 0) {
      const grip = hole.sand.some((a) => inArea(b.x, b.z, a)) ? SAND : GRASS;
      const k = Math.max(0, 1 - (grip * DT) / v - DRAG * DT);
      b.vx *= k;
      b.vz *= k;
      v *= k;
      if (v < 0.03) b.vx = b.vz = v = 0;
      b.x += b.vx * DT;
      b.z += b.vz * DT;
    }
    // The cup: in, or drawn a little by its rim.
    const cx = this.cup[0] - b.x;
    const cz = this.cup[1] - b.z;
    const d = Math.sqrt(cx * cx + cz * cz);
    if (d < CUP * 0.9 && v < SINK_SPEED) {
      b.x = this.cup[0];
      b.z = this.cup[1];
      b.vx = b.vz = 0;
      b.sunk = true;
      this.events.push({ type: 'sink', id: b.id, by: this.blame(b) });
      return;
    }
    if (d < 0.55 && v < 3 && v > 0) {
      b.vx += (cx / d) * 5 * DT;
      b.vz += (cz / d) * 5 * DT;
    }
    this.scenery(b, at);
    if (isWet(hole, b.x, b.z)) {
      this.events.push({ type: 'splash', id: b.id, x: b.x, z: b.z, by: this.blame(b) });
      b.vx = b.vz = 0;
      b.x = b.safeX;
      b.z = b.safeZ;
      b.frozen = this.step + DRIP_STEPS;
    }
  }

  private blame(b: Ball) {
    return this.step - b.touchedAt < BLAME_STEPS ? b.touched : '';
  }

  /**
   * Push the ball out of something along (nx, nz) and turn it round. `sx, sz` is how fast that something moves there,
   * `kick` what it adds. Returns how hard the two met.
   */
  private bounce(b: Ball, nx: number, nz: number, out: number, sx = 0, sz = 0, kick = 0): number {
    b.x += nx * out;
    b.z += nz * out;
    const v = (b.vx - sx) * nx + (b.vz - sz) * nz;
    if (v >= 0) return 0;
    const j = -(1 + BOUNCE) * v + kick;
    b.vx += nx * j;
    b.vz += nz * j;
    return -v;
  }

  private scenery(b: Ball, at: number) {
    const { hole } = this;
    for (const w of wallsOf(hole)) {
      const t = Math.min(1, Math.max(0, ((b.x - w.ax) * w.ex + (b.z - w.az) * w.ez) / w.l2));
      const dx = b.x - w.ax - t * w.ex;
      const dz = b.z - w.az - t * w.ez;
      const q = dx * dx + dz * dz;
      if (q >= w.gap * w.gap || q === 0) continue;
      const d = Math.sqrt(q);
      const hard = this.bounce(b, dx / d, dz / d, w.gap - d);
      if (hard > 1) this.events.push({ type: 'wall', id: b.id, hard });
    }
    hole.posts.forEach(([x, z, r, kick], i) => {
      const hard = this.disc(b, x, z, r, 0, 0, kick);
      if (hard > 0.4) this.events.push({ type: 'bump', id: b.id, hard, post: i });
    });
    for (const w of hole.walkers) {
      const p = walkerAt(w, at, STEP_HZ);
      const hard = this.disc(b, p.x, p.z, w.r, p.vx, p.vz, 0.8);
      if (hard > 0.4) this.events.push({ type: 'bump', id: b.id, hard, post: -1 });
    }
    const s = hole.spinner;
    if (s) {
      const X = b.x - s.x;
      const Z = b.z - s.z;
      this.disc(b, s.x, s.z, 0.42, 0, 0, 0);
      const turn = spinnerAngle(s, at, STEP_HZ);
      for (let i = 0; i < s.arms; i++) {
        const a = turn + (i * 2 * Math.PI) / s.arms;
        const ux = Math.cos(a);
        const uz = -Math.sin(a);
        const along = Math.min(s.reach, Math.max(0, X * ux + Z * uz));
        const dx = X - along * ux;
        const dz = Z - along * uz;
        const d = Math.sqrt(dx * dx + dz * dz);
        const gap = BALL + SPINNER_HALF;
        if (d >= gap || d === 0) continue;
        // The arm's own speed there: across it, growing with the way out.
        const v = s.speed * along;
        const hard = this.bounce(b, dx / d, dz / d, gap - d, uz * v, -ux * v, 0.4);
        if (hard > 0.4) this.events.push({ type: 'bump', id: b.id, hard, post: -1 });
      }
    }
  }

  private disc(b: Ball, x: number, z: number, r: number, sx: number, sz: number, kick: number): number {
    const dx = b.x - x;
    const dz = b.z - z;
    const q = dx * dx + dz * dz;
    const gap = r + BALL;
    if (q >= gap * gap || q === 0) return 0;
    const d = Math.sqrt(q);
    return this.bounce(b, dx / d, dz / d, gap - d, sx, sz, kick);
  }

  /** Balls among each other. */
  private collide() {
    const { balls } = this;
    for (let i = 0; i < balls.length; i++) {
      const p = balls[i]!;
      if (p.sunk || this.step < p.frozen) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const q = balls[j]!;
        if (q.sunk || this.step < q.frozen) continue;
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 4 * BALL * BALL) continue;
        const d = Math.sqrt(d2);
        // Exactly on top of each other (two came back to the same spot): apart, by their order.
        const nx = d > 0 ? dx / d : 1;
        const nz = d > 0 ? dz / d : 0;
        const out = (2 * BALL - d) / 2;
        p.x -= nx * out;
        p.z -= nz * out;
        q.x += nx * out;
        q.z += nz * out;
        const v = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz;
        if (v <= 0) continue;
        const k = v * 0.95;
        p.vx -= nx * k;
        p.vz -= nz * k;
        q.vx += nx * k;
        q.vz += nz * k;
        if (v < 0.25) continue;
        p.touched = q.id;
        q.touched = p.id;
        p.touchedAt = q.touchedAt = this.step;
        this.events.push({ type: 'clack', id: p.id, other: q.id, hard: v });
      }
    }
  }
}
/** Half as thick as a mill's arm. */
export const SPINNER_HALF = 0.14;
