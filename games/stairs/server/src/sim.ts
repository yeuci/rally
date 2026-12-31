import {
  BOWL_FALL,
  BOWL_SIDE,
  BOWL_STEPS,
  DUCK_FALL,
  DUCK_FROM,
  DUCK_SIDE,
  DUCK_SPEED,
  EDGE,
  FRAME_HZ,
  LANE,
  LANES,
  MAX_LEAP,
  MAX_SIDE,
  ROLL_ON,
  ROOM,
  STEADY_FRAMES,
  SWERVE,
  SWERVE_STEPS,
  TOP,
  UP_FRAMES,
  WAVE_FALL,
  WAVE_FROM,
  WAVE_SPEED,
  WAVE_TO,
  leapFrames,
  slipFall,
  wobbleFrames,
} from './constants.ts';

/** What somebody is doing. `rang`: at the top, with a hand on the bell. */
export const Mode = { stand: 0, leap: 1, wobble: 2, fall: 3, up: 4, rang: 5 } as const;
export type Mode = (typeof Mode)[keyof typeof Mode];
/** What brought them down. */
export const Cause = { none: 0, slip: 1, wave: 2, duck: 3, bowled: 4 } as const;
export type Cause = (typeof Cause)[keyof typeof Cause];

/**
 * Somebody on the stairs. `s … leaps` is all there is to know: it travels as it is, and a page carries on from it.
 * Heights and places are float32, and rounded to it in every frame, so both sides get the same.
 */
export interface Climber {
  id: string;
  /** Which step, with a fraction on the way, and how far to the side. */
  s: number;
  x: number;
  mode: Mode;
  /** The frame this mode ends in (a leap, a wobble, getting up; standing: until then no leap). */
  until: number;
  /** Where the leap or the fall ends. */
  to: number;
  tx: number;
  /** How many steps the last leap was over. */
  n: number;
  /** A finger is down: holding on. */
  held: boolean;
  cause: Cause;
  /** Falls and leaps on this staircase, so that a page can tell one from the next. */
  falls: number;
  leaps: number;
  /** Server only: whose tumble this is part of, and how many went down in it. */
  root: string;
  swept: number;
}

export type SimEvent =
  | { type: 'fall'; id: string; cause: Cause; from: number }
  /** `by`: who began the tumble that got them. `swept`: how many that is by now. */
  | { type: 'bowl'; id: string; by: string; swept: number }
  /** Somebody who held on stopped somebody who fell. */
  | { type: 'caught'; id: string; faller: string }
  | { type: 'ring'; id: string };

export type Action = { kind: 'grip'; on: boolean } | { kind: 'leap'; n: number; dx: number };

const f32 = Math.fround;
const clampX = (x: number) => f32(Math.max(-EDGE, Math.min(EDGE, x)));

/** Whole numbers in, the same number in [0, 1) out, on every phone. */
export function chance(seed: number, a: number, b: number, c = 0): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export const laneOf = (x: number) => Math.max(0, Math.min(LANES - 1, Math.floor(x / LANE + LANES / 2)));
export const laneX = (lane: number) => (lane - (LANES - 1) / 2) * LANE;

export const newClimber = (id: string, x: number): Climber => ({
  ...{ id, s: 0, x: f32(x), mode: Mode.stand, until: 0, to: 0, tx: 0, n: 0, held: false },
  ...{ cause: Cause.none, falls: 0, leaps: 0, root: '', swept: 0 },
});

/** Frames between ducks on each level (0 = none), and how many lanes of a step stay dry. */
const DUCK_GAP = [0, 0, 160, 130, 110];
const level = (n: number) => Math.max(1, Math.min(DUCK_GAP.length - 1, n));

/**
 * The staircase of one round and everybody on it. What comes down it follows from `seed`, `level` and the frame alone:
 * a page that knows those knows every wave and every duck ahead of time.
 */
export class Stairs {
  readonly seed: number;
  readonly level: number;
  frame = 0;
  /** Nobody leaves the floor before this frame. */
  goAt = 0;
  /** Waves that have gone all the way down, and the frame the next one sets out in. */
  washed = 0;
  waveAt = 0;
  /** The round is decided: no more leaps. */
  closed = false;
  climbers: Climber[] = [];
  /** A page that runs ahead of the server does not know what the others have just done, so there only this one falls:
   * the rest do when the server says so. '' = everybody. */
  only = '';
  events: SimEvent[] = [];

  constructor(seed: number, lvl: number, goAt = 0) {
    this.seed = seed >>> 0;
    this.level = level(lvl);
    this.start(goAt);
  }
  /** Begin at `goAt`; nothing has come down yet. */
  start(goAt: number) {
    this.goAt = goAt;
    this.washed = 0;
    this.waveAt = goAt + this.pause(0);
  }
  private pause(wave: number) {
    return Math.round((3.6 + chance(this.seed, wave, 901) * 2.6) * FRAME_HZ);
  }

