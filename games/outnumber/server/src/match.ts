import {
  ARENA_HALF,
  BITE_SHARE,
  COUNTDOWN_TIME,
  FLIP_EVERY,
  FLIP_TIME,
  GOAL,
  GUARD_SIGHT,
  MATCH_TIME,
  MAX_PLAYERS,
  MIN_PLAYERS,
  OVER_TIME,
  PROTECT_TIME,
  RESPAWN_TIME,
  START_NUMBER,
  STRAYS,
  STRAY_RESPAWN,
  TICK_HZ,
} from './constants.ts';
import { SPAWNS, collide, isFree, sees } from './arena.ts';
import { clamp, mulberry32, type Command } from './common.ts';
import { moveHero, radiusOf, type Mover } from './move.ts';

/** `waiting`: not enough players, or a private room before Start. Then countdown, play, and the result. */
export type Phase = 'waiting' | 'countdown' | 'play' | 'over';
/** `watching`: joined mid-match, in the next one. `down`: eaten, about to come back. */
export type Status = 'watching' | 'up' | 'down';
export const STATUSES: readonly Status[] = ['watching', 'up', 'down'];

export interface Player extends Mover {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  status: Status;
  input: Command;
  /** Seconds until they come back, and of protection left. */
  respawnIn: number;
  protect: number;
  /** Players eaten, and times eaten, in this match. */
  bites: number;
  deaths: number;
  /** Bites since the last death, and the best such run. */
  run: number;
  bestRun: number;
  dashBites: number;
  /** Who ate them (ids), and whether they ate one of those back. */
  eatenBy: Set<string>;
  payback: boolean;
  /** Tick they reached their number (ties go to whoever was first). */
  since: number;
  place: number;
}

export interface Stray {
  id: number;
  kind: number;
  x: number;
  y: number;
  n: number;
  /** Where it is heading and until when; null = standing. */
  tx: number;
  ty: number;
  until: number;
  /** A guard returns to its post. */
  homeX: number;
  homeY: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  number: number;
  bites: number;
  deaths: number;
  bestRun: number;
  dashBites: number;
  payback: boolean;
}
export interface MatchSummary {
  match: number;
  winner: string | null;
  /** `goal`: someone reached 100; `time`: the clock ran out; `alone`: everyone else left. */
  reason: 'goal' | 'time' | 'alone';
  duration: number;
  standings: Standing[];
}

export type MatchEvent =
  | { type: 'phase'; phase: Phase }
  /** `by` null: a stray did it; `id` null: a stray was eaten. `gain`: what the eater's number grew by. */
  | { type: 'eat'; by: string | null; id: string | null; x: number; y: number; gain: number }
  | { type: 'dash'; id: string }
  | { type: 'spawn'; id: string }
  | { type: 'flip'; on: boolean }
  | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  countdownTime: number;
  matchTime: number;
  overTime: number;
  respawnTime: number;
  /** Seconds of normal play before each flip. */
  flipEvery: number;
  /** Strays in the arena (tests and the e2e empty it). */
  strays: boolean;
}
export const DEFAULT_RULES: MatchRules = {
  minPlayers: MIN_PLAYERS,
  autoStart: true,
  countdownTime: COUNTDOWN_TIME,
  matchTime: MATCH_TIME,
  overTime: OVER_TIME,
  respawnTime: RESPAWN_TIME,
  flipEvery: FLIP_EVERY,
  strays: true,
};

/** What eating an `n` is worth (and what it costs a player to be eaten). */
export const biteOf = (n: number) => Math.max(1, Math.floor(n * BITE_SHARE));

/** Two circles touch enough for a bite: the smaller one is well inside the bigger one's reach. */
const bites = (ax: number, ay: number, an: number, bx: number, by: number, bn: number) =>
  Math.hypot(ax - bx, ay - by) < radiusOf(Math.max(an, bn)) + radiusOf(Math.min(an, bn)) * 0.35;

