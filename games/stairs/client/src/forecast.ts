import {
  type Action,
  type ActionMessage,
  type Climber,
  FRAME_HZ,
  MAX_LEAD,
  Mode,
  type SimEvent,
  Stairs,
  type StairsStateView,
  laneOf,
  leapFrames,
  newClimber,
} from '@rally/game-stairs-server';

/**
 * The staircase as it will be when what we do now reaches the server. Every patch says exactly how everybody is at one
 * frame; from there the same rules (sim.ts) run on to the present, with what we did and the server has not dealt with
 * yet. A leap starts under the finger, and unless somebody comes tumbling down the server gets the very same.
 *
 * What nobody could know, what a rival does, arrives late: they are then moved to where they are by now, quickly but
 * not at once (`drift`).
 */

const PER_MS = FRAME_HZ / 1000;
/** How fast a wrong guess fades, per second, and from where on it is not worth hiding (steps). */
const SETTLE = 13;
const TOO_FAR = 5;

interface Pending {
  seq: number;
  at: number;
  action: Action;
}

export type News =
  | { type: 'leap'; id: string; n: number }
  | { type: 'land'; id: string; wet: boolean }
  | { type: 'wobble'; id: string }
  /** Grabbed hold in time. */
  | { type: 'steady'; id: string }
  | { type: 'fall'; id: string; cause: number }
  | { type: 'floor'; id: string }
  | { type: 'ring'; id: string }
  | Extract<SimEvent, { type: 'caught' | 'bowl' }>;

/** Somebody as drawn. */
export interface Shown {
  s: number;
  x: number;
  mode: Mode;
  /** How far into this mode they are, 0 … 1 (leaping), or seconds since it began (the rest). */
  t: number;
  n: number;
  held: boolean;
}

export class Forecast {
  me = '';
  stairs: Stairs | null = null;
  /** Which round of which match this is. */
  key = '';
  private round = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private readonly drift = new Map<string, { s: number; x: number }>();
  /** The server's frame is at least `now * PER_MS +` the largest of these. */
  private heard: { at: number; offset: number }[] = [];
  /** The same for the frame we show, moving towards what it should be. */
  private offset: number | null = null;
  private lead = 0;
  /** Frames past the last whole one. */
  private part = 0;
  /** Up to here the noises have been made. */
  private frontier = 0;
  private events: SimEvent[] = [];
  /** What has been shown of each: told by what changed, whoever told us. */
  private readonly told = new Map<string, { mode: Mode; leaps: number; falls: number; since: number }>();

  /** A patch: `now` is when it came, in ms, `rtt` the last round trip. */
  observe(state: StairsStateView, now: number, rtt: number | null) {
    const key = `${state.match}:${state.round}`;
    if (state.phase === 'waiting' || state.round === 0) {
      this.stairs = null;
      this.key = '';
      return;
    }
    if (key !== this.key) {
      this.key = key;
      this.round = state.round;
      this.seq = 0;
      this.pending = [];
      this.drift.clear();
      this.told.clear();
      this.heard = [];
      this.offset = null;
      this.stairs = null;
      this.frontier = state.frame;
    }
    this.heard.push({ at: now, offset: state.frame - now * PER_MS });
    while (now - this.heard[0]!.at > 2500) this.heard.shift();
    this.lead = Math.min(MAX_LEAD, (rtt ?? 80) * PER_MS + 3);
    this.rebuild(state, now);
  }

  private due(now: number): number {
    const best = Math.max(...this.heard.map((h) => h.offset));
    const want = best + this.lead;
    if (this.offset === null || Math.abs(want - this.offset) > 30) this.offset = want;
    return now * PER_MS + this.offset;
  }

  private rebuild(state: StairsStateView, now: number) {
    const before = this.stairs;
    const stairs = new Stairs(state.seed, state.round, state.goAt);
    stairs.frame = state.frame;
    stairs.only = this.me;
    stairs.washed = state.washed;
    stairs.waveAt = state.waveAt;
    stairs.closed = state.phase === 'score' || state.phase === 'over';
    state.players.forEach((p, id) => {
      if (!p.playing) return;
      const { s, x, until, to, tx, n, held, falls, leaps } = p;
      const [mode, cause] = [p.mode as Climber['mode'], p.cause as Climber['cause']];
      if (mode === Mode.rang) stairs.closed = true;
      stairs.add({ ...newClimber(id, 0), s, x, mode, until, to, tx, n, held, cause, falls, leaps, root: id });
    });
    const done = state.players.get(this.me)?.seq ?? 0;
    this.seq = Math.max(this.seq, done);
    this.pending = this.pending.filter((p) => p.seq > done);
    this.stairs = stairs;
    this.run(Math.max(state.frame, Math.floor(this.due(now))));
    if (!before) return;
    for (const c of stairs.climbers) {
      const old = before.climber(c.id);
      if (!old) continue;
      const d = this.drift.get(c.id) ?? { s: 0, x: 0 };
      // Where they were shown a moment ago, seen from where they are now. Standing still that is all there is to it;
      // on the way, the same way goes on.
      const frames = stairs.frame - before.frame;
      const v = speedOf(old, before.frame);
      const s = old.s + d.s + v.s * frames - c.s;
      const x = old.x + d.x + v.x * frames - c.x;
      const l = Math.hypot(s, x);
      if (l < 0.004 || l > TOO_FAR) this.drift.delete(c.id);
      else this.drift.set(c.id, { s, x });
    }
  }

