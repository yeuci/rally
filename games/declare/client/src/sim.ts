import {
  CASE,
  FORBIDDEN_NAMES,
  type ForbiddenName,
  type Spot,
  type Stuff,
  THING_NAMES,
  type ThingName,
  distanceTo,
  inside,
  samples,
  thingDef,
} from './things.ts';

/**
 * Nothing to Declare's rules: engine-free and deterministic (a fixed 60 Hz tick and a seeded RNG), so the same choices
 * give the same match on any phone at any frame rate.
 *
 * Every round everybody gets the same things and the same forbidden one, and packs them so that the X-ray does not give
 * it away. Then each bag rolls through the scanner and every rival gets one tap. A find is a point for the rival, a
 * miss is a point for the smuggler, and one more for getting it past a whole table.
 */

export const TICK = 1 / 60;
export const MIN_SEATS = 2;
export const MAX_SEATS = 6;
/** Ordinary things in a bag, besides the forbidden one. */
export const THINGS_IN_BAG = 8;
/** A tap this close to the forbidden thing still counts: fingers are thick. */
export const REACH = 0.12;

export type ModeId = 'classic' | 'old';
export interface ModeRules {
  packSeconds: number;
  spotSeconds: number;
  /** Whether the scanner tells stuffs apart by colour. */
  colour: boolean;
}
export const MODE_RULES: Readonly<Record<ModeId, ModeRules>> = {
  classic: { packSeconds: 30, spotSeconds: 8, colour: true },
  old: { packSeconds: 20, spotSeconds: 6, colour: false },
};
/** Small tables play more rounds. */
export const roundsFor = (seats: number) => (seats <= 3 ? 3 : 2);

export type BotLevel = 'easy' | 'normal' | 'hard';
export type Seat = { name: string; kind: 'human' } | { name: string; kind: 'bot'; level: BotLevel };

export interface Player {
  index: number;
  name: string;
  kind: 'human' | 'bot';
  level: BotLevel | null;
  points: number;
  /** Forbidden things found in other people's bags. */
  finds: number;
  /** Rivals who missed this player's. */
  fooled: number;
  /** Bags nobody saw through, with two rivals or more. */
  sweeps: number;
  /** Seconds spent looking, all match (settles a draw). */
  looked: number;
  /** 1 = the winner; set at the end. */
  place: number | null;
}

/** Something in a bag. */
export interface Packed extends Spot {
  id: number;
  name: ThingName | ForbiddenName;
  stuff: Stuff;
  forbidden: boolean;
}

export interface Tap {
  player: number;
  /** Null: the time ran out. */
  x: number | null;
  y: number | null;
  hit: boolean;
}

/**
 * pass: the phone goes to the next smuggler, the others look away · pack: they pack · roll: a bag rolls into the
 * scanner · spot: a rival looks for the forbidden thing · reveal: where it was, and who saw it · over.
 */
export type Phase = 'pass' | 'pack' | 'roll' | 'spot' | 'reveal' | 'over';

export type SimEvent =
  | { type: 'round'; round: number; forbidden: ForbiddenName }
  | { type: 'pass'; player: number }
  | { type: 'pack'; player: number }
  | { type: 'zipped'; player: number }
  | { type: 'roll'; owner: number }
  | { type: 'look'; player: number; owner: number }
  | { type: 'tap'; player: number }
  | { type: 'reveal'; owner: number; hits: number[]; fooled: number; sweep: boolean }
  | { type: 'win'; player: number };

/** How long these take, seconds (the scene animates to them). */
export const TIMES = { roll: 1.7, reveal: 3.6 } as const;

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

/** How much each stuff hides in the X-ray, laid once over something. */
const HIDES: Readonly<Record<Stuff, number>> = { organic: 0.42, plastic: 0.42, metal: 0.68 };

/** How much of `item` shows through what lies over or under it: 1 = all of it, 0 = nothing. */
export function shows(item: Packed, bag: readonly Packed[]): number {
  const c = Math.cos(item.angle);
  const s = Math.sin(item.angle);
  const points = samples(thingDef(item.name));
  let sum = 0;
  for (const [px, py] of points) {
    const x = item.x + px * c - py * s;
    const y = item.y + px * s + py * c;
    let light = 1;
    for (const other of bag) {
      if (other !== item && distanceTo(thingDef(other.name), other, x, y) <= 0) light *= 1 - HIDES[other.stuff];
    }
    sum += light;
  }
  return sum / points.length;
}

/**
 * Bots. Packing: up to `covers` things go over the forbidden one, and the safest of `tries` such bags is taken. Looking: they recognise the forbidden thing when enough of it shows (`eye`: the share at which it is an even
 * chance); otherwise they tap a heap or anything at all. They never learn where it is, only whether they saw it.
 */
