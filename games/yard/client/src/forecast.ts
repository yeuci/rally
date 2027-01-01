import {
  type Action,
  type ActionMessage,
  FRAME_HZ,
  HEAVE_FRAMES,
  HEAVE_WAIT,
  MAX_LEAD,
  type Plough,
  STUCK_FRAMES,
  type Snow,
  SnowReader,
  Street,
  type YardPlayerView,
  type YardStateView,
  councilAt,
} from '@rally/game-yard-server';

/**
 * The street as it will be when what we do now reaches the server. Every patch says exactly where everybody is at one
 * frame, and the snow of that frame came just before it; from there the same rules (sim.ts) run on to the present, with
 * what we did and the server has not dealt with yet. So our own plough and the snow before it move under the finger, and
 * unless somebody gets in the way the server gets the very same.
 *
 * What nobody could know, where a rival turns, arrives late: they are then moved to where they are by now, quickly but
 * not at once (`drift`). The snow does not need that: it is smoothed where it is drawn (drifts.ts).
 */

const PER_MS = FRAME_HZ / 1000;
/** How fast a wrong guess fades, per second, and from where on it is not worth hiding (metres). */
const SETTLE = 12;
const TOO_FAR = 3;
/** Ask for all of the snow at most so often, in ms. */
const ASK_MS = 700;
/** Without news from the server nobody goes further than this, in frames. */
const BLIND = 60;

interface Pending {
  seq: number;
  at: number;
  action: Action;
}

export type News =
  | { type: 'heave'; id: string }
  | { type: 'land'; id: string; x: number; z: number; amount: number }
  | { type: 'buried'; id: string }
  | { type: 'salt'; id: string }
  | { type: 'sack' };

/** Somebody as drawn. */
export interface Shown {
  garden: number;
  x: number;
  z: number;
  /** Metres a second. */
  speed: number;
  /** Of `TURN`, with a fraction. */
  head: number;
  go: boolean;
  /** What lies before the blade, in units. */
  load: number;
  /** Salt left, in units. */
  salt: number;
  /** 0 … 1 while they dig themselves out, 1 = just buried; 0 = free. */
  stuck: number;
  /** Their snow in the air: 0 … 1 of the way, −1 = none. */
  flight: number;
  hx: number;
  hz: number;
  flying: number;
}

export class Forecast {
  me = '';
  street: Street | null = null;
  /** Which match this is. */
  key = '';
  /** Somebody has to ask the server for all of the snow. */
  ask: () => void = () => {};
  private askedAt = -Infinity;
  private match = 0;
  private seq = 0;
  private pending: Pending[] = [];
  private reader: SnowReader | null = null;
  private letters: Uint8Array[] = [];
  private readonly drift = new Map<string, { x: number; z: number; head: number }>();
  /** The server's frame is at least `now * PER_MS +` the largest of these. */
  private heard: { at: number; offset: number }[] = [];
  /** The same for the frame we show, moving towards what it should be. */
  private offset: number | null = null;
  private lead = 0;
  /** Frames past the last whole one. */
  private part = 0;
  private news: News[] = [];
  /** What has been told of each. */
  private readonly told = new Map<string, { heaveAt: number; landed: number; stuckAt: number; salt: number }>();
  private sackAt = 0;
  private finished = false;

  /** Some of the snow: it belongs to the patch that comes next. */
  letter(bytes: Uint8Array) {
    this.letters.push(bytes);
    // Nobody is reading (the page is asleep): what is old is of no use without what comes after it.
    if (this.letters.length > 400) this.letters.splice(0, this.letters.length - 400);
  }

  /** A patch: `now` is when it came, in ms, `rtt` the last round trip. */
  observe(state: YardStateView, now: number, rtt: number | null) {
    if (state.phase === 'waiting' || state.match === 0 || !state.gardens) {
      this.street = null;
      this.reader = null;
      this.key = '';
      return;
    }
    const key = `${state.match}:${state.seed}:${state.gardens}`;
    if (key !== this.key) {
      this.key = key;
      this.match = state.match;
      this.seq = 0;
      this.pending = [];
      this.heard = [];
      this.offset = null;
      this.street = null;
      this.news = [];
      this.sackAt = state.sackAt;
      this.finished = false;
      const { seed, gardens, goAt, stormAt } = state;
      this.reader = new SnowReader({ seed, gardens, goAt, stormAt });
      for (const m of [this.drift, this.told]) m.clear();
    }
    this.finished = state.phase === 'over';
    this.heard.push({ at: now, offset: state.frame - now * PER_MS });
    while (now - this.heard[0]!.at > 2500) this.heard.shift();
    this.lead = Math.min(MAX_LEAD, (rtt ?? 80) * PER_MS + 3);
    const { reader } = this;
    if (!reader) return;
    for (const l of this.letters.splice(0)) reader.read(l);
    // The snow stays as it is once time is up, and nobody sends any more of it.
    const fits = reader.frame === state.frame || (this.finished && reader.frame >= 0);
    if (!fits) {
      if (now - this.askedAt > ASK_MS) {
        this.askedAt = now;
        this.ask();
      }
      return;
    }
    this.rebuild(state, reader.snow, now);
    this.learn(state);
  }

