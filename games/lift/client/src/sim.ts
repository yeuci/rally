/**
 * Room for One More's rules: engine-free and deterministic (a fixed 60 Hz tick and a seeded RNG), so the same choices
 * give the same match on any phone at any frame rate. The scene only shows what happens here; how the passengers pile
 * up in the cabin is decoration (pile.ts) and changes nothing.
 *
 * One lift, one cable of five strands. On your turn one of your five passengers squeezes in. Nobody knows exactly how
 * much the cable holds: the limit is drawn anew for every lift, within a range everyone knows. Strands part on the way
 * there, at fixed shares of that hidden limit, so each one that goes (or doesn't) says something about it. Whoever
 * snaps the cable is out and a new lift comes; the last one in wins.
 */

export const TICK = 1 / 60;

export type PassengerKind = 'ninja' | 'kid' | 'chef' | 'knight' | 'bear';

export interface PassengerDef {
  label: string;
  /** Weight in units; what the cable feels. */
  weight: number;
}

/** Everyone's five passengers, lightest first. */
export const PASSENGERS: Readonly<Record<PassengerKind, PassengerDef>> = {
  ninja: { label: 'Ninja', weight: 1 },
  kid: { label: 'Kid', weight: 2 },
  chef: { label: 'Chef', weight: 3 },
  knight: { label: 'Knight', weight: 4 },
  bear: { label: 'Big Bear', weight: 6 },
};
export const KINDS = Object.keys(PASSENGERS) as PassengerKind[];

/** One unit of weight on the scoreboard. */
export const KG = 20;

export const MIN_SEATS = 2;
export const MAX_SEATS = 6;

/** What the dial calls full, by the number of players still in: fewer players, a smaller lift. */
const RATED: readonly number[] = [0, 0, 20, 23, 26, 28, 30];
/** The hidden limit is somewhere between these shares of the rated load. */
export const LIMIT_RANGE = [0.88, 1.18] as const;
/** Shares of the hidden limit at which strands part; the fifth takes the lift with it. */
export const STRANDS: readonly number[] = [0.62, 0.715, 0.81, 0.905, 1];

export type ModeId = 'classic' | 'blind';
export interface ModeRules {
  turnSeconds: number;
  /** Whether the dial over the door works. */
  dial: boolean;
}
export const MODE_RULES: Readonly<Record<ModeId, ModeRules>> = {
  classic: { turnSeconds: 15, dial: true },
  blind: { turnSeconds: 10, dial: false },
};

export type BotLevel = 'easy' | 'normal' | 'hard';
export type Seat = { name: string; kind: 'human' } | { name: string; kind: 'bot'; level: BotLevel };

export interface Player {
  index: number;
  name: string;
  kind: 'human' | 'bot';
  level: BotLevel | null;
  alive: boolean;
  /** 1 = the winner; set when the player goes out (or wins). */
  place: number | null;
  /** Passengers still waiting; dealt again when all five have gone, and for every new lift. */
  hand: PassengerKind[];
  /** Whether the "Stop at a floor" of this lift is still there. */
  canStop: boolean;
  /** Weight this player squeezed in, all match, without snapping anything. */
  carried: number;
  /** Passengers squeezed in while a single strand held. */
  onLastStrand: number;
}

/** Somebody in (or on the way into, or out of) the cabin. */
export interface Rider {
  id: number;
  kind: PassengerKind;
  /** The player who sent them. */
  seat: number;
}

/**
 * arrive: a new lift comes down · choose: the current player picks · board: a passenger runs and squeezes in ·
 * strain: the cable takes the weight, strands part one by one · floor: the doors open and two get out ·
 * fall: the cable has snapped · over: one player left.
 */
export type Phase = 'arrive' | 'choose' | 'board' | 'strain' | 'floor' | 'fall' | 'over';

export type SimEvent =
  | { type: 'arrive'; lift: number }
  | { type: 'turn'; player: number }
  | { type: 'board'; player: number; rider: Rider }
  | { type: 'inside'; player: number; rider: Rider }
  | { type: 'strand'; left: number }
  | { type: 'floor'; player: number; riders: Rider[] }
  | { type: 'snap'; player: number }
  | { type: 'out'; player: number; place: number }
  | { type: 'win'; player: number };

/** How long each phase takes, seconds (the scene animates to these). */
export const TIMES = {
  arrive: 1.5,
  board: 1.15,
  /** The cable takes the weight before the first strand goes, and after the last one that does. */
  strain: 0.5,
  strand: 0.65,
  floor: 1.9,
  fall: 3,
} as const;

