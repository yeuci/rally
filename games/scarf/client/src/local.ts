import {
  type Action,
  BotDriver,
  ENDS_EVERY,
  type MatchRules,
  ScarfMatch,
  type ScarfPlayerView,
  type ScarfStateView,
} from '@rally/game-scarf-server';

/**
 * The state a page would get of a match. `ends` is kept from one to the next: as in the room, where the scarves end is
 * only told now and then.
 */
export function viewOf(
  m: ScarfMatch,
  bot: (id: string) => boolean,
  ends: Map<string, { x: number; z: number }>,
): ScarfStateView {
  const players = new Map<string, ScarfPlayerView>();
  for (const [id, p] of m.players) {
    const r = m.square?.runner(id);
    const { name, slot, seq, place, connected } = p;
    if (r && (!ends.has(id) || m.square!.frame % ENDS_EVERY === 0)) ends.set(id, r.yarn.end);
    const { x: ex, z: ez } = ends.get(id) ?? { x: 0, z: 0 };
    players.set(id, {
      ...{ name, slot, seq, place, connected, bot: bot(id), guest: false, playing: !!r, ex, ez },
      ...{ x: r?.x ?? 0, z: r?.z ?? 0, vx: r?.vx ?? 0, vz: r?.vz ?? 0, dir: r?.dir ?? 0, go: r?.go ?? false },
      ...{ length: r?.length ?? 0, dashAt: r?.dashAt ?? 0, prey: r?.prey ?? '', thief: r?.thief ?? '' },
    });
  }
  const { phase, timer, match, square } = m;
  return {
    ...{ phase, timer, match, seed: square?.seed ?? 0, goAt: square?.goAt ?? 0, frame: square?.frame ?? 0 },
    ...{ taken: [...(square?.taken ?? [])], gold: square?.gold ?? 0 },
    ...{ winner: m.winner ?? '', code: '', isPrivate: false, maxPlayers: 6, players },
  };
}

/**
 * Dev only (store art, and trying it without a server): a whole match on this page. The rules are the real ones;
 * everyone but you is a bot, and so are you unless `play` is set.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: ScarfMatch;
  readonly bots: BotDriver;
  private readonly ends = new Map<string, { x: number; z: number }>();

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}, play = false) {
    this.match = new ScarfMatch({ seed, rules });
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
  get state(): ScarfStateView {
    return viewOf(this.match, (id) => id !== this.me, this.ends);
  }
}
