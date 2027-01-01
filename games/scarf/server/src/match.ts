import {
  FRAMES_PER_TICK,
  FRAME_HZ,
  MAX_LEAD,
  MAX_PLAYERS,
  OVER_TIME,
  PLAY_TIME,
  READY_TIME,
  START_LENGTH,
} from './constants.ts';
import { mulberry32 } from './common.ts';
import { DIR, DIRS } from './square.ts';
import { type Action, type SimEvent, Snap, Square, newRunner } from './sim.ts';

/** `ready`: everybody in a ring round the tree. `play`: run. `over`: the places. */
export type Phase = 'waiting' | 'ready' | 'play' | 'over';

export interface Player {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  /** The last action the room has dealt with, by the player's own count. */
  seq: number;
  /** Was there when the match began. */
  whole: boolean;
  /** Metres won from others, by how many catches, and metres others won from them. */
  stolen: number;
  catches: number;
  lost: number;
  /** Thieves they shook off while there was still something to take. */
  shaken: number;
  /** The longest their scarf ever was, and golden balls. */
  longest: number;
  gold: number;
  /** Was last of all with a third of the time to go. */
  behind: boolean;
  /** Their place in the match, 0 = none yet. */
  place: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  length: number;
  whole: boolean;
  stolen: number;
  catches: number;
  lost: number;
  shaken: number;
  longest: number;
  gold: number;
  behind: boolean;
}
export interface MatchSummary {
  match: number;
  duration: number;
  winner: string | null;
  standings: Standing[];
}
export type MatchEvent =
  { type: 'phase'; phase: Phase } | { type: 'sim'; event: SimEvent } | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  readyTime: number;
  playTime: number;
  overTime: number;
  /** Players needed to begin. */
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  /** Tests: the wool always lies like this; −1 = as drawn. */
  seed: number;
}
export const DEFAULT_RULES: MatchRules = {
  readyTime: READY_TIME,
  playTime: PLAY_TIME,
  overTime: OVER_TIME,
  minPlayers: 2,
  autoStart: true,
  seed: -1,
};

/** Where the `i`th of `n` stands at the start, and the way they look: in a ring, outwards, the scarf behind them. */
export function start(i: number, n: number): { x: number; z: number; dir: number } {
  const dir = Math.round((i / n) * DIRS + DIRS / 4) % DIRS;
  const d = DIR[dir]!;
  return { x: d[0] * 6.4, z: d[1] * 4.9, dir };
}
/** What is shown: whole centimetres, so that a tie is a tie. */
export const metres = (length: number) => Math.round(length * 10) / 10;

interface Asked {
  id: string;
  seq: number;
  /** The frame it is for. */
  at: number;
  action: Action;
}

const FRESH = {
  ...{ seq: 0, whole: false, stolen: 0, catches: 0, lost: 0, shaken: 0, longest: 0, gold: 0, behind: false, place: 0 },
};

