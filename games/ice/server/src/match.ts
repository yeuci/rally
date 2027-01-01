import {
  FISH,
  FRAMES_PER_TICK,
  FRAME_HZ,
  MAX_LEAD,
  MAX_PLAYERS,
  MAX_ROUNDS,
  OVER_TIME,
  PLAY_TIME,
  READY_TIME,
  SCORE_TIME,
  THAW_FROM,
} from './constants.ts';
import { mulberry32 } from './common.ts';
import { DIR, DIRS, Field } from './field.ts';
import { type Action, Ice, type SimEvent, newWalker } from './sim.ts';

/** `ready`: everybody on fresh ice. `play`: saw. `score`: who stayed dry. `over`: the places. */
export type Phase = 'waiting' | 'ready' | 'play' | 'score' | 'over';

export interface Player {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  fish: number;
  /** The last action the room has dealt with, by the player's own count. */
  seq: number;
  /** Rounds they were there for from the start. */
  rounds: number;
  /** How often they went under, and how often by their own saw. */
  dips: number;
  own: number;
  /** Rivals they sent under, the most with one cut, and in this round. */
  dunks: number;
  haul: number;
  /** The fewest frames they ever had left when they got back onto the ice; 0 = never had to. */
  close: number;
  /** Their place in the match, 0 = none yet. */
  place: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  fish: number;
  rounds: number;
  dips: number;
  own: number;
  dunks: number;
  haul: number;
  close: number;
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
  fish: number;
  rounds: number;
  readyTime: number;
  playTime: number;
  scoreTime: number;
  overTime: number;
  /** Players needed to begin. */
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  /** Tests: always this ice; −1 = as drawn. */
  seed: number;
}
export const DEFAULT_RULES: MatchRules = {
  fish: FISH,
  rounds: MAX_ROUNDS,
  readyTime: READY_TIME,
  playTime: PLAY_TIME,
  scoreTime: SCORE_TIME,
  overTime: OVER_TIME,
  minPlayers: 2,
  autoStart: true,
  seed: -1,
};

/** Where the `i`th of `n` stands at the start, and the way they look: in a ring, outwards. */
export function start(i: number, n: number): { x: number; z: number; dir: number } {
  const dir = Math.round((i / n) * DIRS + DIRS / 4) % DIRS;
  const d = DIR[dir]!;
  return { x: d[0] * 2, z: d[1] * 2.9, dir };
}

interface Asked {
  id: string;
  seq: number;
  /** The frame it is for. */
  at: number;
  action: Action;
}

