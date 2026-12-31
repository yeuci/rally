import {
  BotDriver,
  DT,
  KeepMatch,
  OFF_SCALE,
  POS_SCALE,
  WALL_HP,
  type KeepCoinView,
  type KeepEnemyView,
  type KeepPadView,
  type KeepPlayerView,
  type KeepStateView,
  type MatchEvent,
} from '@rally/game-keep-server';

/**
 * Dev only (store art): a whole night on this page, no server. The rules are the real ones; every hero is a bot. The
 * art script runs it ahead in fixed steps, so a seed always gives the same picture.
 */
export class LocalMatch {
  readonly me = 'p0';
  match: KeepMatch;
  private bots: BotDriver;
  /** Events of the last tick, for the page's effects. */
  events: MatchEvent[] = [];

  constructor(names: string[], seed: number) {
    this.match = new KeepMatch({ seed });
    this.bots = new BotDriver(this.match, 0.7);
    names.forEach((n, i) => this.match.addPlayer(`p${i}`, n));
  }

  tick() {
    this.bots.think();
    this.events = this.match.step(DT);
  }

  get state(): KeepStateView {
    const m = this.match;
    const k = (v: number) => Math.round(v * POS_SCALE);
    const players = new Map<string, KeepPlayerView>();
    for (const [id, h] of m.heroes) {
      players.set(id, {
        name: h.name,
        slot: h.slot,
        x: k(h.x),
        y: k(h.y),
        vx: k(h.vx),
        vy: k(h.vy),
        dir: Math.round((h.dir / (Math.PI * 2)) * 256) & 255,
        hp: Math.ceil(h.hp),
        down: h.downFor > 0 ? Math.ceil(h.downFor * 10) : 0,
        kills: h.kills,
        coins: h.coins,
        connected: true,
        guest: false,
        ack: 0,
      });
    }
    const enemies = new Map<string, KeepEnemyView>();
    for (const e of m.enemies.values()) {
      const hp = Math.max(1, Math.ceil((e.hp / e.maxHp) * 255));
      const { kind, lane, hitting } = e;
      enemies.set(String(e.id), {
        kind,
        lane,
        s: k(e.s),
        off: Math.round(e.off * OFF_SCALE),
        hp,
        slow: e.slowFor > 0,
        hitting,
      });
    }
    const pads = new Map<string, KeepPadView>();
    for (const p of m.pads) {
      const strength = p.kind === 'wall' && p.level > 0 ? Math.ceil((p.hp / WALL_HP[p.level - 1]!) * 100) : 0;
      pads.set(String(p.id), { level: p.level, paid: Math.floor(p.paid), strength });
    }
    const drops = new Map<string, KeepCoinView>();
    for (const c of m.drops.values()) drops.set(String(c.id), { x: k(c.x), y: k(c.y), v: c.v });
    return {
      phase: m.phase,
      timer: m.timer,
      match: m.match,
      wave: m.wave,
      waves: m.rules.waves,
      left: m.phase === 'wave' ? m.left : 0,
      keep: Math.ceil(m.keep),
      coins: Math.floor(m.coins),
      score: m.score,
      won: m.won,
      code: '',
      isPrivate: false,
      maxPlayers: 4,
      tick: m.tick,
      players,
      enemies,
      pads,
      drops,
    };
  }
}
