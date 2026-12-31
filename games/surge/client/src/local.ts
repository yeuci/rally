import {
  BotDriver,
  DT,
  STATUSES,
  SurgeMatch,
  TICK_HZ,
  type MatchEvent,
  type SurgePlayerView,
  type SurgeStateView,
} from '@rally/game-surge-server';

/**
 * Dev only (store art): a whole match on this page, no server. The rules and bots are the real ones; "you" are one of
 * the bots. `skip` runs it ahead in fixed steps, so a seed always gives the same picture.
 */
export class LocalMatch {
  readonly me = 'p0';
  match: SurgeMatch;
  private bots: BotDriver;
  readonly events: MatchEvent[] = [];

  constructor(names: string[], seed: number) {
    this.match = new SurgeMatch({ seed });
    this.bots = new BotDriver(this.match, seed);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n, true));
  }

  tick() {
    this.bots.think(DT);
    this.events.push(...this.match.step(DT));
  }

  get state(): SurgeStateView {
    const m = this.match;
    const players = new Map<string, SurgePlayerView>();
    for (const [id, c] of m.crowds) {
      players.set(id, {
        name: c.name,
        slot: c.slot,
        x: c.x,
        y: c.y,
        vx: c.vx,
        vy: c.vy,
        n: c.n,
        status: STATUSES.indexOf(c.status),
        entered: c.entered,
        place: c.place,
        connected: true,
        guest: false,
        bot: false,
        ack: 0,
      });
    }
    return {
      phase: m.phase,
      timer: m.timer,
      match: m.match,
      seed: m.seed,
      panels: m.track.panels,
      taken: [...m.taken].map((t) => (t < 0 ? '.' : String(t))).join(''),
      orbs: m.orbMask,
      clock: Math.round(m.clock * TICK_HZ),
      ring: m.ringR,
      winner: m.winner ?? '',
      code: '',
      isPrivate: false,
      maxPlayers: 8,
      tick: m.tick,
      players,
    };
  }
}
