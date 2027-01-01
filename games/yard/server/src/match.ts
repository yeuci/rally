import {
  FRAMES_PER_TICK,
  FRAME_HZ,
  MAX_LEAD,
  MAX_PLAYERS,
  OVER_TIME,
  PLAY_TIME,
  READY_TIME,
  UNIT_CM,
  UNIT_KG,
} from './constants.ts';
import { mulberry32 } from './common.ts';
import { type Action, type SimEvent, Street, newPlough } from './sim.ts';

/** `ready`: everybody before their own house. `play`: snow. `over`: the places. */
export type Phase = 'waiting' | 'ready' | 'play' | 'over';

const FRESH = {
  ...{ seq: 0, whole: false, buried: 0, dug: 0, sacks: 0, behind: false, place: 0, depth: 0, sent: 0 },
  ...{ giver: '', given: 0 },
};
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
  /** Neighbours they buried, and how often they were. */
  buried: number;
  dug: number;
  /** Sacks of salt. */
  sacks: number;
  /** Had the deepest snow with a third of the time to go. */
  behind: boolean;
  /** Their place in the match, 0 = none yet. */
  place: number;
  /** When it was over: centimetres in their garden, and the kilos they left in others'. */
  depth: number;
  sent: number;
  /** Who left the most in theirs, and how much (kilos). */
  giver: string;
  given: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  /** Centimetres, in tenths. */
  depth: number;
  whole: boolean;
  buried: number;
  dug: number;
  sacks: number;
  sent: number;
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
  /** Tests: it always snows like this; −1 = as drawn. */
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

/** How deep it lies in a garden on average, in centimetres: whole tenths, so that a tie is a tie. */
export const depthOf = (units: number, cells: number) => Math.round((units / Math.max(1, cells)) * UNIT_CM * 10) / 10;
export const kilos = (units: number) => Math.max(0, Math.round(units * UNIT_KG));

interface Asked {
  id: string;
  seq: number;
  /** The frame it is for. */
  at: number;
  action: Action;
}

