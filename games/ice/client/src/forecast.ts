import {
  type Action,
  type ActionMessage,
  FRAME_HZ,
  Field,
  type Floe,
  HURRY,
  Ice,
  type IceStateView,
  MAX_LEAD,
  Mode,
  newWalker,
  unpack,
} from '@rally/game-ice-server';

/**
 * The ice as it will be when what we do now reaches the server. Every patch says exactly where everybody is at one
 * frame; from there the same rules (sim.ts) run on to the present, with what we did and the server has not dealt with
 * yet. So our own steps start under the finger, and unless somebody bumps into us the server gets the very same.
 *
 * What comes off, thaws or goes under is only ever the server's to say: the page keeps the ice as of the last patch.
 * What nobody could know, where a rival turns, arrives late: they are then moved to where they are by now, quickly but
 * not at once (`drift`).
 */

const PER_MS = FRAME_HZ / 1000;
/** How fast a wrong guess fades, per second, and from where on it is not worth hiding (units). */
const SETTLE = 12;
const TOO_FAR = 3;

interface Pending {
  seq: number;
  at: number;
  action: Action;
}

export type News =
  | { type: 'break'; floe: Floe }
  /** On a piece that came off, or over the edge. */
  | { type: 'ride'; id: string }
  | { type: 'saved'; id: string }
  | { type: 'splash'; id: string };

/** Somebody as drawn. */
export interface Shown {
  x: number;
  z: number;
  /** Units a second. */
  speed: number;
  dir: number;
  go: boolean;
  mode: Mode;
  floe: number;
  /** Riding: how much of the time to get back is left, in seconds. */
  left: number;
}

export class Forecast {
  me = '';
  ice: Ice | null = null;
  /** The ice as the server last had it. */
  field: Field | null = null;
  /** Which round of which match this is. */
  key = '';
  private round = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private readonly drift = new Map<string, { x: number; z: number }>();
  /** The server's frame is at least `now * PER_MS +` the largest of these. */
  private heard: { at: number; offset: number }[] = [];
  /** The same for the frame we show, moving towards what it should be. */
  private offset: number | null = null;
  private lead = 0;
  /** Frames past the last whole one. */
  private part = 0;
  private broke: Floe[] = [];
  /** What has been shown of each. */
  private readonly told = new Map<string, Mode>();

