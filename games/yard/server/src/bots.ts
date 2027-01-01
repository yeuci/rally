import { BLADE, CELL, FRAME_HZ, HEAVE_FAR, HEAVE_LEAST, KERB } from './constants.ts';
import { mulberry32 } from './common.ts';
import type { YardMatch } from './match.ts';
import { DIR, ROAD, TURN, dirOf, middleOf, wrap } from './street.ts';
import type { Plough, Street } from './sim.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi'];

interface Mind {
  match: number;
  /** How they are: quick ones look up often, keen ones plan better. */
  quick: number;
  keen: number;
  /** The frame they next think in. */
  at: number;
  /** A lane to clear: to its start, then along it to the end. */
  lane: { ax: number; az: number; bx: number; bz: number } | null;
  on: boolean;
  /** The frame they give it up in. */
  until: number;
  /** Where they want to heave what they have. */
  eager: boolean;
  lx: number;
  lz: number;
}

/**
 * Bots play like people do: they go behind their snow, push it in a straight line to where it is somebody else's, throw
 * it over when it gets heavy, and fetch salt that is near.
 */
export class BotDriver {
  private readonly match: YardMatch;
  private readonly rng: () => number;
  private readonly minds = new Map<string, Mind>();
  /** Dev and tests: nobody moves. */
  frozen = false;

  constructor(match: YardMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    const { street } = m;
    if (this.frozen || m.phase !== 'play' || !street) return;
    for (const p of m.players.values()) {
      const q = p.bot ? street.plough(p.id) : undefined;
      if (q) this.move(street, q);
    }
    for (const id of this.minds.keys()) if (!m.players.has(id)) this.minds.delete(id);
  }

  private move(street: Street, p: Plough) {
    const { rng } = this;
    const { frame } = street;
    let mind = this.minds.get(p.id);
    if (!mind) {
      mind = {
        ...{ match: 0, quick: 0.3 + rng() * 0.7, keen: 0.3 + rng() * 0.7, at: 0, lane: null, on: false, until: 0 },
        ...{ eager: false, lx: 0, lz: 0 },
      };
      this.minds.set(p.id, mind);
    }
    // Every match has a clock of its own, which starts at zero.
    if (mind.match !== this.match.match)
      Object.assign(mind, { match: this.match.match, at: frame + Math.floor(rng() * 30), lane: null });
    if (frame < mind.at) return;
    mind.at = frame + Math.round((0.12 + (1 - mind.quick) * 0.3) * FRAME_HZ);
    if (street.stuck(p)) return;

    const moved = Math.hypot(p.x - mind.lx, p.z - mind.lz);
    if (p.go && moved < 0.06 && mind.lane && frame > mind.until - 240) mind.lane = null;
    Object.assign(mind, { lx: p.x, lz: p.z });
    const sack = street.sack.at && !p.salt ? street.sack : null;
    if (sack && Math.hypot(sack.x - p.x, sack.z - p.z) < 3 + mind.keen * 4) {
      mind.lane = null;
      this.steer(p, sack.x - p.x, sack.z - p.z, mind);
      return;
    }
    if (!mind.lane || frame > mind.until) this.choose(street, p, mind);
    const { lane } = mind;
    if (!lane) return;
    if (!mind.on && Math.hypot(lane.ax - p.x, lane.az - p.z) < 0.7) mind.on = true;
    const [tx, tz] = mind.on ? [lane.bx, lane.bz] : [lane.ax, lane.az];
    const [dx, dz] = [tx - p.x, tz - p.z];
    if (mind.on && Math.hypot(dx, dz) < 0.6) {
      mind.lane = null;
      mind.at = frame;
      return;
    }
    if (mind.on) this.heave(street, p, mind);
    this.steer(p, dx, dz, mind);
  }

