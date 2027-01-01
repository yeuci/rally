import {
  BLADE,
  BLADE_FROM,
  BLADE_TO,
  BODY,
  BURY,
  CELL,
  COUNCIL_BODY,
  FRAME_HZ,
  GRIP,
  HEAVE_FAR,
  HEAVE_FRAMES,
  HEAVE_LEAST,
  HEAVE_MOST,
  HEAVE_WAIT,
  HEAVE_WIDE,
  HEAVY,
  KERB,
  LANE,
  LAP,
  PICK,
  PLAY_TIME,
  ROOM,
  SALT,
  SALT_EVERY,
  SALT_FIRST,
  SPEED,
  STORM_TIME,
  STUCK_FRAMES,
  STUCK_WAIT,
  THROW_FROM,
  THROW_TO,
  TURNING,
} from './constants.ts';
import { Snow } from './snow.ts';
import { DIR, type Ground, TURN, between, chance, groundFor, middleOf, wrap } from './street.ts';

/**
 * Somebody and their plough. `x … salt` is all there is to know: it travels as it is, and a page carries on from it.
 * Places and speeds are float32, and rounded to it in every frame, so both sides get the same.
 */
export interface Plough {
  id: string;
  /** Whose garden is theirs. */
  garden: number;
  x: number;
  z: number;
  /** Metres a second, forwards. */
  v: number;
  /** The way it points, and the way they want to go, of `TURN`. */
  head: number;
  want: number;
  go: boolean;
  /** The frame they last heaved in (0 = never), where it comes down, and how much of it is in the air. */
  heaveAt: number;
  hx: number;
  hz: number;
  flying: number;
  /** The frame somebody else's snow came down on them, 0 = never. */
  stuckAt: number;
  /** Units they can still melt. */
  salt: number;
}

export type SimEvent =
  | { type: 'heave'; id: string; amount: number }
  /** It came down, on whom. */
  | { type: 'land'; id: string; amount: number; hit: string[] }
  | { type: 'salt'; id: string };

/** Drive that way or stop; heave what is before the blade over the fence. */
export type Action = { kind: 'steer'; dir: number; go: boolean } | { kind: 'heave' };

const f32 = Math.fround;
/** Over the whole width of the blade, a bit closer than the cells. */
const ACROSS = 7;
const DEEP = 5;

/** Where the council's plough is in `frame`. */
export function councilAt(
  seed: number,
  frame: number,
  goAt: number,
): { x: number; z: number; head: number; way: number } {
  const way = chance(seed, 41, 1) < 0.5 ? 1 : -1;
  const gone = (Math.max(0, frame - goAt) * TURN) / LAP;
  const at = wrap(Math.floor(chance(seed, 42, 1) * TURN) + way * gone);
  const d = DIR[at]!;
  return { x: d[0] * LANE, z: d[1] * LANE, head: wrap(at + (way * TURN) / 4), way };
}

export function newPlough(id: string, garden: number, ground: Ground): Plough {
  const mid = middleOf(garden, ground.gardens);
  const d = DIR[mid]!;
  // Before one's own house, looking at the street.
  const r = ground.rim - 0.4;
  return {
    ...{ id, garden, x: f32(d[0] * r), z: f32(d[1] * r), v: 0, head: wrap(mid + TURN / 2), want: wrap(mid + TURN / 2) },
    ...{ go: false, heaveAt: 0, hx: 0, hz: 0, flying: 0, stuckAt: 0, salt: 0 },
  };
}

/** One match on the street. */
export class Street {
  readonly seed: number;
  readonly ground: Ground;
  readonly snow: Snow;
  frame = 0;
  /** Nobody moves before this frame. */
  readonly goAt: number;
  /** From this frame on it storms. */
  readonly stormAt: number;
  /** Time is up: nothing changes any more. */
  closed = false;
  ploughs: Plough[] = [];
  /** A sack of salt: where it lies, and the frame it came in (0 = there is none). */
  sack = { at: 0, x: 0, z: 0 };
  /** A page runs ahead of the server, but who gets what is the server's to say. */
  readonly page: boolean;
  events: SimEvent[] = [];
  /** What the plough of one garden has moved into each: `from * gardens + to`. Below zero: out of it. Server only. */
  readonly moved: Int32Array;
  private sacks = 0;

