import {
  ACE_POINTS,
  CLOSING_TIME,
  LAST_ROUND,
  MAX_LEAD,
  MAX_PLAYERS,
  OVER_TIME,
  PLACE_POINTS,
  PLAY_TIME,
  READY_TIME,
  ROUNDS,
  SCORE_TIME,
  STEPS_PER_TICK,
} from './constants.ts';
import { mulberry32 } from './common.ts';
import { HOLES, type Hole, type Point } from './holes.ts';
import { Green, type Putt, type SimEvent, newBall } from './sim.ts';

/** `ready`: a look at the hole. `play`: everybody putts. `score`: what the hole was worth. `over`: the places. */
export type Phase = 'waiting' | 'ready' | 'play' | 'score' | 'over';

export interface Player {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  points: number;
  /** Points of the last hole. */
  gained: number;
  /** In as the first, second … on this hole; 0 = not in. */
  order: number;
  /** The last putt the room has dealt with, by the player's own count. */
  seq: number;
  /** Holes they were there for from the start, holes they got in, and holes they were the first on. */
  rounds: number;
  sunk: number;
  firsts: number;
  aces: number;
  /** Rivals of theirs they knocked into the cup, and into the water. */
  helped: number;
  drowned: number;
  /** Got in with less than a second left. */
  late: boolean;
  /** Their place in the match, 0 = none yet. */
  place: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  points: number;
  rounds: number;
  sunk: number;
  firsts: number;
  aces: number;
  helped: number;
  drowned: number;
  late: boolean;
}
export interface MatchSummary {
  match: number;
  rounds: number;
  duration: number;
  winner: string | null;
  standings: Standing[];
}
export type MatchEvent =
  { type: 'phase'; phase: Phase } | { type: 'ball'; event: SimEvent } | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  rounds: number;
  readyTime: number;
  playTime: number;
  closingTime: number;
  scoreTime: number;
  overTime: number;
  /** Players needed to begin. */
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  /** Tests: only this hole; −1 = as drawn. */
  hole: number;
}
export const DEFAULT_RULES: MatchRules = {
  rounds: ROUNDS,
  readyTime: READY_TIME,
  playTime: PLAY_TIME,
  closingTime: CLOSING_TIME,
  scoreTime: SCORE_TIME,
  overTime: OVER_TIME,
  minPlayers: 2,
  autoStart: true,
  hole: -1,
};

/** The holes of one match: drawn, then easy ones first. */
export function pickHoles(rounds: number, rng: () => number): number[] {
  const pool = HOLES.map((h) => ({ id: h.id, level: h.level, r: rng() })).sort((a, b) => a.r - b.r);
  // One of the easy ones always opens the match.
  const first = pool.findIndex((h) => h.level === 1);
  pool.unshift(...pool.splice(first, 1));
  return pool
    .slice(0, rounds)
    .sort((a, b) => a.level - b.level || a.r - b.r)
    .map((h) => h.id);
}

export const pointsFor = (order: number, strokes: number, last: boolean) =>
  order > 0 ? ((PLACE_POINTS[order - 1] ?? 1) + (strokes === 1 ? ACE_POINTS : 0)) * (last ? LAST_ROUND : 1) : 0;

/** Where the `i`th ball starts: rows of four, the first row nearest to the hole. */
export const teeSpot = (hole: Hole, i: number): Point => [
  hole.tee[0] + ((i % 4) - 1.5) * 0.85 + (i >= 4 ? 0.2 : -0.2),
  hole.tee[1] + Math.floor(i / 4) * 0.8,
];

interface Asked {
  id: string;
  seq: number;
  /** The step it is for. */
  at: number;
  putt: Putt;
}

export class GolfMatch {
  readonly players = new Map<string, Player>();
  readonly rules: MatchRules;
  phase: Phase = 'waiting';
  timer = 0;
  tick = 0;
  /** Seconds since the match began. */
  time = 0;
  match = 0;
  /** 1… `rules.rounds`. */
  round = 0;
  /** Which of the hole's cups. */
  cup = 0;
  green: Green | null = null;
  winner: string | null = null;
  private order: number[] = [];
  private asked: Asked[] = [];
  private startAsked = false;
  private readonly rng: () => number;

  constructor(opts: { seed?: number; rules?: Partial<MatchRules> } = {}) {
    this.rng = mulberry32(opts.seed ?? 1);
    this.rules = { ...DEFAULT_RULES, ...opts.rules };
  }

