import {
  BOT_FILL,
  BOT_NAMES,
  BotDriver,
  ClientMessage,
  HIGHEST,
  MAX_ACTIONS_PER_SECOND,
  MAX_PLAYERS,
  RateWindow,
  ServerMessage,
  SnowTeller,
  TICK_HZ,
  YardMatch,
  matchAchievements,
  sanitizeRules,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-yard-server';
import { randomInt } from 'node:crypto';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { YardPlayer, YardState } from './schema/YardState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function yardResultFor(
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
 * +1 for a signed-in winner, `dumped` (best) the kilos of snow every signed-in player left in other gardens.
 */
export function yardMatchResult(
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
          score: st.sent,
          achievements: matchAchievements(summary, st.id),
        } satisfies MatchResultPlayer,
      };
    });
  const dumped: Record<string, number> = {};
  for (const { sessionId, player } of seats) {
    const st = summary.standings.find((x) => x.id === sessionId)!;
    if (!player.guest && st.sent > 0) dumped[player.userId] = st.sent;
  }
  const winner = seats.find((s) => s.sessionId === summary.winner)?.player;
  const result: MatchResult = {
    ...base,
    winnerUserId: winner && !winner.guest ? winner.userId : null,
    durationSec: Math.round(summary.duration * 10) / 10,
    rounds: 1,
    leaderboardDeltas: winner && !winner.guest ? { wins: { [winner.userId]: 1 } } : {},
    leaderboardScores: Object.keys(dumped).length ? { dumped } : {},
    players: seats.map((s) => s.player),
    details: {
      winner: summary.standings.find((st) => st.id === summary.winner)?.name ?? null,
      players: Object.fromEntries(
        summary.standings.map((st) => [
          st.name,
          { bot: st.bot, depth: st.depth, sent: st.sent, buried: st.buried, dug: st.dug, sacks: st.sacks },
        ]),
      ),
    },
  };
  return { result, seats };
}

export interface YardCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers, the PRNG seed, how many bots to keep. */
  rules?: Partial<MatchRules>;
  seed?: number;
  bots?: number;
}

/**
 * Not in My Yard (games/yard): the least snow wins, so push yours next door, for up to six. All rules live in the
 * engine-free `YardMatch` (@rally/game-yard-server); this class is the Colyseus adapter: it checks what players do, runs
 * the bots, steps the match at a fixed `TICK_HZ`, mirrors it into the schema and reports each finished match.
 *
 * Every page runs ahead of what it last heard, so the state holds the ploughs exactly as they are, and an action comes
 * with the frame its player's page did it in. The snow is a byte for each of some 5,000 cells: too much for the schema.
 * Just before every patch goes out, what has changed goes ahead of it in a message of its own (`SnowTeller`); whoever
 * has missed something asks for all of it.
 *
 * Quick-play rooms are topped up with bots to `BOT_FILL` players. Private rooms have none and wait for `start`.
 */
export class YardRoom extends RallyRoom<YardState> {
  override state = new YardState();
  override maxClients = MAX_PLAYERS;
  match = new YardMatch();
  bots = new BotDriver(this.match);

  private readonly actRate = new Map<string, RateWindow>();
  private readonly snowRate = new Map<string, RateWindow>();
  private matchStartedAt = new Date();
  private published = '';
  private teller: { match: number; snow: SnowTeller; done: boolean } | null = null;
  private devRules = false;
  /** Dev/test override of the bot fill (null: the quick-play rule). */
  private botTarget: number | null = null;
  private botSerial = 0;

  messages = {
    [ClientMessage.act]: (client: RallyClient, raw: unknown) => {
      const id = client.sessionId;
      let rate = this.actRate.get(id);
      if (!rate) this.actRate.set(id, (rate = new RateWindow(MAX_ACTIONS_PER_SECOND)));
      if (rate.allow(Date.now())) this.match.ask(id, raw);
    },
    [ClientMessage.snow]: (client: RallyClient) => {
      // Once a match, and when a line was down: not something to be asked for all the time.
      let rate = this.snowRate.get(client.sessionId);
      if (!rate) this.snowRate.set(client.sessionId, (rate = new RateWindow(2)));
      if (this.teller && rate.allow(Date.now())) client.sendBytes(ServerMessage.snow, this.teller.snow.all());
    },
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (_client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(raw);
    },
  };