  constructor(
    seed: number,
    gardens: number,
    goAt: number,
    options: { page?: boolean; playTime?: number; stormAt?: number } = {},
  ) {
    this.seed = seed >>> 0;
    this.ground = groundFor(gardens);
    this.snow = new Snow(this.ground);
    this.goAt = goAt;
    this.stormAt = options.stormAt ?? stormFrom(goAt, options.playTime ?? PLAY_TIME);
    this.page = options.page ?? false;
    this.moved = new Int32Array(gardens * gardens);
  }

  add(p: Plough) {
    this.ploughs.push(p);
    // The same order everywhere, whoever came first.
    this.ploughs.sort((a, b) => a.garden - b.garden);
    const { gardens } = this.ground;
    this.moved.fill(0, p.garden * gardens, (p.garden + 1) * gardens);
  }
  remove(id: string) {
    const p = this.plough(id);
    if (p?.flying) this.land(p);
    this.ploughs = this.ploughs.filter((q) => q.id !== id);
  }
  plough(id: string): Plough | undefined {
    return this.ploughs.find((p) => p.id === id);
  }
  stuck(p: Plough): boolean {
    return p.stuckAt > 0 && this.frame - p.stuckAt < STUCK_FRAMES;
  }
  rested(p: Plough): boolean {
    return p.flying === 0 && (p.heaveAt === 0 || this.frame - p.heaveAt >= HEAVE_WAIT);
  }
  canHeave(p: Plough): boolean {
    return this.frame >= this.goAt && this.rested(p) && !this.stuck(p) && this.load(p) >= HEAVE_LEAST;
  }

  act(p: Plough, a: Action): boolean {
    if (this.closed) return false;
    if (a.kind === 'heave') {
      if (!this.canHeave(p)) return false;
      p.flying = this.scoop(p);
      p.heaveAt = Math.max(1, this.frame);
      const d = DIR[p.head]!;
      const [x, z] = this.ground.onto(p.x + d[0] * HEAVE_FAR, p.z + d[1] * HEAVE_FAR);
      p.hx = f32(x);
      p.hz = f32(z);
      this.events.push({ type: 'heave', id: p.id, amount: p.flying });
      return true;
    }
    p.want = wrap(a.dir);
    p.go = a.go;
    return true;
  }

  /** One frame on. */
  advance() {
    this.frame++;
    if (this.closed) return;
    weather(this.snow, this.seed, this.frame, this.goAt, this.stormAt);
    if (this.frame >= this.goAt) {
      for (const p of this.ploughs) this.drive(p);
      this.shove();
      for (const p of this.ploughs) if (p.v > 0.15 && !this.stuck(p)) this.push(p);
      this.council();
      for (const p of this.ploughs) if (p.flying && this.frame - p.heaveAt >= HEAVE_FRAMES) this.land(p);
      if (!this.page) this.salt();
    }
    this.snow.slide(this.frame);
  }
  /** Whatever is in the air comes down. */
  settle() {
    for (const p of this.ploughs) if (p.flying) this.land(p);
  }

  /** What lies before the blade. */
  load(p: Plough): number {
    const { ground, snow } = this;
    const d = DIR[p.head]!;
    let sum = 0;
    for (let s = -3; s <= 3; s++)
      for (let f = 0; f < 4; f++) {
        const [a, b] = [BLADE_TO + 0.12 + f * CELL, s * CELL * 0.95];
        const n = ground.cell(p.x + d[0] * a - d[1] * b, p.z + d[1] * a + d[0] * b);
        if (n >= 0) sum += snow.h[n]!;
      }
    return sum;
  }