export class IceMatch {
  readonly players = new Map<string, Player>();
  readonly rules: MatchRules;
  phase: Phase = 'waiting';
  timer = 0;
  /** Seconds since the match began. */
  time = 0;
  match = 0;
  /** 1 … */
  round = 0;
  ice: Ice | null = null;
  winner: string | null = null;
  /** Who stayed dry in the last round; '' = nobody. */
  dry = '';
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
      ...{ id, name, slot, bot, connected: true, fish: 0, seq: 0, rounds: 0, place: 0 },
      ...{ dips: 0, own: 0, dunks: 0, haul: 0, close: 0 },
    };
    this.players.set(id, p);
    // Whoever comes while a round is on watches it: the ice they would stand on may be gone by now.
    if (this.ice && this.phase === 'ready') this.place(p, slot, MAX_PLAYERS);
    return p;
  }
  removePlayer(id: string): boolean {
    if (this.ice) this.ice.walkers = this.ice.walkers.filter((c) => c.id !== id);
    this.asked = this.asked.filter((a) => a.id !== id);
    return this.players.delete(id);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (p) p.connected = connected;
    // Nobody walks on for ever by losing their connection.
    const w = this.ice?.walker(id);
    if (w && !connected) w.go = false;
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
    const w = this.ice?.walker(id);
    return !!w && this.phase === 'play' && this.ice!.act(w, action);
  }
  /**
   * What a player does, dated with the frame in which their own page did it. It happens in that frame, or at once if
   * that has passed; dates too far ahead are pulled in.
   */
  ask(id: string, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p || !this.ice || !raw || typeof raw !== 'object') return false;
    if (this.phase !== 'play' && this.phase !== 'ready') return false;
    const { round, seq, at, kind, dir, go } = raw as Record<string, unknown>;
    if (round !== this.round) return false;
    for (const v of [seq, at]) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (kind !== 'steer' || typeof go !== 'boolean' || typeof dir !== 'number' || !Number.isFinite(dir)) return false;
    const action: Action = { kind, dir, go };
    const last = Math.max(p.seq, ...this.asked.filter((a) => a.id === id).map((a) => a.seq));
    const s = seq as number;
    if (!Number.isInteger(s) || s <= last || s > 65535) return false;
    const { frame } = this.ice;
    const when = Math.min(frame + MAX_LEAD, Math.max(frame, Math.round(at as number)));
    this.asked.push({ id, seq: s, at: when, action });
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.ice) this.run(events);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'ready':
        // The ice's own clock says when, so that no page is late.
        this.timer = Math.max(0, (this.ice!.goAt - this.ice!.frame) / FRAME_HZ);
        if (this.ice!.frame >= this.ice!.goAt) this.setPhase('play', this.rules.playTime, events);
        break;
      case 'play':
        if (this.ice!.dry.length < (this.rules.minPlayers > 1 ? 2 : 1) || this.timer <= 1e-9) this.scoreRound(events);
        break;
      case 'score':
        if (this.timer > 1e-9) break;
        if (this.decided()) this.finish(events);
        else this.nextRound(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          this.ice = null;
          this.round = 0;
          for (const p of this.players.values()) Object.assign(p, { fish: 0, place: 0 });
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }
  /** Dev and tests: this long until the phase ends (getting ready is the ice's to end). */
  setTimer(secs: number) {
    this.timer = secs;
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private decided() {
    return this.round >= this.rules.rounds || [...this.players.values()].some((p) => p.fish >= this.rules.fish);
  }
  private run(events: MatchEvent[]) {
    const ice = this.ice!;
    for (let i = 0; i < FRAMES_PER_TICK; i++) {
      if (this.asked.length) {
        for (const a of this.asked) {
          if (a.at > ice.frame) continue;
          const p = this.players.get(a.id);
          const w = ice.walker(a.id);
          if (!p || !w) continue;
          p.seq = a.seq;
          ice.act(w, a.action);
        }
        this.asked = this.asked.filter((a) => a.at > ice.frame);
      }
      ice.advance();
      for (const e of ice.events) {
        events.push({ type: 'sim', event: e });
        if (this.phase === 'play') this.count(e);
      }
      ice.events.length = 0;
    }
  }
  private count(e: SimEvent) {
    if (e.type === 'break' || e.type === 'slip') return;
    const p = this.players.get(e.id);
    if (e.type === 'saved') {
      // Off a piece that was floating away, while there was still plenty of time to.
      if (p && e.floe >= 0 && this.ice!.frame < this.ice!.goAt + THAW_FROM)
        p.close = p.close ? Math.min(p.close, Math.max(1, e.left)) : Math.max(1, e.left);
      return;
    }
    if (p) p.dips++;
    if (p && e.by === e.id) p.own++;
    const by = e.by !== e.id ? this.players.get(e.by) : undefined;
    if (!by) return;
    by.dunks++;
    const floe = this.ice!.field.floes[e.floe];
    if (floe) by.haul = Math.max(by.haul, ++floe.sunk);
  }

  private begin(events: MatchEvent[]) {
    this.startAsked = false;
    this.match++;
    this.time = 0;
    this.round = 0;
    this.winner = null;
    for (const p of this.players.values()) {
      Object.assign(p, { fish: 0, rounds: 0, place: 0, dips: 0, own: 0, dunks: 0, haul: 0, close: 0 });
    }
    this.nextRound(events);
  }
  private place(p: Player, i: number, n: number) {
    const { x, z, dir } = start(i, n);
    this.ice!.add(newWalker(p.id, x, z, dir));
  }
  private nextRound(events: MatchEvent[]) {
    this.round++;
    this.dry = '';
    this.asked = [];
    const drawn = Math.floor(this.rng() * 4294967296);
    const seed = this.rules.seed >= 0 ? this.rules.seed : drawn;
    this.ice = new Ice(new Field(seed, Math.round(this.rules.readyTime * FRAME_HZ)));
    // Drawn for places every time.
    const line = [...this.players.values()].map((p) => ({ p, r: this.rng() })).sort((a, b) => a.r - b.r);
    line.forEach(({ p }, i) => {
      p.seq = 0;
      p.rounds++;
      this.place(p, i, line.length);
    });
    this.setPhase('ready', this.rules.readyTime, events);
  }
  /** The fish goes to the last one dry. If time is up, or the last ones went under together, nobody gets it. */
  private scoreRound(events: MatchEvent[]) {
    const ice = this.ice!;
    this.asked = [];
    ice.closed = true;
    const [last, other] = ice.dry;
    this.dry = last && !other ? last.id : '';
    const p = this.players.get(this.dry);
    if (p) p.fish++;
    for (const w of ice.walkers) w.go = false;
    this.rank();
    this.setPhase('score', this.rules.scoreTime, events);
  }
  /** Most fish; then the most rivals sent under. Equal in both, they share the place. */
  private rank(): Player[] {
    const list = [...this.players.values()]
      .filter((p) => p.rounds > 0)
      .sort((a, b) => b.fish - a.fish || b.dunks - a.dunks || a.slot - b.slot);
    list.forEach((p, i) => {
      const q = list[i - 1];
      p.place = q && q.fish === p.fish && q.dunks === p.dunks ? q.place : i + 1;
    });
    return list;
  }
  private finish(events: MatchEvent[]) {
    const list = this.rank();
    // A shared first place has no winner, and neither has a match without a fish.
    const first = list.filter((p) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 && first[0]!.fish > 0 ? first[0]!.id : null;
    const summary: MatchSummary = {
      match: this.match,
      rounds: this.round,
      duration: this.time,
      winner: this.winner,
      standings: list.map((p) => {
        const { id, name, bot, place, fish, rounds, dips, own, dunks, haul, close } = p;
        return { id, name, bot, placement: place, fish, rounds, dips, own, dunks, haul, close };
      }),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/ice/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  if (summary.winner === id) keys.push('first_win');
  if (summary.winner === id && s.dips === 0) keys.push('bone_dry');
  if (s.haul >= 2) keys.push('two_birds');
  if (s.dunks >= 6) keys.push('lumberjack');
  if (s.own > 0) keys.push('wrong_side');
  if (s.close > 0 && s.close <= 5) keys.push('wet_socks');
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
  num('fish', 1, MAX_ROUNDS, true);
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