  private due(now: number): number {
    const best = Math.max(...this.heard.map((h) => h.offset));
    const want = best + this.lead;
    if (this.offset === null || Math.abs(want - this.offset) > 30) this.offset = want;
    return now * PER_MS + this.offset;
  }

  private rebuild(state: YardStateView, snow: Snow, now: number) {
    const before = this.street;
    const street = new Street(state.seed, state.gardens, state.goAt, { page: true, stormAt: state.stormAt });
    street.snow.copyFrom(snow);
    street.frame = state.frame;
    street.closed = this.finished;
    street.sack = { at: state.sackAt, x: state.sackX, z: state.sackZ };
    state.players.forEach((p, id) => {
      if (p.playing) street.add(ploughOf(id, p));
    });
    const done = state.players.get(this.me)?.seq ?? 0;
    this.seq = Math.max(this.seq, done);
    this.pending = this.pending.filter((p) => p.seq > done);
    this.street = street;
    this.run(Math.max(state.frame, Math.floor(this.due(now))));

    if (!before) return;
    for (const p of street.ploughs) {
      const old = before.plough(p.id);
      if (!old) continue;
      const d = this.drift.get(p.id) ?? { x: 0, z: 0, head: 0 };
      // Where they were shown a moment ago, seen from where they are now.
      const t = (street.frame - before.frame) / FRAME_HZ;
      const [vx, vz] = velocity(old);
      const x = old.x + d.x + vx * t - p.x;
      const z = old.z + d.z + vz * t - p.z;
      let head = (((old.head + d.head - p.head) % 1024) + 1536) % 1024;
      head -= 512;
      const l = Math.hypot(x, z);
      if ((l < 0.004 && Math.abs(head) < 1) || l > TOO_FAR) this.drift.delete(p.id);
      else this.drift.set(p.id, { x, z, head });
    }
  }

  private run(to: number) {
    const { street } = this;
    if (!street) return;
    // Never far ahead of the last word from the server: without any, everybody stops where they are.
    for (let i = 0; street.frame < to && i < BLIND; i++) {
      const mine = street.plough(this.me);
      for (const p of this.pending)
        if (mine && (p.at === street.frame || (i === 0 && p.at < street.frame))) street.act(mine, p.action);
      street.advance();
    }
    street.events.length = 0;
  }

  /** On to the present. Returns what could be heard and seen on the way. */
  advance(now: number, dt: number): News[] {
    const { street } = this;
    if (!street || !this.heard.length) return [];
    const best = Math.max(...this.heard.map((h) => h.offset)) + this.lead;
    // Clocks drift and connections change: catch up at a pace nobody notices.
    if (this.offset !== null) this.offset += Math.max(-4 * dt, Math.min(4 * dt, best - this.offset));
    const due = this.due(now);
    // A connection that is down: do not run on into nothing.
    if (now - this.heard.at(-1)!.at < 1200) this.run(Math.floor(due));
    this.part = Math.min(1, Math.max(0, due - street.frame));
    const k = Math.exp(-SETTLE * dt);
    for (const [id, d] of this.drift) {
      d.x *= k;
      d.z *= k;
      d.head *= k;
      if (Math.abs(d.x) + Math.abs(d.z) + Math.abs(d.head) * 0.01 < 0.004) this.drift.delete(id);
    }
    for (const p of street.ploughs) this.tell(p);
    const out = this.news;
    this.news = [];
    return out;
  }

