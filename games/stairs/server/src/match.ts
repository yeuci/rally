import {
  BELLS,
  FRAMES_PER_TICK,
  FRAME_HZ,
  MAX_LEAD,
  MAX_LEAP,
  MAX_PLAYERS,
  MAX_ROUNDS,
  OVER_TIME,
  PLAY_TIME,
  READY_TIME,
  SCORE_TIME,
  TOP,
} from './constants.ts';
import { mulberry32 } from './common.ts';
import { type Action, type SimEvent, Stairs, newClimber } from './sim.ts';

/** `ready`: on the floor, looking up. `play`: up they go. `score`: whose bell it is. `over`: the places. */
export type Phase = 'waiting' | 'ready' | 'play' | 'score' | 'over';

export interface Player {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  bells: number;
  /** The last action the room has dealt with, by the player's own count. */
  seq: number;
  /** Rounds they were there for from the start. */
  rounds: number;
  /** The highest step of this round, and all rounds' highest steps together. */
  best: number;
  climbed: number;
  /** Their fastest way to the bell, in seconds; 0 = never got there. */
  fastest: number;
  /** Falls, falls in this round, and steps lost in this round. */
  falls: number;
  fell: number;
  lost: number;
  /** Rivals they swept away, the most in one tumble, and tumbles of others they stopped. */
  swept: number;
  strike: number;
  caught: number;
  /** Rang without a single fall; rang after losing eight steps or more. */
  clean: boolean;
  comeback: boolean;
  /** Their place in the match, 0 = none yet. */
  place: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  bells: number;
  rounds: number;
  climbed: number;
  fastest: number;
  falls: number;
  swept: number;
  strike: number;
  caught: number;
  clean: boolean;
  comeback: boolean;
}
export interface MatchSummary {
  match: number;
  rounds: number;
  duration: number;
  winner: string | null;
  standings: Standing[];
}
export type MatchEvent =
  { type: 'phase'; phase: Phase } | { type: 'sim'; event: SimEvent } | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  bells: number;
  rounds: number;
  readyTime: number;
  playTime: number;
  scoreTime: number;
  overTime: number;
  /** Players needed to begin. */
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  /** Tests: every staircase like this one; −1 = as drawn. */
  seed: number;
}
export const DEFAULT_RULES: MatchRules = {
  bells: BELLS,
  rounds: MAX_ROUNDS,
  readyTime: READY_TIME,
  playTime: PLAY_TIME,
  scoreTime: SCORE_TIME,
  overTime: OVER_TIME,
  minPlayers: 2,
  autoStart: true,
  seed: -1,
};

/** Where the `i`th of `n` stands on the floor. */
export const startX = (i: number, n: number) => (i - (n - 1) / 2) * Math.min(1.3, 5.6 / Math.max(1, n - 1));

interface Asked {
  id: string;
  seq: number;
  /** The frame it is for. */
  at: number;
  action: Action;
}