export class YardMatch {
  readonly players = new Map<string, Player>();
  readonly rules: MatchRules;
  phase: Phase = 'waiting';
  timer = 0;
  /** Seconds since the match began. */
  time = 0;
  match = 0;
  street: Street | null = null;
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
    // Whoever comes while a match is on moves into an empty house, if there is one, with the snow that lies there.
    const { street } = this;
    if (street && (this.phase === 'ready' || this.phase === 'play')) {
      const taken = new Set(street.ploughs.map((q) => q.garden));
      for (let g = 0; g < street.ground.gardens; g++) {
        if (taken.has(g)) continue;
        street.add(newPlough(id, g, street.ground));
        p.whole = this.phase === 'ready';
        break;
      }
    }
    return p;
  }
  removePlayer(id: string): boolean {
    this.street?.remove(id);
    this.asked = this.asked.filter((a) => a.id !== id);
    return this.players.delete(id);
  }
  setConnected(id: string, connected: boolean) {
    const p = this.players.get(id);
    if (p) p.connected = connected;
    // Nobody drives on for ever by losing their connection.
    const q = this.street?.plough(id);
    if (q && !connected) q.go = false;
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
    const p = this.street?.plough(id);
    return !!p && this.phase === 'play' && this.street!.act(p, action);
  }
  /**
   * What a player does, dated with the frame in which their own page did it. It happens in that frame, or at once if
   * that has passed; dates too far ahead are pulled in.
   */
  ask(id: string, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p || !this.street || !raw || typeof raw !== 'object') return false;
    if (this.phase !== 'play' && this.phase !== 'ready') return false;
    const { match, seq, at, kind, dir, go } = raw as Record<string, unknown>;
    if (match !== this.match) return false;
    for (const v of [seq, at]) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    let action: Action;
    if (kind === 'heave') action = { kind };
    else if (kind === 'steer' && typeof go === 'boolean' && typeof dir === 'number' && Number.isFinite(dir))
      action = { kind, dir, go };
    else return false;
    const last = Math.max(p.seq, ...this.asked.filter((a) => a.id === id).map((a) => a.seq));
    const s = seq as number;
    if (!Number.isInteger(s) || s <= last || s > 65535) return false;
    const { frame } = this.street;
    const when = Math.min(frame + MAX_LEAD, Math.max(frame, Math.round(at as number)));
    this.asked.push({ id, seq: s, at: when, action });
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.street) this.run(events);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'ready':
        // The street's own clock says when, so that no page is late.
        this.timer = Math.max(0, (this.street!.goAt - this.street!.frame) / FRAME_HZ);
        if (this.street!.frame >= this.street!.goAt) this.setPhase('play', this.rules.playTime, events);
        break;
      case 'play':
        if (!this.judged && this.timer <= this.rules.playTime / 3) this.judge();
        if (this.timer <= 1e-9) this.finish(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          this.street = null;
          for (const p of this.players.values()) Object.assign(p, FRESH);
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }
  /** Dev and tests: this long until the phase ends (getting ready is the street's to end). */
  setTimer(secs: number) {
    this.timer = secs;
  }
  /** Centimetres of snow by garden. */
  depths(): number[] {
    const { street } = this;
    return street ? street.snow.sums().map((u, g) => depthOf(u, street.ground.size[g]!)) : [];
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private run(events: MatchEvent[]) {
    const street = this.street!;
    for (let i = 0; i < FRAMES_PER_TICK; i++) {
      if (this.asked.length) {
        for (const a of this.asked) {
          if (a.at > street.frame) continue;
          const p = this.players.get(a.id);
          const q = street.plough(a.id);
          if (!p || !q) continue;
          p.seq = a.seq;
          street.act(q, a.action);
        }
        this.asked = this.asked.filter((a) => a.at > street.frame);
      }
      street.advance();
      for (const e of street.events) {
        events.push({ type: 'sim', event: e });
        if (this.phase === 'play') this.count(e);
      }
      street.events.length = 0;
    }
  }
  private count(e: SimEvent) {
    const p = this.players.get(e.id);
    if (e.type === 'salt' && p) p.sacks++;
    else if (e.type === 'land') {
      if (p) p.buried += e.hit.length;
      for (const id of e.hit) {
        const q = this.players.get(id);
        if (q) q.dug++;
      }
    }
  }
  /** Who has the most snow with a third of the time to go. */
  private judge() {
    this.judged = true;
    const depths = this.depths();
    const list = [...this.street!.ploughs].sort((a, b) => depths[b.garden]! - depths[a.garden]!);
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
    const goAt = Math.round(this.rules.readyTime * FRAME_HZ);
    const street = new Street(seed, this.players.size, goAt, { playTime: this.rules.playTime });
    street.snow.lay(seed);
    this.street = street;
    // Everybody has other neighbours every time.
    const line = [...this.players.values()].map((p) => ({ p, r: this.rng() })).sort((a, b) => a.r - b.r);
    line.forEach(({ p }, i) => {
      Object.assign(p, FRESH, { whole: true });
      street.add(newPlough(p.id, i, street.ground));
    });
    this.setPhase('ready', this.rules.readyTime, events);
  }
  /** The least snow first; as deep as shown, they share the place. */
  private finish(events: MatchEvent[]) {
    const street = this.street!;
    // What is in the air comes down where it was going.
    street.settle();
    for (const e of street.events.splice(0)) this.count(e);
    street.closed = true;
    this.asked = [];
    for (const q of street.ploughs) Object.assign(q, { go: false, v: 0 });
    const depths = this.depths();
    const { gardens } = street.ground;
    const list = street.ploughs.map((q) => ({ p: this.players.get(q.id)!, garden: q.garden }));
    for (const { p, garden } of list) {
      p.depth = depths[garden]!;
      let sent = 0;
      for (const other of list) {
        if (other.garden === garden) continue;
        sent += kilos(street.moved[garden * gardens + other.garden]!);
        const got = kilos(street.moved[other.garden * gardens + garden]!);
        if (got > p.given) Object.assign(p, { given: got, giver: other.p.id });
      }
      p.sent = Math.min(65535, sent);
      p.given = Math.min(65535, p.given);
    }
    list.sort((a, b) => a.p.depth - b.p.depth || a.p.slot - b.p.slot);
    list.forEach(({ p }, i) => {
      const q = list[i - 1]?.p;
      p.place = q && q.depth === p.depth ? q.place : i + 1;
    });
    const first = list.filter(({ p }) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 ? first[0]!.p.id : null;
    const summary: MatchSummary = {
      match: this.match,
      duration: this.time,
      winner: this.winner,
      standings: list.map(({ p }) => {
        const { id, name, bot, place, depth, whole, buried, dug, sacks, sent, behind } = p;
        return { id, name, bot, placement: place, depth, whole, buried, dug, sacks, sent, behind };
      }),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/yard/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const won = summary.winner === id;
  const keys: string[] = [];
  if (won) keys.push('first_win');
  if (won && s.behind) keys.push('comeback');
  if (won && s.whole && s.depth <= 4) keys.push('spotless');
  if (s.sent >= 1200) keys.push('generous');
  if (s.buried >= 4) keys.push('special_delivery');
  if (s.sacks >= 3) keys.push('salt_of_the_earth');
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
