import {
  Green,
  HOLES,
  MAX_LEAD,
  MAX_SPEED,
  STEP_HZ,
  newBall,
  type GolfStateView,
  type Putt,
  type PuttMessage,
  type SimEvent,
} from '@rally/game-golf-server';

/**
 * The balls as they will be when what we do now reaches the server. Every patch says exactly how they are at one step;
 * from there the same physics (sim.ts) runs on to the present, with our own putts that the server has not dealt with
 * yet. A putt starts under the finger, and unless somebody else interferes the server gets the very same result.
 *
 * What nobody could know, a rival's putt, arrives late: their ball is then moved to where it is by now, quickly but not
 * at once (`drift`).
 */

const PER_MS = STEP_HZ / 1000;
/** How fast a wrong guess fades, per second, and from where on it is not worth hiding. */
const SETTLE = 13;
const TOO_FAR = 2.6;

interface Pending extends Putt {
  seq: number;
  at: number;
}

export class Forecast {
  me = '';
  green: Green | null = null;
  /** Which hole of which match this is. */
  key = '';
  private round = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private readonly drift = new Map<string, { x: number; z: number }>();
  /** The server's step is at least `now * PER_MS +` the largest of these. */
  private heard: { at: number; offset: number }[] = [];
  /** The same for the step we show, moving towards what it should be. */
  private offset: number | null = null;
  private lead = 0;
  /** Steps past the last whole one. */
  private part = 0;
  /** Up to here the noises have been made. */
  private frontier = 0;
  private events: SimEvent[] = [];
  /** What has been shown of each ball: putts, splashes and sinks are told by what changed, whoever told us. */
  private readonly told = new Map<string, { strokes: number; sunk: boolean; frozen: number; x: number; z: number }>();

