import { STEPS_PER_TICK } from './constants.ts';
import { mulberry32 } from './common.ts';
import type { GolfMatch } from './match.ts';
import { Route } from './route.ts';
import { Green, type Ball, type Putt, newBall, speedOf } from './sim.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi', 'Pretzel', 'Dumpling'];

interface Plan {
  /** Which rest of the ball this is for. */
  key: string;
  /** Hit when the round's clock says so (steps). */
  at: number;
  best: Putt | null;
  cost: number;
  tried: number;
}

/** Putts a bot thinks about before it takes one, and how many of those in one go. */
const TRIES = 9;
const PER_THOUGHT = 1;
/** A putt is looked at for at most this many steps. */
const LOOK_AHEAD = 420;

/**
 * Bots play like people who watch closely: they roll a few putts in their head, with the same physics and without the
 * other balls, take the one that ends nearest to the cup, and then their hand shakes.
 */
export class BotDriver {
  private readonly match: GolfMatch;
  private readonly rng: () => number;
  private readonly plans = new Map<string, Plan>();
  /** How unsteady each hand is. */
  private readonly hands = new Map<string, number>();
  private route: { key: string; route: Route } | null = null;
  /** Dev and tests: nobody putts. */
  frozen = false;

  constructor(match: GolfMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    if (this.frozen || m.phase !== 'play' || !m.green) return;
    const { green } = m;
    const key = `${m.match}:${m.round}`;
    if (this.route?.key !== key) this.route = { key, route: new Route(green.hole, green.cup) };
    for (const p of m.players.values()) {
      if (!p.bot) continue;
      const b = green.ball(p.id);
      if (!b || !green.canPutt(b)) continue;
      const rest = `${key}:${b.strokes}:${Math.round(b.x * 4)}:${Math.round(b.z * 4)}`;
      let plan = this.plans.get(p.id);
      if (plan?.key !== rest) {
        // Their first putt takes longest: they look around.
        const wait = b.strokes ? 1.3 + this.rng() * 2 : 1.2 + this.rng() * 2.2;
        plan = { key: rest, at: green.step + Math.round(wait * 60), best: null, cost: Infinity, tried: 0 };
        this.plans.set(p.id, plan);
      }
      if (plan.tried < TRIES) {
        for (let i = 0; i < PER_THOUGHT * STEPS_PER_TICK && plan.tried < TRIES; i++) this.try(green, b, plan);
      }
      if (green.step < plan.at || plan.tried < TRIES || !plan.best) continue;
      m.putt(p.id, this.shaky(p.id, plan.best));
      this.plans.delete(p.id);
    }
    for (const id of this.plans.keys()) if (!m.players.has(id)) this.plans.delete(id);
    for (const id of this.hands.keys()) if (!m.players.has(id)) this.hands.delete(id);
  }

  private shaky(id: string, putt: Putt): Putt {
    let hand = this.hands.get(id);
    if (hand === undefined) this.hands.set(id, (hand = 0.6 + this.rng() * 0.9));
    // Two draws make small slips more common than big ones.
    const slip = () => this.rng() + this.rng() - 1;
    const a = slip() * 0.2 * hand;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return {
      dx: putt.dx * c - putt.dz * s,
      dz: putt.dx * s + putt.dz * c,
      power: Math.min(1, putt.power * (1 + slip() * 0.3 * hand)),
    };
  }

  /** Roll one putt in their head; the first ones are the obvious ones. */
  private try(green: Green, b: Ball, plan: Plan) {
    const { route } = this.route!;
    const n = plan.tried++;
    const [cx, cz] = green.cup;
    let dx: number, dz: number, want: number;
    const direct = Math.hypot(cx - b.x, cz - b.z);
    if (n === 0) [dx, dz, want] = [cx - b.x, cz - b.z, direct + 0.7];
    else {
      const way = route.path(b.x, b.z);
      const to = way[Math.floor(this.rng() ** 0.7 * way.length)] ?? green.cup;
      [dx, dz] = [to[0] - b.x, to[1] - b.z];
      const l = Math.hypot(dx, dz) || 1;
      const a = (this.rng() - 0.5) * (n % 3 === 0 ? 1.4 : 0.3);
      [dx, dz] = [(dx * Math.cos(a) - dz * Math.sin(a)) / l, (dx * Math.sin(a) + dz * Math.cos(a)) / l];
      want = l * (0.8 + this.rng() * 0.9) + 0.4;
    }
    const putt = { dx, dz, power: powerFor(want) * (n % 4 === 1 ? 1.25 : 1) };
    if (putt.power > 1) putt.power = 1;
    const cost = imagine(green, b, putt, plan.at, (x, z) => route.from(x, z));
    if (cost < plan.cost) Object.assign(plan, { cost, best: putt });
  }
}

/** How hard to hit for `far` units over flat grass. */
export const powerFor = (far: number) => Math.min(1, (Math.sqrt(2 * 2.3 * far) + far * 0.07) / speedOf(1));

/** Where a putt at step `at` would end: 0 and a little in the cup, else about how many units are left. */
export function imagine(green: Green, b: Ball, putt: Putt, at: number, left: (x: number, z: number) => number): number {
  const g = new Green(green.hole, green.hole.cups.indexOf(green.cup));
  g.step = Math.max(green.step, at);
  const mine = { ...newBall(b.id, [b.x, b.z]), strokes: b.strokes };
  g.balls.push(mine);
  g.putt(mine, putt);
  for (let i = 0; i < LOOK_AHEAD; i++) {
    g.advance();
    if (mine.sunk) return i * 0.001;
    if (g.events.some((e) => e.type === 'splash')) return left(b.x, b.z) + 4;
    g.events.length = 0;
    if (mine.vx === 0 && mine.vz === 0) break;
  }
  return 1 + left(mine.x, mine.z);
}