export class StairsMatch {
  readonly players = new Map<string, Player>();
  readonly rules: MatchRules;
  phase: Phase = 'waiting';
  timer = 0;
  /** Seconds since the match began. */
  time = 0;
  match = 0;
  /** 1 … */
  round = 0;
  stairs: Stairs | null = null;
  winner: string | null = null;
  /** Whose bell the last round was; '' = nobody's. */
  ringer = '';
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
      ...{ id, name, slot, bot, connected: true, bells: 0, seq: 0, rounds: 0, place: 0 },
      ...{ best: 0, climbed: 0, fastest: 0, falls: 0, fell: 0, lost: 0, swept: 0, strike: 0, caught: 0 },
      ...{ clean: false, comeback: false },
    };
    this.players.set(id, p);
    // Whoever comes while a round is on climbs along at once, from the floor.
    if (this.stairs && (this.phase === 'ready' || this.phase === 'play'))
      this.stairs.add(newClimber(id, startX(slot, MAX_PLAYERS)));
    return p;
  }
  removePlayer(id: string): boolean {
    if (this.stairs) this.stairs.climbers = this.stairs.climbers.filter((c) => c.id !== id);
    this.asked = this.asked.filter((a) => a.id !== id);
    return this.players.delete(id);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (p) p.connected = connected;
    // Nobody holds on for ever by losing their connection.
    const c = this.stairs?.climber(id);
    if (c && !connected) c.held = false;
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

  /** What a bot does: now. */
  act(id: string, action: Action): boolean {
    const c = this.stairs?.climber(id);
    return !!c && this.phase === 'play' && this.stairs!.act(c, action);
  }
  /**
   * What a player does, dated with the frame in which their own page did it. It happens in that frame, or at once if
   * that has passed; dates too far ahead are pulled in.
   */
  ask(id: string, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p || !this.stairs || !raw || typeof raw !== 'object') return false;
    if (this.phase !== 'play' && this.phase !== 'ready') return false;
    const { round, seq, at, kind, on, n, dx } = raw as Record<string, unknown>;
    if (round !== this.round) return false;
    for (const v of [seq, at]) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    let action: Action;
    if (kind === 'grip' && typeof on === 'boolean') action = { kind, on };
    else if (kind === 'leap' && typeof n === 'number' && typeof dx === 'number' && Number.isFinite(n + dx))
      action = { kind, n: Math.max(1, Math.min(MAX_LEAP, Math.round(n))), dx };
    else return false;
    const last = Math.max(p.seq, ...this.asked.filter((a) => a.id === id).map((a) => a.seq));
    const s = seq as number;
    if (!Number.isInteger(s) || s <= last || s > 65535) return false;
    const { frame } = this.stairs;
    const when = Math.min(frame + MAX_LEAD, Math.max(frame, Math.round(at as number)));
    this.asked.push({ id, seq: s, at: when, action });
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.stairs) this.climb(events);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'ready':
        // The staircase's own clock says when, so that no page is late.
        this.timer = Math.max(0, (this.stairs!.goAt - this.stairs!.frame) / FRAME_HZ);
        if (this.stairs!.frame >= this.stairs!.goAt) this.setPhase('play', this.rules.playTime, events);
        break;
      case 'play':
        if (this.stairs!.closed || this.timer <= 1e-9) this.scoreRound(events);
        break;
      case 'score':
        if (this.timer > 1e-9) break;
        if (this.decided()) this.finish(events);
        else this.nextRound(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          this.stairs = null;
          this.round = 0;
          for (const p of this.players.values()) Object.assign(p, { bells: 0, place: 0, best: 0 });
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }
  /** Dev and tests: this long until the phase ends. */
  setTimer(secs: number) {
    this.timer = secs;
    if (this.phase === 'ready') this.stairs!.start(this.stairs!.frame + Math.round(secs * FRAME_HZ));
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private decided() {
    return this.round >= this.rules.rounds || [...this.players.values()].some((p) => p.bells >= this.rules.bells);
  }
  private climb(events: MatchEvent[]) {
    const stairs = this.stairs!;
    for (let i = 0; i < FRAMES_PER_TICK; i++) {
      if (this.asked.length) {
        for (const a of this.asked) {
          if (a.at > stairs.frame) continue;
          const p = this.players.get(a.id);
          const c = stairs.climber(a.id);
          if (!p || !c) continue;
          p.seq = a.seq;
          stairs.act(c, a.action);
        }
        this.asked = this.asked.filter((a) => a.at > stairs.frame);
      }
      stairs.advance();
      for (const e of stairs.events) {
        events.push({ type: 'sim', event: e });
        if (this.phase === 'play') this.count(e);
      }
      stairs.events.length = 0;
      if (this.phase !== 'play') continue;
      for (const c of stairs.climbers) {
        const p = this.players.get(c.id);
        if (p) p.best = Math.max(p.best, Math.floor(c.s));
      }
    }
  }
  private count(e: SimEvent) {
    const p = this.players.get(e.id);
    const stairs = this.stairs!;
    if (e.type === 'fall' && p) {
      p.falls++;
      p.fell++;
      p.lost += Math.max(0, Math.round(e.from) - stairs.climber(e.id)!.to);
    } else if (e.type === 'bowl') {
      const by = this.players.get(e.by);
      if (!by) return;
      by.swept++;
      by.strike = Math.max(by.strike, e.swept);
    } else if (e.type === 'caught' && p) p.caught++;
    else if (e.type === 'ring' && p) {
      const time = (stairs.frame - stairs.goAt) / FRAME_HZ;
      p.fastest = p.fastest ? Math.min(p.fastest, time) : time;
      if (p.fell === 0) p.clean = true;
      if (p.lost >= 15) p.comeback = true;
    }
  }

  private begin(events: MatchEvent[]) {
    this.startAsked = false;
    this.match++;
    this.time = 0;
    this.round = 0;
    this.winner = null;
    for (const p of this.players.values()) {
      Object.assign(p, { bells: 0, rounds: 0, place: 0, best: 0, climbed: 0, fastest: 0, falls: 0 });
      Object.assign(p, { swept: 0, strike: 0, caught: 0, clean: false, comeback: false });
    }
    this.nextRound(events);
  }
  private nextRound(events: MatchEvent[]) {
    this.round++;
    this.ringer = '';
    this.asked = [];
    const drawn = Math.floor(this.rng() * 4294967296);
    const stairs = new Stairs(this.rules.seed >= 0 ? this.rules.seed : drawn, this.round);
    stairs.start(Math.round(this.rules.readyTime * FRAME_HZ));
    this.stairs = stairs;
    // Drawn for places every time.
    const line = [...this.players.values()].map((p) => ({ p, r: this.rng() })).sort((a, b) => a.r - b.r);
    line.forEach(({ p }, i) => {
      Object.assign(p, { seq: 0, best: 0, fell: 0, lost: 0 });
      p.rounds++;
      stairs.add(newClimber(p.id, startX(i, line.length)));
    });
    this.setPhase('ready', this.rules.readyTime, events);
  }
  /** The bell is whoever's rang it. With time up it goes to the highest, if that is only one. */
  private scoreRound(events: MatchEvent[]) {
    const stairs = this.stairs!;
    this.asked = [];
    let ringer = stairs.climbers.find((c) => c.s >= TOP && stairs.closed)?.id ?? '';
    if (!ringer) {
      const high = Math.max(...stairs.climbers.map((c) => c.s));
      const first = stairs.climbers.filter((c) => c.s === high);
      if (first.length === 1 && high > 0) ringer = first[0]!.id;
    }
    stairs.closed = true;
    this.ringer = ringer;
    const p = this.players.get(ringer);
    if (p) p.bells++;
    for (const q of this.players.values()) q.climbed += q.best;
    this.rank();
    this.setPhase('score', this.rules.scoreTime, events);
  }
  /** Most bells; then the most steps climbed, over all rounds. Equal in both, they share the place. */
  private rank(): Player[] {
    const list = [...this.players.values()]
      .filter((p) => p.rounds > 0 || p.climbed > 0)
      .sort((a, b) => b.bells - a.bells || b.climbed - a.climbed || a.slot - b.slot);
    list.forEach((p, i) => {
      const q = list[i - 1];
      p.place = q && q.bells === p.bells && q.climbed === p.climbed ? q.place : i + 1;
    });
    return list;
  }
  private finish(events: MatchEvent[]) {
    const list = this.rank();
    // A shared first place has no winner, and neither has a match without a bell.
    const first = list.filter((p) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 && first[0]!.bells > 0 ? first[0]!.id : null;
    const summary: MatchSummary = {
      match: this.match,
      rounds: this.round,
      duration: this.time,
      winner: this.winner,
      standings: list.map((p) => {
        const { id, name, bot, place, bells, rounds, climbed, fastest, falls, swept, strike, caught } = p;
        const { clean, comeback } = p;
        return {
          ...{ id, name, bot, placement: place, bells, rounds, climbed, fastest, falls, swept, strike, caught },
          ...{ clean, comeback },
        };
      }),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/stairs/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  if (summary.winner === id) keys.push('first_win');
  if (s.strike >= 3) keys.push('strike');
  if (s.caught >= 3) keys.push('rock');
  if (s.clean) keys.push('squeaky_clean');
  if (s.comeback) keys.push('comeback');
  if (s.fastest > 0 && s.fastest <= 12) keys.push('express');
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
  num('bells', 1, MAX_ROUNDS, true);
  num('rounds', 1, MAX_ROUNDS, true);
  num('readyTime', 0, 60);
  num('playTime', 0.1, 600);
  num('scoreTime', 0, 60);
  num('overTime', 0, 60);
  num('minPlayers', 1, MAX_PLAYERS, true);
  num('seed', -1, 4294967295, true);
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
