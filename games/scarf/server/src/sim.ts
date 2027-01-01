import {
  BALLS,
  BALL_LENGTH,
  CATCH,
  CATCH_WAIT,
  DASH_FRAMES,
  DASH_SPEED,
  DASH_WAIT,
  FRAME_HZ,
  GOLD_EVERY,
  GOLD_LENGTH,
  GRASP,
  GRIP,
  HAUL,
  HEAVIEST,
  KEPT,
  LONGEST,
  PICK,
  ROOM,
  SAFE_FRAMES,
  SHORTEST,
  SPEED,
  START_LENGTH,
  THREAD,
  UNRAVEL,
  WEIGHT,
} from './constants.ts';
import { DIR, DIRS, around, ballAt, blocked, goldAt } from './square.ts';
import { Yarn } from './yarn.ts';

/**
 * Somebody on the square. `x … prey` is all there is to know: it travels as it is, and a page carries on from it.
 * Places, speeds and lengths are float32, and rounded to it in every frame, so both sides get the same.
 */
export interface Runner {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** The way they look, one of `DIRS`, and whether they go there. */
  dir: number;
  go: boolean;
  /** Metres of scarf. */
  length: number;
  /** The frame their last dash began in, 0 = none yet. */
  dashAt: number;
  /** Whose scarf they are unravelling, '' = nobody's; and who is at theirs. */
  prey: string;
  thief: string;
  /** Server only: from when on they can catch an end, and theirs can be caught. */
  handsAt: number;
  safeAt: number;
  caughtAt: number;
  yarn: Yarn;
}

/** Why a thread came to an end: too long (or held for too long), something in between, or nothing left to unravel. */
export const Snap = { long: 0, blocked: 1, done: 2 } as const;
export type Snap = (typeof Snap)[keyof typeof Snap];

export type SimEvent =
  | { type: 'wool'; id: string; gold: boolean }
  | { type: 'catch'; id: string; prey: string }
  /** `id`'s thread to `prey` snapped, with so many metres gained. */
  | { type: 'snap'; id: string; prey: string; why: Snap; won: number }
  | { type: 'dash'; id: string };

/** Run that way or stand still; a short sprint. */
export type Action = { kind: 'steer'; dir: number; go: boolean } | { kind: 'dash' };

const f32 = Math.fround;
/** Where the scarf leaves the neck: behind them. */
export const neck = (r: { x: number; z: number; dir: number }): [number, number] => {
  const d = DIR[r.dir]!;
  return [r.x - d[0] * 0.3, r.z - d[1] * 0.3];
};

export function newRunner(id: string, x: number, z: number, dir: number): Runner {
  const r: Runner = {
    ...{ id, x: f32(x), z: f32(z), vx: 0, vz: 0, dir, go: false, length: START_LENGTH, dashAt: 0 },
    ...{ prey: '', thief: '', handsAt: 0, safeAt: 0, caughtAt: 0, yarn: new Yarn() },
  };
  const d = DIR[dir]!;
  r.yarn.lay(...neck(r), -d[0], -d[1], r.length);
  return r;
}

/** One match on the square. */
export class Square {
  readonly seed: number;
  frame = 0;
  /** Nobody moves before this frame. */
  readonly goAt: number;
  /** Time is up: nobody gains or loses anything any more. */
  closed = false;
  runners: Runner[] = [];
  /** How often each ball of wool has been taken, which says where it lies now. */
  readonly taken: number[] = Array.from({ length: BALLS }, () => 0);
  private readonly lies: { taken: number; x: number; z: number }[] = [];
  /** How many golden ones have been taken. */
  gold = 0;
  /** A page runs ahead of the server, but who gets what is the server's to say. */
  readonly page: boolean;
  events: SimEvent[] = [];
  /** Metres won by each thread so far, by who holds it. */
  private readonly won = new Map<string, number>();

  constructor(seed: number, goAt: number, page = false) {
    this.seed = seed >>> 0;
    this.goAt = goAt;
    this.page = page;
  }

