import {
  ACORN_RADIUS,
  BEE_RADIUS,
  HALF_WIDTH,
  HEIGHT,
  LINE_RADIUS,
  SLEEPER_RADIUS,
  SPACING,
  STEP_HZ,
} from './constants.ts';
import { mulberry32, type Vec2 } from './common.ts';
import type { Stage } from './stages.ts';

/**
 * One board: a drawn line that became a rigid body, the scenery, the bees and the acorns.
 *
 * The server and every page run the same boards from the same line and seed, and must get the same result to the last
 * bit. So: a fixed step, the match's PRNG, and only + − × ÷ and Math.sqrt, which IEEE 754 rounds the same everywhere.
 * Math.sin, Math.pow and friends may differ between engines: never use them here (test/sim.test.ts looks).
 */
const H = 1 / STEP_HZ;
const GRAVITY = 15;
/** Mass per unit of line. */
const DENSITY = 0.55;
const FRICTION = 0.75;
const ITERATIONS = 10;
const SLOP = 0.01;

const BEE_SPEED = 5.2;
const BEE_MASS = 0.25;
const BEE_TURN = 7;
const ACORN_MASS = 0.32;

export interface Bee {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Step it leaves the hive. */
  from: number;
  /** Which way round it looks when something is in the way, and until which step. */
  side: number;
  until: number;
  /** The way along what it ran into. */
  tx: number;
  ty: number;
}
export interface Nut {
  x: number;
  y: number;
  vx: number;
  vy: number;
  from: number;
}
interface Contact {
  /** From the body's centre. */
  rx: number;
  ry: number;
  nx: number;
  ny: number;
  bias: number;
  mn: number;
  mt: number;
  jn: number;
  jt: number;
}
interface Hit {
  nx: number;
  ny: number;
  depth: number;
}

export class Board {
  readonly stage: Stage;
  /** The line, around its centre of mass. */
  readonly shape: readonly Vec2[];
  x = 0;
  y = 0;
  /** Its turn, as cosine and sine. */
  c = 1;
  s = 0;
  vx = 0;
  vy = 0;
  w = 0;
  readonly bees: Bee[] = [];
  readonly nuts: Nut[] = [];
  steps = 0;
  /** The step in which the sleeper woke up; −1 while it sleeps. */
  woke = -1;
  /** What woke it. */
  by: 'bee' | 'acorn' | null = null;
  /** Bees that bumped into the line in the last step (for the sound). */
  bumps = 0;
  private readonly rng: () => number;
  private readonly im: number;
  private readonly ii: number;
  /** Where the line's points are now. */
  readonly world: Vec2[];
  private readonly hit: Hit = { nx: 0, ny: 0, depth: 0 };

  constructor(stage: Stage, line: readonly Vec2[], seed: number) {
    this.stage = stage;
    this.rng = mulberry32(seed);
    for (const p of line) {
      this.x += p.x / line.length;
      this.y += p.y / line.length;
    }
    this.shape = line.map((p) => ({ x: p.x - this.x, y: p.y - this.y }));
    this.world = line.map((p) => ({ x: p.x, y: p.y }));
    const m = DENSITY * SPACING;
    let inertia = 0;
    for (const p of this.shape) inertia += m * (p.x * p.x + p.y * p.y + SPACING * SPACING * 0.1);
    this.im = line.length ? 1 / (m * line.length) : 0;
    this.ii = line.length ? 1 / inertia : 0;
    for (const h of stage.hives) {
      for (let i = 0; i < h.n; i++) {
        const a = this.rng() - 0.5,
          b = this.rng() - 0.5;
        this.bees.push({
          x: h.x + a * 0.5,
          y: h.y + b * 0.5,
          vx: a * 5,
          vy: b * 5,
          from: Math.round((0.3 + i * h.every) * STEP_HZ),
          side: this.rng() < 0.5 ? -1 : 1,
          until: 0,
          tx: 0,
          ty: 0,
        });
      }
    }
    for (const a of stage.acorns) this.nuts.push({ x: a.x, y: a.y, vx: 0, vy: 0, from: Math.round(a.at * STEP_HZ) });
  }