  // --- players ---------------------------------------------------------------------------------------------------
  addPlayer(id: string, name: string, bot = false): Player | null {
    if (this.players.has(id)) return this.players.get(id)!;
    if (this.players.size >= MAX_PLAYERS) return null;
    const slots = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0;
    while (slots.has(slot)) slot++;
    const p: Player = {
      ...{ id, name, slot, bot, connected: true, points: 0, gained: 0, order: 0, seq: 0, place: 0 },
      ...{ rounds: 0, sunk: 0, firsts: 0, aces: 0, helped: 0, drowned: 0, late: false },
    };
    this.players.set(id, p);
    // Whoever comes while a hole is open plays along at once.
    if (this.green && (this.phase === 'ready' || this.phase === 'play')) this.teeUp(id);
    return p;
  }
  removePlayer(id: string): boolean {
    if (this.green) {
      const i = this.green.balls.findIndex((b) => b.id === id);
      if (i >= 0) this.green.balls.splice(i, 1);
    }
    this.asked = this.asked.filter((a) => a.id !== id);
    return this.players.delete(id);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (p) p.connected = connected;
  }
  setName(id: string, name: string) {
    const p = this.players.get(id);
    if (p) p.name = name;
  }
  requestStart(): boolean {
    if (this.phase !== 'waiting' || this.players.size < this.rules.minPlayers) return false;
    this.startAsked = true;
    return true;
  }

