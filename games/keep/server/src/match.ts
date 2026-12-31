import {
  ARMOURY,
  BRUTE,
  CALM_TIME,
  ENEMIES,
  FIRST_CALM,
  HERO_DAMAGE,
  HERO_HP,
  HERO_RADIUS,
  HERO_RANGE,
  HERO_RATE,
  HERO_REGEN,
  HP_PER_PLAYER,
  HP_PER_WAVE,
  IMP,
  KEEP_HP,
  KEEP_REPAIR_HP,
  MAX_ENEMIES,
  MAX_LEVEL,
  MAX_PLAYERS,
  MINE_EVERY,
  MINE_YIELD,
  OGRE,
  OGRE_WAVES,
  OVER_TIME,
  PAD_RADIUS,
  PER_PLAYER,
  PICKUP_RADIUS,
  RAM,
  REGEN_AFTER,
  RESPAWN_TIME,
  START_COINS,
  TOTAL_WAVES,
  TOWERS,
  WALL_HP,
  payRate,
  waveBudget,
} from './constants.ts';
import { clamp, mulberry32, type Vec2 } from './common.ts';
import {
  LANES,
  LANE_LENGTH,
  PADS,
  SPAWN,
  laneAt,
  moveHero,
  offerFor,
  type Mover,
  type Offer,
  type PadSpot,
} from './field.ts';

/** `waiting`: a private room before Start. `calm`: before a wave. `over`: the keep fell, or it is dawn. */
export type Phase = 'waiting' | 'calm' | 'wave' | 'over';

export interface Hero extends Mover {
  id: string;
  name: string;
  slot: number;
  connected: boolean;
  input: Vec2;
  /** Where they look (radians): the target, or the way they walk. */
  dir: number;
  hp: number;
  /** Seconds until they are back up; 0 = up. */
  downFor: number;
  /** Seconds since the last hit, and until the next arrow. */
  calmFor: number;
  cool: number;
  kills: number;
  coins: number;
  /** Things finished while they were the one paying. */
  built: number;
  /** The wave that was on (or next) when they came. */
  from: number;
  /** They landed the last hit on an ogre. */
  ogre: boolean;
}

export interface Enemy {
  id: number;
  kind: number;
  lane: number;
  /** Units along the lane, and to its side. */
  s: number;
  off: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  slowFor: number;
  slow: number;
  /** Seconds until the next hit; `hitting` while something is in reach. */
  cool: number;
  hitting: boolean;
}

export interface Pad extends PadSpot {
  level: number;
  /** Coins paid towards the current offer. */
  paid: number;
  /** Walls. */
  hp: number;
  cool: number;
}

export interface Coin {
  id: number;
  x: number;
  y: number;
  v: number;
}
interface Shot {
  at: number;
  target: number;
  x: number;
  y: number;
  damage: number;
  splash: number;
  slow: number;
  slowFor: number;
  by: Hero | null;
}

export interface Standing {
  id: string;
  name: string;
  kills: number;
  coins: number;
  built: number;
  ogre: boolean;
  /** There for at least half of the waves: what the party did together counts for them too. */
  shared: boolean;
}
export interface MatchSummary {
  match: number;
  won: boolean;
  /** Waves beaten, the keep's strength left, everything together as points. */
  waves: number;
  keep: number;
  /** Nothing ever got through to the keep (mended damage counts as damage). */
  unharmed: boolean;
  score: number;
  duration: number;
  /** A tower reached level 3. */
  maxed: boolean;
  standings: Standing[];
}

/** `from`: a hero's id or a pad's id. */
export type MatchEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'shot'; hero: string | null; pad: number; target: number; ticks: number }
  | { type: 'kill'; id: number; kind: number; x: number; y: number }
  | { type: 'coin'; hero: string; v: number }
  | { type: 'built'; pad: number; level: number; what: Offer['what'] }
  | { type: 'wallDown'; pad: number }
  | { type: 'keepHit'; damage: number }
  | { type: 'down'; hero: string }
  | { type: 'up'; hero: string }
  | { type: 'mine'; v: number }
  | { type: 'matchOver'; summary: MatchSummary };

export interface MatchRules {
  /** False in private rooms: the night waits for `requestStart`. */
  autoStart: boolean;
  firstCalm: number;
  calmTime: number;
  overTime: number;
  respawnTime: number;
  /** Waves until dawn. */
  waves: number;
}
export const DEFAULT_RULES: MatchRules = {
  autoStart: true,
  firstCalm: FIRST_CALM,
  calmTime: CALM_TIME,
  overTime: OVER_TIME,
  respawnTime: RESPAWN_TIME,
  waves: TOTAL_WAVES,
};