  get asleep() {
    return this.woke < 0;
  }

  step(): void {
    this.steps++;
    this.bumps = 0;
    if (this.shape.length) this.vy -= GRAVITY * H;
    this.moveNuts();
    this.moveBees();
    if (this.shape.length) this.moveLine();
  }

  // --- the line ------------------------------------------------------------------------------------------------
  private moveLine() {
    const contacts: Contact[] = [];
    for (const p of this.world) {
      for (const b of this.stage.boxes) if (this.inBox(p.x, p.y, LINE_RADIUS, b)) contacts.push(this.contact(p));
      if (this.inDisc(p.x, p.y, LINE_RADIUS, this.stage.sleeper, SLEEPER_RADIUS)) contacts.push(this.contact(p));
    }
    for (let i = 0; i < ITERATIONS; i++) {
      for (const k of contacts) {
        // Normal.
        let vx = this.vx - this.w * k.ry,
          vy = this.vy + this.w * k.rx;
        const vn = vx * k.nx + vy * k.ny;
        const before = k.jn;
        k.jn = Math.max(0, before + (k.bias - vn) * k.mn);
        this.push(k.rx, k.ry, k.nx * (k.jn - before), k.ny * (k.jn - before));
        // Friction.
        vx = this.vx - this.w * k.ry;
        vy = this.vy + this.w * k.rx;
        const vt = -vx * k.ny + vy * k.nx;
        const was = k.jt;
        const max = FRICTION * k.jn;
        k.jt = Math.max(-max, Math.min(max, was - vt * k.mt));
        this.push(k.rx, k.ry, -k.ny * (k.jt - was), k.nx * (k.jt - was));
      }
    }
    this.vx *= 0.999;
    this.vy *= 0.999;
    this.w = Math.max(-14, Math.min(14, this.w * 0.995));
    this.x += this.vx * H;
    this.y += this.vy * H;
    const c = this.c - this.s * this.w * H,
      s = this.s + this.c * this.w * H;
    const l = Math.sqrt(c * c + s * s);
    this.c = c / l;
    this.s = s / l;
    for (let i = 0; i < this.shape.length; i++) {
      const p = this.shape[i]!,
        q = this.world[i]!;
      q.x = this.x + p.x * this.c - p.y * this.s;
      q.y = this.y + p.x * this.s + p.y * this.c;
    }
  }
  private contact(p: Vec2): Contact {
    const { nx, ny, depth } = this.hit;
    const rx = p.x - this.x,
      ry = p.y - this.y;
    const rn = rx * ny - ry * nx,
      rt = rx * nx + ry * ny;
    return {
      rx,
      ry,
      nx,
      ny,
      bias: Math.min(3, (0.2 / H) * Math.max(0, depth - SLOP)),
      mn: 1 / (this.im + this.ii * rn * rn),
      mt: 1 / (this.im + this.ii * rt * rt),
      jn: 0,
      jt: 0,
    };
  }
  private push(rx: number, ry: number, jx: number, jy: number) {
    this.vx += jx * this.im;
    this.vy += jy * this.im;
    this.w += (rx * jy - ry * jx) * this.ii;
  }

