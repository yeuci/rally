import { FRAME_HZ, HEAL, REACH } from './constants.ts';
import { mulberry32 } from './common.ts';
import { DIR, cellX, cellZ, dirOf } from './field.ts';
import type { IceMatch } from './match.ts';
import { type Ice, Mode, type Walker } from './sim.ts';

export const BOT_NAMES = ['Biscuit', 'Pickle', 'Waffles', 'Noodle', 'Turnip', 'Mochi'];

type Spot = readonly [number, number];
interface Mind {
  /** Every round has a clock of its own, which starts at zero. */
  round: string;
  /** How they are: quick ones look up often, sharp ones saw straight. */
  quick: number;
  sharp: number;
  /** Where they are off to, one spot after the other, and until when they try. */
  way: Spot[];
  until: number;
  /** The frame they next think in. */
  at: number;
  /** Where they were at the last thought. */
  x: number;
  z: number;
}

/**
 * Bots play like people do: they pick somebody, go to the shore on one side of them and saw across to the other,
 * standing on the larger part themselves, mostly. On a piece that has come off they run.
 */
export class BotDriver {
  private readonly match: IceMatch;
  private readonly rng: () => number;
  private readonly minds = new Map<string, Mind>();
  /** Dev and tests: nobody moves. */
  frozen = false;

  constructor(match: IceMatch, seed = 7) {
    this.match = match;
    this.rng = mulberry32(seed);
  }

  think(): void {
    const m = this.match;
    const { ice } = m;
    if (this.frozen || m.phase !== 'play' || !ice) return;
    for (const p of m.players.values()) {
      const w = p.bot ? ice.walker(p.id) : undefined;
      if (w && w.mode !== Mode.out) this.move(ice, w, `${m.match}:${m.round}`);
    }
    for (const id of this.minds.keys()) if (!m.players.has(id)) this.minds.delete(id);
  }

  private move(ice: Ice, w: Walker, round: string) {
    const { rng } = this;
    const { frame, field } = ice;
    let mind = this.minds.get(w.id);
    if (!mind) {
      mind = { round, quick: 0.3 + rng() * 0.7, sharp: 0.3 + rng() * 0.7, way: [], until: 0, at: 0, x: 0, z: 0 };
      this.minds.set(w.id, mind);
    }
    if (mind.round !== round) Object.assign(mind, { round, way: [], until: 0, at: 0 });
    // They set off when the gun goes, each a little later than the other.
    if (mind.at === 0) mind.at = frame + 6 + Math.floor(rng() * 30);
    const riding = w.mode === Mode.ride;
    if (riding && mind.until !== -w.until) {
      // It takes them a moment to notice.
      mind.until = -w.until;
      mind.way = [];
      mind.at = frame + Math.round((0.12 + rng() * (1.1 - mind.quick * 0.7)) * FRAME_HZ);
    }
    if (frame < mind.at) return;
    mind.at = frame + 5 + Math.floor(rng() * 7);
    if (riding) return this.go(w, this.ashore(ice, w), 0.05);

    const stuck = Math.hypot(w.x - mind.x, w.z - mind.z) < 0.1 && w.go;
    Object.assign(mind, { x: w.x, z: w.z });
    if (!mind.way.length || frame > mind.until || stuck || mind.until < 0) this.plan(ice, w, mind, stuck);
    while (mind.way.length) {
      const [x, z] = mind.way[0]!;
      const d = DIR[w.dir]!;
      // At the shore it is the saw that has to get over the edge, not they.
      const there = Math.hypot(x - w.x, z - w.z) < 0.5 || (w.go && !field.on(w.x + d[0] * REACH, w.z + d[1] * REACH));
      if (!there || (w.go && Math.hypot(x - w.x, z - w.z) > 1.6)) break;
      mind.way.shift();
    }
    const to = mind.way[0];
    if (!to) return this.stop(w);
    this.go(w, to, 0.28 * (1 - mind.sharp));
  }

  private stop(w: Walker) {
    if (w.go) this.match.act(w.id, { kind: 'steer', dir: w.dir, go: false });
  }
  private go(w: Walker, [x, z]: Spot, wobble: number) {
    const a = dirOf(x - w.x, z - w.z) + Math.round((this.rng() - 0.5) * 2 * wobble * 12);
    const dir = (a + 64) % 64;
    if (dir !== w.dir || !w.go) this.match.act(w.id, { kind: 'steer', dir, go: true });
  }
  /** The nearest spot of ice, a little way in. */
  private ashore(ice: Ice, w: Walker): Spot {
    const { field } = ice;
    let best: Spot = [field.cx, field.cz];
    let near = Infinity;
    for (let n = 0; n < field.ice.length; n++) {
      if (!field.ice[n]) continue;
      const d = (cellX(n) - w.x) ** 2 + (cellZ(n) - w.z) ** 2;
      if (d < near) [near, best] = [d, [cellX(n), cellZ(n)]];
    }
    return [best[0] + (field.cx - best[0]) * 0.1, best[1] + (field.cz - best[1]) * 0.1];
  }
  /** From (x, z) that way to the last spot of ice. */
  private shore(ice: Ice, x: number, z: number, dir: number): Spot {
    const d = DIR[((dir % 64) + 64) % 64]!;
    let r = 0;
    while (r < 18 && ice.field.on(x + d[0] * (r + 0.2), z + d[1] * (r + 0.2))) r += 0.2;
    return [x + d[0] * r, z + d[1] * r];
  }

  private plan(ice: Ice, w: Walker, mind: Mind, stuck: boolean) {
    const { rng } = this;
    const { field, frame } = ice;
    mind.until = frame + Math.round((6 + rng() * 3) * FRAME_HZ);
    const rivals = ice.dry.filter((q) => q !== w && q.mode === Mode.walk);
    // Now and then they only stroll: towards the middle, which is the better end of any cut.
    if (stuck || !rivals.length || rng() < 0.18) {
      const a = Math.floor(rng() * 64);
      mind.way = [[field.cx + DIR[a]![0] * 1.6, field.cz + DIR[a]![1] * 2.2]];
      mind.until = frame + Math.round((0.7 + rng()) * FRAME_HZ);
      return;
    }
    const foe = rivals[Math.floor(rng() * rivals.length)]!;
    // A line between the middle and them, across the way from one to the other.
    const [dx, dz] = [foe.x - field.cx, foe.z - field.cz];
    const far = Math.hypot(dx, dz) || 1;
    const k = Math.max(0.3, Math.min(far - 0.9, far * (0.45 + rng() * 0.3)));
    const [mx, mz] = [field.cx + (dx / far) * k, field.cz + (dz / far) * k];
    const across = dirOf(dx, dz) + 16 + Math.round((rng() - 0.5) * 9);
    let a = this.shore(ice, mx, mz, across);
    let b = this.shore(ice, mx, mz, across + 32);
    if (Math.hypot(b[0] - w.x, b[1] - w.z) < Math.hypot(a[0] - w.x, a[1] - w.z)) [a, b] = [b, a];
    // Already at it: if the cut so far still counts, finish it from here.
    const long = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (long > ((HEAL / FRAME_HZ) * 2.9 * 3) / 4) mind.way = [this.shore(ice, w.x, w.z, dirOf(dx, dz) + 12), b];
    else mind.way = [a, [mx, mz], b];
  }
}