  protected override onGameCreate(options: YardCreateOptions) {
    this.devRules = serverConfig().devRules;
    const seed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : randomInt(2 ** 32);
    this.match = new YardMatch({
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
      `[yard ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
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
    this.actRate.delete(client.sessionId);
    this.snowRate.delete(client.sessionId);
    this.fillBots();
    this.sync();
    console.info(`[yard ${this.roomId}] - ${client.auth?.username}`);
  }

  protected override onGameRename(client: RallyClient) {
    if (client.auth) this.match.setName(client.sessionId, client.auth.username);
    this.sync();
  }

  protected override extraMetadata() {
    return { phase: this.match.phase, match: this.match.match, bots: this.botCount };
  }

  get botCount(): number {
    let n = 0;
    for (const c of this.match.players.values()) if (c.bot) n++;
    return n;
  }

  /**
   * Keep the bots at their target: the dev override, else `BOT_FILL − humans` in quick-play rooms with a human in,
   * none in private rooms. `joining` humans are about to take a seat. The bots with the deepest snow leave first:
   * their gardens go to whoever comes.
   */
  private fillBots(joining = 0) {
    const players = [...this.match.players.values()];
    const humans = players.filter((c) => !c.bot).length + joining;
    const want = this.botTarget ?? (this.isPrivateRoom || humans === 0 ? 0 : Math.max(0, BOT_FILL - humans));
    const target = Math.min(want, Math.max(0, MAX_PLAYERS - humans));
    const bots = players.filter((c) => c.bot);
    if (bots.length > target) {
      const depths = this.match.depths();
      const depth = (p: { id: string }) => depths[this.match.street?.plough(p.id)?.garden ?? -1] ?? 0;
      bots.sort((a, b) => depth(a) - depth(b));
      for (const b of bots.slice(target)) this.match.removePlayer(b.id);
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
    if (events.some((e) => e.type === 'phase' && e.phase === 'ready')) {
      this.matchStartedAt = new Date();
    }
    this.sync();
    for (const e of events) if (e.type === 'matchOver') void this.finishMatch(e.summary);
    const phase = `${this.match.phase} ${this.match.match}`;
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
    if (m.street) {
      const { ground, seed, goAt, stormAt, frame, sack } = m.street;
      Object.assign(s, { gardens: ground.gardens, seed, goAt, stormAt, frame });
      Object.assign(s, { sackAt: sack.at, sackX: sack.x, sackZ: sack.z });
    }
    s.winner = m.winner ?? '';
    for (const [id, p] of m.players) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new YardPlayer()));
      sp.name = p.name;
      sp.slot = p.slot;
      sp.seq = p.seq;
      sp.place = p.place;
      sp.connected = p.connected;
      sp.bot = p.bot;
      sp.guest = p.bot ? false : (this.authOf(id)?.guest ?? true);
      const { depth, sent, giver, given } = p;
      Object.assign(sp, { depth, sent, giver, given });
      const q = m.street?.plough(id);
      sp.playing = !!q;
      if (!q) continue;
      const { garden, x, z, v, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt } = q;
      Object.assign(sp, { garden, x, z, v, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt });
    }
    for (const id of [...s.players.keys()]) if (!m.players.has(id)) s.players.delete(id);
  }

  /** The snow, ahead of the patch that says where everybody is in the same frame. */
  override onBeforePatch() {
    const { street, match } = this.match;
    if (!street) {
      this.teller = null;
      return;
    }
    if (this.teller?.match !== match) {
      const { seed, ground, goAt, stormAt } = street;
      const sky = { seed, gardens: ground.gardens, goAt, stormAt };
      this.teller = { match, snow: new SnowTeller(street.snow, sky, street.frame), done: false };
      this.broadcastBytes(ServerMessage.snow, this.teller.snow.all(), {});
      return;
    }
    // When time is up it stays as it is.
    if (this.teller.done) return;
    this.teller.done = street.closed;
    if (street.frame > this.teller.snow.frame)
      this.broadcastBytes(ServerMessage.snow, this.teller.snow.news(street.snow, street.frame), {});
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = yardMatchResult(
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
      if (player.guest) this.sendResult(sessionId, yardResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, yardResultFor(result.matchId, player, recorded));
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
    else if (c.cmd === 'salt') {
      const { street } = this.match;
      if (street) street.sack = { at: street.frame, x: num(c.x, 0), z: num(c.z, 0) };
    } else if (c.cmd === 'place' || c.cmd === 'depth') {
      const p = [...this.match.players.values()].find((q) => q.name === c.name);
      const { street } = this.match;
      const q = p && street?.plough(p.id);
      if (!street || !q) return;
      if (c.cmd === 'depth') {
        const units = Math.round(Math.max(0, Math.min(HIGHEST, num(c.units, 0))));
        for (const n of street.ground.cells) if (street.ground.owner[n] === q.garden) street.snow.h[n] = units;
      } else {
        const [x, z] = street.ground.around(num(c.x, q.x), num(c.z, q.z));
        const head = Math.round(num(c.head, q.head)) & 1023;
        Object.assign(q, { x: Math.fround(x), z: Math.fround(z), v: 0, go: false, head, want: head });
      }
    } else if (c.cmd === 'rules') Object.assign(this.match.rules, sanitizeRules(c.rules));
    else if (c.cmd === 'timer' && num(c.match, this.match.match) === this.match.match) {
      this.match.setTimer(Math.max(0, Math.min(600, num(c.secs, this.match.timer))));
    }
    this.sync();
  }
}

function clampBots(n: number): number {
  return Math.max(0, Math.min(MAX_PLAYERS - 1, Math.floor(n)));
}