  /** A bot's putt: now. */
  putt(id: string, putt: Putt): boolean {
    const b = this.green?.ball(id);
    return !!b && this.phase === 'play' && this.green!.putt(b, putt);
  }
  /**
   * A player's putt, dated with the step in which their own page hit the ball. It happens in that step, or at once if
   * that has passed; dates too far ahead are pulled in.
   */
  ask(id: string, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p || !this.green || this.phase !== 'play' || !raw || typeof raw !== 'object') return false;
    const { round, seq, at, dx, dz, power } = raw as Record<string, unknown>;
    if (round !== this.round) return false;
    for (const v of [seq, at, dx, dz, power]) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    const last = Math.max(p.seq, ...this.asked.filter((a) => a.id === id).map((a) => a.seq));
    const n = seq as number;
    if (!Number.isInteger(n) || n <= last || n > 65535) return false;
    const { step } = this.green;
    this.asked.push({
      id,
      seq: n,
      at: Math.min(step + MAX_LEAD, Math.max(step, Math.round(at as number))),
      putt: { dx: dx as number, dz: dz as number, power: Math.min(1, Math.max(0, power as number)) },
    });
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    this.tick++;
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.green) this.roll(events);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'ready':
        if (this.timer <= 1e-9) this.setPhase('play', this.rules.playTime, events);
        break;
      case 'play':
        if (this.timer <= 1e-9 || this.allIn()) this.scoreRound(events);
        break;
      case 'score':
        if (this.timer > 1e-9) break;
        if (this.round < this.rules.rounds) this.nextRound(events);
        else this.finish(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          this.green = null;
          this.round = 0;
          for (const p of this.players.values()) Object.assign(p, { points: 0, gained: 0, order: 0, place: 0 });
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }

  /** The hole after this one, so that pages can get it ready; -1 = none, or this is the last. */
  get next(): number {
    if (this.phase === 'waiting' || this.phase === 'over' || this.round >= this.rules.rounds) return -1;
    return this.rules.hole >= 0 ? this.rules.hole : (this.order[this.round] ?? -1);
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private allIn() {
    const waitFor = [...this.players.values()].filter((p) => p.connected);
    return waitFor.length > 0 && waitFor.every((p) => p.order > 0);
  }
  /** The balls go on rolling while the points are read out, but nobody gets in any more. */
  private roll(events: MatchEvent[]) {
    const green = this.green!;
    for (let i = 0; i < STEPS_PER_TICK; i++) {
      if (this.asked.length) {
        for (const a of this.asked) {
          if (a.at > green.step) continue;
          const p = this.players.get(a.id);
          const b = green.ball(a.id);
          if (!p || !b) continue;
          p.seq = a.seq;
          if (this.phase === 'play') green.putt(b, a.putt);
        }
        this.asked = this.asked.filter((a) => a.at > green.step);
      }
      green.advance();
      for (const e of green.events) {
        events.push({ type: 'ball', event: e });
        if (this.phase === 'play') this.count(e);
      }
      green.events.length = 0;
    }
  }
  private count(e: SimEvent) {
    const p = this.players.get(e.id);
    if (!p) return;
    if (e.type === 'splash') {
      const by = this.players.get(e.by);
      if (by) by.drowned++;
    }
    if (e.type !== 'sink') return;
    const by = this.players.get(e.by);
    if (by) by.helped++;
    p.order = 1 + Math.max(0, ...[...this.players.values()].map((q) => q.order));
    p.sunk++;
    if (p.order === 1) p.firsts++;
    if (this.green!.ball(p.id)!.strokes === 1) p.aces++;
    if (this.timer < 1 && this.timer > 0) p.late = true;
    p.gained = pointsFor(p.order, this.green!.ball(p.id)!.strokes, this.round === this.rules.rounds);
    p.points += p.gained;
    this.timer = Math.min(this.timer, this.rules.closingTime);
    this.rank();
  }

  private begin(events: MatchEvent[]) {
    this.startAsked = false;
    this.match++;
    this.time = 0;
    this.round = 0;
    this.winner = null;
    this.order = pickHoles(this.rules.rounds, this.rng);
    for (const p of this.players.values()) {
      Object.assign(p, { points: 0, gained: 0, order: 0, place: 0, rounds: 0, sunk: 0, firsts: 0 });
      Object.assign(p, { aces: 0, helped: 0, drowned: 0, late: false });
    }
    this.nextRound(events);
  }
  private nextRound(events: MatchEvent[]) {
    this.round++;
    const hole = HOLES[this.rules.hole >= 0 ? this.rules.hole : this.order[this.round - 1]!]!;
    this.cup = Math.floor(this.rng() * hole.cups.length);
    this.green = new Green(hole, this.cup);
    this.asked = [];
    // Whoever is behind stands in front; before the first hole it is drawn.
    const line = [...this.players.values()].map((p) => ({ p, r: this.rng() }));
    line.sort((a, b) => a.p.points - b.p.points || a.r - b.r);
    line.forEach(({ p }) => {
      Object.assign(p, { gained: 0, order: 0, seq: 0 });
      p.rounds++;
      this.teeUp(p.id);
    });
    this.setPhase('ready', this.rules.readyTime, events);
  }
  private teeUp(id: string) {
    const green = this.green!;
    const taken = (x: number, z: number) => green.balls.some((b) => !b.sunk && (b.x - x) ** 2 + (b.z - z) ** 2 < 0.2);
    let spot = teeSpot(green.hole, 0);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      spot = teeSpot(green.hole, i);
      if (!taken(...spot)) break;
    }
    green.add(newBall(id, spot));
  }
  private scoreRound(events: MatchEvent[]) {
    this.asked = [];
    this.rank();
    this.setPhase('score', this.rules.scoreTime, events);
  }
  /** Most points; then most first places; then most balls in. Equal in all of it, they share the place. */
  private rank(): Player[] {
    const list = [...this.players.values()]
      .filter((p) => p.rounds > 0 || p.points > 0)
      .sort((a, b) => b.points - a.points || b.firsts - a.firsts || b.sunk - a.sunk || a.slot - b.slot);
    list.forEach((p, i) => {
      const q = list[i - 1];
      p.place = q && q.points === p.points && q.firsts === p.firsts && q.sunk === p.sunk ? q.place : i + 1;
    });
    return list;
  }
  private finish(events: MatchEvent[]) {
    const list = this.rank();
    // A shared first place has no winner, and neither has a match in which nobody got in.
    const first = list.filter((p) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 && first[0]!.points > 0 ? first[0]!.id : null;
    const summary: MatchSummary = {
      match: this.match,
      rounds: this.rules.rounds,
      duration: this.time,
      winner: this.winner,
      standings: list.map((p) => {
        const { id, name, bot, points, rounds, sunk, firsts, aces, helped, drowned, late } = p;
        return { id, name, bot, placement: p.place, points, rounds, sunk, firsts, aces, helped, drowned, late };
      }),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/golf/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  if (summary.winner === id) keys.push('first_win');
  if (s.aces > 0) keys.push('ace');
  if (s.firsts >= 3) keys.push('hat_trick');
  if (s.helped > 0) keys.push('assist');
  if (s.drowned > 0) keys.push('water_hazard');
  if (s.late) keys.push('last_second');
  return keys;
}

/** Overrides for tests and dev servers: known keys with sane values only. */
export function sanitizeRules(raw: unknown): Partial<MatchRules> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<MatchRules> = {};
  const num = (k: keyof MatchRules, lo: number, hi: number, whole = false) => {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    const c = Math.max(lo, Math.min(hi, v));
    (out as Record<string, number>)[k] = whole ? Math.round(c) : c;
  };
  num('rounds', 1, ROUNDS, true);
  num('readyTime', 0, 60);
  num('playTime', 0.1, 600);
  num('closingTime', 0.1, 600);
  num('scoreTime', 0, 60);
  num('overTime', 0, 60);
  num('minPlayers', 1, MAX_PLAYERS, true);
  num('hole', -1, HOLES.length - 1, true);
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
