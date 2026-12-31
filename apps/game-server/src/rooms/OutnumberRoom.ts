import {
  BOT_FILL,
  BOT_NAMES,
  BotDriver,
  ClientMessage,
  GOAL,
  MAX_INPUTS_PER_SECOND,
  MAX_PLAYERS,
  POS_SCALE,
  RateWindow,
  STATUSES,
  ServerMessage,
  OutnumberMatch,
  TICK_HZ,
  matchAchievements,
  parseInput,
  sanitizeRules,
  seedFrom,
  type FxEvent,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-outnumber-server';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { OutnumberPlayer, OutnumberState, OutnumberStray } from './schema/OutnumberState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function outnumberResultFor(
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
 * +1 for a signed-in winner, `streak` (best) the most players each signed-in player ate without being eaten.
 */
export function outnumberMatchResult(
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
          score: st.number,
          achievements: matchAchievements(summary, st.id),
        } satisfies MatchResultPlayer,
      };
    });
  const streak: Record<string, number> = {};
  for (const { sessionId, player } of seats) {
    const best = summary.standings.find((st) => st.id === sessionId)!.bestRun;
    if (!player.guest && best > 0) streak[player.userId] = best;
  }
  const winner = seats.find((s) => s.sessionId === summary.winner)?.player;
  const result: MatchResult = {
    ...base,
    winnerUserId: winner && !winner.guest ? winner.userId : null,
    durationSec: Math.round(summary.duration * 10) / 10,
    rounds: 1,
    leaderboardDeltas: winner && !winner.guest ? { wins: { [winner.userId]: 1 } } : {},
    leaderboardScores: Object.keys(streak).length ? { streak } : {},
    players: seats.map((s) => s.player),
    details: {
      reason: summary.reason,
      winner: summary.standings.find((st) => st.id === summary.winner)?.name ?? null,
      players: Object.fromEntries(
        summary.standings.map((st) => [
          st.name,
          { bot: st.bot, number: st.number, bites: st.bites, deaths: st.deaths, bestRun: st.bestRun },
        ]),
      ),
    },
  };
  return { result, seats };
}

export interface OutnumberCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers, the PRNG seed, how many bots to keep. */
  rules?: Partial<MatchRules>;
  seed?: number;
  bots?: number;
}

/**
 * Outnumber (games/outnumber): everyone in the arena wears a number and eats whoever wears a lower one; every so often
 * it flips. All rules live in the engine-free `OutnumberMatch` (@rally/game-outnumber-server); this class is the
 * Colyseus adapter: it validates inputs, runs the bots, steps the match at a fixed `TICK_HZ`, mirrors it into the
 * schema (patched at 20 Hz), broadcasts effects and reports each finished match.
 *
 * Quick-play rooms are topped up with bots to `BOT_FILL` players. Private rooms have none and wait for `start`.
 */
export class OutnumberRoom extends RallyRoom<OutnumberState> {
  override state = new OutnumberState();
  override maxClients = MAX_PLAYERS;
  match = new OutnumberMatch();
  bots = new BotDriver(this.match);

  private readonly lastSeq = new Map<string, number>();
  private readonly inputRate = new Map<string, RateWindow>();
  private matchStartedAt = new Date();
  private published = '';
  private devRules = false;
  /** Dev/test override of the bot fill (null: the quick-play rule). */
  private botTarget: number | null = null;
  private botSerial = 0;