export class ScarfMatch {
  readonly players = new Map<string, Player>();
  readonly rules: MatchRules;
  phase: Phase = 'waiting';
  timer = 0;
  /** Seconds since the match began. */
  time = 0;
  match = 0;
  square: Square | null = null;
  winner: string | null = null;
  private asked: Asked[] = [];
  private startAsked = false;
  private judged = false;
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
    const p: Player = { id, name, slot, bot, connected: true, ...FRESH };
    this.players.set(id, p);
    // Whoever comes while a match is on joins in at once, with a scarf as short as everybody's was.
    if (this.square && (this.phase === 'ready' || this.phase === 'play')) {
      this.place(p, slot, MAX_PLAYERS);
      p.whole = this.phase === 'ready';
    }
    return p;
  }
  removePlayer(id: string): boolean {
    this.square?.remove(id);
    this.asked = this.asked.filter((a) => a.id !== id);
    return this.players.delete(id);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (p) p.connected = connected;
    // Nobody runs on for ever by losing their connection.
    const r = this.square?.runner(id);
    if (r && !connected) r.go = false;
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
    const r = this.square?.runner(id);
    return !!r && this.phase === 'play' && this.square!.act(r, action);
  }
  /**
   * What a player does, dated with the frame in which their own page did it. It happens in that frame, or at once if
   * that has passed; dates too far ahead are pulled in.
   */
  ask(id: string, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p || !this.square || !raw || typeof raw !== 'object') return false;
    if (this.phase !== 'play' && this.phase !== 'ready') return false;
    const { match, seq, at, kind, dir, go } = raw as Record<string, unknown>;
    if (match !== this.match) return false;
    for (const v of [seq, at]) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    let action: Action;
    if (kind === 'dash') action = { kind };
    else if (kind === 'steer' && typeof go === 'boolean' && typeof dir === 'number' && Number.isFinite(dir))
      action = { kind, dir, go };
    else return false;
    const last = Math.max(p.seq, ...this.asked.filter((a) => a.id === id).map((a) => a.seq));
    const s = seq as number;
    if (!Number.isInteger(s) || s <= last || s > 65535) return false;
    const { frame } = this.square;
    const when = Math.min(frame + MAX_LEAD, Math.max(frame, Math.round(at as number)));
    this.asked.push({ id, seq: s, at: when, action });
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.square) this.run(events);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'ready':
        // The square's own clock says when, so that no page is late.
        this.timer = Math.max(0, (this.square!.goAt - this.square!.frame) / FRAME_HZ);
        if (this.square!.frame >= this.square!.goAt) this.setPhase('play', this.rules.playTime, events);
        break;
      case 'play':
        if (!this.judged && this.timer <= this.rules.playTime / 3) this.judge();
        if (this.timer <= 1e-9) this.finish(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          this.square = null;
          for (const p of this.players.values()) Object.assign(p, FRESH);
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }
  /** Dev and tests: this long until the phase ends (getting ready is the square's to end). */
  setTimer(secs: number) {
    this.timer = secs;
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private run(events: MatchEvent[]) {
    const square = this.square!;
    for (let i = 0; i < FRAMES_PER_TICK; i++) {
      if (this.asked.length) {
        for (const a of this.asked) {
          if (a.at > square.frame) continue;
          const p = this.players.get(a.id);
          const r = square.runner(a.id);
          if (!p || !r) continue;
          p.seq = a.seq;
          square.act(r, a.action);
        }
        this.asked = this.asked.filter((a) => a.at > square.frame);
      }
      square.advance();
      for (const e of square.events) {
        events.push({ type: 'sim', event: e });
        if (this.phase === 'play') this.count(e);
      }
      square.events.length = 0;
    }
    if (this.phase !== 'play') return;
    for (const r of square.runners) {
      const p = this.players.get(r.id);
      if (p) p.longest = Math.max(p.longest, r.length);
    }
  }
  private count(e: SimEvent) {
    const p = this.players.get(e.id);
    if (e.type === 'catch' && p) p.catches++;
    else if (e.type === 'wool' && e.gold && p) p.gold++;
    else if (e.type === 'snap') {
      const q = this.players.get(e.prey);
      if (p) p.stolen += e.won;
      if (!q) return;
      q.lost += e.won;
      if (e.why !== Snap.done) q.shaken++;
    }
  }
  /** Who is last with a third of the time to go. */
  private judge() {
    this.judged = true;
    const list = [...this.square!.runners].sort((a, b) => a.length - b.length);
    const p = list.length > 2 ? this.players.get(list[0]!.id) : undefined;
    if (p) p.behind = true;
  }

  private begin(events: MatchEvent[]) {
    this.startAsked = false;
    this.judged = false;
    this.match++;
    this.time = 0;
    this.winner = null;
    this.asked = [];
    const drawn = Math.floor(this.rng() * 4294967296);
    const seed = this.rules.seed >= 0 ? this.rules.seed : drawn;
    this.square = new Square(seed, Math.round(this.rules.readyTime * FRAME_HZ));
    // Drawn for places every time.
    const line = [...this.players.values()].map((p) => ({ p, r: this.rng() })).sort((a, b) => a.r - b.r);
    line.forEach(({ p }, i) => {
      Object.assign(p, FRESH, { whole: true, longest: START_LENGTH });
      this.place(p, i, line.length);
    });
    this.setPhase('ready', this.rules.readyTime, events);
  }
  private place(p: Player, i: number, n: number) {
    const { x, z, dir } = start(i, n);
    this.square!.add(newRunner(p.id, x, z, dir));
  }
  /** The longest scarf first; as long as shown, they share the place. */
  private finish(events: MatchEvent[]) {
    const square = this.square!;
    square.closed = true;
    this.asked = [];
    for (const r of square.runners) {
      // What is being unravelled when the time is up counts as it is.
      const q = r.prey ? square.runner(r.prey) : undefined;
      if (q) Object.assign(q, { thief: '' });
      Object.assign(r, { prey: '', go: false });
    }
    const length = (p: Player) => metres(square.runner(p.id)?.length ?? 0);
    const list = [...this.players.values()]
      .filter((p) => square.runner(p.id))
      .sort((a, b) => length(b) - length(a) || a.slot - b.slot);
    list.forEach((p, i) => {
      const q = list[i - 1];
      p.place = q && length(q) === length(p) ? q.place : i + 1;
    });
    const first = list.filter((p) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 ? first[0]!.id : null;
    const summary: MatchSummary = {
      match: this.match,
      duration: this.time,
      winner: this.winner,
      standings: list.map((p) => {
        const { id, name, bot, place, whole, stolen, catches, lost, shaken, longest, gold, behind } = p;
        return {
          ...{ id, name, bot, placement: place, length: length(p), whole, stolen: metres(stolen), catches },
          ...{ lost: metres(lost), shaken, longest: metres(longest), gold, behind },
        };
      }),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/scarf/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const won = summary.winner === id;
  const keys: string[] = [];
  if (won) keys.push('first_win');
  if (won && s.behind) keys.push('comeback');
  if (won && s.whole && s.lost === 0) keys.push('not_a_stitch');
  if (s.longest >= 35) keys.push('long_story');
  if (s.catches >= 20) keys.push('sticky_fingers');
  if (s.shaken >= 18) keys.push('slippery');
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
  num('readyTime', 0, 60);
  num('playTime', 0.1, 600);
  num('overTime', 0, 60);
  num('minPlayers', 1, MAX_PLAYERS, true);
  num('seed', -1, 4294967295, true);
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
