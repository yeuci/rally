import {
  ARRIVAL_BONUS,
  CLASH_BASE,
  CLASH_SHARE,
  COUNTDOWN_TIME,
  FIGHT_LIMIT,
  MAX_COUNT,
  MAX_PLAYERS,
  MIN_PLAYERS,
  OVER_TIME,
  READY_TIME,
  RING_MIN_RADIUS,
  RING_RADIUS,
  RING_Y,
  SHRINK_DELAY,
  SHRINK_TIME,
  START_COUNT,
  TRACK_HALF,
  TRACK_LENGTH,
} from './constants.ts';
import { clamp, mulberry32, type Vec2 } from './common.ts';
import { crowdRadius, moveCrowd, type Mover } from './move.ts';
import { applyGate, buildOrbs, buildTrack, isGood, panelsFor, sawX, type Orb, type Track } from './track.ts';

/**
 * - `waiting`: not enough crowds, or a private room before Start.
 * - `countdown`: on the start line; whoever joins now still runs.
 * - `race`: the track; crowds that reach the ring wait inside it (no fighting yet).
 * - `ready`: everyone is in; a breath before the fight.
 * - `fight`: crowds that touch wear each other down, the ring shrinks, pads give runners. Last crowd standing wins.
 * - `over`: the result.
 */
export type Phase = 'waiting' | 'countdown' | 'race' | 'ready' | 'fight' | 'over';
/** Where a crowd is: watching (joined mid-match), on the track, in the ring, or beaten. */
export type Status = 'watching' | 'race' | 'ring' | 'out';
export const STATUSES: readonly Status[] = ['watching', 'race', 'ring', 'out'];

export interface Crowd extends Mover {
  id: string;
  name: string;
  /** Colour and lane, 0–7. */
  slot: number;
  bot: boolean;
  connected: boolean;
  status: Status;
  input: Vec2;
  /** Fractions of runners lost to a clash, not yet taken off. */
  worn: number;
  /** The crowd's size when it reached the ring (with its arrival bonus). */
  entered: number;
  arrival: number;
  place: number;
  /** Who last fought this crowd. */
  foe: string | null;
  /** For achievements. */
  lost: number;
  triples: number;
  beaten: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  entered: number;
  arrival: number;
  beaten: number;
  lost: number;
  triples: number;
}
export interface MatchSummary {
  match: number;
  winner: string | null;
  reason: 'last' | 'time';
  /** Seconds from the start gun to the end. */
  duration: number;
  standings: Standing[];
}

export type MatchEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'gate'; id: string; gate: number; from: number; to: number }
  | { type: 'saw'; id: string; lost: number }
  | { type: 'arrive'; id: string; place: number; bonus: number }
  | { type: 'orb'; id: string; orb: number; gain: number }
  | { type: 'out'; id: string; by: string | null }
  | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  countdownTime: number;
  readyTime: number;
  fightLimit: number;
  overTime: number;
}
export const DEFAULT_RULES: MatchRules = {
  minPlayers: MIN_PLAYERS,
  autoStart: true,
  countdownTime: COUNTDOWN_TIME,
  readyTime: READY_TIME,
  fightLimit: FIGHT_LIMIT,
  overTime: OVER_TIME,
};

/** Radius of the ring `t` seconds into the fight. */
export const ringRadiusAt = (t: number) =>
  RING_RADIUS + (RING_MIN_RADIUS - RING_RADIUS) * clamp((t - SHRINK_DELAY) / SHRINK_TIME, 0, 1);

/** How fast two overlapping crowds shove each other apart on the track, units a second (shared by weight). */
const SHOVE_SPEED = 11;
/** Runners a saw takes per second from a crowd it is `depth` (0–1) into. */
const sawRate = (n: number, depth: number) => (4 + n * 1.5) * depth;

/** The whole game, engine- and network-free. Deterministic for a seed, the joins and the inputs. */
export class SurgeMatch {
  phase: Phase = 'waiting';
  /** Seconds left in `countdown` / `ready` / `over`; seconds elapsed in `race` and `fight`. */
  timer = 0;
  match = 0;
  tick = 0;
  /** Seconds since the start gun (drives the saws). */
  clock = 0;
  winner: string | null = null;
  ringR = RING_RADIUS;
  /** The current match's track. */
  seed: number;
  track: Track;
  orbs: Orb[];
  /** Bitmask of the pads lying in the ring now. */
  orbMask = 0;
  /** Who took each gate (slot), or -1. */
  taken: Int8Array;
  readonly crowds = new Map<string, Crowd>();
  rules: MatchRules;