  // --- shapes --------------------------------------------------------------------------------------------------
  private inBox(x: number, y: number, r: number, b: { x0: number; y0: number; x1: number; y1: number }): boolean {
    if (x < b.x0 - r || x > b.x1 + r || y < b.y0 - r || y > b.y1 + r) return false;
    const cx = Math.max(b.x0, Math.min(b.x1, x)),
      cy = Math.max(b.y0, Math.min(b.y1, y));
    const h = this.hit;
    if (cx === x && cy === y) {
      const l = x - b.x0,
        q = b.x1 - x,
        d = y - b.y0,
        u = b.y1 - y;
      const m = Math.min(l, q, d, u);
      h.nx = m === l ? -1 : m === q ? 1 : 0;
      h.ny = h.nx !== 0 ? 0 : m === d ? -1 : 1;
      h.depth = m + r;
      return true;
    }
    const dx = x - cx,
      dy = y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return false;
    const d = Math.sqrt(d2);
    h.nx = dx / d;
    h.ny = dy / d;
    h.depth = r - d;
    return true;
  }
  private inDisc(x: number, y: number, r: number, o: Vec2, or: number): boolean {
    const dx = x - o.x,
      dy = y - o.y;
    const d2 = dx * dx + dy * dy;
    const reach = r + or;
    if (d2 >= reach * reach || d2 === 0) return false;
    const d = Math.sqrt(d2);
    this.hit.nx = dx / d;
    this.hit.ny = dy / d;
    this.hit.depth = reach - d;
    return true;
  }
  /** Bounce something small off the line. */
  private offLine(
    o: { x: number; y: number; vx: number; vy: number },
    r: number,
    mass: number,
    bounce: number,
  ): boolean {
    const reach = r + LINE_RADIUS;
    let best = reach * reach,
      px = 0,
      py = 0,
      found = false;
    for (let i = 0; i + 1 < this.world.length; i++) {
      const a = this.world[i]!,
        b = this.world[i + 1]!;
      if (Math.abs(o.x - a.x) > reach + SPACING * 1.3 || Math.abs(o.y - a.y) > reach + SPACING * 1.3) continue;
      const ex = b.x - a.x,
        ey = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((o.x - a.x) * ex + (o.y - a.y) * ey) / (ex * ex + ey * ey)));
      const qx = a.x + ex * t,
        qy = a.y + ey * t;
      const d2 = (o.x - qx) * (o.x - qx) + (o.y - qy) * (o.y - qy);
      if (d2 >= best || d2 === 0) continue;
      best = d2;
      px = qx;
      py = qy;
      found = true;
    }
    if (!found) return false;
    const d = Math.sqrt(best);
    const nx = (o.x - px) / d,
      ny = (o.y - py) / d;
    const rx = px - this.x,
      ry = py - this.y;
    const vn = (o.vx - (this.vx - this.w * ry)) * nx + (o.vy - (this.vy + this.w * rx)) * ny;
    if (vn < 0) {
      const rn = rx * ny - ry * nx;
      const j = (-(1 + bounce) * vn) / (1 / mass + this.im + this.ii * rn * rn);
      o.vx += (j * nx) / mass;
      o.vy += (j * ny) / mass;
      this.push(rx, ry, -j * nx, -j * ny);
    }
    o.x += nx * (reach - d);
    o.y += ny * (reach - d);
    this.hit.nx = nx;
    this.hit.ny = ny;
    return true;
  }
  private offBoxes(
    o: { x: number; y: number; vx: number; vy: number },
    r: number,
    bounce: number,
    rub: number,
  ): boolean {
    let any = false;
    for (const b of this.stage.boxes) {
      if (!this.inBox(o.x, o.y, r, b)) continue;
      const { nx, ny, depth } = this.hit;
      any = true;
      o.x += nx * depth;
      o.y += ny * depth;
      const vn = o.vx * nx + o.vy * ny;
      if (vn >= 0) continue;
      const tx = o.vx - vn * nx,
        ty = o.vy - vn * ny;
      o.vx = tx * rub - bounce * vn * nx;
      o.vy = ty * rub - bounce * vn * ny;
    }
    return any;
  }
  private wake(by: 'bee' | 'acorn') {
    if (this.woke >= 0) return;
    this.woke = this.steps;
    this.by = by;
  }

  // --- what comes for the sleeper ------------------------------------------------------------------------------
  private moveNuts() {
    for (const n of this.nuts) {
      if (this.steps < n.from || n.y < -3) continue;
      n.vy -= GRAVITY * H;
      n.x += n.vx * H;
      n.y += n.vy * H;
      if (this.offLine(n, ACORN_RADIUS, ACORN_MASS, 0.35)) this.bumps++;
      this.offBoxes(n, ACORN_RADIUS, 0.35, 0.985);
      if (this.inDisc(n.x, n.y, ACORN_RADIUS, this.stage.sleeper, SLEEPER_RADIUS)) {
        this.wake('acorn');
        const { nx, ny, depth } = this.hit;
        n.x += nx * depth;
        n.y += ny * depth;
        const vn = n.vx * nx + n.vy * ny;
        if (vn < 0) {
          n.vx -= 1.4 * vn * nx;
          n.vy -= 1.4 * vn * ny;
        }
      }
    }
  }
  private moveBees() {
    const { bees } = this;
    const goal = this.stage.sleeper;
    for (let i = 0; i < bees.length; i++) {
      const b = bees[i]!;
      if (this.steps < b.from) continue;
      let dx = goal.x - b.x,
        dy = goal.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= d;
      dy /= d;
      if (this.steps < b.until) {
        // Feeling its way along what it ran into, still leaning towards the sleeper.
        dx = b.tx + dx * 0.35;
        dy = b.ty + dy * 0.35;
      } else {
        // Straight at it, with a bit of a wobble.
        const k = (this.rng() - 0.5) * 0.9;
        const ox = dx;
        dx -= dy * k;
        dy += ox * k;
      }
      b.vx += (dx * BEE_SPEED - b.vx) * BEE_TURN * H;
      b.vy += (dy * BEE_SPEED - b.vy) * BEE_TURN * H;
      for (let k = i + 1; k < bees.length; k++) {
        const o = bees[k]!;
        if (this.steps < o.from) continue;
        const ex = b.x - o.x,
          ey = b.y - o.y;
        const e2 = ex * ex + ey * ey;
        if (e2 >= 4 * BEE_RADIUS * BEE_RADIUS || e2 === 0) continue;
        const e = Math.sqrt(e2);
        const m = (BEE_RADIUS - e / 2) * 0.5;
        b.x += (ex / e) * m;
        b.y += (ey / e) * m;
        o.x -= (ex / e) * m;
        o.y -= (ey / e) * m;
      }
      b.x += b.vx * H;
      b.y += b.vy * H;
      const line = this.offLine(b, BEE_RADIUS, BEE_MASS, 0.4);
      const wall = line ? false : this.offBoxes(b, BEE_RADIUS, 0.3, 1);
      if (line) {
        this.bumps++;
        this.offBoxes(b, BEE_RADIUS, 0.3, 1);
      }
      if ((line || wall) && this.steps >= b.until) {
        // Now and then it tries the other way round.
        if (this.rng() < 0.3) b.side = -b.side;
        b.tx = -this.hit.ny * b.side;
        b.ty = this.hit.nx * b.side;
        b.until = this.steps + 14 + Math.floor(this.rng() * 40);
      }
      if (b.x < -HALF_WIDTH + BEE_RADIUS) b.vx = Math.abs(b.vx);
      if (b.x > HALF_WIDTH - BEE_RADIUS) b.vx = -Math.abs(b.vx);
      if (b.y > HEIGHT) b.vy = -Math.abs(b.vy);
      if (b.y < 0) b.vy = Math.abs(b.vy);
      if (this.inDisc(b.x, b.y, BEE_RADIUS, goal, SLEEPER_RADIUS)) {
        this.wake('bee');
        b.x += this.hit.nx * this.hit.depth;
        b.y += this.hit.ny * this.hit.depth;
        b.vx = this.hit.nx * 3;
        b.vy = this.hit.ny * 3;
      }
    }
  }
}