  messages = {
    [ClientMessage.input]: (client: RallyClient, raw: unknown) => {
      const id = client.sessionId;
      let rate = this.inputRate.get(id);
      if (!rate) this.inputRate.set(id, (rate = new RateWindow(MAX_INPUTS_PER_SECOND)));
      if (!rate.allow(Date.now())) return;
      const input = parseInput(raw);
      if (!input || input.seq <= (this.lastSeq.get(id) ?? -1)) return;
      this.lastSeq.set(id, input.seq);
      this.match.setInput(id, input.cmd);
    },
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(client, raw);
    },
  };

  protected override onGameCreate(options: OutnumberCreateOptions) {
    this.devRules = serverConfig().devRules;
    const seed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : seedFrom(this.roomId);
    this.match = new OutnumberMatch({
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
      `[outnumber ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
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
    this.fillBots();
    this.sync();
    console.info(`[outnumber ${this.roomId}] - ${client.auth?.username}`);
  }

  protected override onGameRename(client: RallyClient) {
    if (client.auth) this.match.setName(client.sessionId, client.auth.username);
    this.sync();
  }

  protected override extraMetadata() {
    return { phase: this.match.phase, bots: this.botCount };
  }

  get botCount(): number {
    let n = 0;
    for (const c of this.match.players.values()) if (c.bot) n++;
    return n;
  }

  /**
   * Keep the bots at their target: the dev override, else `BOT_FILL − humans` in quick-play rooms with a human in,
   * none in private rooms. `joining` humans are about to take a seat. During a match only bots
   * whose seat is needed leave, the lowest numbers first; `ending`: it is over, trim to the target.
   */
  private fillBots(joining = 0, ending = false) {
    const m = this.match;
    const players = [...m.players.values()];
    const humans = players.filter((c) => !c.bot).length + joining;
    const want = this.botTarget ?? (this.isPrivateRoom || humans === 0 ? 0 : Math.max(0, BOT_FILL - humans));
    const seats = Math.max(0, MAX_PLAYERS - humans);
    const target = Math.min(want, seats);
    const bots = players.filter((c) => c.bot);
    // Joiners only watch a running match: bots taken out of it would hand it to whoever is left. They go when it ends.
    const running = m.phase !== 'waiting' && m.phase !== 'countdown' && humans > 0 && this.botTarget === null;
    const most = running && !ending ? seats : target;
    if (bots.length > most) {
      bots.sort((a, b) => a.n - b.n);
      for (const b of bots.slice(0, bots.length - most)) this.match.removePlayer(b.id);
    }
    const used = new Set([...this.match.players.values()].map((c) => c.name));
    for (let n = bots.length; n < target; n++) {
      const name = BOT_NAMES.find((x) => !used.has(x)) ?? `Bot ${this.botSerial + 1}`;
      used.add(name);
      this.match.addPlayer(`bot:${++this.botSerial}`, name, true);
    }
    if (bots.length > most || bots.length < target) void this.syncMetadata();
  }

  /** One fixed step: bots think, simulate, mirror into the schema, broadcast effects, report a finished match. */
  step(dt: number) {
    // The next match begins within this step: now the bots that people have replaced can go.
    if (this.match.phase === 'over' && this.match.timer <= dt) this.fillBots(0, true);
    this.bots.think(dt);
    const events = this.match.step(dt);
    if (events.some((e) => e.type === 'phase' && e.phase === 'play')) this.matchStartedAt = new Date();
    this.sync();
    const fx = this.toFx(events);
    if (fx.length) this.broadcast(ServerMessage.fx, { t: this.match.tick, e: fx });
    for (const e of events) if (e.type === 'matchOver') void this.finishMatch(e.summary);
    if (this.match.phase !== this.published) {
      this.published = this.match.phase;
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
    s.flipIn = Math.ceil(m.flipIn * 10);
    s.flip = Math.ceil(m.flip * 10);
    s.winner = m.winner ?? '';
    s.tick = m.tick;
    for (const [id, c] of m.players) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new OutnumberPlayer()));
      sp.name = c.name;
      sp.slot = c.slot;
      sp.x = Math.round(c.x * POS_SCALE);
      sp.y = Math.round(c.y * POS_SCALE);
      sp.vx = Math.round(c.vx * POS_SCALE);
      sp.vy = Math.round(c.vy * POS_SCALE);
      sp.n = c.n;
      sp.status = STATUSES.indexOf(c.status);
      sp.respawn = c.status === 'down' ? Math.ceil(c.respawnIn * 10) : 0;
      sp.protect = c.protect > 0;
      sp.dash = Math.ceil(c.dash * TICK_HZ - 1e-6);
      sp.cd = Math.ceil(c.cd * TICK_HZ - 1e-6);
      sp.d = c.d;
      sp.dir = Math.round((c.dir / (Math.PI * 2)) * 256) & 255;
      sp.bites = c.bites;
      sp.place = c.place;
      sp.connected = c.connected;
      sp.bot = c.bot;
      sp.guest = c.bot ? false : (this.authOf(id)?.guest ?? true);
      sp.ack = this.lastSeq.get(id) ?? 0;
    }
    for (const id of [...s.players.keys()]) if (!m.players.has(id)) s.players.delete(id);
    for (const [id, st] of m.strays) {
      const key = String(id);
      let ss = s.strays.get(key);
      if (!ss) s.strays.set(key, (ss = new OutnumberStray()));
      ss.x = Math.round(st.x * POS_SCALE);
      ss.y = Math.round(st.y * POS_SCALE);
      ss.n = st.n;
      ss.kind = st.kind;
    }
    for (const id of [...s.strays.keys()]) if (!m.strays.has(Number(id))) s.strays.delete(id);
  }

  /** Effects for clients: players as slots. */
  private toFx(events: MatchEvent[]): FxEvent[] {
    const slot = (id: string | null) => (id ? (this.match.players.get(id)?.slot ?? -1) : -1);
    const fx: FxEvent[] = [];
    for (const e of events) {
      if (e.type === 'eat') {
        const at = { x: Math.round(e.x * POS_SCALE), y: Math.round(e.y * POS_SCALE) };
        fx.push({ k: 'eat', by: slot(e.by), p: slot(e.id), ...at, d: e.gain });
      } else if (e.type === 'dash' || e.type === 'spawn') fx.push({ k: e.type, p: slot(e.id) });
      else if (e.type === 'flip') fx.push({ k: 'flip', on: e.on });
      else if (e.type === 'phase') fx.push({ k: 'phase', phase: e.phase });
      else fx.push({ k: 'win', p: slot(e.summary.winner) });
    }
    return fx;
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = outnumberMatchResult(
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
      if (player.guest) this.sendResult(sessionId, outnumberResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, outnumberResultFor(result.matchId, player, recorded));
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
    if (c.cmd === 'bots') {
      this.botTarget = clampBots(num(c.n, 0));
      this.fillBots();
    } else if (c.cmd === 'freeze') this.bots.frozen = c.on === true;
    else if (c.cmd === 'rules') Object.assign(this.match.rules, sanitizeRules(c.rules));
    else if (c.cmd === 'place') {
      const p =
        typeof c.name === 'string'
          ? [...this.match.players.values()].find((x) => x.name === c.name)
          : this.match.players.get(client.sessionId);
      if (p) {
        p.x = num(c.x, p.x);
        p.y = num(c.y, p.y);
        p.n = Math.max(1, Math.min(GOAL, Math.floor(num(c.n, p.n))));
      }
    }
    this.sync();
  }
}

function clampBots(n: number): number {
  return Math.max(0, Math.min(MAX_PLAYERS - 1, Math.floor(n)));
}