/** mulberry32: a small seeded RNG, the same on every device. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const weightOf = (kind: PassengerKind) => PASSENGERS[kind].weight;

/** Strands parted at `share` (load over limit). */
export const strandsParted = (share: number) => STRANDS.filter((s) => share >= s).length;

/**
 * Bots know what a careful player knows: the limit's range and what the strands gave away. Easy and normal ones go by
 * feel: `reads` is whether they take in what the strands say, `noise` how far their feeling for the risk is off, `shrug`
 * the risk they do not even notice, and `nerve` the risk above which they would rather stop at a floor. Hard ones play
 * the rest of the lift out in their head instead (see `foresee`).
 */
interface Feel {
  reads: boolean;
  noise: number;
  shrug: number;
  nerve: number;
}
const FEEL: Readonly<Record<'easy' | 'normal', Feel>> = {
  easy: { reads: false, noise: 0.3, shrug: 0.1, nerve: 0.3 },
  normal: { reads: true, noise: 0.12, shrug: 0.05, nerve: 0.15 },
};
/** Limits a hard bot tries every choice with. */
const FUTURES = 60;
const THINK = [0.6, 1.2] as const;

export class LiftSim {
  readonly players: Player[];
  readonly mode: ModeId;
  readonly rules: ModeRules;
  phase: Phase = 'arrive';
  /** Whose turn it is (during a fall: who snapped the cable). */
  current: number;
  /** 1, 2, 3 …: a new lift after every fall. */
  lift = 1;
  /** Turns taken in this match. */
  turns = 0;
  /** In the cabin, in the order they came. */
  inside: Rider[] = [];
  /** Running in (phase `board`). */
  boarding: Rider | null = null;
  load = 0;
  /** Strands that have parted, 0…5. */
  parted = 0;
  turnLeft = 0;
  tick = 0;
  /** Most passengers in one lift, this match. */
  fullest = 0;

  /** Seconds left in the phase (not used by `choose`). */
  private wait: number = TIMES.arrive;
  private limit = 0;
  /** What the strands have told everyone: the limit is above `low` and at most `high`. */
  private low = 0;
  private high = 0;
  private carry = 0;
  private nextId = 0;
  private started = false;
  private botWait = 0;
  private readonly random: () => number;
  private readonly botRandom: () => number;

  constructor(seats: readonly Seat[], seed: number, mode: ModeId = 'classic') {
    if (seats.length < MIN_SEATS || seats.length > MAX_SEATS) throw new Error(`2 to 6 players, got ${seats.length}`);
    this.random = rng(seed);
    this.botRandom = rng(seed ^ 0x9e3779b9);
    this.mode = mode;
    this.rules = MODE_RULES[mode];
    this.players = seats.map((s, index) => ({
      index,
      name: s.name,
      kind: s.kind,
      level: s.kind === 'bot' ? s.level : null,
      alive: true,
      place: null,
      hand: [...KINDS],
      canStop: true,
      carried: 0,
      onLastStrand: 0,
    }));
    // The first turn is seat 0's: the phone is in their hand.
    this.current = seats.length - 1;
    this.newLift();
  }

  get alive(): Player[] {
    return this.players.filter((p) => p.alive);
  }
  get finished(): boolean {
    return this.phase === 'over';
  }
  get winner(): number | null {
    return this.finished ? this.alive[0]!.index : null;
  }
  get currentPlayer(): Player {
    return this.players[this.current]!;
  }
  get humanChoosing(): boolean {
    return this.phase === 'choose' && this.currentPlayer.kind === 'human';
  }
  /** Load over the rated load: what the dial shows (the limit is anywhere in {@link LIMIT_RANGE}). */
  get dial(): number {
    return this.load / this.rated;
  }
  get rated(): number {
    return RATED[Math.max(MIN_SEATS, this.alive.length)]!;
  }
  /** Seconds since the current phase of a fixed length began, and its length (for the scene). */
  get phaseLeft(): number {
    return this.wait;
  }
  get canStop(): boolean {
    return this.phase === 'choose' && this.currentPlayer.canStop && this.inside.length >= 2;
  }

  /** The current player sends `kind` in. False when it is not possible now. */
  send(kind: PassengerKind): boolean {
    const p = this.currentPlayer;
    if (this.phase !== 'choose' || !p.hand.includes(kind)) return false;
    p.hand = p.hand.filter((k) => k !== kind);
    this.boarding = { id: this.nextId++, kind, seat: p.index };
    this.turns++;
    this.enter('board', TIMES.board);
    this.pending.push({ type: 'board', player: p.index, rider: this.boarding });
    return true;
  }