  /** A patch: `now` is when it came, in ms, `rtt` the last round trip. */
  observe(state: GolfStateView, now: number, rtt: number | null) {
    const key = `${state.match}:${state.round}`;
    if (state.phase === 'waiting' || state.round === 0) {
      this.green = null;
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
      this.green = null;
      this.frontier = state.step;
    }
    this.heard.push({ at: now, offset: state.step - now * PER_MS });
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

  private rebuild(state: GolfStateView, now: number) {
    const before = this.green;
    const green = new Green(HOLES[state.hole] ?? HOLES[0]!, state.cup);
    green.step = state.step;
    state.players.forEach((p, id) => {
      if (!p.playing) return;
      const { x, z, vx, vz, safeX, safeZ, frozen, sunk, strokes } = p;
      green.add({ ...newBall(id, [0, 0]), x, z, vx, vz, safeX, safeZ, frozen, sunk, strokes });
    });
    const done = state.players.get(this.me)?.seq ?? 0;
    this.seq = Math.max(this.seq, done);
    this.pending = this.pending.filter((p) => p.seq > done);
    this.green = green;
    this.run(Math.max(state.step, Math.floor(this.due(now))));
    if (!before) return;
    for (const b of green.balls) {
      const old = before.ball(b.id);
      if (!old) continue;
      const d = this.drift.get(b.id) ?? { x: 0, z: 0 };
      // Where it was shown a moment ago, seen from where it is now.
      const steps = green.step - before.step;
      const x = old.x + d.x + (old.vx * steps) / STEP_HZ - b.x;
      const z = old.z + d.z + (old.vz * steps) / STEP_HZ - b.z;
      const l = Math.hypot(x, z);
      if (l < 0.002 || l > TOO_FAR || b.sunk || b.frozen > green.step) this.drift.delete(b.id);
      else this.drift.set(b.id, { x, z });
    }
  }

  private run(to: number) {
    const { green } = this;
    if (!green) return;
    // Never far ahead of the last word from the server: without any, the balls stop where they are.
    for (let n = 0; green.step < to && n < 90; n++) {
      const mine = green.ball(this.me);
      for (const p of this.pending)
        if (mine && (p.at === green.step || (n === 0 && p.at < green.step))) green.putt(mine, p);
      green.advance();
      if (green.step > this.frontier) this.events.push(...green.events);
      green.events.length = 0;
    }
    this.frontier = Math.max(this.frontier, green.step);
  }

  /** On to the present. Returns what could be heard and seen on the way. */
  advance(now: number, dt: number): SimEvent[] {
    if (!this.green || !this.heard.length) return [];
    const best = Math.max(...this.heard.map((h) => h.offset)) + this.lead;
    // Clocks drift and connections change: catch up at a pace nobody notices.
    if (this.offset !== null) this.offset += Math.max(-4 * dt, Math.min(4 * dt, best - this.offset));
    const due = this.due(now);
    this.run(Math.floor(due));
    this.part = Math.min(1, Math.max(0, due - this.green.step));
    const k = Math.exp(-SETTLE * dt);
    for (const [id, d] of this.drift) {
      d.x *= k;
      d.z *= k;
      if (Math.abs(d.x) + Math.abs(d.z) < 0.002) this.drift.delete(id);
    }
    return this.news();
  }

  private news(): SimEvent[] {
    const out: SimEvent[] = this.events.filter((e) => e.type === 'wall' || e.type === 'bump' || e.type === 'clack');
    this.events = [];
    for (const b of this.green!.balls) {
      const { id, strokes, sunk, frozen, x, z } = b;
      const t = this.told.get(id);
      if (t) {
        const v = Math.hypot(b.vx, b.vz);
        if (strokes > t.strokes && v > 0)
          out.push({ type: 'putt', id, dx: b.vx / v, dz: b.vz / v, power: Math.min(1, v / MAX_SPEED) });
        if (frozen > t.frozen) out.push({ type: 'splash', id, x: t.x, z: t.z, by: '' });
        if (sunk && !t.sunk) out.push({ type: 'sink', id, by: '' });
      }
      // A stroke is never told twice, even if it was taken back and came again.
      const most = Math.max(strokes, t?.strokes ?? 0);
      this.told.set(id, { strokes: most, sunk, frozen: Math.max(frozen, t?.frozen ?? 0), x, z });
    }
    return out;
  }

  /** The step on screen, with its fraction. */
  get step(): number {
    return (this.green?.step ?? 0) + this.part;
  }
  /** Where a ball is shown. */
  place(id: string, out: { x: number; z: number }): boolean {
    const b = this.green?.ball(id);
    if (!b) return false;
    const d = this.drift.get(id);
    const t = b.sunk ? 0 : this.part / STEP_HZ;
    out.x = b.x + b.vx * t + (d?.x ?? 0);
    out.z = b.z + b.vz * t + (d?.z ?? 0);
    return true;
  }

  get canPutt(): boolean {
    const b = this.green?.ball(this.me);
    return !!b && this.green!.canPutt(b);
  }
  /** Hit our ball now. What to tell the server, or null if it is still rolling. */
  putt(putt: Putt): PuttMessage | null {
    const { green } = this;
    const b = green?.ball(this.me);
    if (!green || !b || !green.canPutt(b) || !(putt.power > 0)) return null;
    const p = { ...putt, seq: ++this.seq, at: green.step };
    this.pending.push(p);
    return { round: this.round, ...p };
  }

  /** The way our ball would take, alone on the grass: a point every step, `steps` at most. */
  preview(putt: Putt, steps: number): { x: number; z: number }[] {
    const { green } = this;
    const b = green?.ball(this.me);
    if (!green || !b) return [];
    const g = new Green(green.hole, green.hole.cups.indexOf(green.cup));
    g.step = green.step;
    const mine = newBall(this.me, [b.x, b.z]);
    g.add(mine);
    g.putt(mine, putt);
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < steps && !mine.sunk; i++) {
      g.advance();
      if (mine.frozen > g.step) break;
      out.push({ x: mine.x, z: mine.z });
      if (mine.vx === 0 && mine.vz === 0) break;
    }
    return out;
  }
}
