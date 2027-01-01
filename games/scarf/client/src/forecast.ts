import {
  type Action,
  type ActionMessage,
  BALLS,
  DASH_FRAMES,
  DASH_SPEED,
  DASH_WAIT,
  DIR,
  ENDS_EVERY,
  FRAME_HZ,
  MAX_LEAD,
  PICK,
  type Runner,
  SAFE_FRAMES,
  SHORTEST,
  type ScarfStateView,
  Square,
  Yarn,
  ballAt,
  neck,
} from '@rally/game-scarf-server';
import { Tail } from './tail.ts';

/**
 * The square as it will be when what we do now reaches the server. Every patch says exactly where everybody is at one
 * frame; from there the same rules (sim.ts) run on to the present, with what we did and the server has not dealt with
 * yet. So our own steps start under the finger, and unless somebody bumps into us the server gets the very same.
 *
 * Who catches which end, and how long a scarf is, is only ever the server's to say. What nobody could know, where a
 * rival turns, arrives late: they are then moved to where they are by now, quickly but not at once (`drift`).
 */

const PER_MS = FRAME_HZ / 1000;
/** How fast a wrong guess fades, per second, and from where on it is not worth hiding (units). */
const SETTLE = 12;
const TOO_FAR = 3;
/** A ball of wool we ran over is gone at once; if the server never heard of it, it is back after this, in ms. */
const GONE_MS = 700;
/** Nobody on a page catches, so nobody's scarf there needs to be dragged: see tail.ts. */
const NO_YARN = new Yarn();

interface Pending {
  seq: number;
  at: number;
  action: Action;
}

export type News =
  | { type: 'wool'; id: string; gold: boolean; x: number; z: number }
  | { type: 'catch'; id: string; prey: string }
  | { type: 'snap'; id: string; prey: string }
  | { type: 'dash'; id: string };

/** Somebody as drawn. */
export interface Shown {
  x: number;
  z: number;
  /** Units a second. */
  speed: number;
  dir: number;
  go: boolean;
  dashing: boolean;
  /** Metres of scarf, and where it lies: x, z by turns from the neck to the end. */
  length: number;
  tail: readonly number[];
  prey: string;
  thief: string;
  /** Somebody could catch the end of it now. */
  loose: boolean;
}

export class Forecast {
  me = '';
  square: Square | null = null;
  /** Which match this is. */
  key = '';
  private match = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private readonly drift = new Map<string, { x: number; z: number }>();
  private readonly tails = new Map<string, Tail>();
  /** The server's frame is at least `now * PER_MS +` the largest of these. */
  private heard: { at: number; offset: number }[] = [];
  /** The same for the frame we show, moving towards what it should be. */
  private offset: number | null = null;
  private lead = 0;
  /** Frames past the last whole one. */
  private part = 0;
  private news: News[] = [];
  /** What has been told of each. */
  private readonly told = new Map<string, { prey: string; dashAt: number; safeAt: number }>();
  private readonly lies: { taken: number; x: number; z: number; gone: number }[] = [];
  private gold = { n: -1, gone: -Infinity };
  private now = 0;

  /** A patch: `now` is when it came, in ms, `rtt` the last round trip. */
  observe(state: ScarfStateView, now: number, rtt: number | null) {
    const key = `${state.match}`;
    if (state.phase === 'waiting' || state.match === 0) {
      this.square = null;
      this.key = '';
      return;
    }
    this.now = now;
    if (key !== this.key || !this.square) {
      this.key = key;
      this.match = state.match;
      this.seq = 0;
      this.pending = [];
      this.heard = [];
      this.offset = null;
      this.square = null;
      this.news = [];
      this.lies.length = 0;
      this.gold = { n: state.gold, gone: -Infinity };
      for (const m of [this.drift, this.tails, this.told]) m.clear();
    }
    this.heard.push({ at: now, offset: state.frame - now * PER_MS });
    while (now - this.heard[0]!.at > 2500) this.heard.shift();
    this.lead = Math.min(MAX_LEAD, (rtt ?? 80) * PER_MS + 3);
    this.wool(state, now);
    this.rebuild(state, now);
    this.learn(state);
  }

  private due(now: number): number {
    const best = Math.max(...this.heard.map((h) => h.offset));
    const want = best + this.lead;
    if (this.offset === null || Math.abs(want - this.offset) > 30) this.offset = want;
    return now * PER_MS + this.offset;
  }

