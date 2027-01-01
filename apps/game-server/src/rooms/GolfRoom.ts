import {
  BOT_FILL,
  BOT_NAMES,
  BotDriver,
  ClientMessage,
  GolfMatch,
  MAX_PLAYERS,
  MAX_PUTTS_PER_SECOND,
  RateWindow,
  ServerMessage,
  TICK_HZ,
  matchAchievements,
  sanitizeRules,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-golf-server';
import { randomInt } from 'node:crypto';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { GolfPlayer, GolfState } from './schema/GolfState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function golfResultFor(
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
 * The match as `server_record_match` takes it: bots are left out (they never write results or boards); `wins` (total)
 * +1 for a signed-in winner, `score` (best) the points of every signed-in player who was there from the first round.
 */
export function golfMatchResult(
  summary: MatchSummary,
  base: Pick<MatchResult, 'matchId' | 'gameId' | 'roomId' | 'private' | 'startedAt' | 'endedAt'>,
  authOf: (sessionId: string) => { userId: string; guest: boolean } | undefined,
): { result: MatchResult; seats: { sessionId: string; player: MatchResultPlayer }[] } {
  const seats = summary.standings
    .filter((st) => !st.bot)
    .map((st) => {
      const auth = authOf(st.id);
      return {
        sessionId: st.id,
        player: {
          userId: auth?.userId ?? `session:${st.id}`,
          username: st.name,
          guest: auth?.guest ?? true,
          placement: st.placement,
          score: st.points,
          achievements: matchAchievements(summary, st.id),
        } satisfies MatchResultPlayer,
      };
    });
  const score: Record<string, number> = {};
  for (const { sessionId, player } of seats) {
    const st = summary.standings.find((x) => x.id === sessionId)!;
    if (!player.guest && st.points > 0 && st.rounds === summary.rounds) score[player.userId] = st.points;
  }
  const winner = seats.find((s) => s.sessionId === summary.winner)?.player;
  const result: MatchResult = {
    ...base,
    winnerUserId: winner && !winner.guest ? winner.userId : null,
    durationSec: Math.round(summary.duration * 10) / 10,
    rounds: summary.rounds,
    leaderboardDeltas: winner && !winner.guest ? { wins: { [winner.userId]: 1 } } : {},
    leaderboardScores: Object.keys(score).length ? { score } : {},
    players: seats.map((s) => s.player),
    details: {
      winner: summary.standings.find((st) => st.id === summary.winner)?.name ?? null,
      players: Object.fromEntries(
        summary.standings.map((st) => [
          st.name,
          { bot: st.bot, points: st.points, sunk: st.sunk, firsts: st.firsts, aces: st.aces, rounds: st.rounds },
        ]),
      ),
    },
  };
  return { result, seats };
}

export interface GolfCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers, the PRNG seed, how many bots to keep. */
  rules?: Partial<MatchRules>;
  seed?: number;
  bots?: number;
}

/**
 * Everybody Tees Off (games/golf): mini-golf without turns, for up to eight. All rules live in the engine-free
 * `GolfMatch` (@rally/game-golf-server); this class is the Colyseus adapter: it checks putts, runs the bots, steps the
 * match at a fixed `TICK_HZ`, mirrors it into the schema and reports each finished match.
 *
 * Every page runs the same physics ahead of what it last heard, so the state holds the balls exactly as they are, and a
 * putt comes with the step its player's page hit the ball in. What counts is what happened here.
 *
 * Quick-play rooms are topped up with bots to `BOT_FILL` players. Private rooms have none and wait for `start`.
 */
export class GolfRoom extends RallyRoom<GolfState> {
  override state = new GolfState();
  override maxClients = MAX_PLAYERS;
  match = new GolfMatch();
  bots = new BotDriver(this.match);

  private readonly puttRate = new Map<string, RateWindow>();
  private matchStartedAt = new Date();
  private published = '';
  private devRules = false;
  /** Dev/test override of the bot fill (null: the quick-play rule). */
  private botTarget: number | null = null;
  private botSerial = 0;

  messages = {
    [ClientMessage.putt]: (client: RallyClient, raw: unknown) => {
      const id = client.sessionId;
      let rate = this.puttRate.get(id);
      if (!rate) this.puttRate.set(id, (rate = new RateWindow(MAX_PUTTS_PER_SECOND)));
      if (rate.allow(Date.now())) this.match.ask(id, raw);
    },
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (_client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(raw);
    },
  };

  protected override onGameCreate(options: GolfCreateOptions) {
    this.devRules = serverConfig().devRules;
    const seed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : randomInt(2 ** 32);
    this.match = new GolfMatch({
      seed,
      rules: {
        ...(this.isPrivateRoom ? { autoStart: false } : {}),
        ...(this.devRules ? sanitizeRules(options.rules) : {}),
      },
    });
    this.bots = new BotDriver(this.match, seed ^ 0x5bd1e995);
    if (this.devRules && typeof options.bots === 'number') this.botTarget = clampBots(options.bots);
    this.state.code = this.joinCode ?? '';
    this.state.isPrivate = this.isPrivateRoom;
    this.state.maxPlayers = this.maxClients;
    this.sync();
    this.setFixedTimestep((ctx) => this.step(ctx.dt), TICK_HZ);
  }