  /** The current player stops at a floor instead: the last two in get out. Once per lift. */
  stop(): boolean {
    if (!this.canStop) return false;
    const p = this.currentPlayer;
    p.canStop = false;
    const riders = this.inside.splice(-2);
    for (const r of riders) this.load -= PASSENGERS[r.kind].weight;
    this.turns++;
    this.enter('floor', TIMES.floor);
    this.pending.push({ type: 'floor', player: p.index, riders });
    return true;
  }

  /**
   * How likely `weight` more snaps the cable, 0…1, for someone who knows the range and (with `reads`) has watched the
   * strands. The limit is as likely anywhere between what is still possible.
   */
  risk(weight: number, load = this.load, reads = true): number {
    const low = reads ? this.low : this.rated * LIMIT_RANGE[0];
    const high = reads ? this.high : this.rated * LIMIT_RANGE[1];
    return Math.min(1, Math.max(0, (load + weight - low) / Math.max(1e-6, high - low)));
  }

  /** Run `dt` seconds of game time in fixed ticks; returns what happened. */
  advance(dt: number): SimEvent[] {
    const out: SimEvent[] = [];
    // At most a quarter of a second a frame: after a stall the match goes on from where it was.
    this.carry += Math.min(0.25, Math.max(0, dt));
    while (this.carry >= TICK - 1e-9) {
      this.carry -= TICK;
      this.step();
      if (this.pending.length) out.push(...this.pending.splice(0));
    }
    return out;
  }

  private readonly pending: SimEvent[] = [];

  private enter(phase: Phase, seconds: number) {
    this.phase = phase;
    this.wait = seconds;
  }

  private newLift() {
    this.inside = [];
    this.load = 0;
    this.parted = 0;
    this.low = this.rated * LIMIT_RANGE[0];
    this.high = this.rated * LIMIT_RANGE[1];
    this.limit = this.low + (this.high - this.low) * this.random();
    for (const p of this.players) {
      p.hand = [...KINDS];
      p.canStop = true;
    }
    this.enter('arrive', TIMES.arrive);
    // The first one is announced by the first tick, so that it reaches whoever listens.
    if (this.started) this.pending.push({ type: 'arrive', lift: this.lift });
  }

  private nextTurn() {
    do this.current = (this.current + 1) % this.players.length;
    while (!this.currentPlayer.alive);
    const p = this.currentPlayer;
    if (!p.hand.length) p.hand = [...KINDS];
    this.enter('choose', 0);
    this.turnLeft = this.rules.turnSeconds;
    this.botWait = THINK[0] + (THINK[1] - THINK[0]) * this.botRandom();
    this.pending.push({ type: 'turn', player: p.index });
  }

  private step() {
    this.tick++;
    if (!this.started) {
      this.started = true;
      this.pending.push({ type: 'arrive', lift: this.lift });
    }
    if (this.phase === 'over') return;
    if (this.phase === 'choose') {
      this.turnLeft = Math.max(0, this.turnLeft - TICK);
      if (this.currentPlayer.kind === 'bot') {
        this.botWait -= TICK;
        if (this.botWait <= 0) this.botTurn();
      } else if (this.turnLeft <= 0) {
        // Out of time: the lightest one goes.
        this.send(this.currentPlayer.hand[0]!);
      }
      return;
    }
    this.wait -= TICK;
    if (this.wait > 1e-9) return;
    switch (this.phase) {
      case 'arrive':
      case 'floor':
        this.nextTurn();
        break;
      case 'board':
        this.land();
        break;
      case 'strain':
        this.strain();
        break;
      case 'fall':
        this.afterFall();
        break;
    }
  }

  /** The passenger is in: their weight is on the cable. */
  private land() {
    const rider = this.boarding!;
    this.boarding = null;
    this.inside.push(rider);
    this.load += PASSENGERS[rider.kind].weight;
    this.fullest = Math.max(this.fullest, this.inside.length);
    this.enter('strain', TIMES.strain);
    this.pending.push({ type: 'inside', player: rider.seat, rider });
  }