  add(r: Runner) {
    this.runners.push(r);
    // The same order everywhere, whoever came first.
    this.runners.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  remove(id: string) {
    for (const r of this.runners) {
      if (r.prey === id) r.prey = '';
      if (r.thief === id) r.thief = '';
    }
    this.runners = this.runners.filter((r) => r.id !== id);
  }
  runner(id: string): Runner | undefined {
    return this.runners.find((r) => r.id === id);
  }

  /** Where ball `i` lies now. */
  ball(i: number): { x: number; z: number } {
    const taken = this.taken[i]!;
    let at = this.lies[i];
    if (at?.taken !== taken) this.lies[i] = at = { taken, ...ballAt(this.seed, i, taken) };
    return at;
  }
  /** The golden ball, or null while there is none: they do not pile up. */
  get golden(): { x: number; z: number } | null {
    const due = Math.floor((this.frame - this.goAt) / GOLD_EVERY);
    return due > this.gold ? goldAt(this.seed, due) : null;
  }
  canDash(r: Runner): boolean {
    return this.frame >= this.goAt && (r.dashAt === 0 || this.frame - r.dashAt >= DASH_WAIT);
  }
  dashing(r: Runner): boolean {
    return r.dashAt > 0 && this.frame - r.dashAt < DASH_FRAMES;
  }

  act(r: Runner, a: Action): boolean {
    if (a.kind === 'dash') {
      if (!this.canDash(r) || this.closed) return false;
      r.dashAt = Math.max(1, this.frame);
      this.events.push({ type: 'dash', id: r.id });
      return true;
    }
    r.dir = ((Math.round(a.dir) % DIRS) + DIRS) % DIRS;
    r.go = a.go;
    return true;
  }

  /** One frame on. */
  advance() {
    this.frame++;
    for (const r of this.runners) this.run(r);
    this.shove();
    if (this.page) return;
    // The scarves trail behind at half the rate: nobody sees the difference.
    if (this.frame % 2 === 0) for (const r of this.runners) r.yarn.pull(...neck(r), r.length);
    if (this.closed || this.frame < this.goAt) return;
    for (const r of this.runners) this.unravel(r);
    for (const r of this.runners) this.grab(r);
    for (const r of this.runners) this.pick(r);
  }

  private run(r: Runner) {
    const dash = this.dashing(r);
    const going = (r.go || dash) && this.frame >= this.goAt;
    const fast = !going
      ? 0
      : dash
        ? DASH_SPEED
        : SPEED * (1 - Math.min(HEAVIEST, r.length * WEIGHT)) * (r.prey ? HAUL : 1);
    const d = DIR[r.dir]!;
    r.vx = f32(r.vx + (d[0] * fast - r.vx) * GRIP);
    r.vz = f32(r.vz + (d[1] * fast - r.vz) * GRIP);
    // Standing still is standing still: nothing to send.
    if (!fast && r.vx * r.vx + r.vz * r.vz < 4e-4) r.vx = r.vz = 0;
    const [x, z] = around(r.x + r.vx / FRAME_HZ, r.z + r.vz / FRAME_HZ);
    r.x = f32(x);
    r.z = f32(z);
  }
  /** Not two on one spot. */
  private shove() {
    const list = this.runners;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i]!, list[j]!];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const d2 = dx * dx + dz * dz;
        if (d2 >= ROOM * ROOM) continue;
        const d = Math.sqrt(d2);
        const [ux, uz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
        const by = (ROOM - d) / 2;
        for (const [r, k] of [
          [a, -by],
          [b, by],
        ] as const) {
          const [x, z] = around(r.x + ux * k, r.z + uz * k);
          r.x = f32(x);
          r.z = f32(z);
        }
      }
  }

  private unravel(r: Runner) {
    const q = r.prey ? this.runner(r.prey) : undefined;
    if (!q) return;
    const most = Math.min(UNRAVEL / FRAME_HZ, q.length - SHORTEST, (LONGEST - r.length) / KEPT);
    if (most > 0) {
      q.length = f32(q.length - most);
      r.length = f32(r.length + most * KEPT);
      this.won.set(r.id, (this.won.get(r.id) ?? 0) + most * KEPT);
    }
    const { x, z } = q.yarn.end;
    if (most <= 1e-4) this.snap(r, q, Snap.done);
    else if (Math.hypot(x - r.x, z - r.z) > THREAD || this.frame - r.caughtAt > GRASP) this.snap(r, q, Snap.long);
    else if (blocked(r.x, r.z, x, z)) this.snap(r, q, Snap.blocked);
  }
  private snap(r: Runner, q: Runner, why: Snap) {
    r.prey = '';
    q.thief = '';
    r.handsAt = this.frame + CATCH_WAIT;
    q.safeAt = this.frame + SAFE_FRAMES;
    this.events.push({ type: 'snap', id: r.id, prey: q.id, why, won: this.won.get(r.id) ?? 0 });
  }
  private grab(r: Runner) {
    if (r.prey || this.frame < r.handsAt) return;
    for (const q of this.runners) {
      if (q === r || q.thief || this.frame < q.safeAt || q.length < SHORTEST + 0.5) continue;
      const { x, z } = q.yarn.end;
      if (Math.hypot(x - r.x, z - r.z) > CATCH || blocked(r.x, r.z, x, z)) continue;
      r.prey = q.id;
      r.caughtAt = this.frame;
      q.thief = r.id;
      this.won.set(r.id, 0);
      this.events.push({ type: 'catch', id: r.id, prey: q.id });
      return;
    }
  }
  private pick(r: Runner) {
    const near = (p: { x: number; z: number }) => Math.hypot(p.x - r.x, p.z - r.z) < PICK;
    const { golden } = this;
    if (golden && near(golden)) {
      this.gold = Math.floor((this.frame - this.goAt) / GOLD_EVERY);
      r.length = f32(Math.min(LONGEST, r.length + GOLD_LENGTH));
      this.events.push({ type: 'wool', id: r.id, gold: true });
    }
    for (let i = 0; i < BALLS; i++) {
      if (!near(this.ball(i))) continue;
      this.taken[i]!++;
      r.length = f32(Math.min(LONGEST, r.length + BALL_LENGTH));
      this.events.push({ type: 'wool', id: r.id, gold: false });
    }
  }
}
