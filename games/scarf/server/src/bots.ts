import { BALLS, CATCH, FRAME_HZ, SHORTEST } from './constants.ts';
import { mulberry32 } from './common.ts';
import type { ScarfMatch } from './match.ts';
import { SOLIDS, dirOf } from './square.ts';
import type { Runner, Square } from './sim.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi'];

interface Mind {
  match: number;
  /** How they are: quick ones look up often, greedy ones go for scarves rather than wool. */
  quick: number;
  greedy: number;
  /** The frame they next think in. */
  at: number;
  /** What they are after: somebody's end, or a spot. */
  prey: string;
  x: number;
  z: number;
  /** The way they turned to get round something, and where they were at the last thought. */
  bend: number;
  lx: number;
  lz: number;
}

/**
 * Bots play like people do: they pick up wool, chase the end of a long scarf that is near, stay at it while it unravels,
 * and when somebody is at theirs they run for the nearest lamp post.
 */
export class BotDriver {
  private readonly match: ScarfMatch;
  private readonly rng: () => number;
  private readonly minds = new Map<string, Mind>();
  /** Dev and tests: nobody moves. */
  frozen = false;

  constructor(match: ScarfMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    const { square } = m;
    if (this.frozen || m.phase !== 'play' || !square) return;
    for (const p of m.players.values()) {
      const r = p.bot ? square.runner(p.id) : undefined;
      if (r) this.move(square, r);
    }
    for (const id of this.minds.keys()) if (!m.players.has(id)) this.minds.delete(id);
  }

  private move(square: Square, r: Runner) {
    const { rng } = this;
    const { frame } = square;
    let mind = this.minds.get(r.id);
    if (!mind) {
      const at = frame + Math.floor(rng() * 25);
      mind = {
        match: 0,
        quick: 0.3 + rng() * 0.7,
        greedy: 0.3 + rng() * 0.7,
        at,
        prey: '',
        x: 0,
        z: 0,
        bend: 0,
        lx: 0,
        lz: 0,
      };
      this.minds.set(r.id, mind);
    }
    // Every match has a clock of its own, which starts at zero.
    if (mind.match !== this.match.match)
      Object.assign(mind, { match: this.match.match, at: frame + Math.floor(rng() * 25), prey: '' });
    if (frame >= mind.at) {
      mind.at = frame + Math.round((0.2 + rng() * (0.75 - mind.quick * 0.45)) * FRAME_HZ);
      this.choose(square, r, mind);
      const stuck = r.go && Math.hypot(r.x - mind.lx, r.z - mind.lz) < 0.25;
      mind.bend = stuck ? (rng() < 0.5 ? -14 : 14) : 0;
      Object.assign(mind, { lx: r.x, lz: r.z });
      // A sprint: to get rid of somebody, or for the last steps to an end.
      const prey = mind.prey ? square.runner(mind.prey) : undefined;
      const close = prey && !r.prey && Math.hypot(prey.yarn.end.x - r.x, prey.yarn.end.z - r.z) < 3.4;
      if (
        square.canDash(r) &&
        ((r.thief && rng() < 0.5 * mind.quick) || (close && rng() < 0.3) || (r.prey && rng() < 0.12))
      )
        this.match.act(r.id, { kind: 'dash' });
    }
    if (frame % 6) return;
    const q = square.runner(r.prey || mind.prey);
    const to = q ? q.yarn.end : mind;
    let [dx, dz] = [to.x - r.x, to.z - r.z];
    const l = Math.hypot(dx, dz) || 1;
    if (l < CATCH * 0.5 && !q) {
      mind.at = frame;
      return;
    }
    [dx, dz] = [dx / l, dz / l];
    // Lean round what is in the way.
    for (const s of SOLIDS) {
      const near = (s.r || Math.max(s.w, s.d)) + 1;
      const [ax, az] = [r.x - s.x, r.z - s.z];
      const d = Math.hypot(ax, az);
      if (d >= near || d < 1e-6 || ax * dx + az * dz > 0) continue;
      const f = (near - d) / near;
      const side = Math.sign(dx * az - dz * ax) || 1;
      dx += (ax / d) * f * 1.1 + (az / d) * f * side * 1.5;
      dz += (az / d) * f * 1.1 - (ax / d) * f * side * 1.5;
    }
    const dir = (dirOf(dx, dz) + mind.bend + Math.round((rng() - 0.5) * 5 * (1 - mind.quick)) + 64) % 64;
    if (dir !== r.dir || !r.go) this.match.act(r.id, { kind: 'steer', dir, go: true });
  }

  private choose(square: Square, r: Runner, mind: Mind) {
    const { rng } = this;
    if (r.prey) return;
    let best = -Infinity;
    const offer = (v: number, prey: string, x: number, z: number) => {
      if (v <= best) return;
      best = v;
      Object.assign(mind, { prey, x, z });
    };
    const far = (x: number, z: number) => Math.hypot(x - r.x, z - r.z);
    if (r.thief) {
      // Put something between the thief and the end: round a lamp post, or round the tree.
      for (const s of SOLIDS) {
        if (!s.r) continue;
        const a = Math.atan2(r.z - s.z, r.x - s.x) + 1.9;
        // Everybody would be at the tree all the time: it is in the middle of everything.
        const worth = (s.kind === 'tree' ? 2.2 : 4) - far(s.x, s.z) * 0.6 + rng();
        offer(worth, '', s.x + Math.cos(a) * (s.r + 0.9), s.z + Math.sin(a) * (s.r + 0.9));
      }
      return;
    }
    for (let i = 0; i < BALLS; i++) {
      const { x, z } = square.ball(i);
      offer(2.2 - far(x, z) * 0.75 + rng() * 0.5, '', x, z);
    }
    const { golden } = square;
    if (golden) offer(7 - far(golden.x, golden.z) * 0.75, '', golden.x, golden.z);
    for (const q of square.runners) {
      if (q === r || q.thief || q.length < SHORTEST + 1.5) continue;
      const { x, z } = q.yarn.end;
      // They cannot keep up with a runner by running after them: what is near, or what comes their way.
      offer((0.8 + q.length * 0.17) * (0.5 + mind.greedy) - far(x, z) * 0.7 + rng() * 0.6, q.id, x, z);
    }
  }
}