  protected override onGameJoin(client: RallyClient) {
    // A bot makes room first (the room never holds more than MAX_PLAYERS).
    this.fillBots(1);
    this.match.addPlayer(client.sessionId, client.auth?.username ?? 'player');
    this.fillBots();
    this.sync();
    console.info(
      `[golf ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
    );
  }

  protected override onGameDrop(client: RallyClient) {
    this.match.setConnected(client.sessionId, false);
    this.sync();
  }

  protected override onGameReconnect(client: RallyClient) {
    this.match.setConnected(client.sessionId, true);
    this.sync();
  }

  protected override onGameLeave(client: RallyClient) {
    this.match.removePlayer(client.sessionId);
    this.puttRate.delete(client.sessionId);
    this.fillBots();
    this.sync();
    console.info(`[golf ${this.roomId}] - ${client.auth?.username}`);
  }

  protected override onGameRename(client: RallyClient) {
    if (client.auth) this.match.setName(client.sessionId, client.auth.username);
    this.sync();
  }

  protected override extraMetadata() {
    return { phase: this.match.phase, round: this.match.round, bots: this.botCount };
  }

  get botCount(): number {
    let n = 0;
    for (const c of this.match.players.values()) if (c.bot) n++;
    return n;
  }

  /**
   * Keep the bots at their target: the dev override, else `BOT_FILL − humans` in quick-play rooms with a human in,
   * none in private rooms. `joining` humans are about to take a seat. The bots with the fewest points leave first.
   */
  private fillBots(joining = 0) {
    const players = [...this.match.players.values()];
    const humans = players.filter((c) => !c.bot).length + joining;
    const want = this.botTarget ?? (this.isPrivateRoom || humans === 0 ? 0 : Math.max(0, BOT_FILL - humans));
    const target = Math.min(want, Math.max(0, MAX_PLAYERS - humans));
    const bots = players.filter((c) => c.bot);
    if (bots.length > target) {
      bots.sort((a, b) => a.points - b.points);
      for (const b of bots.slice(0, bots.length - target)) this.match.removePlayer(b.id);
    }
    const used = new Set([...this.match.players.values()].map((c) => c.name));
    for (let n = bots.length; n < target; n++) {
      const name = BOT_NAMES.find((x) => !used.has(x)) ?? `Bot ${this.botSerial + 1}`;
      used.add(name);
      this.match.addPlayer(`bot:${++this.botSerial}`, name, true);
    }
    if (bots.length !== target) void this.syncMetadata();
  }

  /** One fixed step: bots think, simulate, mirror into the schema, report a finished match. */
  step(dt: number) {
    this.bots.think();
    const events = this.match.step(dt);
    if (events.some((e) => e.type === 'phase' && e.phase === 'ready') && this.match.round === 1) {
      this.matchStartedAt = new Date();
    }
    this.sync();
    for (const e of events) if (e.type === 'matchOver') void this.finishMatch(e.summary);
    const phase = `${this.match.phase} ${this.match.round}`;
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
    s.round = m.round;
    s.rounds = m.rules.rounds;
    s.hole = m.green?.hole.id ?? 0;
    s.cup = m.cup;
    s.next = m.next;
    s.step = m.green?.step ?? 0;
    s.winner = m.winner ?? '';
    for (const [id, p] of m.players) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new GolfPlayer()));
      sp.name = p.name;
      sp.slot = p.slot;
      sp.points = p.points;
      sp.gained = p.gained;
      sp.order = p.order;
      sp.seq = p.seq;
      sp.place = p.place;
      sp.connected = p.connected;
      sp.bot = p.bot;
      sp.guest = p.bot ? false : (this.authOf(id)?.guest ?? true);
      const b = m.green?.ball(id);
      sp.playing = !!b;
      if (!b) continue;
      sp.x = b.x;
      sp.z = b.z;
      sp.vx = b.vx;
      sp.vz = b.vz;
      sp.safeX = b.safeX;
      sp.safeZ = b.safeZ;
      sp.frozen = b.frozen;
      sp.sunk = b.sunk;
      sp.strokes = b.strokes;
    }
    for (const id of [...s.players.keys()]) if (!m.players.has(id)) s.players.delete(id);
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = golfMatchResult(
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
      if (player.guest) this.sendResult(sessionId, golfResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, golfResultFor(result.matchId, player, recorded));
    }
  }

  /** To the player's current socket; a player who left (or is inside the grace) misses it. */
  private sendResult(sessionId: string, message: ResultMessage) {
    this.clients.getById(sessionId)?.send(ServerMessage.result, message);
  }

  /** `DevCommand`s (dev rules only): test hooks for the e2e and manual testing. */
  private devCommand(raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const c = raw as Record<string, unknown>;
    const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    if (c.cmd === 'bots') {
      this.botTarget = clampBots(num(c.n, 0));
      this.fillBots();
    } else if (c.cmd === 'freeze') this.bots.frozen = c.on === true;
    else if (c.cmd === 'place') {
      const p = [...this.match.players.values()].find((q) => q.name === c.name);
      const b = p && this.match.green?.ball(p.id);
      if (b) Object.assign(b, { x: num(c.x, b.x), z: num(c.z, b.z), vx: 0, vz: 0, frozen: 0 });
    } else if (c.cmd === 'rules') Object.assign(this.match.rules, sanitizeRules(c.rules));
    else if (c.cmd === 'timer' && num(c.match, this.match.match) === this.match.match) {
      this.match.timer = Math.max(0, Math.min(600, num(c.secs, this.match.timer)));
    }
    this.sync();
  }
}

function clampBots(n: number): number {
  return Math.max(0, Math.min(MAX_PLAYERS - 1, Math.floor(n)));
}