/** Kinds and lanes of one wave, in the order they come. */
export function buildWave(wave: number, players: number, rng: () => number): { kind: number; lane: number }[] {
  let budget = waveBudget(wave) * (1 + PER_PLAYER * (players - 1));
  const out: { kind: number; lane: number }[] = [];
  // One lane at first, then two, then all three.
  const lanes = wave === 1 ? [1] : wave === 2 ? [0, 1] : wave === 3 ? [1, 2] : [0, 1, 2];
  const kinds = [0, IMP, BRUTE, RAM].filter((k) => ENEMIES[k]!.from <= wave);
  while (budget > 0) {
    // They come in little groups of one kind down one lane.
    const kind = kinds[Math.floor(rng() ** 1.4 * kinds.length)]!;
    const lane = lanes[Math.floor(rng() * lanes.length)]!;
    const size = kind === IMP ? 3 : kind === 0 ? 2 : 1;
    for (let i = 0; i < size && budget > 0; i++) {
      out.push({ kind, lane });
      budget -= ENEMIES[kind]!.cost;
    }
  }
  if (OGRE_WAVES.includes(wave)) out.splice(Math.floor(out.length / 2), 0, { kind: OGRE, lane: 1 });
  return out;
}

/** The whole game, engine- and network-free. Deterministic for a seed, the joins and the inputs. */
export class KeepMatch {
  phase: Phase = 'waiting';
  timer = 0;
  match = 0;
  tick = 0;
  /** The wave that is on, or comes next; seconds since the night began. */
  wave = 1;
  time = 0;
  won = false;
  keep = KEEP_HP;
  /** The purse everyone shares. */
  coins = START_COINS;
  kills = 0;
  score = 0;
  readonly heroes = new Map<string, Hero>();
  readonly enemies = new Map<number, Enemy>();
  readonly drops = new Map<number, Coin>();
  pads: Pad[] = PADS.map((p) => ({ ...p, level: 0, paid: 0, hp: 0, cool: 0 }));
  rules: MatchRules;

  private readonly rng: () => number;
  private harmed = false;
  private startAsked = false;
  private serial = 0;
  private queue: { kind: number; lane: number }[] = [];
  private spawnIn = 0;
  private spawnEvery = 1;
  private shots: Shot[] = [];
  private mineIn = MINE_EVERY;

  constructor(opts: { seed?: number; rules?: Partial<MatchRules> } = {}) {
    this.rng = mulberry32(opts.seed ?? 1);
    this.rules = { ...DEFAULT_RULES, ...opts.rules };
  }