  // --- what is new ------------------------------------------------------------------------------------------------
  private tell(p: Plough) {
    const { frame } = this.street!;
    const was = this.told.get(p.id);
    if (!was) {
      // In the middle of a match: what was before is no news.
      this.told.set(p.id, { heaveAt: p.heaveAt, landed: p.heaveAt, stuckAt: p.stuckAt, salt: p.salt });
      return;
    }
    if (p.heaveAt > was.heaveAt) {
      was.heaveAt = p.heaveAt;
      this.news.push({ type: 'heave', id: p.id });
    }
    if (p.heaveAt > was.landed && frame >= p.heaveAt + HEAVE_FRAMES) {
      was.landed = p.heaveAt;
      this.news.push({ type: 'land', id: p.id, x: p.hx, z: p.hz, amount: this.thrown.get(p.id) ?? 600 });
    }
    if (p.flying) this.thrown.set(p.id, p.flying);
    if (p.stuckAt > was.stuckAt) {
      // The page may be wrong about it, but not about one of a moment ago.
      if (p.stuckAt > was.stuckAt + STUCK_FRAMES || was.stuckAt === 0) this.news.push({ type: 'buried', id: p.id });
      was.stuckAt = p.stuckAt;
    }
  }
  private readonly thrown = new Map<string, number>();
  /** Who has the salt is the server's to say. */
  private learn(state: YardStateView) {
    if (state.sackAt && state.sackAt !== this.sackAt) this.news.push({ type: 'sack' });
    this.sackAt = state.sackAt;
    state.players.forEach((p, id) => {
      const was = this.told.get(id);
      if (!was) return;
      if (p.salt > was.salt) this.news.push({ type: 'salt', id });
      was.salt = p.salt;
    });
    for (const id of this.told.keys()) if (!state.players.get(id)) this.told.delete(id);
  }

  // --- what is to be seen -----------------------------------------------------------------------------------------
  /** The frame on screen, with its fraction. */
  get frame(): number {
    return (this.street?.frame ?? 0) + this.part;
  }
  get storm(): boolean {
    return !!this.street && this.street.frame >= this.street.stormAt;
  }
  /** Where the council is. */
  get council(): { x: number; z: number; head: number; way: number } | null {
    return this.street ? councilAt(this.street.seed, this.frame, this.street.goAt) : null;
  }
  /** How somebody is drawn. */
  show(id: string, out: Shown): boolean {
    const { street } = this;
    const p = street?.plough(id);
    if (!street || !p) return false;
    const d = this.drift.get(id);
    const t = this.finished ? 0 : this.part / FRAME_HZ;
    const [vx, vz] = velocity(p);
    out.garden = p.garden;
    out.x = p.x + vx * t + (d?.x ?? 0);
    out.z = p.z + vz * t + (d?.z ?? 0);
    out.speed = p.v;
    out.head = p.head + (d?.head ?? 0);
    out.go = p.go;
    out.load = street.load(p);
    out.salt = p.salt;
    const gone = this.frame - p.stuckAt;
    out.stuck = p.stuckAt > 0 && gone < STUCK_FRAMES ? 1 - gone / STUCK_FRAMES : 0;
    out.flight = p.flying ? Math.min(1, (this.frame - p.heaveAt) / HEAVE_FRAMES) : -1;
    out.hx = p.hx;
    out.hz = p.hz;
    out.flying = p.flying;
    return true;
  }
  /** How much of the wait for our next heave is over, 0 … 1, and whether there is enough before the blade. */
  get heave(): { wind: number; ready: boolean } {
    const p = this.street?.plough(this.me);
    if (!this.street || !p) return { wind: 0, ready: false };
    const wind = p.heaveAt ? Math.min(1, (this.frame - p.heaveAt) / HEAVE_WAIT) : 1;
    return { wind, ready: this.street.canHeave(p) };
  }

  /** Do it now. What to tell the server, or null if it means nothing at the moment. */
  act(action: Action): ActionMessage | null {
    const { street } = this;
    const mine = street?.plough(this.me);
    if (!street || !mine || street.closed) return null;
    if (action.kind === 'heave') {
      // The one they have just thrown may not have been run yet.
      const thrown = this.pending.some((p) => p.action.kind === 'heave' && street.frame - p.at < HEAVE_WAIT);
      if (thrown || !street.canHeave(mine)) return null;
    }
    const p = { seq: ++this.seq, at: street.frame, action };
    this.pending.push(p);
    return { match: this.match, seq: p.seq, at: p.at, ...action };
  }
}

function velocity(p: Plough): [number, number] {
  const a = (p.head / 1024) * Math.PI * 2;
  return [Math.cos(a) * p.v, Math.sin(a) * p.v];
}
/** A plough as the state has it. */
export function ploughOf(id: string, p: YardPlayerView): Plough {
  const { garden, x, z, v, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt } = p;
  return { id, garden, x, z, v, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt };
}
