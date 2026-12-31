import {
  ClientMessage,
  ENEMIES,
  HERO_HP,
  KEEP_HP,
  KeepMatch,
  MAX_INPUTS_PER_SECOND,
  MAX_PLAYERS,
  OFF_SCALE,
  POS_SCALE,
  RateWindow,
  ServerMessage,
  TICK_HZ,
  TOTAL_WAVES,
  WALL_HP,
  matchAchievements,
  parseInput,
  sanitizeRules,
  seedFrom,
  type FxEvent,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-keep-server';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { KeepCoin, KeepEnemy, KeepPad, KeepPlayer, KeepState } from './schema/KeepState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function keepResultFor(
  matchId: string,
  player: Pick<MatchResultPlayer, 'userId' | 'guest'>,
  recorded: RecordedMatch | null | undefined,
): ResultMessage {
  if (player.guest) return { matchId, recorded: false, reason: 'guest' };
  const entry = recorded && !recorded.duplicate ? recorded.players[player.userId.toLowerCase()] : undefined;
  if (!entry) return { matchId, recorded: false, reason: 'unavailable' };
  return { matchId, recorded: true, boards: entry.boards, unlocked: entry.unlocked };
}

/**
 * The night as `server_record_match` takes it: co-op, so nobody wins or loses (`winnerUserId` null). Every signed-in
 * player who was there for at least half of the waves gets the party's score on `score` (best) and, when the keep still
 * stands at dawn, one more on `dawns` (total).
 */
export function keepMatchResult(
  summary: MatchSummary,
  base: Pick<MatchResult, 'matchId' | 'gameId' | 'roomId' | 'private' | 'startedAt' | 'endedAt'>,
  authOf: (sessionId: string) => { userId: string; guest: boolean } | undefined,
): { result: MatchResult; seats: { sessionId: string; player: MatchResultPlayer }[] } {
  const seats = summary.standings.map((st, i) => {
    const auth = authOf(st.id);
    return {
      sessionId: st.id,
      player: {
        userId: auth?.userId ?? `session:${st.id}`,
        username: st.name,
        guest: auth?.guest ?? true,
        placement: i + 1,
        score: summary.score,
        achievements: matchAchievements(summary, st.id),
      } satisfies MatchResultPlayer,
    };
  });
  const signedIn = seats.filter((s, i) => !s.player.guest && summary.standings[i]!.shared).map((s) => s.player.userId);
  const each = (v: number) => Object.fromEntries(signedIn.map((id) => [id, v]));
  const result: MatchResult = {
    ...base,
    winnerUserId: null,
    durationSec: Math.round(summary.duration * 10) / 10,
    rounds: summary.waves,
    leaderboardDeltas: summary.won && signedIn.length ? { dawns: each(1) } : {},
    leaderboardScores: summary.score > 0 && signedIn.length ? { score: each(summary.score) } : {},
    players: seats.map((s) => s.player),
    details: {
      won: summary.won,
      waves: summary.waves,
      keep: summary.keep,
      score: summary.score,
      players: Object.fromEntries(
        summary.standings.map((st) => [st.name, { kills: st.kills, coins: st.coins, built: st.built }]),
      ),
    },
  };
  return { result, seats };
}

export interface KeepCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers and the PRNG seed. */
  rules?: Partial<MatchRules>;
  seed?: number;
}

/**
 * Hold the Keep (games/keep): 1–4 heroes defend a keep through the night with towers bought from one shared purse. All
 * rules live in the engine-free `KeepMatch` (@rally/game-keep-server); this class is the Colyseus adapter: it validates
 * inputs, steps the match at a fixed `TICK_HZ`, mirrors it into the schema (patched at 20 Hz), broadcasts effects and
 * reports each finished night.
 *
 * Quick-play rooms start as soon as someone is in, and friends can join at any time. Private rooms wait for `start`.
 */
export class KeepRoom extends RallyRoom<KeepState> {
  override state = new KeepState();
  override maxClients = MAX_PLAYERS;
  match = new KeepMatch();

  private readonly lastSeq = new Map<string, number>();
  private readonly inputRate = new Map<string, RateWindow>();
  private matchStartedAt = new Date();
  private published = '';
  private devRules = false;

