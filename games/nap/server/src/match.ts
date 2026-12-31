import {
  DRAW_TIME,
  HELD_POINTS,
  INK_BY_ROUND,
  INK_POINTS,
  LAST_ROUND,
  MAX_PLAYERS,
  OVER_TIME,
  ROUNDS,
  SCORE_TIME,
  SLEPT_POINTS,
  SPACING,
  STEPS_PER_TICK,
  STEP_HZ,
  SWARM_TIME,
} from './constants.ts';
import { mulberry32, type Vec2 } from './common.ts';
import { checkLine } from './line.ts';
import { Board } from './sim.ts';
import { STAGES, stageAt, type Stage } from './stages.ts';

/** `draw`: everyone draws. `swarm`: the boards run. `score`: what the round was worth. `over`: the places. */
export type Phase = 'waiting' | 'draw' | 'swarm' | 'score' | 'over';

export interface Player {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  points: number;
  /** Points of the last round. */
  gained: number;
  /** In this round: someone who came during the swarm waits for the next one. */
  playing: boolean;
  /** The line as it stands: a new stroke replaces it. */
  line: Vec2[];
  /** Done drawing. */
  ready: boolean;
  board: Board | null;
  /** The step they woke up in this round; −1 = asleep. */
  woke: number;
  /** Rounds slept through, in a row now, and the longest row. */
  slept: number;
  row: number;
  bestRow: number;
  /** Rounds they were in. */
  rounds: number;
  /** Slept through a round on less than half of the ink. */
  thrifty: boolean;
  /** Slept through a stage with acorns, and through one of the hardest. */
  acorns: boolean;
  hard: boolean;
  /** The only one still asleep at the end of a round. */
  alone: boolean;
  place: number;
}

export interface Standing {
  id: string;
  name: string;
  bot: boolean;
  placement: number;
  points: number;
  slept: number;
  bestRow: number;
  rounds: number;
  thrifty: boolean;
  acorns: boolean;
  hard: boolean;
  alone: boolean;
}
export interface MatchSummary {
  match: number;
  rounds: number;
  duration: number;
  winner: string | null;
  standings: Standing[];
}
export type MatchEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'woke'; id: string; by: 'bee' | 'acorn' }
  | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  rounds: number;
  drawTime: number;
  swarmTime: number;
  scoreTime: number;
  overTime: number;
  /** Players needed to begin. */
  minPlayers: number;
  /** False in private rooms: the match waits for `requestStart`. */
  autoStart: boolean;
  /** Tests: only this stage; −1 = as drawn. */
  stage: number;
}
export const DEFAULT_RULES: MatchRules = {
  rounds: ROUNDS,
  drawTime: DRAW_TIME,
  swarmTime: SWARM_TIME,
  scoreTime: SCORE_TIME,
  overTime: OVER_TIME,
  minPlayers: 2,
  autoStart: true,
  stage: -1,
};

/** The stages of one match: a third from each tier, easy ones first, each at most once. */
export function pickStages(rounds: number, rng: () => number): number[] {
  const out: number[] = [];
  for (let r = 0; r < rounds; r++) {
    const tier = 1 + Math.min(2, Math.floor((r * 3) / rounds));
    let pool = STAGES.filter((s) => s.tier === tier && !out.includes(s.id));
    if (!pool.length) pool = STAGES.filter((s) => !out.includes(s.id));
    out.push(pool[Math.floor(rng() * pool.length)]!.id);
  }
  return out;
}

export const inkFor = (stage: Stage, round: number) =>
  Math.floor((stage.ink * INK_BY_ROUND[Math.min(round, INK_BY_ROUND.length) - 1]!) / SPACING + 1e-9) * SPACING;

/** What a round is worth: `held` is the share of the swarm slept through, `saved` the share of the ink left. */
export function pointsFor(asleep: boolean, held: number, saved: number, last: boolean): number {
  const base = asleep ? SLEPT_POINTS + INK_POINTS * saved : HELD_POINTS * held;
  return Math.round(base) * (last ? LAST_ROUND : 1);
}

