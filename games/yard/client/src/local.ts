import {
  type Action,
  BotDriver,
  type MatchRules,
  SnowTeller,
  YardMatch,
  type YardPlayerView,
  type YardStateView,
} from '@rally/game-yard-server';

/** The state a page would get of a match. */
export function viewOf(m: YardMatch, bot: (id: string) => boolean): YardStateView {
  const players = new Map<string, YardPlayerView>();
  const none = {
    ...{ garden: 0, x: 0, z: 0, v: 0, head: 0, want: 0, go: false, heaveAt: 0, hx: 0, hz: 0, flying: 0, stuckAt: 0 },
    ...{ salt: 0 },
  };
  for (const [id, p] of m.players) {
    const q = m.street?.plough(id);
    const { name, slot, seq, place, depth, sent, giver, given, connected } = p;
    players.set(id, {
      ...none,
      ...q,
      ...{ name, slot, seq, place, depth, sent, giver, given, connected, bot: bot(id), guest: false, playing: !!q },
    });
  }
  const { phase, timer, match, street } = m;
  const { at: sackAt, x: sackX, z: sackZ } = street?.sack ?? { at: 0, x: 0, z: 0 };
  return {
    ...{ phase, timer, match, gardens: street?.ground.gardens ?? 0, seed: street?.seed ?? 0, goAt: street?.goAt ?? 0 },
    ...{ stormAt: street?.stormAt ?? 0, frame: street?.frame ?? 0, sackAt, sackX, sackZ },
    ...{ winner: m.winner ?? '', code: '', isPrivate: false, maxPlayers: 6, players },
  };
}

/** What the room does before every patch (YardRoom.onBeforePatch), for a match on this page. */
export class LocalTeller {
  private match = 0;
  private teller: SnowTeller | null = null;
  private done = false;

  /** The next piece of the snow, if there is any. */
  next(m: YardMatch): Uint8Array | null {
    const { street } = m;
    if (!street) {
      this.teller = null;
      return null;
    }
    if (!this.teller || this.match !== m.match) {
      const { seed, ground, goAt, stormAt } = street;
      this.match = m.match;
      this.done = false;
      this.teller = new SnowTeller(street.snow, { seed, gardens: ground.gardens, goAt, stormAt }, street.frame);
      return this.teller.all();
    }
    if (this.done || street.frame <= this.teller.frame) return null;
    this.done = street.closed;
    return this.teller.news(street.snow, street.frame);
  }
  all(): Uint8Array | null {
    return this.teller?.all() ?? null;
  }
}

/**
 * Dev only (store art, and trying it without a server): a whole match on this page. The rules are the real ones;
 * everyone but you is a bot, and so are you unless `play` is set.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: YardMatch;
  readonly bots: BotDriver;
  readonly teller = new LocalTeller();

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}, play = false) {
    this.match = new YardMatch({ seed, rules });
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
  get state(): YardStateView {
    return viewOf(this.match, (id) => id !== this.me);
  }
}