  private readonly rng: () => number;
  private arrivals = 0;
  private startAsked = false;
  private orbNext = 0;
  private readonly outs: string[] = [];

  constructor(opts: { seed?: number; rules?: Partial<MatchRules> } = {}) {
    this.rng = mulberry32(opts.seed ?? 1);
    this.rules = { ...DEFAULT_RULES, ...opts.rules };
    this.seed = this.nextSeed();
    this.track = buildTrack(this.seed, 3);
    this.orbs = buildOrbs(this.seed);
    this.taken = new Int8Array(this.track.gates.length).fill(-1);
  }

  private nextSeed() {
    return Math.floor(this.rng() * 0xffffffff) >>> 0;
  }

  addPlayer(id: string, name: string, bot = false): Crowd | null {
    const existing = this.crowds.get(id);
    if (existing) return existing;
    const used = new Set([...this.crowds.values()].map((c) => c.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    if (slot >= MAX_PLAYERS) return null;
    const c: Crowd = {
      id,
      name,
      slot,
      bot,
      connected: true,
      status: 'watching',
      input: { x: 0, y: 0 },
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      n: START_COUNT,
      worn: 0,
      entered: 0,
      arrival: 0,
      place: 0,
      foe: null,
      lost: 0,
      triples: 0,
      beaten: 0,
    };
    this.crowds.set(id, c);
    if (this.phase === 'waiting' || this.phase === 'countdown') this.lineUp();
    return c;
  }

  removePlayer(id: string): boolean {
    return this.crowds.delete(id);
  }
  setName(id: string, name: string) {
    const c = this.crowds.get(id);
    if (c) c.name = name;
  }
  setConnected(id: string, connected: boolean) {
    const c = this.crowds.get(id);
    if (!c) return;
    c.connected = connected;
    if (!connected) c.input = { x: 0, y: 0 };
  }
  /** `stick` must already be validated (`parseInput`). */
  setInput(id: string, stick: Vec2) {
    const c = this.crowds.get(id);
    if (c?.connected) c.input = { x: stick.x, y: stick.y };
  }
  /** Private rooms: someone pressed Start. */
  requestStart(): boolean {
    if (this.phase !== 'waiting' || this.crowds.size < this.rules.minPlayers) return false;
    this.startAsked = true;
    return true;
  }

  alive(): Crowd[] {
    return [...this.crowds.values()].filter((c) => c.status === 'race' || c.status === 'ring');
  }

  step(dt: number): MatchEvent[] {
    this.tick++;
    const events: MatchEvent[] = [];
    switch (this.phase) {
      case 'waiting':
        if (this.crowds.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'countdown':
        if (this.crowds.size < this.rules.minPlayers) {
          this.toWaiting(events);
          break;
        }
        this.timer -= dt;
        if (this.timer <= 1e-9) this.setPhase('race', 0, events);
        break;
      case 'race': {
        this.timer += dt;
        this.clock += dt;
        this.moveAll(dt, events);
        this.saws(dt, events);
        const alive = this.alive();
        if (alive.length <= 1) this.finish('last', events);
        else if (alive.every((c) => c.status === 'ring')) this.setPhase('ready', this.rules.readyTime, events);
        break;
      }
      case 'ready':
        this.timer -= dt;
        this.clock += dt;
        this.moveAll(dt, events);
        if (this.alive().length <= 1) this.finish('last', events);
        else if (this.timer <= 1e-9) this.setPhase('fight', 0, events);
        break;
      case 'fight':
        this.timer += dt;
        this.clock += dt;
        this.ringR = ringRadiusAt(this.timer);
        this.moveAll(dt, events);
        this.pads(events);
        this.clash(dt, events);
        if (this.alive().length <= 1) this.finish('last', events);
        else if (this.timer >= this.rules.fightLimit) this.finish('time', events);
        break;
      case 'over':
        this.timer -= dt;
        if (this.timer > 1e-9) break;
        // Private rooms keep going after their first match, like public ones.
        if (this.crowds.size >= this.rules.minPlayers) this.begin(events);
        else this.toWaiting(events);
        break;
    }
    return events;
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }

  private toWaiting(events: MatchEvent[]) {
    this.startAsked = false;
    this.winner = null;
    this.setPhase('waiting', 0, events);
    this.lineUp();
  }

  /** A new match: a new track, everyone on the start line. */
  private begin(events: MatchEvent[]) {
    this.match++;
    this.winner = null;
    this.clock = 0;
    this.ringR = RING_RADIUS;
    this.seed = this.nextSeed();
    this.orbs = buildOrbs(this.seed);
    this.orbMask = 0;
    this.orbNext = 0;
    this.arrivals = 0;
    this.outs.length = 0;
    this.setPhase('countdown', this.rules.countdownTime, events);
    this.lineUp();
  }

  /** Everyone on the start line; the number of gates a row follows the number of crowds. */
  private lineUp() {
    const list = [...this.crowds.values()].sort((a, b) => a.slot - b.slot);
    this.track = buildTrack(this.seed, panelsFor(list.length));
    this.taken = new Int8Array(this.track.gates.length).fill(-1);
    list.forEach((c, i) => {
      c.status = 'race';
      c.x = list.length < 2 ? 0 : (i / (list.length - 1) - 0.5) * 2 * (TRACK_HALF - 1.2);
      c.y = 0;
      c.vx = c.vy = 0;
      c.n = START_COUNT;
      c.worn = c.entered = c.arrival = c.place = c.lost = c.triples = c.beaten = 0;
      c.foe = null;
    });
  }

  private moveAll(dt: number, events: MatchEvent[]) {
    const list = this.alive();
    // Small crowds first: when two reach a gate in the same tick, the smaller one gets it.
    list.sort((a, b) => a.n - b.n || a.slot - b.slot);
    for (const c of list) {
      const before = c.y;
      moveCrowd(c, c.input, dt, this.ringR);
      if (c.status !== 'race') continue;
      for (const g of this.track.gates) {
        if (before >= g.y || c.y < g.y || c.x < g.x0 || c.x >= g.x1 || this.taken[g.id]! >= 0) continue;
        this.taken[g.id] = c.slot;
        const from = c.n;
        c.n = applyGate(from, g);
        if (!isGood(g)) c.lost += from - c.n;
        if (g.op === 'mul' && g.v >= 3) c.triples++;
        events.push({ type: 'gate', id: c.id, gate: g.id, from, to: c.n });
      }
      if (c.y >= TRACK_LENGTH) {
        c.status = 'ring';
        const bonus = ARRIVAL_BONUS[this.arrivals] ?? 0;
        this.arrivals++;
        c.arrival = this.arrivals;
        c.n = Math.min(MAX_COUNT, c.n + bonus);
        c.entered = c.n;
        events.push({ type: 'arrive', id: c.id, place: c.arrival, bonus });
      }
    }
    // Before the fight crowds shoulder each other aside, the heavier one less.
    if (this.phase === 'fight') return;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!,
          b = list[j]!;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const reach = (crowdRadius(a.n) + crowdRadius(b.n)) * 0.95;
        const d = Math.hypot(dx, dy);
        if (d >= reach) continue;
        const push = Math.min(reach - d, SHOVE_SPEED * dt);
        const side = dx === 0 ? (a.slot < b.slot ? 1 : -1) : Math.sign(dx);
        const share = b.n / (a.n + b.n);
        const lim = TRACK_HALF - 0.4;
        if (a.status === 'race') a.x = clamp(a.x - side * push * share, -lim, lim);
        if (b.status === 'race') b.x = clamp(b.x + side * push * (1 - share), -lim, lim);
      }
    }
  }

  private saws(dt: number, events: MatchEvent[]) {
    for (const c of this.alive()) {
      if (c.status !== 'race' || c.n <= 1) continue;
      const r = crowdRadius(c.n);
      for (const s of this.track.saws) {
        const dy = s.y - c.y;
        if (Math.abs(dy) > r + s.r) continue;
        const gap = Math.hypot(sawX(s, this.clock) - c.x, dy) - s.r;
        if (gap >= r) continue;
        c.worn += sawRate(c.n, clamp((r - gap) / (2 * r), 0, 1)) * dt;
        // Your leader always makes it to the ring.
        const lost = Math.min(Math.floor(c.worn), c.n - 1);
        if (lost <= 0) continue;
        c.worn -= lost;
        c.n -= lost;
        c.lost += lost;
        events.push({ type: 'saw', id: c.id, lost });
      }
    }
  }

  private pads(events: MatchEvent[]) {
    while (this.orbNext < this.orbs.length && this.timer >= this.orbs[this.orbNext]!.at) {
      this.orbMask |= 1 << this.orbNext++;
    }
    for (const o of this.orbs) {
      if (!(this.orbMask & (1 << o.id))) continue;
      // The ring closed over it: nobody could reach it any more.
      if (Math.hypot(o.x, o.y - RING_Y) > this.ringR) {
        this.orbMask &= ~(1 << o.id);
        continue;
      }
      let best: Crowd | null = null;
      let bd = Infinity;
      for (const c of this.alive()) {
        const d = Math.hypot(c.x - o.x, c.y - o.y) - crowdRadius(c.n) * 0.6;
        if (d < 0.7 && d < bd) {
          best = c;
          bd = d;
        }
      }
      if (!best) continue;
      this.orbMask &= ~(1 << o.id);
      const from = best.n;
      best.n = Math.min(MAX_COUNT, best.n + o.v);
      events.push({ type: 'orb', id: best.id, orb: o.id, gain: best.n - from });
    }
  }

  /** Crowds that touch lose the same number of runners: a crowd in two fights at once loses twice as fast. */
  private clash(dt: number, events: MatchEvent[]) {
    const list = this.alive().sort((a, b) => a.slot - b.slot);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!,
          b = list[j]!;
        if (Math.hypot(a.x - b.x, a.y - b.y) >= crowdRadius(a.n) + crowdRadius(b.n)) continue;
        const rate = (CLASH_BASE + CLASH_SHARE * Math.min(a.n, b.n)) * dt;
        a.worn += rate;
        b.worn += rate;
        a.foe = b.id;
        b.foe = a.id;
      }
    }
    const falling: Crowd[] = [];
    for (const c of list) {
      const whole = Math.floor(c.worn);
      if (whole <= 0) continue;
      if (whole < c.n) {
        c.n -= whole;
        c.worn -= whole;
      } else falling.push(c);
    }
    // If the last crowds would all fall in the same tick, the one with most left keeps one runner.
    if (falling.length && falling.length === list.length) {
      falling.sort((a, b) => b.n - b.worn - (a.n - a.worn) || a.slot - b.slot);
      const lucky = falling.shift()!;
      lucky.n = 1;
      lucky.worn = 0;
    }
    // Weakest first: whoever falls later gets the better place.
    falling.sort((a, b) => a.n - a.worn - (b.n - b.worn) || b.slot - a.slot);
    for (const c of falling) {
      c.n = 0;
      c.status = 'out';
      c.vx = c.vy = 0;
      this.outs.push(c.id);
      const by = c.foe ? this.crowds.get(c.foe) : undefined;
      if (by) by.beaten++;
      events.push({ type: 'out', id: c.id, by: by?.id ?? null });
    }
  }

  private finish(reason: MatchSummary['reason'], events: MatchEvent[]) {
    const standing = this.alive().sort((a, b) => b.n - a.n || a.arrival - b.arrival || a.slot - b.slot);
    const beaten = [...this.outs].reverse().flatMap((id) => this.crowds.get(id) ?? []);
    const order = [...standing, ...beaten];
    order.forEach((c, i) => (c.place = i + 1));
    this.winner = order[0]?.id ?? null;
    const summary: MatchSummary = {
      match: this.match,
      winner: this.winner,
      reason,
      duration: this.clock,
      standings: order.map((c) => ({
        id: c.id,
        name: c.name,
        bot: c.bot,
        placement: c.place,
        entered: c.entered,
        arrival: c.arrival,
        beaten: c.beaten,
        lost: c.lost,
        triples: c.triples,
      })),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/surge/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  const ring = summary.standings.filter((x) => x.entered > 0);
  const won = summary.winner === id && s.entered > 0;
  if (won) keys.push('first_win');
  if (s.entered >= 100) keys.push('hundred');
  if (won && ring.length >= 3 && ring.every((x) => x.id === id || x.entered > s.entered)) keys.push('underdog');
  if (s.triples > 0) keys.push('triple');
  if (s.entered > 0 && s.lost === 0) keys.push('clean_run');
  if (s.beaten >= 3) keys.push('wipeout');
  return keys;
}

/** Overrides for tests and dev servers: known keys with sane numbers only. */
export function sanitizeRules(raw: unknown): Partial<MatchRules> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<MatchRules> = {};
  for (const key of ['countdownTime', 'readyTime', 'fightLimit', 'overTime'] as const) {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = clamp(v, 0, 600);
  }
  if (typeof r.minPlayers === 'number' && Number.isInteger(r.minPlayers)) {
    out.minPlayers = clamp(r.minPlayers, 1, MAX_PLAYERS);
  }
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