  private run(to: number) {
    const { stairs } = this;
    if (!stairs) return;
    // Never far ahead of the last word from the server: without any, everybody stops where they are.
    for (let i = 0; stairs.frame < to && i < 90; i++) {
      const mine = stairs.climber(this.me);
      for (const p of this.pending)
        if (mine && (p.at === stairs.frame || (i === 0 && p.at < stairs.frame))) stairs.act(mine, p.action);
      stairs.advance();
      if (stairs.frame > this.frontier) this.events.push(...stairs.events);
      stairs.events.length = 0;
    }
    this.frontier = Math.max(this.frontier, stairs.frame);
  }

  /** On to the present. Returns what could be heard and seen on the way. */
  advance(now: number, dt: number): News[] {
    if (!this.stairs || !this.heard.length) return [];
    const best = Math.max(...this.heard.map((h) => h.offset)) + this.lead;
    // Clocks drift and connections change: catch up at a pace nobody notices.
    if (this.offset !== null) this.offset += Math.max(-4 * dt, Math.min(4 * dt, best - this.offset));
    const due = this.due(now);
    this.run(Math.floor(due));
    this.part = Math.min(1, Math.max(0, due - this.stairs.frame));
    const k = Math.exp(-SETTLE * dt);
    for (const [id, d] of this.drift) {
      d.s *= k;
      d.x *= k;
      if (Math.abs(d.s) + Math.abs(d.x) < 0.004) this.drift.delete(id);
    }
    return this.news();
  }

  private news(): News[] {
    const stairs = this.stairs!;
    const out: News[] = [];
    for (const e of this.events) if (e.type === 'caught' || e.type === 'bowl') out.push(e);
    this.events = [];
    for (const c of stairs.climbers) {
      const { id, mode, leaps, falls } = c;
      const t = this.told.get(id);
      if (!t) {
        this.told.set(id, { mode, leaps, falls, since: stairs.frame });
        continue;
      }
      // Leaps and falls are counted, so none is told twice, even if it was taken back and came again.
      if (leaps > t.leaps) out.push({ type: 'leap', id, n: c.n });
      if (falls > t.falls) out.push({ type: 'fall', id, cause: c.cause });
      if (mode !== t.mode) {
        if (t.mode === Mode.leap && (mode === Mode.stand || mode === Mode.wobble || mode === Mode.rang))
          out.push({ type: 'land', id, wet: stairs.foam(c.s, laneOf(c.x)) > 0 });
        if (mode === Mode.wobble) out.push({ type: 'wobble', id });
        if (t.mode === Mode.wobble && mode === Mode.stand) out.push({ type: 'steady', id });
        if (mode === Mode.up) out.push({ type: 'floor', id });
        if (mode === Mode.rang) out.push({ type: 'ring', id });
        t.since = stairs.frame;
      }
      Object.assign(t, { mode, leaps: Math.max(leaps, t.leaps), falls: Math.max(falls, t.falls) });
    }
    return out;
  }

  /** The frame on screen, with its fraction. */
  get frame(): number {
    return (this.stairs?.frame ?? 0) + this.part;
  }
  /** How somebody is drawn. */
  show(id: string, out: Shown): boolean {
    const c = this.stairs?.climber(id);
    if (!c) return false;
    const { frame } = this.stairs!;
    const d = this.drift.get(id);
    const v = speedOf(c, frame);
    out.s = Math.max(0, c.s + v.s * this.part + (d?.s ?? 0));
    out.x = c.x + v.x * this.part + (d?.x ?? 0);
    out.mode = c.mode;
    out.n = c.n;
    out.held = c.held;
    out.t =
      c.mode === Mode.leap
        ? Math.min(1, Math.max(0, 1 - (c.until - frame - this.part) / leapFrames(c.n)))
        : (this.frame - (this.told.get(id)?.since ?? frame)) / FRAME_HZ;
    return true;
  }

  get canLeap(): boolean {
    const c = this.stairs?.climber(this.me);
    return !!c && this.stairs!.canLeap(c);
  }
  /** Do it now. What to tell the server, or null if it means nothing at the moment. */
  act(action: Action): ActionMessage | null {
    const { stairs } = this;
    const c = stairs?.climber(this.me);
    if (!stairs || !c || stairs.closed) return null;
    if (action.kind === 'leap' && !stairs.canLeap(c)) return null;
    const p = { seq: ++this.seq, at: stairs.frame, action };
    this.pending.push(p);
    return { round: this.round, seq: p.seq, at: p.at, ...action };
  }
}

/** Steps and units a frame, for the ways that are straight. */
function speedOf(c: Climber, frame: number): { s: number; x: number } {
  if (c.mode === Mode.leap) {
    const left = Math.max(1, c.until - frame);
    return { s: (c.to - c.s) / left, x: (c.tx - c.x) / left };
  }
  if (c.mode === Mode.fall) return { s: -(4.5 + Math.min(4, c.s - c.to) * 0.9) / FRAME_HZ, x: 0 };
  return { s: 0, x: 0 };
}
