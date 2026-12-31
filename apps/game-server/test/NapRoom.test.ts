import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  Board,
  Pen,
  decodeLine,
  encodeLine,
  stageAt,
  type MatchSummary,
  type ResultMessage,
  type NapStateView,
} from '@rally/game-nap-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { napMatchResult, napResultFor, type NapRoom } from '../src/rooms/NapRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { drawTime: 0.6, swarmTime: 0.5, scoreTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as NapStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

/** The stage's own line, as the finger would draw it. */
function hint(v: NapStateView): string {
  const stage = stageAt(v.stage, v.mirror);
  const pen = new Pen(stage, v.ink);
  for (const [x, y] of stage.hint) pen.to({ x, y });
  return encodeLine(pen.points);
}

describe('NapRoom', () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let results: MatchResult[] = [];
  let answer: (m: MatchResult) => RecordedMatch | null = () => null;
  let restoreSink: ReturnType<typeof setMatchResultSink>;
  let opened: { leave(consented?: boolean): Promise<unknown> }[] = [];

  before(async () => {
    colyseus = await testServer();
    restoreSink = setMatchResultSink((r) => {
      results.push(r);
      return answer(r);
    });
  });
  after(async () => {
    setMatchResultSink(restoreSink);
    await colyseus.cleanup();
  });
  beforeEach(async () => {
    results = [];
    opened = [];
    answer = () => null;
    RallyRoom.configureAuth(null);
    resetRateLimits();
    colyseus.sdk.auth.token = '';
    await colyseus.cleanup();
  });
  afterEach(async () => {
    await Promise.all(opened.map((r) => r.leave(true).catch(() => {})));
    RallyRoom.configureAuth(null);
    colyseus.sdk.auth.token = '';
  });

  async function join(username: string, options: Record<string, unknown> = {}) {
    const room = await colyseus.sdk.joinOrCreate('nap', { username, ...options });
    opened.push(room);
    const got: ResultMessage[] = [];
    room.onMessage('result', (m: ResultMessage) => got.push(m));
    await room.waitForInitialState();
    send(room, 'profile', { username });
    return { room, results: got };
  }
  const token = (sub: string) =>
    new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(secret));

  it('quick play fills up with bots, and one makes way for a friend', async () => {
    const a = await join('Alice', { rules: { drawTime: 60 } });
    const server = colyseus.getRoomById<NapRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 4 && view(a.room).phase === 'draw', 'three bots and a round');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, round, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, round, serverVersion },
      { gameId: 'nap', players: 1, maxPlayers: 8, phase: 'draw', bots: 3, round: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 9, 'the nap room came with server v9');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 2 && view(b.room).players.size === 4, 'one bot left');
    assert.equal(me(b.room).playing, true, 'he can draw at once');
  });

  it('a line stays secret until the swarm; then every page can replay the board the server judged', async () => {
    const a = await join('Alice', { bots: 0, rules: { drawTime: 60, swarmTime: 3.5, scoreTime: 60, stage: 0 } });
    const b = await join('Bob');
    const server = colyseus.getRoomById<NapRoom>(a.room.roomId);
    await waitFor(() => view(a.room).phase === 'draw' && view(b.room).phase === 'draw', 'drawing');
    for (const bad of [null, 'x', { round: 1 }, { round: 1, line: 'junk' }, { round: 2, line: hint(view(a.room)) }]) {
      send(a.room, 'draw', bad);
    }
    send(a.room, 'ready', { round: 1, ready: true });
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(!me(a.room).drawn && !me(a.room).ready, 'garbage drawn, nothing done');
    const line = hint(view(a.room));
    send(a.room, 'draw', { round: 1, line });
    await waitFor(() => view(b.room).players.get(a.room.sessionId)!.drawn, 'Bob sees that she drew');
    assert.equal(view(b.room).players.get(a.room.sessionId)!.line, '', 'but not what');
    assert.equal(view(b.room).seed, 0);
    send(b.room, 'draw', { round: 1, line: '-400,900;-400,920;-400,940;-400,960' });
    send(a.room, 'ready', { round: 1, ready: true });
    send(b.room, 'ready', { round: 1, ready: true });
    await waitFor(() => view(b.room).phase === 'swarm', 'both done: the swarm');
    const v = view(b.room);
    assert.equal(v.players.get(a.room.sessionId)!.line, line);
    const boards = [a, b].map(({ room }) => {
      const p = v.players.get(room.sessionId)!;
      const board = new Board(stageAt(v.stage, v.mirror), decodeLine(p.line), v.seed);
      while (board.asleep && board.steps < v.swarmSteps) board.step();
      return board.woke;
    });
    await waitFor(() => view(b.room).phase === 'score', 'over', 10_000);
    assert.deepEqual(
      [a, b].map(({ room }) => view(b.room).players.get(room.sessionId)!.woke),
      boards,
      'the same step on both sides',
    );
    assert.equal(boards[0], -1);
    assert.ok(boards[1]! > 0 && me(a.room).points > 100 && me(b.room).points < 40);
    assert.equal(server.match.players.get(a.room.sessionId)!.board!.woke, -1);
  });

  it('a private room waits for Start and has no bots', async () => {
    const a = await join('Alice', { private: true });
    assert.match(view(a.room).code, /^[A-Z0-9]{6}$/);
    send(a.room, 'start');
    const b = await colyseus.sdk.joinById(a.room.roomId, { username: 'Bob', code: view(a.room).code });
    opened.push(b);
    b.onMessage('*', () => {});
    await waitFor(() => view(a.room).players.size === 2, 'Bob is in');
    assert.equal(view(a.room).phase, 'waiting');
    send(b, 'start');
    await waitFor(() => view(a.room).phase === 'draw', 'started');
    assert.equal(view(a.room).players.size, 2);
  });

  it('plays a match to the end: signed-in results on both boards, guests are told to sign in, the next one starts', async () => {
    RallyRoom.configureAuth(
      createAuthenticator({
        jwtSecret: secret,
        allowGuests: true,
        profiles: async () => ({ username: 'ann', avatarUrl: null }),
      }),
    );
    answer = (m) =>
      ({
        duplicate: false,
        players: Object.fromEntries(
          m.players
            .filter((p) => !p.guest)
            .map((p) => [p.userId, { wins: 1, losses: 0, boards: { wins: { score: 1, rank: 1 } }, unlocked: [] }]),
        ),
      }) as unknown as RecordedMatch;
    colyseus.sdk.auth.token = await token(ANN);
    const a = await join('Ann', { bots: 1, rules: { ...FAST, swarmTime: 3.5, rounds: 1, stage: 0, drawTime: 60 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    send(a.room, 'dev', { cmd: 'freeze', on: true });
    await waitFor(() => view(a.room).phase === 'draw' && view(a.room).players.size === 3, 'drawing');
    send(a.room, 'draw', { round: 1, line: hint(view(a.room)) });
    send(a.room, 'dev', { cmd: 'timer', secs: 0.05, match: 7 });
    await waitFor(() => me(a.room).drawn, 'drawn');
    assert.ok(view(a.room).timer > 30, 'a timer meant for another match changes nothing');
    send(a.room, 'dev', { cmd: 'timer', secs: 0.05 });
    await waitFor(() => view(a.room).phase === 'over', 'the end', 14_000);
    assert.equal(view(a.room).winner, a.room.sessionId);
    await waitFor(() => a.results.length === 1 && b.results.length === 1, 'both told');
    assert.deepEqual(b.results[0], { matchId: `${a.room.roomId}:1`, recorded: false, reason: 'guest' });
    assert.equal(a.results[0]!.recorded, true);
    const r = results[0]!;
    assert.equal(r.players.length, 2, 'the bot is left out');
    assert.equal(r.winnerUserId, ANN);
    assert.deepEqual(r.leaderboardDeltas, { wins: { [ANN]: 1 } });
    assert.deepEqual(r.leaderboardScores, { score: { [ANN]: me(a.room).points } });
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.ok(ann.achievements!.includes('first_win') && ann.achievements!.includes('sole_snorer'));
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner, and late comers do not enter the score board', () => {
    const st = { bot: false, slept: 3, bestRow: 2, thrifty: false, acorns: false, hard: false, alone: false };
    const summary: MatchSummary = {
      match: 3,
      rounds: 6,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, points: 400, rounds: 4 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, points: 400, rounds: 6, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, points: 90, rounds: 6 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'nap', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = napMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 6, 120.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, {}]);
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest, s.player.placement]),
      [
        ['s1', false, 1],
        ['s2', true, 3],
      ],
    );
    assert.deepEqual(napResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: eight boards in the swarm', async () => {
    const a = await join('Alice', { bots: 7, rules: { drawTime: 2.5 } });
    await waitFor(() => view(a.room).players.size === 8 && view(a.room).phase === 'draw', 'drawing');
    let bytes = 0;
    const conn = (a.room as unknown as { connection: { events: { onmessage: (e: { data: ArrayBuffer }) => void } } })
      .connection;
    const orig = conn.events.onmessage;
    conn.events.onmessage = (e) => {
      bytes += e.data.byteLength;
      orig(e);
    };
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 3500));
    assert.equal(view(a.room).phase, 'swarm');
    const rate = bytes / ((performance.now() - t0) / 1000);
    conn.events.onmessage = orig;
    console.info(`      nap: ${(rate / 1024).toFixed(1)} KB/s per client over a draw and a swarm of eight boards`);
    assert.ok(rate > 0 && rate < 6 * 1024, `${rate} B/s`);
  });
});
