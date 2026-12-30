import {
  BotDriver,
  DT,
  NapMatch,
  STEP_HZ,
  encodeLine,
  type MatchRules,
  type NapPlayerView,
  type NapStateView,
} from '@rally/game-nap-server';

/**
 * Dev only (store art): a whole match on this page, no server. The rules are the real ones; every player is a bot. The
 * art script runs it ahead in fixed steps, so a seed always gives the same picture.
 */
export class LocalMatch {
  readonly me = 'p0';
  readonly match: NapMatch;
  private readonly bots: BotDriver;
  private swarmAt = 0;

  constructor(names: string[], seed: number, rules: Partial<MatchRules> = {}) {
    this.match = new NapMatch({ seed, rules });
    this.bots = new BotDriver(this.match, seed + 5);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n, true));
  }

  tick() {
    this.bots.think();
    for (const e of this.match.step(DT)) if (e.type === 'phase' && e.phase === 'swarm') this.swarmAt = this.match.tick;
  }

  get state(): NapStateView {
    const m = this.match;
    const open = m.phase !== 'draw' && m.phase !== 'waiting';
    const players = new Map<string, NapPlayerView>();
    for (const [id, p] of m.players) {
      const { name, slot, points, gained, playing, ready, woke, slept, place, connected } = p;
      const line = open && p.board ? encodeLine(p.line) : '';
      const drawn = p.line.length > 0;
      players.set(id, {
        ...{ name, slot, points, gained, playing, ready: ready && id !== this.me, woke, slept, place, connected },
        ...{ line, drawn, bot: id !== this.me, guest: false },
      });
    }
    return {
      phase: m.phase,
      timer: m.timer,
      match: m.match,
      round: m.round,
      rounds: m.rules.rounds,
      stage: m.stage.id,
      mirror: m.mirror,
      seed: open ? m.seed : 0,
      ink: m.ink,
      swarmAt: this.swarmAt,
      swarmSteps: Math.round(m.rules.swarmTime * STEP_HZ),
      winner: m.winner ?? '',
      code: '',
      isPrivate: false,
      maxPlayers: 8,
      tick: m.tick,
      players,
    };
  }
}