  private rebuild(state: ScarfStateView, now: number) {
    const before = this.square;
    const square = new Square(state.seed, state.goAt, true);
    square.frame = state.frame;
    square.closed = state.phase === 'over';
    square.gold = state.gold;
    state.players.forEach((p, id) => {
      if (!p.playing) return;
      const { x, z, vx, vz, dir, go, length, dashAt, prey, thief } = p;
      const rest = { handsAt: 0, safeAt: 0, caughtAt: 0, yarn: NO_YARN };
      square.add({ id, x, z, vx, vz, dir, go, length, dashAt, prey, thief, ...rest });
    });
    const done = state.players.get(this.me)?.seq ?? 0;
    this.seq = Math.max(this.seq, done);
    this.pending = this.pending.filter((p) => p.seq > done);
    this.square = square;
    this.run(Math.max(state.frame, Math.floor(this.due(now))));

    const ends = state.frame - (state.frame % ENDS_EVERY);
    for (const r of square.runners) {
      const { ex, ez } = state.players.get(r.id)!;
      const tail = this.tails.get(r.id);
      if (tail) tail.correct(ends, ex, ez);
      else {
        const t = new Tail();
        const d = DIR[r.dir]!;
        // In the middle of a match only the end is known: straight to there, and it finds its way.
        const far = Math.hypot(ex - r.x, ez - r.z);
        const known = state.frame > state.goAt + 30 && far > 0.3;
        t.lay(...neck(r), known ? (ex - r.x) / far : -d[0], known ? (ez - r.z) / far : -d[1], r.length);
        this.tails.set(r.id, t);
      }
    }
    for (const id of this.tails.keys()) if (!square.runner(id)) this.tails.delete(id);
    if (!before) return;
    for (const r of square.runners) {
      const old = before.runner(r.id);
      if (!old) continue;
      const d = this.drift.get(r.id) ?? { x: 0, z: 0 };
      // Where they were shown a moment ago, seen from where they are now.
      const t = (square.frame - before.frame) / FRAME_HZ;
      const x = old.x + d.x + old.vx * t - r.x;
      const z = old.z + d.z + old.vz * t - r.z;
      const l = Math.hypot(x, z);
      if (l < 0.004 || l > TOO_FAR) this.drift.delete(r.id);
      else this.drift.set(r.id, { x, z });
    }
  }

  private run(to: number) {
    const { square } = this;
    if (!square) return;
    // Never far ahead of the last word from the server: without any, everybody stops where they are.
    for (let i = 0; square.frame < to && i < 60; i++) {
      const mine = square.runner(this.me);
      for (const p of this.pending)
        if (mine && (p.at === square.frame || (i === 0 && p.at < square.frame))) square.act(mine, p.action);
      square.advance();
    }
    square.events.length = 0;
  }

  /** On to the present. Returns what could be heard and seen on the way. */
  advance(now: number, dt: number): News[] {
    this.now = now;
    const { square } = this;
    if (!square || !this.heard.length) return [];
    const best = Math.max(...this.heard.map((h) => h.offset)) + this.lead;
    // Clocks drift and connections change: catch up at a pace nobody notices.
    if (this.offset !== null) this.offset += Math.max(-4 * dt, Math.min(4 * dt, best - this.offset));
    const due = this.due(now);
    this.run(Math.floor(due));
    this.part = Math.min(1, Math.max(0, due - square.frame));
    const k = Math.exp(-SETTLE * dt);
    for (const [id, d] of this.drift) {
      d.x *= k;
      d.z *= k;
      if (Math.abs(d.x) + Math.abs(d.z) < 0.004) this.drift.delete(id);
    }
    for (const r of square.runners) {
      const { x, z } = this.place(r);
      this.tails.get(r.id)?.pull(this.frame, ...neck({ x, z, dir: r.dir }), r.length, dt);
      this.tell(r);
    }
    this.pick();
    const out = this.news;
    this.news = [];
    return out;
  }