interface Skill {
  tries: number;
  covers: number;
  eye: number;
  /** How often a guess goes for the thickest heap. */
  heaps: number;
}
const SKILL: Readonly<Record<BotLevel, Skill>> = {
  easy: { tries: 1, covers: 2, eye: 0.86, heaps: 0.1 },
  normal: { tries: 3, covers: 3, eye: 0.68, heaps: 0.25 },
  hard: { tries: 7, covers: 4, eye: 0.52, heaps: 0.35 },
};
/** Where on a packed thing somebody would tap: rather in the middle than at the rim. */
function pointsOn(item: Packed): [number, number][] {
  const c = Math.cos(item.angle) * 0.7;
  const s = Math.sin(item.angle) * 0.7;
  return samples(thingDef(item.name)).map(([x, y]) => [item.x + x * c - y * s, item.y + x * s + y * c]);
}

const THINK = [1.6, 4.2] as const;
/** How much faster time goes while a bot looks: the people have had their turn by then. */
const HURRY = 2;

export class DeclareSim {
  readonly players: Player[];
  readonly mode: ModeId;
  readonly rules: ModeRules;
  readonly rounds: number;
  phase: Phase = 'pass';
  /** 1, 2, 3. */
  round = 0;
  forbidden: ForbiddenName = 'cactus';
  /** Who packs or looks right now. */
  current = 0;
  /** Whose bag is in the scanner. */
  owner = 0;
  /** Everybody's bag, by seat. The last thing in the list lies on top. */
  bags: Packed[][] = [];
  /** Taps on the bag in the scanner, in turn. */
  taps: Tap[] = [];
  timeLeft = 0;
  tick = 0;

  private readonly random: () => number;
  private carry = 0;
  private events: SimEvent[] = [];
  private readonly order: ForbiddenName[];
  /** Still to pack, still to be scanned, still to look. */
  private packers: number[] = [];
  private belt: number[] = [];
  private lookers: number[] = [];
  private thinkUntil = 0;
  private aim: { x: number; y: number } | null = null;

  constructor(seats: readonly Seat[], seed: number, mode: ModeId = 'classic') {
    if (seats.length < MIN_SEATS || seats.length > MAX_SEATS) throw new Error(`2–6 seats, not ${seats.length}`);
    this.mode = mode;
    this.rules = MODE_RULES[mode];
    this.rounds = roundsFor(seats.length);
    this.random = rng(seed);
    this.players = seats.map((s, index) => ({
      index,
      name: s.name,
      kind: s.kind,
      level: s.kind === 'bot' ? s.level : null,
      points: 0,
      finds: 0,
      fooled: 0,
      sweeps: 0,
      looked: 0,
      place: null,
    }));
    this.order = this.shuffle(FORBIDDEN_NAMES);
    this.newRound();
  }

  get finished(): boolean {
    return this.phase === 'over';
  }
  get winner(): number | null {
    return this.players.find((p) => p.place === 1)?.index ?? null;
  }
  get currentPlayer(): Player {
    return this.players[this.current]!;
  }
  /** Whether somebody on this side of the screen is packing. */
  get humanPacking(): boolean {
    return this.phase === 'pack' && this.currentPlayer.kind === 'human';
  }
  get humanLooking(): boolean {
    return this.phase === 'spot' && this.currentPlayer.kind === 'human';
  }
  /** The bag being packed, or the one in the scanner. */
  get bag(): readonly Packed[] {
    return this.bags[this.phase === 'pass' || this.phase === 'pack' ? this.current : this.owner]!;
  }
  /** The forbidden thing in a bag. */
  contraband(owner = this.owner): Packed {
    return this.bags[owner]!.find((p) => p.forbidden)!;
  }

  // --- what people do ---

  /** The phone has arrived at the one who packs. */
  ready(): boolean {
    if (this.phase !== 'pass') return false;
    this.phase = 'pack';
    this.timeLeft = this.rules.packSeconds;
    this.events.push({ type: 'pack', player: this.current });
    return true;
  }

  /** Lay something of the bag being packed somewhere else (kept inside the case); it ends up on top. */
  move(id: number, to: Partial<Spot>): boolean {
    if (!this.humanPacking) return false;
    const bag = this.bags[this.current]!;
    const at = bag.findIndex((p) => p.id === id);
    if (at < 0) return false;
    const [item] = bag.splice(at, 1);
    const { x, y, angle } = { ...item!, ...to };
    if (![x, y, angle].every(Number.isFinite)) {
      bag.splice(at, 0, item!);
      return false;
    }
    Object.assign(item!, inside(thingDef(item!.name), { x, y, angle }));
    bag.push(item!);
    return true;
  }