  private drive(p: Plough) {
    if (this.stuck(p)) {
      p.v = 0;
      return;
    }
    const off = between(p.head, p.want);
    let along = 1;
    if (p.go) {
      p.head = wrap(p.head + Math.max(-TURNING, Math.min(TURNING, off)));
      // Round first, then on.
      along = Math.max(0.3, 1 - Math.abs(off) / (TURN * 0.3));
    }
    const fast = p.go ? (SPEED * along) / (1 + this.load(p) * HEAVY) : 0;
    p.v = f32(p.v + (fast - p.v) * GRIP);
    // Standing still is standing still: nothing to send.
    if (!fast && p.v < 0.02) p.v = 0;
    const d = DIR[p.head]!;
    const [x, z] = this.ground.around(p.x + (d[0] * p.v) / FRAME_HZ, p.z + (d[1] * p.v) / FRAME_HZ);
    p.x = f32(x);
    p.z = f32(z);
  }

  /** Not two on one spot, and nobody where the council is. */
  private shove() {
    const list = this.ploughs;
    const move = (p: Plough, dx: number, dz: number) => {
      const [x, z] = this.ground.around(p.x + dx, p.z + dz);
      p.x = f32(x);
      p.z = f32(z);
    };
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i]!, list[j]!];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const d2 = dx * dx + dz * dz;
        if (d2 >= ROOM * ROOM) continue;
        const d = Math.sqrt(d2);
        const [ux, uz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
        const by = (ROOM - d) / 2;
        move(a, -ux * by, -uz * by);
        move(b, ux * by, uz * by);
      }
    const c = councilAt(this.seed, this.frame, this.goAt);
    const near = BODY + COUNCIL_BODY;
    for (const p of list) {
      const [dx, dz] = [p.x - c.x, p.z - c.z];
      const d2 = dx * dx + dz * dz;
      if (d2 >= near * near) continue;
      const d = Math.sqrt(d2);
      const [ux, uz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
      move(p, ux * (near - d), uz * (near - d));
    }
  }

  /** The blade: what it scrapes up goes before it. */
  private push(p: Plough) {
    const { ground, snow } = this;
    const d = DIR[p.head]!;
    for (let s = -ACROSS; s <= ACROSS; s++) {
      const b = (s / ACROSS) * BLADE;
      for (let f = 0; f < DEEP; f++) {
        const a = BLADE_FROM + ((BLADE_TO - BLADE_FROM) * f) / (DEEP - 1);
        const n = ground.cell(p.x + d[0] * a - d[1] * b, p.z + d[1] * a + d[0] * b);
        if (n < 0 || !snow.h[n]) continue;
        let amount = snow.take(n);
        this.count(p, ground.owner[n]!, -amount);
        if (p.salt > 0) {
          const melt = Math.min(p.salt, amount);
          p.salt -= melt;
          amount -= melt;
          if (!amount) continue;
        }
        // A little further and a little wider, now here, now there.
        const on = BLADE_TO + 0.22 + ((s * 7 + f * 3 + this.frame) & 3) * 0.08;
        const out = b * 1.05;
        snow.pour(p.x + d[0] * on - d[1] * out, p.z + d[1] * on + d[0] * out, amount, d[0], d[1], (to, n2) =>
          this.count(p, ground.owner[to]!, n2),
        );
      }
    }
  }

  /** Everything up to a metre before the blade, as much as one can carry. */
  private scoop(p: Plough): number {
    const { ground, snow } = this;
    const d = DIR[p.head]!;
    let got = 0;
    for (let f = 0; f < 11; f++)
      for (let s = -ACROSS; s <= ACROSS; s++) {
        const [a, b] = [BLADE_FROM + f * 0.14, (s / ACROSS) * BLADE];
        const n = ground.cell(p.x + d[0] * a - d[1] * b, p.z + d[1] * a + d[0] * b);
        if (n < 0 || !snow.h[n] || got + snow.h[n]! > HEAVE_MOST) continue;
        const amount = snow.take(n);
        got += amount;
        this.count(p, ground.owner[n]!, -amount);
      }
    return got;
  }
  private land(p: Plough) {
    const { ground, snow } = this;
    const amount = p.flying;
    p.flying = 0;
    // In a round heap: a spiral from the middle out.
    const lumps = 40;
    for (let i = 0; i < lumps; i++) {
      const d = DIR[wrap(i * 391)]!;
      const r = HEAVE_WIDE * Math.sqrt((i + 0.5) / lumps);
      const part = Math.floor((amount * (i + 1)) / lumps) - Math.floor((amount * i) / lumps);
      snow.pour(p.hx + d[0] * r, p.hz + d[1] * r, part, d[0], d[1], (to, n) => this.count(p, ground.owner[to]!, n));
    }
    const hit: string[] = [];
    for (const q of this.ploughs) {
      if (q === p || (q.stuckAt > 0 && this.frame - q.stuckAt < STUCK_WAIT)) continue;
      const [dx, dz] = [q.x - p.hx, q.z - p.hz];
      if (dx * dx + dz * dz > BURY * BURY) continue;
      q.stuckAt = this.frame;
      q.v = 0;
      hit.push(q.id);
    }
    this.events.push({ type: 'land', id: p.id, amount, hit });
  }
  private count(p: Plough, garden: number, amount: number) {
    const { gardens } = this.ground;
    if (garden < gardens) this.moved[p.garden * gardens + garden]! += amount;
  }

  /** The council clears the road, slowly: into whichever garden it happens to pass. */
  private council() {
    const { ground, snow, seed, frame } = this;
    const c = councilAt(seed, frame, this.goAt);
    const d = DIR[c.head]!;
    for (let s = -ACROSS; s <= ACROSS; s++) {
      const [a, b] = [COUNCIL_BODY + 0.1, (s / ACROSS) * 0.95];
      const [x, z] = [c.x + d[0] * a - d[1] * b, c.z + d[1] * a + d[0] * b];
      const n = ground.cell(x, z);
      if (n < 0 || !snow.h[n] || x * x + z * z >= KERB * KERB) continue;
      const r = KERB + THROW_FROM + chance(seed, frame, 50, s + ACROSS) * (THROW_TO - THROW_FROM);
      const k = r / Math.sqrt(x * x + z * z);
      snow.pour(x * k, z * k, snow.take(n), 0, 0);
    }
  }

  /** Every so often a sack of salt, at the gate of whoever has the most snow. */
  private salt() {
    const { frame, ground, sack } = this;
    if (sack.at) {
      for (const p of this.ploughs) {
        if (Math.hypot(p.x - sack.x, p.z - sack.z) > PICK) continue;
        p.salt = SALT;
        this.sack = { at: 0, x: 0, z: 0 };
        this.events.push({ type: 'salt', id: p.id });
        return;
      }
    }
    if ((frame - this.goAt - SALT_FIRST) % SALT_EVERY || frame < this.goAt + SALT_FIRST || sack.at) return;
    const sums = this.snow.sums();
    let worst = this.ploughs[0]?.garden ?? 0;
    for (const { garden } of this.ploughs) if (sums[garden]! > sums[worst]!) worst = garden;
    // At the kerb, more or less in the middle of it.
    const turn = (chance(this.seed, 60, this.sacks++) - 0.5) * (TURN / ground.gardens) * 0.5;
    const d = DIR[wrap(middleOf(worst, ground.gardens) + turn)]!;
    this.sack = { at: frame, x: f32(d[0] * (KERB + 0.5)), z: f32(d[1] * (KERB + 0.5)) };
  }
}

export const stormFrom = (goAt: number, playTime: number) =>
  goAt + Math.round(Math.max(0, playTime - STORM_TIME) * FRAME_HZ);
/** What the snow does by itself before anything is done to it. */
export function weather(snow: Snow, seed: number, frame: number, goAt: number, stormAt: number) {
  if (frame >= goAt) snow.fall(seed, frame, frame >= stormAt);
}