/** The whole game, engine- and network-free. Deterministic for a seed, the joins and the inputs. */
export class OutnumberMatch {
  phase: Phase = 'waiting';
  /** Seconds left in every phase but `waiting`. */
  timer = 0;
  match = 0;
  tick = 0;
  winner: string | null = null;
  /** Seconds until the next flip, and left of this one (one of them is 0 while playing). */
  flipIn = FLIP_EVERY;
  flip = 0;
  readonly players = new Map<string, Player>();
  readonly strays = new Map<number, Stray>();
  rules: MatchRules;

  private readonly rng: () => number;
  private startAsked = false;
  private strayId = 0;
  /** Ticks at which a stray of a kind comes in. */
  private readonly due: { kind: number; at: number }[] = [];

  constructor(opts: { seed?: number; rules?: Partial<MatchRules> } = {}) {
    this.rng = mulberry32(opts.seed ?? 1);
    this.rules = { ...DEFAULT_RULES, ...opts.rules };
  }

  addPlayer(id: string, name: string, bot = false): Player | null {
    const existing = this.players.get(id);
    if (existing) return existing;
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    if (slot >= MAX_PLAYERS) return null;
    const p: Player = {
      id,
      name,
      slot,
      bot,
      connected: true,
      status: 'watching',
      input: { x: 0, y: 0, d: 0 },
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      n: START_NUMBER,
      dash: 0,
      cd: 0,
      d: 0,
      dir: 0,
      respawnIn: 0,
      protect: 0,
      bites: 0,
      deaths: 0,
      run: 0,
      bestRun: 0,
      dashBites: 0,
      eatenBy: new Set(),
      payback: false,
      since: 0,
      place: 0,
    };
    this.players.set(id, p);
    // Before the match, and in its first moments, everyone is in.
    if (this.phase === 'waiting' || this.phase === 'countdown') this.enter(p);
    return p;
  }

  removePlayer(id: string): boolean {
    return this.players.delete(id);
  }
  setName(id: string, name: string) {
    const p = this.players.get(id);
    if (p) p.name = name;
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = connected;
    if (!connected) p.input = { x: 0, y: 0, d: p.input.d };
  }
  /** `cmd` must already be validated (`parseInput`). */
  setInput(id: string, cmd: Command) {
    const p = this.players.get(id);
    if (p?.connected) p.input = { x: cmd.x, y: cmd.y, d: cmd.d };
  }
  /** Private rooms: someone pressed Start. */
  requestStart(): boolean {
    if (this.phase !== 'waiting' || this.players.size < this.rules.minPlayers) return false;
    this.startAsked = true;
    return true;
  }

  playing(): Player[] {
    return [...this.players.values()].filter((p) => p.status !== 'watching');
  }

  /** Best first: the number, then whoever had it first. */
  ranking(): Player[] {
    return this.playing().sort((a, b) => b.n - a.n || a.since - b.since || a.slot - b.slot);
  }