  /** A patch: `now` is when it came, in ms, `rtt` the last round trip. */
  observe(state: IceStateView, now: number, rtt: number | null) {
    const key = `${state.match}:${state.round}`;
    if (state.phase === 'waiting' || state.round === 0) {
      this.ice = this.field = null;
      this.key = '';
      return;
    }
    if (key !== this.key || !this.field) {
      this.key = key;
      this.round = state.round;
      this.seq = 0;
      this.pending = [];
      this.drift.clear();
      this.told.clear();
      this.heard = [];
      this.offset = null;
      this.ice = null;
      this.broke = [];
      this.field = new Field(state.seed, state.goAt);
    }
    const { field } = this;
    state.floes.forEach((f, i) => {
      if (i < field.floes.length) return;
      // In the order it happened: what the sun took before this piece came off is not in it.
      field.thaw(f.at);
      const floe = field.breakOff(unpack(f.cells), f.at, f.by);
      // Whoever joins does not need to hear of it all.
      if (state.frame - f.at < FRAME_HZ) this.broke.push(floe);
    });
    field.thaw(state.frame);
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

  private rebuild(state: IceStateView, now: number) {
    const before = this.ice;
    const ice = new Ice(this.field!, true);
    ice.frame = state.frame;
    ice.closed = state.phase === 'score' || state.phase === 'over';
    state.players.forEach((p, id) => {
      if (!p.playing) return;
      const { x, z, vx, vz, dir, go, until, floe } = p;
      ice.add({ ...newWalker(id, x, z, dir), vx, vz, go, until, floe, mode: p.mode as Mode });
    });
    const done = state.players.get(this.me)?.seq ?? 0;
    this.seq = Math.max(this.seq, done);
    this.pending = this.pending.filter((p) => p.seq > done);
    this.ice = ice;
    this.run(Math.max(state.frame, Math.floor(this.due(now))));
    if (!before) return;
    for (const w of ice.walkers) {
      const old = before.walker(w.id);
      if (!old) continue;
      const d = this.drift.get(w.id) ?? { x: 0, z: 0 };
      // Where they were shown a moment ago, seen from where they are now.
      const t = (ice.frame - before.frame) / FRAME_HZ;
      const x = old.x + d.x + old.vx * t - w.x;
      const z = old.z + d.z + old.vz * t - w.z;
      const l = Math.hypot(x, z);
      if (l < 0.004 || l > TOO_FAR) this.drift.delete(w.id);
      else this.drift.set(w.id, { x, z });
    }
  }

  private run(to: number) {
    const { ice } = this;
    if (!ice) return;
    // Never far ahead of the last word from the server: without any, everybody stops where they are.
    for (let i = 0; ice.frame < to && i < 60; i++) {
      const mine = ice.walker(this.me);
      for (const p of this.pending)
        if (mine && (p.at === ice.frame || (i === 0 && p.at < ice.frame))) ice.act(mine, p.action);
      ice.advance();
    }
  }

  /** On to the present. Returns what could be heard and seen on the way. */
  advance(now: number, dt: number): News[] {
    if (!this.ice || !this.heard.length) return [];
    const best = Math.max(...this.heard.map((h) => h.offset)) + this.lead;
    // Clocks drift and connections change: catch up at a pace nobody notices.
    if (this.offset !== null) this.offset += Math.max(-4 * dt, Math.min(4 * dt, best - this.offset));
    const due = this.due(now);
    this.run(Math.floor(due));
    this.part = Math.min(1, Math.max(0, due - this.ice.frame));
    const k = Math.exp(-SETTLE * dt);
    for (const [id, d] of this.drift) {
      d.x *= k;
      d.z *= k;
      if (Math.abs(d.x) + Math.abs(d.z) < 0.004) this.drift.delete(id);
    }
    return this.news();
  }

  private news(): News[] {
    const out: News[] = this.broke.map((floe) => ({ type: 'break', floe }));
    this.broke = [];
    for (const { id, mode } of this.ice!.walkers) {
      const was = this.told.get(id);
      this.told.set(id, mode);
      if (was === undefined || was === mode) continue;
      out.push({ type: mode === Mode.ride ? 'ride' : mode === Mode.walk ? 'saved' : 'splash', id });
    }
    return out;
  }

  /** The frame on screen, with its fraction. */
  get frame(): number {
    return (this.ice?.frame ?? 0) + this.part;
  }
  /** How somebody is drawn. */
  show(id: string, out: Shown): boolean {
    const w = this.ice?.walker(id);
    if (!w) return false;
    const d = this.drift.get(id);
    const t = this.part / FRAME_HZ;
    out.x = w.x + w.vx * t + (d?.x ?? 0);
    out.z = w.z + w.vz * t + (d?.z ?? 0);
    out.speed = Math.min(HURRY, Math.hypot(w.vx, w.vz));
    out.dir = w.dir;
    out.go = w.go;
    out.mode = w.mode;
    out.floe = w.floe;
    out.left = w.mode === Mode.ride ? Math.max(0, (w.until - this.frame) / FRAME_HZ) : 0;
    return true;
  }

  /** Do it now. What to tell the server, or null if it means nothing at the moment. */
  act(action: Action): ActionMessage | null {
    const { ice } = this;
    const w = ice?.walker(this.me);
    if (!ice || !w || ice.closed || w.mode === Mode.out) return null;
    const p = { seq: ++this.seq, at: ice.frame, action };
    this.pending.push(p);
    return { round: this.round, seq: p.seq, at: p.at, ...action };
  }
}
