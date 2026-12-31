import {
  BotDriver,
  DT,
  STATUSES,
  OutnumberMatch,
  POS_SCALE,
  TICK_HZ,
  type MatchEvent,
  type OutnumberPlayerView,
  type OutnumberStateView,
  type OutnumberStrayView,
} from '@rally/game-outnumber-server';

/**
 * Dev only (store art): a whole match on this page, no server. The rules and bots are the real ones; "you" are one of
 * the bots. `skip` runs it ahead in fixed steps, so a seed always gives the same picture.
 */
export class LocalMatch {
  readonly me = 'p0';
  match: OutnumberMatch;
  private bots: BotDriver;
  readonly events: MatchEvent[] = [];

  constructor(names: string[], seed: number) {
    this.match = new OutnumberMatch({ seed });
    this.bots = new BotDriver(this.match, seed);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n, true));
  }

  tick() {
    this.bots.think(DT);
    this.events.push(...this.match.step(DT));
  }

  get state(): OutnumberStateView {
    const m = this.match;
    const k = (v: number) => Math.round(v * POS_SCALE);
    const players = new Map<string, OutnumberPlayerView>();
    for (const [id, c] of m.players) {
      players.set(id, {
        name: c.name,
        slot: c.slot,
        x: k(c.x),
        y: k(c.y),
        vx: k(c.vx),
        vy: k(c.vy),
        n: c.n,
        status: STATUSES.indexOf(c.status),
        respawn: Math.max(0, Math.ceil(c.respawnIn * 10)),
        protect: c.protect > 0,
        dash: Math.ceil(c.dash * TICK_HZ),
        cd: Math.ceil(c.cd * TICK_HZ),
        d: c.d,
        dir: Math.round((c.dir / (Math.PI * 2)) * 256) & 255,
        bites: c.bites,
        place: c.place,
        connected: true,
        guest: false,
        bot: false,
        ack: 0,
      });
    }
    const strays = new Map<string, OutnumberStrayView>();
    for (const s of m.strays.values()) strays.set(String(s.id), { x: k(s.x), y: k(s.y), n: s.n, kind: s.kind });
    return {
      phase: m.phase,
      timer: m.timer,
      match: m.match,
      winner: m.winner ?? '',
      flipIn: Math.ceil(m.flipIn * 10),
      flip: Math.ceil(m.flip * 10),
      code: '',
      isPrivate: false,
      maxPlayers: 8,
      tick: m.tick,
      players,
      strays,
    };
  }
}