  add(c: Climber) {
    this.climbers.push(c);
    // The same order everywhere, whoever came first.
    this.climbers.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  climber(id: string): Climber | undefined {
    return this.climbers.find((c) => c.id === id);
  }

  // --- what comes down -------------------------------------------------------------------------------------------
  /** Where the wave is; `WAVE_FROM` and more: not on its way yet. */
  waveS(frame = this.frame): number {
    return WAVE_FROM - ((frame - this.waveAt) * WAVE_SPEED) / FRAME_HZ;
  }
  /** Duck number `k`: when it sets out, and where it goes down. */
  duck(k: number): { at: number; x: number } {
    const gap = DUCK_GAP[this.level]!;
    const at = this.goAt + 200 + Math.round((k + chance(this.seed, k, 77) * 0.6) * gap);
    return { at, x: laneX(Math.floor(chance(this.seed, k, 78) * LANES)) };
  }
  /** The ducks on the stairs in this frame. */
  ducks(frame = this.frame): { k: number; s: number; x: number }[] {
    const gap = DUCK_GAP[this.level]!;
    const out: { k: number; s: number; x: number }[] = [];
    if (!gap) return out;
    const long = ((DUCK_FROM + 2) / DUCK_SPEED) * FRAME_HZ;
    const first = Math.max(0, Math.floor((frame - long - this.goAt - 200) / gap) - 1);
    for (let k = first; ; k++) {
      const { at, x } = this.duck(k);
      if (at > frame) break;
      const s = DUCK_FROM - ((frame - at) * DUCK_SPEED) / FRAME_HZ;
      if (s > -2) out.push({ k, s, x });
    }
    return out;
  }
  /** How soapy a step is in a lane, 0 … 1. The wave leaves it different from how it found it. */
  foam(s: number, lane: number): number {
    if (s < 1 || s >= TOP) return 0;
    const wash = this.washed + (this.waveS() < s ? 1 : 0);
    return foamAt(this.seed, this.level, wash, s, lane);
  }

  // --- what somebody does ----------------------------------------------------------------------------------------
  canLeap(c: Climber): boolean {
    return c.mode === Mode.stand && this.frame >= this.goAt && this.frame >= c.until && !this.closed;
  }
  act(c: Climber, a: Action): boolean {
    if (a.kind === 'grip') {
      c.held = a.on;
      if (a.on && c.mode === Mode.wobble) this.steady(c);
      return true;
    }
    c.held = false;
    if (!this.canLeap(c)) return false;
    const n = Math.max(1, Math.min(MAX_LEAP, Math.round(a.n), TOP - c.s));
    const dx = Math.max(-MAX_SIDE, Math.min(MAX_SIDE, a.dx));
    c.mode = Mode.leap;
    c.n = n;
    c.to = c.s + n;
    c.tx = clampX(c.x + dx);
    c.until = this.frame + leapFrames(n);
    c.leaps++;
    return true;
  }
  /** Holding on: neither the soap nor anybody falling moves them. */
  grips(c: Climber): boolean {
    return c.held && (c.mode === Mode.stand || c.mode === Mode.wobble);
  }

  private steady(c: Climber) {
    c.mode = Mode.stand;
    c.until = this.frame + STEADY_FRAMES;
  }
  private fall(c: Climber, steps: number, cause: Cause, root: string): boolean {
    if (c.s <= 0 || (this.only && c.id !== this.only)) return false;
    const from = c.s;
    c.mode = Mode.fall;
    c.to = Math.max(0, Math.round(c.s) - steps);
    c.cause = cause;
    c.tx = this.swerve(c);
    c.root = root || c.id;
    c.swept = 0;
    c.falls++;
    this.events.push({ type: 'fall', id: c.id, cause, from });
    return true;
  }
  /** Stairs are not fair: a tumble finds the next one down. */
  private swerve(c: Climber): number {
    let near: Climber | null = null;
    for (const q of this.climbers) {
      if (q === c || q.s <= 0 || q.s >= c.s || c.s - q.s > SWERVE_STEPS || q.mode === Mode.fall) continue;
      if (Math.abs(q.x - c.x) <= SWERVE + BOWL_SIDE / 2 && (!near || q.s > near.s)) near = q;
    }
    return near ? clampX(c.x + Math.max(-SWERVE, Math.min(SWERVE, near.x - c.x))) : c.x;
  }
  private getUp(c: Climber, at: number) {
    c.s = at;
    c.mode = Mode.up;
    c.until = this.frame + UP_FRAMES;
  }
  private land(c: Climber) {
    c.s = c.to;
    c.x = c.tx;
    c.until = this.frame;
    if (c.s >= TOP) {
      if (this.closed) return this.getUp(c, TOP);
      c.mode = Mode.rang;
      this.closed = true;
      this.events.push({ type: 'ring', id: c.id });
      return;
    }
    // A single step is always safe.
    if (c.n > 1 && this.foam(c.s, laneOf(c.x)) > 0) {
      if (c.held) return this.steady(c);
      c.mode = Mode.wobble;
      c.until = this.frame + wobbleFrames(c.n);
    } else c.mode = Mode.stand;
  }

  /** One frame on. */
  advance() {
    this.frame++;
    const { frame, climbers } = this;
    for (const c of climbers) {
      if (c.mode === Mode.leap) {
        const left = c.until - frame;
        if (left <= 0) this.land(c);
        else {
          c.s = f32(c.s + (c.to - c.s) / (left + 1));
          c.x = f32(c.x + (c.tx - c.x) / (left + 1));
        }
      } else if (c.mode === Mode.wobble) {
        if (frame >= c.until) this.fall(c, slipFall(c.n), Cause.slip, '');
      } else if (c.mode === Mode.fall) {
        const speed = 4.5 + Math.min(4, c.s - c.to) * 0.9;
        c.s = f32(c.s - speed / FRAME_HZ);
        c.x = f32(c.x + Math.max(-0.05, Math.min(0.05, c.tx - c.x)));
        if (c.s <= c.to) this.getUp(c, c.to);
      } else if (c.mode === Mode.up && frame >= c.until) {
        c.mode = Mode.stand;
        c.until = frame;
      }
    }
    this.sweep();
    this.tumble();
    this.shuffle();
  }

  /** The wave and the ducks. In the air, or already down, they miss you. */
  private sweep() {
    const w = this.waveS();
    const before = this.waveS(this.frame - 1);
    const ducks = this.ducks();
    for (const c of this.climbers) {
      if (c.s <= 0 || (c.mode !== Mode.stand && c.mode !== Mode.wobble)) continue;
      if (w <= c.s && before > c.s && before <= WAVE_FROM && !this.grips(c)) this.fall(c, WAVE_FALL, Cause.wave, '');
      else if (ducks.some((d) => Math.abs(d.s - c.s) < 0.5 && Math.abs(d.x - c.x) < DUCK_SIDE))
        this.fall(c, DUCK_FALL, Cause.duck, '');
    }
    if (w < WAVE_TO) {
      this.washed++;
      this.waveAt = this.frame + this.pause(this.washed);
    }
  }
  /** Whoever falls takes everybody in the way along, except those who hold on. */
  private tumble() {
    for (const c of this.climbers) {
      if (c.mode !== Mode.fall) continue;
      for (const q of this.climbers) {
        if (q === c || q.s <= 0 || (q.mode !== Mode.stand && q.mode !== Mode.wobble)) continue;
        if (Math.abs(q.x - c.x) >= BOWL_SIDE || q.s > c.s || c.s - q.s >= BOWL_STEPS) continue;
        if (this.grips(q)) {
          this.events.push({ type: 'caught', id: q.id, faller: c.id });
          this.getUp(c, q.s);
          break;
        }
        if (!this.fall(q, BOWL_FALL, Cause.bowled, c.root)) continue;
        c.to = Math.max(0, c.to - ROLL_ON);
        const root = this.climber(c.root) ?? c;
        root.swept++;
        this.events.push({ type: 'bowl', id: q.id, by: c.root, swept: root.swept });
      }
    }
  }
  /** Not two on one spot. */
  private shuffle() {
    const { climbers } = this;
    for (let i = 0; i < climbers.length; i++)
      for (let j = i + 1; j < climbers.length; j++) {
        const a = climbers[i]!;
        const b = climbers[j]!;
        if (a.s !== b.s || a.mode !== Mode.stand || b.mode !== Mode.stand) continue;
        const d = b.x - a.x;
        if (Math.abs(d) >= ROOM) continue;
        const push = d >= 0 ? 0.03 : -0.03;
        a.x = clampX(a.x - push);
        b.x = clampX(b.x + push);
      }
  }
}

/** The soap on one step in one lane after `wash` waves: every step has a dry lane or two, never where the last was. */
export function foamAt(seed: number, lvl: number, wash: number, s: number, lane: number): number {
  const first = Math.floor(chance(seed, wash, s, 1) * LANES);
  if (lane === first) return 0;
  // Fewer dry spots further up and in later rounds.
  const second = Math.floor(chance(seed, wash, s, 2) * LANES);
  if (lane === second && chance(seed, wash, s, 3) > 0.45 + 0.08 * lvl + s / 160) return 0;
  return 0.55 + chance(seed, wash, s, 10 + lane) * 0.45;
}