  addPlayer(id: string, name: string): Hero | null {
    const existing = this.heroes.get(id);
    if (existing) return existing;
    const used = new Set([...this.heroes.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    if (slot >= MAX_PLAYERS) return null;
    const p: Hero = {
      id,
      name,
      slot,
      connected: true,
      input: { x: 0, y: 0 },
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      dir: Math.PI / 2,
      hp: HERO_HP,
      downFor: 0,
      calmFor: 0,
      cool: 0,
      kills: 0,
      coins: 0,
      built: 0,
      from: this.wave,
      ogre: false,
    };
    this.heroes.set(id, p);
    this.enter(p);
    return p;
  }
  removePlayer(id: string): boolean {
    return this.heroes.delete(id);
  }
  setName(id: string, name: string) {
    const p = this.heroes.get(id);
    if (p) p.name = name;
  }
  setConnected(id: string, connected: boolean) {
    const p = this.heroes.get(id);
    if (!p) return;
    p.connected = connected;
    if (!connected) p.input = { x: 0, y: 0 };
  }
  /** `stick` must already be validated (`parseInput`). */
  setInput(id: string, stick: Vec2) {
    const p = this.heroes.get(id);
    if (p?.connected) p.input = { x: stick.x, y: stick.y };
  }
  /** Private rooms: someone pressed Start. One is enough. */
  requestStart(): boolean {
    if (this.phase !== 'waiting' || this.heroes.size === 0) return false;
    this.startAsked = true;
    return true;
  }

  offer(p: Pad): Offer | null {
    const strength = p.level > 0 ? p.hp / WALL_HP[p.level - 1]! : 1;
    return offerFor(p, { level: p.level, strength }, this.wave, this.keep);
  }

  /** Enemies of this wave still to come or still standing. */
  get left(): number {
    return this.queue.length + this.enemies.size;
  }

  step(dt: number): MatchEvent[] {
    this.tick++;
    const events: MatchEvent[] = [];
    if (this.phase === 'waiting') {
      for (const p of this.heroes.values()) this.walk(p, dt);
      if (this.heroes.size > 0 && (this.rules.autoStart || this.startAsked)) this.begin(events);
      return events;
    }
    if (this.phase === 'over') {
      this.timer -= dt;
      for (const p of this.heroes.values()) this.walk(p, dt);
      if (this.timer > 1e-9) return events;
      if (this.heroes.size > 0 && this.rules.autoStart) this.begin(events);
      else {
        this.reset();
        this.startAsked = false;
        this.setPhase('waiting', 0, events);
      }
      return events;
    }

    this.time += dt;
    if (this.phase === 'calm') {
      this.timer -= dt;
      if (this.timer <= 1e-9) this.startWave(events);
    }
    for (const p of this.heroes.values()) this.stepHero(p, dt, events);
    this.pay(dt, events);
    this.stepPads(dt, events);
    this.land(events);
    if (this.phase === 'wave') this.spawn(dt);
    this.stepEnemies(dt, events);

    if (this.keep <= 0) this.finish(false, events);
    else if (this.phase === 'wave' && this.left === 0) {
      if (this.wave >= this.rules.waves) this.finish(true, events);
      else {
        this.wave++;
        this.setPhase('calm', this.rules.calmTime, events);
      }
    }
    return events;
  }

  private setPhase(phase: Phase, timer: number, events: MatchEvent[]) {
    this.phase = phase;
    this.timer = timer;
    events.push({ type: 'phase', phase });
  }

  private reset() {
    this.wave = 1;
    this.time = 0;
    this.won = this.harmed = false;
    this.keep = KEEP_HP;
    this.coins = START_COINS;
    this.kills = this.score = 0;
    this.enemies.clear();
    this.drops.clear();
    this.queue = [];
    this.shots = [];
    this.mineIn = MINE_EVERY;
    this.pads = PADS.map((p) => ({ ...p, level: 0, paid: 0, hp: 0, cool: 0 }));
    for (const p of this.heroes.values()) {
      this.enter(p);
      p.kills = p.coins = p.built = 0;
      p.from = 1;
      p.ogre = false;
    }
  }
  private begin(events: MatchEvent[]) {
    this.reset();
    this.match++;
    this.setPhase('calm', this.rules.firstCalm, events);
  }
  private enter(p: Hero) {
    p.x = SPAWN.x + (p.slot - 1.5) * 1.3;
    p.y = SPAWN.y;
    p.vx = p.vy = p.downFor = p.cool = 0;
    p.hp = HERO_HP;
    p.calmFor = REGEN_AFTER;
    p.dir = Math.PI / 2;
  }

  // --- heroes ----------------------------------------------------------------------------------------------
  private walk(p: Hero, dt: number) {
    moveHero(p, p.input, dt);
    if (Math.hypot(p.vx, p.vy) > 0.5) p.dir = Math.atan2(p.vy, p.vx);
  }

  private stepHero(p: Hero, dt: number, events: MatchEvent[]) {
    if (p.downFor > 0) {
      p.downFor -= dt;
      if (p.downFor > 1e-9) return;
      this.enter(p);
      events.push({ type: 'up', hero: p.id });
    }
    this.walk(p, dt);
    p.calmFor += dt;
    if (p.calmFor > REGEN_AFTER) p.hp = Math.min(HERO_HP, p.hp + HERO_REGEN * dt);
    p.cool -= dt;
    const target = this.nearestEnemy(p.x, p.y, HERO_RANGE);
    if (target) {
      p.dir = Math.atan2(target.y - p.y, target.x - p.x);
      if (p.cool <= 0) {
        p.cool = HERO_RATE;
        const armoury = this.pads.find((q) => q.kind === 'armoury')!.level;
        this.shoot(
          p,
          null,
          target,
          { damage: HERO_DAMAGE * ARMOURY[armoury]!, splash: 0, slow: 1, slowFor: 0 },
          events,
        );
      }
    }
    for (const c of this.drops.values()) {
      if (Math.hypot(c.x - p.x, c.y - p.y) > PICKUP_RADIUS) continue;
      this.drops.delete(c.id);
      this.coins += c.v;
      p.coins += c.v;
      events.push({ type: 'coin', hero: p.id, v: c.v });
    }
  }

  /** Coins flow out of the purse into whatever pad a hero stands on. */
  private pay(dt: number, events: MatchEvent[]) {
    for (const p of this.heroes.values()) {
      // Somebody who dropped out must not go on spending everyone's coins.
      if (p.downFor > 0 || !p.connected) continue;
      const pad = this.pads.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < PAD_RADIUS);
      const offer = pad && this.offer(pad);
      if (!pad || !offer) continue;
      const give = Math.min(this.coins, payRate(offer.cost) * dt, offer.cost - pad.paid);
      this.coins -= give;
      pad.paid += give;
      if (pad.paid < offer.cost - 1e-6) continue;
      pad.paid = 0;
      // Whole coins again, whatever the rate added up to.
      this.coins = Math.round(this.coins * 1000) / 1000;
      p.built++;
      if (pad.kind === 'keep') this.keep = Math.min(KEEP_HP, this.keep + KEEP_REPAIR_HP);
      else {
        if (offer.what !== 'repair') pad.level++;
        if (pad.kind === 'wall') pad.hp = WALL_HP[pad.level - 1]!;
      }
      events.push({ type: 'built', pad: pad.id, level: pad.level, what: offer.what });
    }
  }

  private stepPads(dt: number, events: MatchEvent[]) {
    this.mineIn -= dt;
    if (this.mineIn <= 0) {
      this.mineIn = MINE_EVERY;
      const mine = this.pads.find((p) => p.kind === 'mine')!;
      if (mine.level > 0) {
        this.coins += MINE_YIELD[mine.level - 1]!;
        events.push({ type: 'mine', v: MINE_YIELD[mine.level - 1]! });
      }
    }
    for (const p of this.pads) {
      if (p.level === 0 || (p.kind !== 'archer' && p.kind !== 'cannon' && p.kind !== 'frost')) continue;
      p.cool -= dt;
      if (p.cool > 0) continue;
      const k = TOWERS[p.kind];
      const target = this.foremost(p.sx, p.sy, k.range, p.kind === 'frost');
      if (!target) continue;
      p.cool = k.every[p.level - 1]!;
      this.shoot(
        null,
        p,
        target,
        { damage: k.damage[p.level - 1]!, splash: k.splash, slow: k.slow, slowFor: k.slowFor },
        events,
      );
    }
  }

  // --- shots --------------------------------------------------------------------------------------------------
  private shoot(
    hero: Hero | null,
    pad: Pad | null,
    target: Enemy,
    hit: Pick<Shot, 'damage' | 'splash' | 'slow' | 'slowFor'>,
    events: MatchEvent[],
  ) {
    const d = Math.hypot(target.x - (hero?.x ?? pad!.sx), target.y - (hero?.y ?? pad!.sy));
    // The hit lands when the arrow does.
    const ticks = Math.max(2, Math.round((d / (pad?.kind === 'cannon' ? 13 : 22)) * 30));
    this.shots.push({ at: this.tick + ticks, target: target.id, x: target.x, y: target.y, by: hero, ...hit });
    events.push({ type: 'shot', hero: hero?.id ?? null, pad: pad?.id ?? -1, target: target.id, ticks });
  }

  private land(events: MatchEvent[]) {
    const later: Shot[] = [];
    for (const s of this.shots) {
      if (s.at > this.tick) {
        later.push(s);
        continue;
      }
      const target = this.enemies.get(s.target);
      const x = target?.x ?? s.x,
        y = target?.y ?? s.y;
      const hit = s.splash
        ? [...this.enemies.values()].filter((e) => Math.hypot(e.x - x, e.y - y) < s.splash + ENEMIES[e.kind]!.radius)
        : target
          ? [target]
          : [];
      for (const e of hit) {
        if (s.slowFor > 0) {
          e.slow = e.kind === OGRE ? 0.8 : s.slow;
          e.slowFor = s.slowFor;
        }
        e.hp -= s.damage;
        if (e.hp <= 0) this.kill(e, s.by, events);
      }
    }
    this.shots = later;
  }

  private kill(e: Enemy, by: Hero | null, events: MatchEvent[]) {
    if (!this.enemies.delete(e.id)) return;
    const k = ENEMIES[e.kind]!;
    this.kills++;
    this.score += k.coins * 5;
    if (by) {
      by.kills++;
      if (e.kind === OGRE) by.ogre = true;
    }
    // Big ones burst into several.
    const parts = Math.min(8, Math.ceil(k.coins / 5));
    for (let i = 0; i < parts; i++) {
      const v = Math.floor(k.coins / parts) + (i < k.coins % parts ? 1 : 0);
      const a = this.rng() * Math.PI * 2,
        r = parts > 1 ? 0.5 + this.rng() * 0.8 : 0;
      const id = ++this.serial;
      this.drops.set(id, {
        id,
        x: clamp(e.x + Math.cos(a) * r, -10.4, 10.4),
        y: clamp(e.y + Math.sin(a) * r, -16.4, 16.4),
        v,
      });
    }
    events.push({ type: 'kill', id: e.id, kind: e.kind, x: e.x, y: e.y });
  }

  private nearestEnemy(x: number, y: number, range: number): Enemy | null {
    let best: Enemy | null = null;
    let d = range;
    for (const e of this.enemies.values()) {
      const q = Math.hypot(e.x - x, e.y - y) - ENEMIES[e.kind]!.radius;
      if (q < d) {
        d = q;
        best = e;
      }
    }
    return best;
  }
  /** The one closest to the keep; frost prefers somebody it has not slowed yet. */
  private foremost(x: number, y: number, range: number, fresh: boolean): Enemy | null {
    let best: Enemy | null = null;
    let score = Infinity;
    for (const e of this.enemies.values()) {
      if (Math.hypot(e.x - x, e.y - y) - ENEMIES[e.kind]!.radius > range) continue;
      const q = LANE_LENGTH[e.lane]! - e.s + (fresh && e.slowFor > 0.3 ? 100 : 0);
      if (q < score) {
        score = q;
        best = e;
      }
    }
    return best;
  }

  // --- waves ----------------------------------------------------------------------------------------------------
  private startWave(events: MatchEvent[]) {
    this.queue = buildWave(this.wave, Math.max(1, this.heroes.size), this.rng);
    // The wave is out in twelve seconds plus two for each wave, however many they are.
    this.spawnEvery = Math.min(1.6, (12 + this.wave * 2) / this.queue.length);
    this.spawnIn = 0;
    this.setPhase('wave', 0, events);
  }

  private spawn(dt: number) {
    this.spawnIn -= dt;
    while (this.spawnIn <= 0 && this.queue.length && this.enemies.size < MAX_ENEMIES) {
      this.spawnIn += this.spawnEvery;
      this.addEnemy(this.queue.shift()!);
    }
    if (this.spawnIn < 0) this.spawnIn = 0;
  }

  addEnemy(o: { kind: number; lane: number; s?: number; off?: number }): Enemy {
    const k = ENEMIES[o.kind]!;
    // The ogre comes alone, so all of the extra strength is his.
    const crowd = 1 + (o.kind === OGRE ? 0.8 : HP_PER_PLAYER) * (Math.max(1, this.heroes.size) - 1);
    const maxHp = Math.round(k.hp * (1 + HP_PER_WAVE * (this.wave - 1)) * crowd);
    const e: Enemy = {
      id: ++this.serial,
      kind: o.kind,
      lane: clamp(o.lane, 0, LANES.length - 1),
      s: o.s ?? 0,
      off: o.off ?? (o.kind === OGRE || o.kind === RAM ? 0 : (this.rng() * 2 - 1) * 1.25),
      x: 0,
      y: 0,
      hp: maxHp,
      maxHp,
      slowFor: 0,
      slow: 1,
      cool: k.every * 0.5,
      hitting: false,
    };
    const at = laneAt(e.lane, e.s, e.off, { x: 0, y: 0, dir: 0 });
    e.x = at.x;
    e.y = at.y;
    this.enemies.set(e.id, e);
    return e;
  }

  /** Dev servers and tests: everyone still to come or standing is gone. */
  clearWave() {
    this.queue = [];
    this.enemies.clear();
  }

  private stepEnemies(dt: number, events: MatchEvent[]) {
    const at = { x: 0, y: 0, dir: 0 };
    const walls = LANES.map((_, lane) => this.pads.find((p) => p.lane === lane)!);
    const list = [...this.enemies.values()];
    for (const e of list) {
      const k = ENEMIES[e.kind]!;
      e.slowFor = Math.max(0, e.slowFor - dt);
      const pace = e.slowFor > 0 ? e.slow : 1;
      let hero: Hero | null = null;
      if (!k.ignoresHeroes) {
        for (const p of this.heroes.values()) {
          if (p.downFor <= 0 && Math.hypot(p.x - e.x, p.y - e.y) < k.radius + HERO_RADIUS + 0.35) hero = p;
        }
      }
      const wall = walls[e.lane]!;
      const blocked = wall.hp > 0 && e.s <= wall.at && e.s + k.radius + 0.35 >= wall.at;
      const home = e.s + k.radius * 0.5 >= LANE_LENGTH[e.lane]!;
      e.hitting = hero !== null || blocked || home;
      if (e.hitting) {
        e.cool -= dt * pace;
        if (e.cool > 0) continue;
        e.cool = k.every;
        if (hero) this.hurt(hero, k.damage, events);
        else if (blocked) {
          wall.hp -= k.damage * k.siege;
          if (wall.hp <= 0) {
            // What was paid towards its next level goes back into the purse.
            this.coins += wall.paid;
            wall.hp = wall.level = wall.paid = 0;
            events.push({ type: 'wallDown', pad: wall.id });
          }
        } else {
          const damage = Math.round(k.damage * k.siege);
          this.keep = Math.max(0, this.keep - damage);
          this.harmed = true;
          events.push({ type: 'keepHit', damage });
        }
        continue;
      }
      // Queue up behind somebody who is busy, instead of walking into them.
      const jam = list.some(
        (o) =>
          o !== e &&
          o.lane === e.lane &&
          o.hitting &&
          o.hp > 0 &&
          o.s > e.s &&
          o.s - e.s < (ENEMIES[o.kind]!.radius + k.radius) * 0.95 &&
          Math.abs(o.off - e.off) < (ENEMIES[o.kind]!.radius + k.radius) * 0.7,
      );
      if (jam) {
        // Sidle to the freer side; the last ones wait.
        e.off = clamp(e.off + (e.off >= 0 ? 1 : -1) * dt * 0.8, -1.7, 1.7);
      } else e.s = Math.min(LANE_LENGTH[e.lane]!, e.s + k.speed * pace * dt);
      laneAt(e.lane, e.s, e.off, at);
      e.x = at.x;
      e.y = at.y;
    }
  }

  private hurt(p: Hero, damage: number, events: MatchEvent[]) {
    p.hp -= damage;
    p.calmFor = 0;
    if (p.hp > 0) return;
    p.hp = 0;
    p.vx = p.vy = 0;
    p.downFor = Math.max(1e-6, this.rules.respawnTime);
    events.push({ type: 'down', hero: p.id });
  }

  private finish(won: boolean, events: MatchEvent[]) {
    this.won = won;
    const waves = won ? this.wave : this.wave - 1;
    const keep = Math.ceil(this.keep);
    this.score += waves * 50 + (won ? 500 + keep * 2 : 0);
    const summary: MatchSummary = {
      match: this.match,
      won,
      waves,
      keep,
      unharmed: !this.harmed,
      score: this.score,
      duration: this.time,
      maxed: this.pads.some((p) => p.level === MAX_LEVEL && p.kind in TOWERS),
      standings: [...this.heroes.values()]
        .sort((a, b) => b.kills - a.kills || b.coins - a.coins || a.slot - b.slot)
        .map((p) => ({
          id: p.id,
          name: p.name,
          kills: p.kills,
          coins: p.coins,
          built: p.built,
          ogre: p.ogre,
          shared: (this.wave - p.from + 1) * 2 >= this.wave,
        })),
    };
    this.setPhase('over', this.rules.overTime, events);
    events.push({ type: 'matchOver', summary });
  }
}

/** Achievement keys from games/keep/game.json one player earned in a finished night. */
export function matchAchievements(summary: MatchSummary, id: string): string[] {
  const s = summary.standings.find((x) => x.id === id);
  if (!s) return [];
  const keys: string[] = [];
  if (s.shared) {
    if (summary.won) keys.push('first_dawn');
    if (summary.won && summary.unharmed) keys.push('not_a_scratch');
    if (summary.won && summary.keep <= KEEP_HP * 0.15) keys.push('by_a_brick');
    if (summary.maxed) keys.push('architect');
  }
  if (s.coins >= 250) keys.push('treasurer');
  if (s.ogre) keys.push('ogre_slayer');
  return keys;
}

/** Overrides for tests and dev servers: known keys with sane values only. */
export function sanitizeRules(raw: unknown): Partial<MatchRules> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<MatchRules> = {};
  for (const key of ['firstCalm', 'calmTime', 'overTime', 'respawnTime'] as const) {
    const v = r[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = clamp(v, 0, 600);
  }
  if (typeof r.waves === 'number' && Number.isInteger(r.waves)) out.waves = clamp(r.waves, 1, TOTAL_WAVES);
  if (typeof r.autoStart === 'boolean') out.autoStart = r.autoStart;
  return out;
}
