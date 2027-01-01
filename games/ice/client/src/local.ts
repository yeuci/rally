import {
  type Action,
  BotDriver,
  IceMatch,
  type IcePlayerView,
  type IceStateView,
  type MatchRules,
  pack,
} from '@rally/game-ice-server';

/** The state a page would get of a match. */
export function viewOf(m: IceMatch, bot: (id: string) => boolean): IceStateView {
  const players = new Map<string, IcePlayerView>();
  for (const [id, p] of m.players) {
    const w = m.ice?.walker(id);
    const { name, slot, fish, dunks, dips, seq, place, connected } = p;
    players.set(id, {
      ...{ name, slot, fish, dunks, dips, seq, place, connected, bot: bot(id), guest: false, playing: !!w },
      ...{ x: w?.x ?? 0, z: w?.z ?? 0, vx: w?.vx ?? 0, vz: w?.vz ?? 0, dir: w?.dir ?? 0, go: w?.go ?? false },
      ...{ mode: w?.mode ?? 0, until: w?.until ?? 0, floe: w?.floe ?? -1 },
    });
  }
  const { phase, timer, match, round, dry } = m;
  const { frame, field } = m.ice ?? { frame: 0, field: null };
  return {
    ...{ phase, timer, match, round, dry, fish: m.rules.fish, seed: field?.seed ?? 0, goAt: field?.goAt ?? 0, frame },
    floes: (field?.floes ?? []).map((f) => ({ at: f.at, by: f.by, cells: pack(f.cells) })),
    ...{ winner: m.winner ?? '', code: '', isPrivate: false, maxPlayers: 6, players },
  };
}

/**
 * Dev only (store art, and trying it without a server): a whole match on this page. The rules are the real ones;
 * everyone but you is a bot, and so are you unless `play` is set.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: IceMatch;
  readonly bots: BotDriver;

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}, play = false) {
    this.match = new IceMatch({ seed, rules });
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
  get state(): IceStateView {
    return viewOf(this.match, (id) => id !== this.me);
  }
}
