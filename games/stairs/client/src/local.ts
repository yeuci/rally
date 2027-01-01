import {
  type Action,
  BotDriver,
  type MatchRules,
  StairsMatch,
  type StairsPlayerView,
  type StairsStateView,
} from '@rally/game-stairs-server';

/** The state a page would get of a match. */
export function viewOf(m: StairsMatch, bot: (id: string) => boolean): StairsStateView {
  const f = Math.fround;
  const players = new Map<string, StairsPlayerView>();
  for (const [id, p] of m.players) {
    const c = m.stairs?.climber(id);
    const { name, slot, bells, best, seq, place, connected } = p;
    players.set(id, {
      ...{ name, slot, bells, best, seq, place, connected, bot: bot(id), guest: false, playing: !!c },
      ...{ s: f(c?.s ?? 0), x: f(c?.x ?? 0), tx: f(c?.tx ?? 0), mode: c?.mode ?? 0, until: c?.until ?? 0 },
      ...{ to: c?.to ?? 0, n: c?.n ?? 0, held: c?.held ?? false, cause: c?.cause ?? 0 },
      ...{ falls: c?.falls ?? 0, leaps: c?.leaps ?? 0 },
    });
  }
  const { phase, timer, match, round, ringer } = m;
  const { seed, goAt, washed, waveAt, frame } = m.stairs ?? { seed: 0, goAt: 0, washed: 0, waveAt: 0, frame: 0 };
  return {
    ...{ phase, timer, match, round, ringer, bells: m.rules.bells, seed, goAt, washed, waveAt, frame },
    ...{ winner: m.winner ?? '', code: '', isPrivate: false, maxPlayers: 6, players },
  };
}

/**
 * Dev only (store art, and trying it without a server): a whole match on this page. The rules are the real ones;
 * everyone but you is a bot, and so are you unless `play` is set.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: StairsMatch;
  readonly bots: BotDriver;

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}, play = false) {
    this.match = new StairsMatch({ seed, rules });
    this.bots = new BotDriver(this.match, seed + 5);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n, i > 0 || !play));
  }
  tick() {
    this.bots.think();
    this.match.step(1 / 30);
  }
  act(action: Action): boolean {
    return this.match.act(this.me, action);
  }
  get state(): StairsStateView {
    return viewOf(this.match, (id) => id !== this.me);
  }
}
