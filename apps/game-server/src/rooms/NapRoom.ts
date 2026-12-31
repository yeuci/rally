import {
  BOT_FILL,
  BOT_NAMES,
  BotDriver,
  ClientMessage,
  MAX_DRAWS_PER_SECOND,
  MAX_PLAYERS,
  NapMatch,
  RateWindow,
  STEP_HZ,
  ServerMessage,
  TICK_HZ,
  encodeLine,
  matchAchievements,
  sanitizeRules,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-nap-server';
import { randomInt } from 'node:crypto';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { NapPlayer, NapState } from './schema/NapState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function napResultFor(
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
export function napMatchResult(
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
          { bot: st.bot, points: st.points, slept: st.slept, rounds: st.rounds },
        ]),
      ),
    },
  };
  return { result, seats };
}

export interface NapCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers, the PRNG seed, how many bots to keep. */
  rules?: Partial<MatchRules>;
  seed?: number;
  bots?: number;
}

/**
 * Do Not Disturb (games/nap): everyone gets the same sleeper and the same swarm, and draws one line to keep them
 * apart. All rules live in the engine-free `NapMatch` (@rally/game-nap-server); this class is the Colyseus adapter: it
 * validates lines, runs the bots, steps the match (and the physics of every board) at a fixed `TICK_HZ`, mirrors it
 * into the schema and reports each finished match.
 *
 * The boards themselves are never sent: once everyone has drawn, the lines and the seed are, and each page replays
 * them. What counts is what happened here. While people draw, others only learn that a line is there.
 *
 * Quick-play rooms are topped up with bots to `BOT_FILL` players. Private rooms have none and wait for `start`.
 */
export class NapRoom extends RallyRoom<NapState> {
  override state = new NapState();
  override maxClients = MAX_PLAYERS;
  match = new NapMatch();
  bots = new BotDriver(this.match);

  private readonly drawRate = new Map<string, RateWindow>();
  private swarmAt = 0;
  private matchStartedAt = new Date();
  private published = '';
  private devRules = false;
  /** Dev/test override of the bot fill (null: the quick-play rule). */
  private botTarget: number | null = null;
  private botSerial = 0;

  messages = {
    [ClientMessage.draw]: (client: RallyClient, raw: unknown) => {
      const id = client.sessionId;
      let rate = this.drawRate.get(id);
      if (!rate) this.drawRate.set(id, (rate = new RateWindow(MAX_DRAWS_PER_SECOND)));
      if (!rate.allow(Date.now()) || !raw || typeof raw !== 'object') return;
      const { round, line } = raw as Record<string, unknown>;
      if (typeof round === 'number') this.match.draw(id, round, line);
    },
    [ClientMessage.ready]: (client: RallyClient, raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const { round, ready } = raw as Record<string, unknown>;
      if (typeof round === 'number') this.match.setReady(client.sessionId, round, ready === true);
    },
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (_client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(raw);
    },
  };

  protected override onGameCreate(options: NapCreateOptions) {
    this.devRules = serverConfig().devRules;
    // The swarm is a secret while people draw. The room id is public and earlier swarms are known, so nothing about the
    // next one may follow from either.
    const secret = () => randomInt(2 ** 32);
    const fixed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : null;
    const seed = fixed ?? secret();
    this.match = new NapMatch({
      seed,
      ...(fixed === null ? { swarmSeed: secret } : {}),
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
      `[nap ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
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
    this.drawRate.delete(client.sessionId);
    this.fillBots();
    this.sync();
    console.info(`[nap ${this.roomId}] - ${client.auth?.username}`);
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
    if (events.some((e) => e.type === 'phase' && e.phase === 'draw') && this.match.round === 1) {
      this.matchStartedAt = new Date();
    }
    if (events.some((e) => e.type === 'phase' && e.phase === 'swarm')) this.swarmAt = this.match.tick;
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
    s.stage = m.stage.id;
    s.mirror = m.mirror;
    s.ink = m.ink;
    s.swarmAt = this.swarmAt;
    s.swarmSteps = Math.round(m.rules.swarmTime * STEP_HZ);
    s.winner = m.winner ?? '';
    s.tick = m.tick;
    // Lines and seed stay here until the swarm is out: a page could try them against it otherwise.
    const open = m.phase !== 'draw' && m.phase !== 'waiting';
    s.seed = open ? m.seed : 0;
    for (const [id, p] of m.players) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new NapPlayer()));
      sp.name = p.name;
      sp.slot = p.slot;
      sp.points = p.points;
      sp.gained = p.gained;
      sp.playing = p.playing;
      sp.drawn = p.line.length > 0;
      sp.ready = p.ready;
      sp.line = open && p.board ? encodeLine(p.line) : '';
      sp.woke = p.woke;
      sp.slept = p.slept;
      sp.place = p.place;
      sp.connected = p.connected;
      sp.bot = p.bot;
      sp.guest = p.bot ? false : (this.authOf(id)?.guest ?? true);
    }
    for (const id of [...s.players.keys()]) if (!m.players.has(id)) s.players.delete(id);
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = napMatchResult(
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
      if (player.guest) this.sendResult(sessionId, napResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, napResultFor(result.matchId, player, recorded));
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
    else if (c.cmd === 'rules') Object.assign(this.match.rules, sanitizeRules(c.rules));
    else if (c.cmd === 'timer' && num(c.match, this.match.match) === this.match.match) {
      this.match.timer = Math.max(0, Math.min(600, num(c.secs, this.match.timer)));
    }
    this.sync();
  }
}

function clampBots(n: number): number {
  return Math.max(0, Math.min(MAX_PLAYERS - 1, Math.floor(n)));
}
