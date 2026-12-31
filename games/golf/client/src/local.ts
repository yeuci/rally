import {
  BotDriver,
  GolfMatch,
  type GolfPlayerView,
  type GolfStateView,
  type MatchRules,
  type Putt,
} from '@rally/game-golf-server';

/** The state a page would get of a match. */
export function viewOf(m: GolfMatch, bot: (id: string) => boolean): GolfStateView {
  const f = Math.fround;
  const players = new Map<string, GolfPlayerView>();
  for (const [id, p] of m.players) {
    const b = m.green?.ball(id);
    const { name, slot, points, gained, order, seq, place, connected } = p;
    players.set(id, {
      ...{ name, slot, points, gained, order, seq, place, connected, bot: bot(id), guest: false, playing: !!b },
      ...{ x: f(b?.x ?? 0), z: f(b?.z ?? 0), vx: f(b?.vx ?? 0), vz: f(b?.vz ?? 0) },
      ...{ safeX: f(b?.safeX ?? 0), safeZ: f(b?.safeZ ?? 0), frozen: b?.frozen ?? 0 },
      ...{ sunk: b?.sunk ?? false, strokes: b?.strokes ?? 0 },
    });
  }
  const { phase, timer, match, round, cup, next } = m;
  return {
    ...{ phase, timer, match, round, cup, next, rounds: m.rules.rounds },
    ...{ hole: m.green?.hole.id ?? 0, step: m.green?.step ?? 0 },
    ...{ winner: m.winner ?? '', code: '', isPrivate: false, maxPlayers: 8, players },
  };
}

/**
 * Dev only (store art, and trying a hole without a server): a whole match on this page. The rules are the real ones;
 * everyone but you is a bot, and so are you unless `play` is set.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: GolfMatch;
  private readonly bots: BotDriver;

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}, play = false) {
    this.match = new GolfMatch({ seed, rules });
    this.bots = new BotDriver(this.match, seed + 5);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n, i > 0 || !play));
  }
  tick() {
    this.bots.think();
    this.match.step(1 / 30);
  }
  putt(putt: Putt): boolean {
    return this.match.putt(this.me, putt);
  }
  get state(): GolfStateView {
    return viewOf(this.match, (id) => id !== this.me);
  }
}
