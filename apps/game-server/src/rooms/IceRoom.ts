import {
  BOT_FILL,
  BOT_NAMES,
  BotDriver,
  ClientMessage,
  IceMatch,
  MAX_PLAYERS,
  MAX_ACTIONS_PER_SECOND,
  Mode,
  RateWindow,
  ServerMessage,
  TICK_HZ,
  cellAt,
  matchAchievements,
  pack,
  sanitizeRules,
  type MatchRules,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-ice-server';
import { randomInt } from 'node:crypto';
import { serverConfig } from '../config.js';
import { reportMatchResult, type MatchResult, type MatchResultPlayer, type RecordedMatch } from '../results.js';
import { RallyRoom, type RallyClient, type RallyCreateOptions } from './RallyRoom.js';
import { IceFloe, IcePlayer, IceState } from './schema/IceState.js';

/** What one player of a finished match is told; `recorded` is undefined for guests, whose message does not wait. */
export function iceResultFor(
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
 * +1 for a signed-in winner, `dunks` (best) the rivals every signed-in player sent under in this match.
 */
export function iceMatchResult(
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
          score: st.fish,
          achievements: matchAchievements(summary, st.id),
        } satisfies MatchResultPlayer,
      };
    });
  const dunks: Record<string, number> = {};
  for (const { sessionId, player } of seats) {
    const st = summary.standings.find((x) => x.id === sessionId)!;
    if (!player.guest && st.dunks > 0) dunks[player.userId] = st.dunks;
  }
  const winner = seats.find((s) => s.sessionId === summary.winner)?.player;
  const result: MatchResult = {
    ...base,
    winnerUserId: winner && !winner.guest ? winner.userId : null,
    durationSec: Math.round(summary.duration * 10) / 10,
    rounds: summary.rounds,
    leaderboardDeltas: winner && !winner.guest ? { wins: { [winner.userId]: 1 } } : {},
    leaderboardScores: Object.keys(dunks).length ? { dunks } : {},
    players: seats.map((s) => s.player),
    details: {
      winner: summary.standings.find((st) => st.id === summary.winner)?.name ?? null,
      players: Object.fromEntries(
        summary.standings.map((st) => [
          st.name,
          { bot: st.bot, fish: st.fish, dunks: st.dunks, dips: st.dips, own: st.own, rounds: st.rounds },
        ]),
      ),
    },
  };
  return { result, seats };
}

export interface IceCreateOptions extends RallyCreateOptions {
  /** Tests only (config `devRules`): shorter timers, the PRNG seed, how many bots to keep. */
  rules?: Partial<MatchRules>;
  seed?: number;
  bots?: number;
}

/**
 * Thin Ice (games/ice): saw the ice out from under each other, for up to six. All rules live in the engine-free
 * `IceMatch` (@rally/game-ice-server); this class is the Colyseus adapter: it checks what players do, runs the
 * bots, steps the match at a fixed `TICK_HZ`, mirrors it into the schema and reports each finished match.
 *
 * Every page walks ahead of what it last heard, so the state holds the walkers exactly as they are, and an action comes
 * with the frame its player's page did it in. Pages know the ice from its seed, the frame and the pieces that came off;
 * the cuts are not sent at all. What counts is what happened here.
 *
 * Quick-play rooms are topped up with bots to `BOT_FILL` players. Private rooms have none and wait for `start`.
 */
export class IceRoom extends RallyRoom<IceState> {
  override state = new IceState();
  override maxClients = MAX_PLAYERS;
  match = new IceMatch();
  bots = new BotDriver(this.match);

