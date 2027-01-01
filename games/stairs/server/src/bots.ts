import { FRAME_HZ, LANES, MAX_LEAP, MAX_SIDE, TICK_HZ, TOP } from './constants.ts';
import { mulberry32 } from './common.ts';
import type { StairsMatch } from './match.ts';
import { type Climber, Mode, type Stairs, laneOf, laneX } from './sim.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi'];

interface Mind {
  /** Every round has a clock of its own, which starts at zero. */
  round: string;
  /** The frame they next do something of their own accord. */
  at: number;
  /** How they are: quick hands hold on in time, bold ones leap far. */
  quick: number;
  bold: number;
  /** Decided once for each wave and each wobble: when they grab hold (a frame, Infinity = too late). */
  about: string;
  grab: number;
}

/**
 * Bots play like people do: they look for a dry patch a few steps up, now and then chance it on the soap, and grab
 * hold when it wobbles or when the wave comes, mostly in time.
 */
export class BotDriver {
  private readonly match: StairsMatch;
  private readonly rng: () => number;
  private readonly minds = new Map<string, Mind>();
  /** Dev and tests: nobody moves. */
  frozen = false;

  constructor(match: StairsMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    const { stairs } = m;
    if (this.frozen || m.phase !== 'play' || !stairs) return;
    for (const p of m.players.values()) {
      const c = p.bot ? stairs.climber(p.id) : undefined;
      if (c) this.move(stairs, c, `${m.match}:${m.round}`);
    }
    for (const id of this.minds.keys()) if (!m.players.has(id)) this.minds.delete(id);
  }

  private move(stairs: Stairs, c: Climber, round: string) {
    const { rng } = this;
    const { frame } = stairs;
    let mind = this.minds.get(c.id);
    if (!mind) {
      mind = { round, at: 0, quick: 0.3 + rng() * 0.6, bold: rng(), about: '', grab: Infinity };
      this.minds.set(c.id, mind);
    }
    if (mind.round !== round) Object.assign(mind, { round, at: 0 });
    const hold = (on: boolean) => c.held !== on && this.match.act(c.id, { kind: 'grip', on });

    // Something that calls for a firm grip: decide once how late they are.
    const w = stairs.waveS();
    const wave = w < c.s + 4 && w > c.s - 0.4 && c.s > 0;
    const about = wave ? `${round}:w${stairs.washed}` : c.mode === Mode.wobble ? `${round}:l${c.leaps}` : '';
    if (about && about !== mind.about) {
      mind.about = about;
      const late = wave ? 0.08 : 0.2;
      const lapse = rng() > (wave ? 0.5 + mind.quick * 0.3 : 0.3 + mind.quick * 0.4);
      mind.grab = lapse ? Infinity : frame + (late + rng() * (wave ? 0.25 : 0.22)) * FRAME_HZ;
    }
    if (about) {
      if (frame >= mind.grab) hold(true);
      return;
    }
    // Somebody comes tumbling down on them: sometimes they see it.
    const tumbler = stairs.climbers.find(
      (q) => q.mode === Mode.fall && q.s > c.s && q.s - c.s < 3.5 && Math.abs(q.x - c.x) < 1 && c.s > 0,
    );
    if (tumbler) {
      if (rng() < (2 + mind.quick * 3) / TICK_HZ) hold(true);
      return;
    }
    if (c.held) {
      hold(false);
      mind.at = Math.max(mind.at, frame + 6);
    }
    if (!stairs.canLeap(c)) {
      mind.at = Math.max(mind.at, frame + 4 + rng() * 10);
      return;
    }
    // On the floor they set off when the gun goes; higher up they look first.
    if (mind.at < stairs.goAt) mind.at = stairs.goAt + (0.15 + rng() * 0.5) * FRAME_HZ;
    // A duck in their lane: off they go at once, if they look up.
    const duck = stairs.ducks().some((d) => Math.abs(d.x - c.x) < 0.9 && d.s > c.s && d.s < c.s + 4.5);
    if (frame < mind.at && !(duck && rng() < (3 + mind.quick * 4) / TICK_HZ)) return;
    const go = this.choose(stairs, c, mind);
    if (go) this.match.act(c.id, { kind: 'leap', ...go });
    mind.at = frame + (0.35 + rng() * (0.9 - mind.quick * 0.35)) * FRAME_HZ;
  }

  private choose(stairs: Stairs, c: Climber, mind: Mind): { n: number; dx: number } | null {
    const { rng } = this;
    const lane = laneOf(c.x);
    const ducks = stairs.ducks();
    let best = { v: -Infinity, n: 1, dx: 0 };
    for (let n = 1; n <= Math.min(MAX_LEAP, TOP - c.s); n++)
      for (let l = Math.max(0, lane - 2); l <= Math.min(LANES - 1, lane + 2); l++) {
        const dx = laneX(l) - c.x;
        if (Math.abs(dx) > MAX_SIDE) continue;
        const foam = n > 1 && c.s + n < TOP ? stairs.foam(c.s + n, l) : 0;
        let v = n - (foam ? 0.4 + n * 0.4 * (1.3 - mind.bold) : 0) - Math.abs(dx) * 0.12 + rng() * 0.8;
        // Not where a duck is about to be.
        if (ducks.some((d) => Math.abs(d.x - laneX(l)) < 0.9 && d.s > c.s + n - 1 && d.s < c.s + n + 4.5)) v -= 2.5;
        if (v > best.v) best = { v, n, dx };
      }
    return { n: best.n, dx: best.dx + (rng() - 0.5) * 0.35 };
  }
}