  // --- what is new ------------------------------------------------------------------------------------------------
  private tell(r: Runner) {
    const was = this.told.get(r.id);
    if (!was) return;
    if (r.dashAt > was.dashAt) {
      was.dashAt = r.dashAt;
      this.news.push({ type: 'dash', id: r.id });
    }
  }
  /** Who is at whose scarf, by the last patch. */
  private learn(state: ScarfStateView) {
    state.players.forEach((p, id) => {
      const was = this.told.get(id);
      if (!was) {
        this.told.set(id, { prey: p.prey, dashAt: p.dashAt, safeAt: 0 });
        return;
      }
      if (p.prey === was.prey) return;
      if (was.prey) {
        this.news.push({ type: 'snap', id, prey: was.prey });
        const q = this.told.get(was.prey);
        if (q) q.safeAt = state.frame + SAFE_FRAMES;
      }
      if (p.prey) this.news.push({ type: 'catch', id, prey: p.prey });
      was.prey = p.prey;
    });
    for (const id of this.told.keys()) if (!state.players.get(id)) this.told.delete(id);
  }
  private wool(state: ScarfStateView, now: number) {
    /** Whoever stands there: pages are not told who took it. */
    const taker = (x: number, z: number) => {
      let [best, far] = ['', 2];
      for (const r of this.square?.runners ?? []) {
        const d = Math.hypot(r.x - x, r.z - z);
        if (d < far) [best, far] = [r.id, d];
      }
      return best;
    };
    state.taken.forEach((taken, i) => {
      const at = this.lies[i];
      if (at?.taken === taken) return;
      // One that we took was told of when we did.
      if (at && at.gone < now - GONE_MS) {
        const id = taker(at.x, at.z);
        if (id) this.news.push({ type: 'wool', id, gold: false, x: at.x, z: at.z });
      }
      this.lies[i] = { taken, ...ballAt(state.seed, i, taken), gone: -Infinity };
    });
    if (state.gold !== this.gold.n) {
      const at = this.square?.golden;
      if (at && this.gold.n >= 0 && this.gold.gone < now - GONE_MS) {
        const id = taker(at.x, at.z);
        if (id) this.news.push({ type: 'wool', id, gold: true, ...at });
      }
      this.gold = { n: state.gold, gone: -Infinity };
    }
  }
  /** What we run over is ours at once. */
  private pick() {
    const { square, now } = this;
    const r = square?.runner(this.me);
    if (!square || !r || square.closed || square.frame < square.goAt) return;
    const near = (p: { x: number; z: number }) => Math.hypot(p.x - r.x, p.z - r.z) < PICK * 0.96;
    for (const at of this.lies)
      if (now - at.gone > GONE_MS * 2 && near(at)) {
        at.gone = now;
        this.news.push({ type: 'wool', id: r.id, gold: false, x: at.x, z: at.z });
      }
    const { golden } = square;
    if (golden && now - this.gold.gone > GONE_MS * 2 && near(golden)) {
      this.gold.gone = now;
      this.news.push({ type: 'wool', id: r.id, gold: true, ...golden });
    }
  }

  // --- what is to be seen -----------------------------------------------------------------------------------------
  /** Where ball `i` lies, or null while it is on its way into somebody's scarf. */
  ball(i: number): { taken: number; x: number; z: number } | null {
    const at = this.lies[i];
    return at && i < BALLS && this.now - at.gone > GONE_MS ? at : null;
  }
  get golden(): { x: number; z: number } | null {
    return this.now - this.gold.gone > GONE_MS ? (this.square?.golden ?? null) : null;
  }
  /** The frame on screen, with its fraction. */
  get frame(): number {
    return (this.square?.frame ?? 0) + this.part;
  }
  private place(r: Runner): { x: number; z: number } {
    const d = this.drift.get(r.id);
    const t = this.part / FRAME_HZ;
    return { x: r.x + r.vx * t + (d?.x ?? 0), z: r.z + r.vz * t + (d?.z ?? 0) };
  }
  /** How somebody is drawn. */
  show(id: string, out: Shown): boolean {
    const r = this.square?.runner(id);
    const tail = this.tails.get(id);
    if (!r || !tail) return false;
    Object.assign(out, this.place(r));
    out.speed = Math.min(DASH_SPEED, Math.hypot(r.vx, r.vz));
    out.dir = r.dir;
    out.go = r.go;
    out.dashing = r.dashAt > 0 && this.frame - r.dashAt < DASH_FRAMES;
    out.length = tail.length;
    out.tail = tail.yarn.at;
    out.prey = r.prey;
    out.thief = r.thief;
    out.loose = !r.thief && r.length >= SHORTEST + 0.5 && this.frame > (this.told.get(id)?.safeAt ?? 0);
    return true;
  }
  /** How much of the wait for our next dash is over, 0 … 1. */
  get wind(): number {
    const r = this.square?.runner(this.me);
    return r?.dashAt ? Math.min(1, (this.frame - r.dashAt) / DASH_WAIT) : 1;
  }

  /** Do it now. What to tell the server, or null if it means nothing at the moment. */
  act(action: Action): ActionMessage | null {
    const { square } = this;
    const r = square?.runner(this.me);
    if (!square || !r || square.closed) return null;
    if (action.kind === 'dash') {
      // The one they have just begun may not have been run yet.
      const begun = this.pending.some((p) => p.action.kind === 'dash' && square.frame - p.at < DASH_WAIT);
      if (begun || !square.canDash(r)) return null;
    }
    const p = { seq: ++this.seq, at: square.frame, action };
    this.pending.push(p);
    return { match: this.match, seq: p.seq, at: p.at, ...action };
  }
}