  private readonly actRate = new Map<string, RateWindow>();
  private matchStartedAt = new Date();
  private published = '';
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
    [ClientMessage.start]: () => {
      this.match.requestStart();
    },
    [ClientMessage.dev]: (_client: RallyClient, raw: unknown) => {
      if (this.devRules) this.devCommand(raw);
    },
  };

  protected override onGameCreate(options: IceCreateOptions) {
    this.devRules = serverConfig().devRules;
    const seed = this.devRules && typeof options.seed === 'number' ? options.seed >>> 0 : randomInt(2 ** 32);
    this.match = new IceMatch({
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
      `[ice ${this.roomId}] + ${client.auth?.username} (${client.auth?.guest ? 'guest' : client.auth?.userId})`,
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
    this.fillBots();
    this.sync();
    console.info(`[ice ${this.roomId}] - ${client.auth?.username}`);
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
   * none in private rooms. `joining` humans are about to take a seat. The bots with the fewest fish leave first.
   */
  private fillBots(joining = 0) {
    const players = [...this.match.players.values()];
    const humans = players.filter((c) => !c.bot).length + joining;
    const want = this.botTarget ?? (this.isPrivateRoom || humans === 0 ? 0 : Math.max(0, BOT_FILL - humans));
    const target = Math.min(want, Math.max(0, MAX_PLAYERS - humans));
    const bots = players.filter((c) => c.bot);
    if (bots.length > target) {
      bots.sort((a, b) => a.fish - b.fish);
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
    s.fish = m.rules.fish;
    s.dry = m.dry;
    if (m.ice) {
      const { field, frame } = m.ice;
      if (s.seed !== field.seed || s.floes.length > field.floes.length) s.floes.clear();
      s.seed = field.seed;
      s.goAt = field.goAt;
      for (const f of field.floes.slice(s.floes.length))
        s.floes.push(Object.assign(new IceFloe(), { at: f.at, by: f.by, cells: pack(f.cells) }));
      s.frame = frame;
    }
    s.winner = m.winner ?? '';
    for (const [id, p] of m.players) {
      let sp = s.players.get(id);
      if (!sp) s.players.set(id, (sp = new IcePlayer()));
      sp.name = p.name;
      sp.slot = p.slot;
      sp.fish = p.fish;
      sp.dunks = p.dunks;
      sp.dips = p.dips;
      sp.seq = p.seq;
      sp.place = p.place;
      sp.connected = p.connected;
      sp.bot = p.bot;
      sp.guest = p.bot ? false : (this.authOf(id)?.guest ?? true);
      const w = m.ice?.walker(id);
      sp.playing = !!w;
      if (!w) continue;
      const { x, z, vx, vz, dir, go, mode, until, floe } = w;
      Object.assign(sp, { x, z, vx, vz, dir, go, mode, until, floe });
    }
    for (const id of [...s.players.keys()]) if (!m.players.has(id)) s.players.delete(id);
  }

  /**
   * Report the match (fire and forget: the simulation never waits for Supabase) and send each human their `result`:
   * guests at once, signed-in players when the write answered.
   */
  private async finishMatch(summary: MatchSummary) {
    const { result, seats } = iceMatchResult(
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
      if (player.guest) this.sendResult(sessionId, iceResultFor(result.matchId, player, undefined));
    }
    if (seats.length === 0) return;
    const recorded = await reportMatchResult(result);
    for (const { sessionId, player } of seats) {
      if (!player.guest) this.sendResult(sessionId, iceResultFor(result.matchId, player, recorded));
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
    else if (c.cmd === 'place' || c.cmd === 'saw') {
      const p = [...this.match.players.values()].find((q) => q.name === c.name);
      const { ice } = this.match;
      const w = p && ice?.walker(p.id);
      if (!w || !ice) return;
      if (c.cmd === 'place') {
        const [x, z] = [num(c.x, w.x), num(c.z, w.z)];
        if (cellAt(x, z) < 0) return;
        Object.assign(w, { x: Math.fround(x), z: Math.fround(z), vx: 0, vz: 0, go: false, mode: Mode.walk });
        w.sawing = false;
      } else if (Array.isArray(c.from) && Array.isArray(c.to)) {
        const [x0, z0, x1, z1] = [...c.from, ...c.to].map((v) => Math.max(-20, Math.min(20, num(v, 0))));
        ice.field.saw(x0!, z0!, x1!, z1!, ice.frame, w.id);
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