  /** Close the case before the time is up. */
  zip(): boolean {
    if (!this.humanPacking) return false;
    this.zipped();
    return true;
  }

  /** "It is there": the one tap of whoever is looking, in case units. */
  tap(x: number, y: number): boolean {
    if (!this.humanLooking || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (Math.abs(x) > CASE.w / 2 + REACH || Math.abs(y) > CASE.h / 2 + REACH) return false;
    this.tapped(x, y);
    return true;
  }

  /** Run `dt` seconds; returns what happened. */
  advance(dt: number): SimEvent[] {
    this.carry += Math.min(Math.max(dt, 0), 0.25);
    while (this.carry >= TICK - 1e-9 && !this.finished) {
      this.carry -= TICK;
      this.step();
    }
    const { events } = this;
    this.events = [];
    return events;
  }

  // --- the round ---

  private step() {
    this.tick++;
    // The phone travels at its own pace.
    if (this.phase === 'pass') return;
    const bots = this.phase === 'spot' && this.currentPlayer.kind === 'bot';
    const passes = bots ? TICK * HURRY : TICK;
    this.timeLeft = Math.max(0, this.timeLeft - passes);
    const up = this.timeLeft <= 1e-9;
    switch (this.phase) {
      case 'pack':
        if (up) this.zipped();
        break;
      case 'roll':
        if (up) this.nextLooker();
        break;
      case 'spot':
        this.currentPlayer.looked += passes;
        if (this.aim && this.timeLeft <= this.thinkUntil) this.tapped(this.aim.x, this.aim.y);
        else if (up) this.tapped(null, null);
        break;
      case 'reveal':
        if (up) this.nextBag();
        break;
    }
  }

  private newRound() {
    this.round++;
    this.forbidden = this.order[(this.round - 1) % this.order.length]!;
    const names = this.shuffle(THING_NAMES).slice(0, THINGS_IN_BAG);
    // Everybody gets the same case to start with, the forbidden thing in plain sight.
    const deal = names.map((name, i) => this.packed(i + 1, name, this.anywhere(name)));
    deal.push(this.packed(0, this.forbidden, { x: 0, y: 0, angle: (this.random() - 0.5) * 0.8 }));
    this.bags = this.players.map((p) => {
      const bag = deal.map((item) => ({ ...item }));
      return p.kind === 'bot' ? this.botPack(bag, SKILL[p.level!]) : bag;
    });
    this.packers = this.players.filter((p) => p.kind === 'human').map((p) => p.index);
    this.belt = this.shuffle(this.players.map((p) => p.index));
    this.events.push({ type: 'round', round: this.round, forbidden: this.forbidden });
    this.nextPacker();
  }

  private nextPacker() {
    const next = this.packers.shift();
    if (next === undefined) return this.nextBag();
    this.current = next;
    this.phase = 'pass';
    this.timeLeft = this.rules.packSeconds;
    this.events.push({ type: 'pass', player: next });
    // Alone against bots there is nobody to hide it from.
    if (this.players.filter((p) => p.kind === 'human').length === 1) this.ready();
  }

  private zipped() {
    this.events.push({ type: 'zipped', player: this.current });
    this.nextPacker();
  }

  private nextBag() {
    const next = this.belt.shift();
    if (next === undefined) {
      if (this.round < this.rounds) this.newRound();
      else this.finish();
      return;
    }
    this.owner = next;
    this.taps = [];
    const n = this.players.length;
    // People first: they need not wait for the bots.
    const rivals = Array.from({ length: n - 1 }, (_, i) => (next + 1 + i) % n);
    const person = (i: number) => this.players[i]!.kind === 'human';
    this.lookers = [...rivals.filter(person), ...rivals.filter((i) => !person(i))];
    this.phase = 'roll';
    this.timeLeft = TIMES.roll;
    this.events.push({ type: 'roll', owner: next });
  }

  private nextLooker() {
    const next = this.lookers.shift();
    if (next === undefined) return this.reveal();
    this.current = next;
    this.phase = 'spot';
    this.timeLeft = this.rules.spotSeconds;
    this.aim = null;
    const { level } = this.currentPlayer;
    if (level) {
      this.aim = this.botLook(SKILL[level]);
      this.thinkUntil = this.timeLeft - (THINK[0] + (THINK[1] - THINK[0]) * this.random());
    }
    this.events.push({ type: 'look', player: next, owner: this.owner });
  }

  private tapped(x: number | null, y: number | null) {
    const target = this.contraband();
    const hit = x !== null && y !== null && distanceTo(thingDef(target.name), target, x, y) <= REACH;
    this.taps.push({ player: this.current, x, y, hit });
    this.events.push({ type: 'tap', player: this.current });
    this.nextLooker();
  }

  private reveal() {
    const hits = this.taps.filter((t) => t.hit).map((t) => t.player);
    const fooled = this.taps.length - hits.length;
    const sweep = !hits.length && this.taps.length >= 2;
    for (const h of hits) {
      this.players[h]!.finds++;
      this.players[h]!.points++;
    }
    const smuggler = this.players[this.owner]!;
    smuggler.fooled += fooled;
    smuggler.points += fooled + (sweep ? 1 : 0);
    if (sweep) smuggler.sweeps++;
    this.phase = 'reveal';
    this.timeLeft = TIMES.reveal;
    this.events.push({ type: 'reveal', owner: this.owner, hits, fooled, sweep });
  }

  private finish() {
    this.phase = 'over';
    // Points, then finds, then who looked for less time, then the seat.
    const ranked = [...this.players].sort(
      (a, b) => b.points - a.points || b.finds - a.finds || a.looked - b.looked || a.index - b.index,
    );
    ranked.forEach((p, i) => (p.place = i + 1));
    this.events.push({ type: 'win', player: ranked[0]!.index });
  }

  // --- bots ---

  private botPack(bag: Packed[], skill: Skill): Packed[] {
    let best = bag;
    let least = Infinity;
    for (let i = 0; i < skill.tries; i++) {
      const all = bag.map((item) => ({ ...item, ...this.anywhere(item.name) }));
      const target = all.find((p) => p.forbidden)!;
      for (const cover of this.shuffle(all.filter((p) => p !== target)).slice(0, skill.covers)) {
        const near = { x: target.x + this.spread(0.45), y: target.y + this.spread(0.45), angle: cover.angle };
        Object.assign(cover, inside(thingDef(cover.name), near));
      }
      const risk = this.risk(target, all);
      if (risk < least) {
        least = risk;
        best = all;
      }
    }
    return best;
  }

  /** How likely a bag is found out: seen by a fair eye, or else hit by a guess, which a big heap on it invites. */
  private risk(target: Packed, bag: readonly Packed[]): number {
    const seen = 1 / (1 + Math.exp((0.65 - shows(target, bag)) * 11));
    let guesses = 0;
    let hits = 0;
    for (const item of bag) {
      if (item === target) continue;
      for (const [x, y] of pointsOn(item)) {
        guesses++;
        if (distanceTo(thingDef(target.name), target, x, y) <= REACH) hits++;
      }
    }
    return seen + (1 - seen) * (hits / guesses);
  }

  /** Where a bot taps the bag in the scanner. */
  private botLook(skill: Skill): { x: number; y: number } {
    const bag = this.bags[this.owner]!;
    const target = this.contraband();
    // Harder without colours.
    const eye = skill.eye + (this.rules.colour ? 0 : 0.08);
    const chance = 1 / (1 + Math.exp((eye - shows(target, bag)) * 11));
    if (this.random() < chance) return this.somewhereOn(target);
    const others = bag.filter((p) => !p.forbidden);
    if (this.random() < skill.heaps) return this.somewhereOn(this.heap(others, bag));
    return this.somewhereOn(others[Math.floor(this.random() * others.length)]!);
  }

  /** Nobody taps the exact middle. */
  private somewhereOn(item: Packed): { x: number; y: number } {
    const points = pointsOn(item);
    const [x, y] = points[Math.floor(this.random() * points.length)]!;
    return { x, y };
  }

  /** The ordinary thing with the most lying over it: where a beginner would have hidden something. */
  private heap(things: readonly Packed[], bag: readonly Packed[]): Packed {
    let least = Infinity;
    let heap = things[0]!;
    for (const item of things) {
      const seen = shows(item, bag);
      if (seen < least) {
        least = seen;
        heap = item;
      }
    }
    return heap;
  }

  // --- small things ---

  private packed(id: number, name: ThingName | ForbiddenName, at: Spot): Packed {
    return { id, name, stuff: thingDef(name).stuff, forbidden: id === 0, ...at };
  }

  private anywhere(name: ThingName | ForbiddenName): Spot {
    const at = { x: this.spread(CASE.w / 2), y: this.spread(CASE.h / 2), angle: this.random() * Math.PI * 2 };
    return inside(thingDef(name), at);
  }

  private spread(by: number): number {
    return (this.random() * 2 - 1) * by;
  }

  private shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
}