export class NapMatch {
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
  stage: Stage = STAGES[0]!;
  mirror = false;
  /** Every board of the round flies its bees from this. */
  seed = 0;
  /** Ink each player has this round. */
  ink = 0;
  winner: string | null = null;
  private order: number[] = [];
  private startAsked = false;
  private readonly rng: () => number;
  private readonly swarmSeed: () => number;

  /** `swarmSeed`: where each round's `seed` comes from; without it everything follows from `seed` (tests, bots). */
  constructor(opts: { seed?: number; swarmSeed?: () => number; rules?: Partial<MatchRules> } = {}) {
    this.rng = mulberry32(opts.seed ?? 1);
    this.swarmSeed = opts.swarmSeed ?? (() => Math.floor(this.rng() * 4294967296));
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
      id,
      name,
      slot,
      bot,
      connected: true,
      points: 0,
      gained: 0,
      playing: this.phase === 'draw',
      line: [],
      ready: false,
      board: null,
      woke: -1,
      slept: 0,
      row: 0,
      bestRow: 0,
      rounds: 0,
      thrifty: false,
      acorns: false,
      hard: false,
      alone: false,
      place: 0,
    };
    this.players.set(id, p);
    return p;
  }
  removePlayer(id: string): boolean {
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
  /** A line from a player (`encodeLine`), for the round they drew it in. An empty one rubs the old one out. */
  draw(id: string, round: number, raw: unknown): boolean {
    const p = this.players.get(id);
    if (!p?.playing || this.phase !== 'draw' || round !== this.round || p.ready) return false;
    const line = checkLine(raw, this.stage, this.ink);
    if (!line) return false;
    p.line = line;
    return true;
  }
  /** Done: when everyone is, the swarm comes at once. */
  setReady(id: string, round: number, ready: boolean): boolean {
    const p = this.players.get(id);
    if (!p?.playing || this.phase !== 'draw' || round !== this.round) return false;
    p.ready = ready && p.line.length > 0;
    return true;
  }

  // --- the match ---------------------------------------------------------------------------------------------------
  step(dt: number): MatchEvent[] {
    const events: MatchEvent[] = [];
    this.tick++;
    if (this.phase !== 'waiting' && this.phase !== 'over') this.time += dt;
    this.timer = Math.max(0, this.timer - dt);
    switch (this.phase) {
      case 'waiting':
        if (this.players.size >= this.rules.minPlayers && (this.rules.autoStart || this.startAsked)) this.begin(events);
        break;
      case 'draw':
        if (this.timer <= 1e-9 || this.allReady()) this.release(events);
        break;
      case 'swarm':
        this.stepSwarm(events);
        break;
      case 'score':
        if (this.timer > 1e-9) break;
        if (this.round < this.rules.rounds) this.nextRound(events);
        else this.finish(events);
        break;
      case 'over':
        if (this.timer <= 1e-9) {
          for (const p of this.players.values())
            Object.assign(p, { points: 0, gained: 0, place: 0, line: [], board: null });
          this.setPhase('waiting', 0, events);
        }
        break;
    }
    return events;
  }

  private allReady() {
    const waitFor = [...this.players.values()].filter((p) => p.playing && p.connected);
    return waitFor.length > 0 && waitFor.every((p) => p.ready);
  }
  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }
  private begin(events: MatchEvent[]) {
    this.startAsked = false;
    this.match++;
    this.time = 0;
    this.round = 0;
    this.winner = null;
    this.order = pickStages(this.rules.rounds, this.rng);
    for (const p of this.players.values()) {
      Object.assign(p, { points: 0, gained: 0, slept: 0, row: 0, bestRow: 0, rounds: 0, place: 0 });
      Object.assign(p, { thrifty: false, acorns: false, hard: false, alone: false });
    }
    this.nextRound(events);
  }
  private nextRound(events: MatchEvent[]) {
    this.round++;
    const id = this.rules.stage >= 0 ? this.rules.stage : this.order[this.round - 1]!;
    this.mirror = this.rng() < 0.5;
    this.stage = stageAt(id, this.mirror);
    this.seed = this.swarmSeed();
    this.ink = inkFor(this.stage, this.round);
    for (const p of this.players.values()) {
      Object.assign(p, { playing: true, line: [], ready: false, board: null, woke: -1, gained: 0 });
    }
    this.setPhase('draw', this.rules.drawTime, events);
  }
  private release(events: MatchEvent[]) {
    for (const p of this.players.values()) if (p.playing) p.board = new Board(this.stage, p.line, this.seed);
    this.setPhase('swarm', this.rules.swarmTime, events);
  }
  private stepSwarm(events: MatchEvent[]) {
    const end = Math.round(this.rules.swarmTime * STEP_HZ);
    let open = 0;
    let steps = 0;
    for (const p of this.players.values()) {
      const { board } = p;
      if (!board) continue;
      for (let i = 0; i < STEPS_PER_TICK && board.asleep && board.steps < end; i++) board.step();
      steps = Math.max(steps, board.steps);
      if (!board.asleep) {
        if (p.woke < 0) {
          p.woke = board.woke;
          events.push({ type: 'woke', id: p.id, by: board.by! });
        }
      } else if (board.steps < end) open++;
    }
    if (open > 0) return;
    // Nobody left to wait for: a moment to see the last one jump, then the points.
    this.scoreRound(end);
    this.setPhase('score', this.rules.scoreTime, events);
  }
  private scoreRound(end: number) {
    const inPlay = [...this.players.values()].filter((p) => p.board);
    const sleepers = inPlay.filter((p) => p.woke < 0);
    for (const p of inPlay) {
      const asleep = p.woke < 0;
      const used = Math.max(0, p.line.length - 1) * SPACING;
      const saved = Math.max(0, 1 - used / this.ink);
      p.gained = pointsFor(asleep, asleep ? 1 : p.woke / end, saved, this.round === this.rules.rounds);
      p.points += p.gained;
      p.rounds++;
      p.row = asleep ? p.row + 1 : 0;
      p.bestRow = Math.max(p.bestRow, p.row);
      if (!asleep) continue;
      p.slept++;
      if (saved > 0.5) p.thrifty = true;
      if (this.stage.acorns.length) p.acorns = true;
      if (this.stage.tier === 3) p.hard = true;
      if (sleepers.length === 1 && inPlay.length >= 3) p.alone = true;
    }
    this.rank();
  }
  /**
   * Most points; then most rounds slept through; then whoever came first. Equal points share a place. Whoever has not
   * played a round yet has none (0).
   */
  private rank(): Player[] {
    const list = [...this.players.values()]
      .filter((p) => p.rounds > 0)
      .sort((a, b) => b.points - a.points || b.slept - a.slept || a.slot - b.slot);
    list.forEach((p, i) => {
      const before = list[i - 1];
      p.place = before && before.points === p.points && before.slept === p.slept ? before.place : i + 1;
    });
    return list;
  }
  private finish(events: MatchEvent[]) {
    const list = this.rank();
    // A shared first place has no winner.
    const first = list.filter((p) => p.place === 1);
    this.winner = first.length === 1 && list.length > 1 ? first[0]!.id : null;
    const summary: MatchSummary = {
      match: this.match,
      rounds: this.rules.rounds,
      duration: this.time,
      winner: this.winner,
      standings: list.map((p) => ({
        id: p.id,
        name: p.name,
        bot: p.bot,
        placement: p.place,
        points: p.points,
        slept: p.slept,
        bestRow: p.bestRow,
        rounds: p.rounds,
        thrifty: p.thrifty,
        acorns: p.acorns,
        hard: p.hard,
        alone: p.alone,
      })),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/nap/game.json one player earned in a finished match. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  if (summary.winner === id) keys.push('first_win');
  if (summary.rounds >= ROUNDS && s.slept >= ROUNDS) keys.push('deep_sleep');
  if (s.thrifty) keys.push('thrifty');
  if (s.acorns) keys.push('hard_hat');
  if (s.hard) keys.push('light_sleeper');
  if (s.alone) keys.push('sole_snorer');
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
  num('drawTime', 0.1, 600);
  num('swarmTime', 0.1, SWARM_TIME);
  num('scoreTime', 0, 60);
  num('overTime', 0, 60);
  num('minPlayers', 1, MAX_PLAYERS, true);
  num('stage', -1, STAGES.length - 1, true);
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