  /** One more strand, the end of the lift, or it holds and the next player is up. */
  private strain() {
    const p = this.currentPlayer;
    const target = strandsParted(this.load / this.limit);
    if (this.parted < target) {
      this.parted++;
      this.enter('strain', TIMES.strand);
      this.pending.push({ type: 'strand', left: STRANDS.length - this.parted });
      if (this.parted < STRANDS.length) return;
      this.enter('fall', TIMES.fall);
      this.pending.push({ type: 'snap', player: p.index });
      return;
    }
    // It held. Everybody learns from how many strands are left.
    const weight = PASSENGERS[this.inside.at(-1)!.kind].weight;
    p.carried += weight;
    if (this.parted === STRANDS.length - 1) p.onLastStrand++;
    if (this.parted > 0) this.high = Math.min(this.high, this.load / STRANDS[this.parted - 1]!);
    this.low = Math.max(this.low, this.load / STRANDS[this.parted]!);
    this.nextTurn();
  }

  private afterFall() {
    const p = this.currentPlayer;
    p.place = this.alive.length;
    p.alive = false;
    this.pending.push({ type: 'out', player: p.index, place: p.place });
    const left = this.alive;
    if (left.length === 1) {
      left[0]!.place = 1;
      this.phase = 'over';
      this.pending.push({ type: 'win', player: left[0]!.index });
      return;
    }
    this.lift++;
    this.newLift();
  }

  // --- bots ----------------------------------------------------------------------------------------

  private botTurn() {
    const choice =
      this.currentPlayer.level === 'hard' ? this.foresee() : this.goByFeel(FEEL[this.currentPlayer.level!]);
    if (choice === 'stop') this.stop();
    else this.send(choice);
  }

  private goByFeel(feel: Feel): PassengerKind | 'stop' {
    let best = this.currentPlayer.hand[0]!;
    let bestValue = -Infinity;
    let bestRisk = 1;
    for (const kind of this.currentPlayer.hand) {
      const { weight } = PASSENGERS[kind];
      let risk = this.risk(weight, this.load, feel.reads);
      // Sure things stay sure.
      if (risk > 0 && risk < 1) risk = Math.min(1, Math.max(0, risk + (this.botRandom() * 2 - 1) * feel.noise));
      // Heavy passengers go while it is safe, light ones are kept for later.
      const value = -Math.max(0, risk - feel.shrug) + weight * 0.03 + this.botRandom() * 0.03;
      if (value > bestValue) {
        bestValue = value;
        best = kind;
        bestRisk = risk;
      }
    }
    return bestRisk > feel.nerve && this.canStop ? 'stop' : best;
  }

  /**
   * The choice that least often ends with this player snapping the cable, over {@link FUTURES} limits that are still
   * possible, everyone playing sensibly from here on.
   */
  private foresee(): PassengerKind | 'stop' {
    const choices: (PassengerKind | 'stop')[] = [...this.currentPlayer.hand];
    if (this.canStop) choices.push('stop');
    let best = choices[0]!;
    let fewest = Infinity;
    for (const choice of choices) {
      let snaps = 0;
      for (let i = 0; i < FUTURES; i++) {
        const limit = this.low + ((this.high - this.low) * (i + 0.5)) / FUTURES;
        if (this.playOut(choice, limit) === this.current) snaps++;
      }
      if (snaps < fewest) {
        fewest = snaps;
        best = choice;
      }
    }
    return best;
  }

  /** Who snaps the cable if the current player does `first` and the limit is `limit`. */
  private playOut(first: PassengerKind | 'stop', limit: number): number {
    const seats = this.alive.map((p) => ({ index: p.index, hand: p.hand.map(weightOf), canStop: p.canStop }));
    const inside = this.inside.map((r) => weightOf(r.kind));
    let { load, low, high } = this;
    let choice = first === 'stop' ? 0 : weightOf(first);
    let at = seats.findIndex((s) => s.index === this.current);
    for (;;) {
      const seat = seats[at]!;
      if (choice === 0) {
        seat.canStop = false;
        for (const w of inside.splice(-2)) load -= w;
      } else {
        seat.hand.splice(seat.hand.indexOf(choice), 1);
        inside.push(choice);
        load += choice;
        if (load >= limit) return seat.index;
        const parted = strandsParted(load / limit);
        if (parted > 0) high = Math.min(high, load / STRANDS[parted - 1]!);
        low = Math.max(low, load / STRANDS[parted]!);
      }
      at = (at + 1) % seats.length;
      const next = seats[at]!;
      if (!next.hand.length) next.hand = KINDS.map(weightOf);
      // The heaviest that is almost safe, else a stop, else the lightest.
      const bold = low + (high - low) * 0.1 - load;
      choice = next.hand.reduce((w, h) => (h <= bold && h > w ? h : w), 0);
      if (choice === 0 && !(next.canStop && inside.length >= 2)) choice = Math.min(...next.hand);
    }
  }
}