  private steer(p: Plough, dx: number, dz: number, mind: Mind) {
    // Round the island, not through it.
    const l = Math.hypot(dx, dz) || 1;
    [dx, dz] = [dx / l, dz / l];
    const r = Math.hypot(p.x, p.z);
    if (r < 2.9 && r > 1e-6 && p.x * dx + p.z * dz < 0) {
      const f = (2.9 - r) / 1.2;
      const side = Math.sign(dx * p.z - dz * p.x) || 1;
      dx += (p.x / r) * f * 0.6 + (p.z / r) * side * f * 1.4;
      dz += (p.z / r) * f * 0.6 - (p.x / r) * side * f * 1.4;
    }
    const dir = wrap(dirOf(dx, dz) + Math.round((this.rng() - 0.5) * 60 * (1 - mind.keen)));
    this.match.act(p.id, { kind: 'steer', dir, go: true });
  }

  /** Over the fence with it, if it is not theirs over there. */
  private heave(street: Street, p: Plough, mind: Mind) {
    if (!street.rested(p) || street.load(p) < HEAVE_LEAST * (2 + mind.keen * 2)) return;
    const d = DIR[p.head]!;
    const [x, z] = street.ground.onto(p.x + d[0] * HEAVE_FAR, p.z + d[1] * HEAVE_FAR);
    if (street.ground.owner[street.ground.cell(x, z)] === p.garden) return;
    // On somebody's head, if they are at all quick.
    const near = street.ploughs.some((q) => q !== p && Math.hypot(q.x - x, q.z - z) < 1.3);
    if (this.rng() < (near ? 0.8 : 0.22) * mind.quick) this.match.act(p.id, { kind: 'heave' });
  }

  /** A few lanes, from behind the snow to beyond the border: the one with the most of their snow on it, and near. */
  private choose(street: Street, p: Plough, mind: Mind) {
    const { rng } = this;
    const { ground, snow } = street;
    const n = ground.gardens;
    const wide = TURN / n;
    const mid = middleOf(p.garden, n);
    let best = -Infinity;
    const tries = 4 + Math.round(mind.keen * 10);
    for (let i = 0; i < tries; i++) {
      // Across to a neighbour, or out into the road.
      const way = rng() < 0.72 ? (rng() < 0.5 ? 1 : -1) : 0;
      const ra = way ? KERB + 0.6 + rng() * (ground.rim - KERB - 0.6) : ground.rim + 0.5;
      const rb = way ? Math.max(KERB + 0.4, Math.min(ground.rim, ra + (rng() - 0.5) * 2)) : KERB - 0.9;
      const from = mid - way * wide * (0.1 + rng() * 0.45) + (way ? 0 : (rng() - 0.5) * wide * 0.8);
      const to = way ? mid + way * (wide * 0.5 + 90) : from;
      const [a, b] = [DIR[wrap(from)]!, DIR[wrap(to)]!];
      const lane = { ax: a[0] * ra, az: a[1] * ra, bx: b[0] * rb, bz: b[1] * rb };
      const [dx, dz] = [lane.bx - lane.ax, lane.bz - lane.az];
      const l = Math.hypot(dx, dz);
      let worth = 0;
      for (let t = 0; t < l; t += CELL)
        for (const s of [-BLADE * 0.7, 0, BLADE * 0.7]) {
          const c = ground.cell(lane.ax + (dx * t - dz * s) / l, lane.az + (dz * t + dx * s) / l);
          if (c < 0) continue;
          const own = ground.owner[c];
          if (own === p.garden) worth += snow.h[c]!;
          else if (own === ROAD && !way) worth -= 2;
        }
      const far = Math.hypot(lane.ax - p.x, lane.az - p.z);
      const v = worth / (l + far * (0.5 + mind.keen * 0.4) + 2) + rng() * (1 - mind.keen) * 25;
      if (v <= best) continue;
      best = v;
      mind.lane = lane;
      mind.on = false;
      mind.until = street.frame + Math.round(((l + far) / 1.6 + 2) * FRAME_HZ);
    }
  }
}