  messages = {
    [ClientMessage.input]: (client: RallyClient, raw: unknown) => {
      const id = client.sessionId;
      let rate = this.inputRate.get(id);
      if (!rate) this.inputRate.set(id, (rate = new RateWindow(MAX_INPUTS_PER_SECOND)));
      if (!rate.allow(Date.now())) return;
      const input = parseInput(raw);
      if (!input || input.seq <= (this.lastSeq.get(id) ?? -1)) return;
      this.lastSeq.set(id, input.seq);
      this.match.setInput(id, input.stick);
    },
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(client, raw);
    },
  };

  protected override onGameCreate(options: KeepCreateOptions) {
    this.devRules = serverConfig().devRules;
    const seed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : seedFrom(this.roomId);
    this.match = new KeepMatch({
      seed,
      rules: {
        ...(this.isPrivateRoom ? { autoStart: false } : {}),
        ...(this.devRules ? sanitizeRules(options.rules) : {}),
      },
    });
    this.state.code = this.joinCode ?? '';
    this.state.isPrivate = this.isPrivateRoom;
    this.state.maxPlayers = this.maxClients;
    this.sync();
    this.setFixedTimestep((ctx) => this.step(ctx.dt), TICK_HZ);
  }

  protected override onGameJoin(client: RallyClient) {
    this.match.addPlayer(client.sessionId, client.auth?.username ?? 'player');
    this.sync();
    console.info(
      `[keep ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
    );
  }

  protected override onGameDrop(client: RallyClient) {
    this.match.setConnected(client.sessionId, false);
    this.sync();
  }

  protected override onGameReconnect(client: RallyClient) {
    // A reloaded page keeps its seat but counts its inputs from 1 again.
    this.lastSeq.delete(client.sessionId);
    this.match.setConnected(client.sessionId, true);
    this.sync();
  }

  protected override onGameLeave(client: RallyClient) {
    this.match.removePlayer(client.sessionId);
    this.lastSeq.delete(client.sessionId);
    this.inputRate.delete(client.sessionId);
    this.sync();
    console.info(`[keep ${this.roomId}] - ${client.auth?.username}`);
  }

  protected override onGameRename(client: RallyClient) {
    if (client.auth) this.match.setName(client.sessionId, client.auth.username);
    this.sync();
  }

  protected override extraMetadata() {
    return { phase: this.match.phase, wave: this.match.wave };
  }

  /** One fixed step: simulate, mirror into the schema, broadcast effects, report a finished match. */
  step(dt: number) {
    const events = this.match.step(dt);
    if (events.some((e) => e.type === 'phase' && e.phase === 'calm' && this.match.wave === 1))
      this.matchStartedAt = new Date();
    this.sync();
    const fx = this.toFx(events);
    if (fx.length) this.broadcast(ServerMessage.fx, { t: this.match.tick, e: fx });
    for (const e of events) if (e.type === 'matchOver') void this.finishMatch(e.summary);
    const phase = `${this.match.phase} ${this.match.wave}`;
    if (phase !== this.published) {
      this.published = phase;
      void this.syncMetadata();
    }
  }

  /** Mirror the match into the synchronized state. */
  private sync() {
    const m = this.match;
    const s = this.state;
    s.phase = m.phase;
    // Tenths are plenty for a countdown (and change at most 10 times a second on the wire).
    s.timer = Math.round(m.timer * 10) / 10;
    s.match = m.match;
    s.wave = m.wave;
    s.waves = m.rules.waves;
    s.left = m.phase === 'wave' ? m.left : 0;
    s.keep = Math.ceil(m.keep);
    s.coins = Math.floor(m.coins + 1e-6);
    s.score = m.score;
    s.won = m.won;
    s.tick = m.tick;
    for (const [id, h] of m.heroes) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new KeepPlayer()));
      sp.name = h.name;
      sp.slot = h.slot;
      sp.x = Math.round(h.x * POS_SCALE);
      sp.y = Math.round(h.y * POS_SCALE);
      sp.vx = Math.round(h.vx * POS_SCALE);
      sp.vy = Math.round(h.vy * POS_SCALE);
      sp.dir = Math.round((h.dir / (Math.PI * 2)) * 256) & 255;
      sp.hp = Math.ceil(h.hp);
      sp.down = h.downFor > 0 ? Math.max(1, Math.ceil(h.downFor * 10)) : 0;
      sp.kills = h.kills;
      sp.coins = h.coins;
      sp.connected = h.connected;
      sp.guest = this.authOf(id)?.guest ?? true;
      sp.ack = this.lastSeq.get(id) ?? 0;
    }
    for (const id of [...s.players.keys()]) if (!m.heroes.has(id)) s.players.delete(id);
    for (const [id, e] of m.enemies) {
      const key = String(id);
      let se = s.enemies.get(key);
      if (!se) {
        se = new KeepEnemy();
        se.kind = e.kind;
        se.lane = e.lane;
        s.enemies.set(key, se);
      }
      se.s = Math.round(e.s * POS_SCALE);
      se.off = Math.round(e.off * OFF_SCALE);
      se.hp = Math.max(1, Math.ceil((e.hp / e.maxHp) * 255));
      se.slow = e.slowFor > 0;
      se.hitting = e.hitting;
    }
    for (const id of [...s.enemies.keys()]) if (!m.enemies.has(Number(id))) s.enemies.delete(id);
    for (const p of m.pads) {
      const key = String(p.id);
      let sp = s.pads.get(key);
      if (!sp) s.pads.set(key, (sp = new KeepPad()));
      sp.level = p.level;
      sp.paid = Math.floor(p.paid + 1e-6);
      // Rounded down: a wall the server would mend must not look whole to the client.
      sp.strength =
        p.kind === 'wall' && p.level > 0 ? Math.max(1, Math.floor((p.hp / WALL_HP[p.level - 1]!) * 100)) : 0;
    }
    for (const [id, c] of m.drops) {
      const key = String(id);
      if (s.drops.has(key)) continue;
      const sc = new KeepCoin();
      sc.x = Math.round(c.x * POS_SCALE);
      sc.y = Math.round(c.y * POS_SCALE);
      sc.v = c.v;
      s.drops.set(key, sc);
    }
    for (const id of [...s.drops.keys()]) if (!m.drops.has(Number(id))) s.drops.delete(id);
  }

  /** Effects for clients: heroes as slots. */
  private toFx(events: MatchEvent[]): FxEvent[] {
    const slot = (id: string | null) => (id ? (this.match.heroes.get(id)?.slot ?? -1) : -1);
    return events.map((e): FxEvent => {
      switch (e.type) {
        case 'shot':
          return { k: 'shot', p: slot(e.hero), q: e.pad, e: e.target, n: e.ticks };
        case 'kill':
          return { k: 'kill', e: e.id, kind: e.kind, x: Math.round(e.x * POS_SCALE), y: Math.round(e.y * POS_SCALE) };
        case 'coin':
          return { k: 'coin', p: slot(e.hero), v: e.v };
        case 'built':
          return { k: 'built', q: e.pad, level: e.level, repair: e.what === 'repair' };
        case 'wallDown':
          return { k: 'wallDown', q: e.pad };
        case 'keepHit':
          return { k: 'keepHit', d: e.damage };
        case 'down':
        case 'up':
          return { k: e.type, p: slot(e.hero) };
        case 'mine':
          return { k: 'mine', v: e.v };
        case 'phase':
          return { k: 'phase', phase: e.phase };
        case 'matchOver':
          return { k: 'end', won: e.summary.won };
      }
    });
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = keepMatchResult(
      summary,
      {
        matchId: `${this.roomId}:${summary.match}`,
        gameId: this.gameId,
        roomId: this.roomId,
        private: this.isPrivateRoom,
        startedAt: this.matchStartedAt.toISOString(),
        endedAt: new Date().toISOString(),
      },
      (id) => this.authOf(id),
    );
    for (const { sessionId, player } of seats) {
      if (player.guest) this.sendResult(sessionId, keepResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, keepResultFor(result.matchId, player, recorded));
    }
  }

  /** To the player's current socket; a player who left (or is inside the grace) misses it. */
  private sendResult(sessionId: string, message: ResultMessage) {
    this.clients.getById(sessionId)?.send(ServerMessage.result, message);
  }

  /** `DevCommand`s (dev rules only): test hooks for the e2e and manual testing. */
  private devCommand(client: RallyClient, raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const c = raw as Record<string, unknown>;
    const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    const m = this.match;
    if (c.cmd === 'rules') Object.assign(m.rules, sanitizeRules(c.rules));
    else if (c.cmd === 'place') {
      const h =
        typeof c.name === 'string'
          ? [...m.heroes.values()].find((x) => x.name === c.name)
          : m.heroes.get(client.sessionId);
      if (h) {
        h.x = num(c.x, h.x);
        h.y = num(c.y, h.y);
        h.hp = Math.max(1, Math.min(HERO_HP, num(c.hp, h.hp)));
      }
    } else if (c.cmd === 'set') {
      m.coins = Math.max(0, Math.min(9999, num(c.coins, m.coins)));
      m.keep = Math.max(1, Math.min(KEEP_HP, num(c.keep, m.keep)));
      m.wave = Math.max(1, Math.min(TOTAL_WAVES, Math.floor(num(c.wave, m.wave))));
    } else if (c.cmd === 'spawn') {
      const kind = Math.floor(num(c.kind, 0));
      if (ENEMIES[kind]) m.addEnemy({ kind, lane: Math.floor(num(c.lane, 1)), s: num(c.s, 0) });
    } else if (c.cmd === 'calm') {
      if (m.phase === 'calm') m.timer = Math.max(0, Math.min(600, num(c.secs, m.timer)));
    } else if (c.cmd === 'clear') m.clearWave();
    this.sync();
  }
}