  step(dt: number): MatchEvent[] {
    this.tick++;
    const events: MatchEvent[] = [];
    switch (this.phase) {
      case 'waiting':
        // Practice: run around, nobody bites.
        this.moveAll(dt, events);
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'countdown':
        if (this.players.size < this.rules.minPlayers) {
          this.toWaiting(events);
          break;
        }
        this.timer -= dt;
        if (this.timer > 1e-9) break;
        // A dash asked for while waiting is not kept for the start.
        for (const p of this.players.values()) p.d = p.input.d;
        this.setPhase('play', this.rules.matchTime, events);
        break;
      case 'play': {
        this.timer = Math.max(0, this.timer - dt);
        for (const p of this.players.values()) {
          if (p.status === 'up') p.protect = Math.max(0, p.protect - dt);
          else if (p.status === 'down' && (p.respawnIn -= dt) <= 1e-9) {
            this.place(p);
            p.protect = PROTECT_TIME;
            events.push({ type: 'spawn', id: p.id });
          }
        }
        this.turnFlip(dt, events);
        this.moveAll(dt, events);
        this.moveStrays(dt);
        this.eat(events);
        const best = this.ranking()[0];
        if (this.playing().length < 2) this.finish('alone', events);
        else if (best && best.n >= GOAL) this.finish('goal', events);
        else if (this.timer <= 1e-9) this.finish('time', events);
        break;
      }
      case 'over':
        this.timer -= dt;
        if (this.timer > 1e-9) break;
        if (this.players.size >= this.rules.minPlayers) this.begin(events);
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
    this.strays.clear();
    for (const p of this.players.values()) this.enter(p);
  }

  private begin(events: MatchEvent[]) {
    this.match++;
    this.winner = null;
    this.flipIn = this.rules.flipEvery;
    this.flip = 0;
    this.setPhase('countdown', this.rules.countdownTime, events);
    for (const p of this.players.values()) p.status = 'watching';
    for (const p of this.players.values()) this.enter(p);
    this.strays.clear();
    this.due.length = 0;
    if (this.rules.strays) {
      STRAYS.forEach((k, kind) => {
        for (let i = 0; i < k.count; i++) this.addStray(kind);
      });
    }
  }

  /** A fresh player at their own spawn point. */
  private enter(p: Player) {
    p.status = 'up';
    p.n = START_NUMBER;
    p.bites = p.deaths = p.run = p.bestRun = p.dashBites = p.place = p.since = 0;
    p.dash = p.cd = p.respawnIn = p.protect = p.vx = p.vy = 0;
    p.d = p.input.d;
    p.eatenBy = new Set();
    p.payback = false;
    const at = SPAWNS[(p.slot * 3) % SPAWNS.length]!;
    p.x = at.x;
    p.y = at.y;
    p.dir = Math.atan2(-at.y, -at.x);
  }

  /** Back in at the spawn point farthest from anyone dangerous. */
  private place(p: Player) {
    let best = SPAWNS[0]!;
    let score = -Infinity;
    for (const s of SPAWNS) {
      let near = Infinity;
      for (const o of this.players.values()) {
        if (o !== p && o.status === 'up')
          near = Math.min(near, Math.hypot(o.x - s.x, o.y - s.y) + (o.n > p.n ? 0 : 12));
      }
      for (const o of this.strays.values()) if (o.n > p.n) near = Math.min(near, Math.hypot(o.x - s.x, o.y - s.y) + 6);
      if (near > score) {
        score = near;
        best = s;
      }
    }
    p.x = best.x;
    p.y = best.y;
    p.dir = Math.atan2(-best.y, -best.x);
    p.vx = p.vy = p.dash = p.cd = 0;
    p.d = p.input.d;
    p.status = 'up';
  }

  private moveAll(dt: number, events: MatchEvent[]) {
    for (const p of this.players.values()) {
      if (p.status !== 'up') continue;
      const ready = p.cd;
      moveHero(p, p.input, dt);
      if (p.cd > ready) events.push({ type: 'dash', id: p.id });
    }
    // Equals shoulder past each other instead of standing inside one another.
    const list = [...this.players.values()].filter((p) => p.status === 'up');
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!,
          b = list[j]!;
        if (this.phase === 'play' && a.n !== b.n) continue;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const over = radiusOf(a.n) + radiusOf(b.n) - d;
        if (over <= 0) continue;
        const px = (dx / d) * over * 0.5,
          py = (dy / d) * over * 0.5;
        a.x -= px;
        a.y -= py;
        b.x += px;
        b.y += py;
        collide(a, radiusOf(a.n));
        collide(b, radiusOf(b.n));
      }
    }
  }

  // --- strays ---------------------------------------------------------------------------------------------
  private addStray(kind: number): void {
    const k = STRAYS[kind]!;
    const n = k.min + Math.floor(this.rng() * (k.max - k.min + 1));
    const r = radiusOf(n);
    for (let tries = 0; tries < 60; tries++) {
      // Guards post themselves in the middle; the rest come in anywhere.
      const half = kind === 2 ? 10 : ARENA_HALF - 1.5;
      const x = (this.rng() * 2 - 1) * half,
        y = (this.rng() * 2 - 1) * half;
      if (!isFree(x, y, r + 0.3)) continue;
      const crowded =
        [...this.players.values()].some((p) => p.status === 'up' && Math.hypot(p.x - x, p.y - y) < 5) ||
        [...this.strays.values()].some((s) => Math.hypot(s.x - x, s.y - y) < (kind === 2 ? 5 : 1.6));
      if (crowded && tries < 50) continue;
      const id = ++this.strayId;
      this.strays.set(id, { id, kind, x, y, n, tx: x, ty: y, until: this.tick, homeX: x, homeY: y });
      return;
    }
  }

  private moveStrays(dt: number) {
    for (let i = this.due.length - 1; i >= 0; i--) {
      if (this.due[i]!.at > this.tick) continue;
      this.addStray(this.due[i]!.kind);
      this.due.splice(i, 1);
    }
    for (const s of this.strays.values()) {
      const k = STRAYS[s.kind]!;
      let speed = 0;
      const near = this.nearest(s);
      if (s.kind === 0 && near && near.n > s.n && near.d < 3.6) {
        // Away from whoever is about to eat it.
        s.tx = s.x + (s.x - near.x) * 3;
        s.ty = s.y + (s.y - near.y) * 3;
        s.until = this.tick + 12;
        speed = k.speed;
      } else if (s.kind === 2 && near && near.n < s.n && near.d < GUARD_SIGHT && sees(s.x, s.y, near.x, near.y)) {
        s.tx = near.x;
        s.ty = near.y;
        s.until = this.tick + 15;
        speed = k.speed;
      } else if (this.tick < s.until) speed = k.speed * (s.kind === 0 ? 0.5 : 1);
      else if (s.kind === 2) {
        // Back to its post, at a walk.
        s.tx = s.homeX;
        s.ty = s.homeY;
        speed = Math.hypot(s.x - s.homeX, s.y - s.homeY) > 0.3 ? 2 : 0;
      } else if (this.rng() < 0.012) {
        // A stroll now and then; standing still costs nothing on the wire.
        const a = this.rng() * Math.PI * 2;
        s.tx = s.x + Math.cos(a) * 4;
        s.ty = s.y + Math.sin(a) * 4;
        s.until = this.tick + 25 + Math.floor(this.rng() * 30);
      }
      const dx = s.tx - s.x,
        dy = s.ty - s.y;
      const d = Math.hypot(dx, dy);
      if (speed === 0 || d < 0.05) continue;
      const go = Math.min(d, speed * dt);
      s.x += (dx / d) * go;
      s.y += (dy / d) * go;
      collide(s, radiusOf(s.n));
    }
  }

  private nearest(s: Stray): { x: number; y: number; n: number; d: number } | null {
    let best: { x: number; y: number; n: number; d: number } | null = null;
    for (const p of this.players.values()) {
      if (p.status !== 'up' || p.protect > 0) continue;
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (!best || d < best.d) best = { x: p.x, y: p.y, n: p.n, d };
    }
    return best;
  }

  private turnFlip(dt: number, events: MatchEvent[]) {
    if (this.flip > 0) {
      this.flip = Math.max(0, this.flip - dt);
      if (this.flip > 1e-9) return;
      this.flip = 0;
      this.flipIn = this.rules.flipEvery;
    } else {
      this.flipIn = Math.max(0, Math.min(this.flipIn, this.rules.flipEvery) - dt);
      if (this.flipIn > 1e-9) return;
      this.flipIn = 0;
      this.flip = FLIP_TIME;
    }
    events.push({ type: 'flip', on: this.flip > 0 });
  }

  /** Whether player `a` eats player `b`: the higher number, or the lower one during a flip. */
  beats(a: { n: number }, b: { n: number }): boolean {
    return this.flip > 0 ? a.n < b.n : a.n > b.n;
  }

  // --- who eats whom ----------------------------------------------------------------------------------------
  private grow(p: Player, gain: number) {
    p.n = Math.min(GOAL, p.n + gain);
    p.since = this.tick;
  }
  private down(p: Player) {
    p.status = 'down';
    p.respawnIn = this.rules.respawnTime;
    p.deaths++;
    p.run = 0;
    p.vx = p.vy = p.dash = 0;
    p.since = this.tick;
  }

  private eat(events: MatchEvent[]) {
    // The strongest first, so a chain in one tick is settled from the top.
    const order = this.ranking();
    if (this.flip > 0) order.reverse();
    for (const a of order) {
      if (a.status !== 'up' || a.protect > 0) continue;
      for (const b of order) {
        if (b.status !== 'up' || b.protect > 0 || !this.beats(a, b) || !bites(a.x, a.y, a.n, b.x, b.y, b.n)) continue;
        const gain = biteOf(b.n);
        const { x, y } = b;
        b.n = Math.max(START_NUMBER, b.n - gain);
        b.eatenBy.add(a.id);
        this.down(b);
        this.grow(a, gain);
        a.bites++;
        a.run++;
        a.bestRun = Math.max(a.bestRun, a.run);
        if (a.dash > 0) a.dashBites++;
        if (a.eatenBy.has(b.id)) a.payback = true;
        events.push({ type: 'eat', by: a.id, id: b.id, x, y, gain });
      }
      for (const s of this.strays.values()) {
        if (s.n === a.n) continue;
        if (a.n > s.n) {
          if (!bites(a.x, a.y, a.n, s.x, s.y, s.n)) continue;
          this.strays.delete(s.id);
          this.due.push({ kind: s.kind, at: this.tick + Math.round(STRAY_RESPAWN * (1 + s.kind) * TICK_HZ) });
          const gain = biteOf(s.n);
          this.grow(a, gain);
          events.push({ type: 'eat', by: a.id, id: null, x: s.x, y: s.y, gain });
        } else if (s.kind > 0 && bites(s.x, s.y, s.n, a.x, a.y, a.n)) {
          const { x, y } = a;
          a.n = Math.max(START_NUMBER, a.n - biteOf(a.n));
          this.down(a);
          events.push({ type: 'eat', by: null, id: a.id, x, y, gain: 0 });
          break;
        }
      }
    }
  }

  private finish(reason: MatchSummary['reason'], events: MatchEvent[]) {
    const order = this.ranking();
    order.forEach((p, i) => (p.place = i + 1));
    this.winner = order[0]?.id ?? null;
    const summary: MatchSummary = {
      match: this.match,
      winner: this.winner,
      reason,
      duration: this.rules.matchTime - this.timer,
      standings: order.map((p) => ({
        id: p.id,
        name: p.name,
        bot: p.bot,
        placement: p.place,
        number: p.n,
        bites: p.bites,
        deaths: p.deaths,
        bestRun: p.bestRun,
        dashBites: p.dashBites,
        payback: p.payback,
      })),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/outnumber/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s || summary.reason === 'alone') return [];
  const keys: string[] = [];
  const won = summary.winner === id;
  if (won) keys.push('first_win');
  if (s.number >= GOAL) keys.push('century');
  if (won && s.deaths === 0) keys.push('untouched');
  if (s.bestRun >= 3) keys.push('hungry');
  if (s.payback) keys.push('payback');
  if (s.dashBites > 0) keys.push('fast_food');
  return keys;
}

/** Overrides for tests and dev servers: known keys with sane values only. */
export function sanitizeRules(raw: unknown): Partial<MatchRules> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<MatchRules> = {};
  for (const key of ['countdownTime', 'matchTime', 'overTime', 'respawnTime', 'flipEvery'] as const) {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = clamp(v, 0, 600);
  }
  if (typeof r.minPlayers === 'number' && Number.isInteger(r.minPlayers)) {
    out.minPlayers = clamp(r.minPlayers, 1, MAX_PLAYERS);
  }
  for (const key of ['autoStart', 'strays'] as const) if (typeof r[key] === 'boolean') out[key] = r[key];
  return out;
}
