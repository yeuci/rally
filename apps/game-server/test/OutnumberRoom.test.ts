import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  type FxBatch,
  type FxEvent,
  type MatchSummary,
  type ResultMessage,
  type Standing,
  type OutnumberStateView,
} from '@rally/game-outnumber-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { outnumberMatchResult, outnumberResultFor, type OutnumberRoom } from '../src/rooms/OutnumberRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { countdownTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as OutnumberStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('OutnumberRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('outnumber', { username, ...options });
    opened.push(room);
    const fx: FxEvent[] = [];
    const got: ResultMessage[] = [];
    room.onMessage('fx', (b: FxBatch) => fx.push(...b.e));
    room.onMessage('result', (m: ResultMessage) => got.push(m));
    await room.waitForInitialState();
    send(room, 'profile', { username });
    return { room, fx, results: got };
  }
  const token = (sub: string) =>
    new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(sub)
      .setAudience('authenticated')
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(secret));

  it('quick play fills up with bots, and they leave as humans join', async () => {
    const a = await join('Alice', { rules: { ...FAST, countdownTime: 30 } });
    const server = colyseus.getRoomById<OutnumberRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 6 && view(a.room).phase === 'countdown', 'five bots');
    assert.equal(server.botCount, 5);
    await waitFor(() => view(a.room).strays.size === server.match.strays.size, 'the strays are out');
    assert.ok(server.match.strays.size > 10);
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, serverVersion },
      { gameId: 'outnumber', players: 1, maxPlayers: 8, phase: 'countdown', bots: 5, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 7, 'the outnumber room came with server v7');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => view(a.room).players.size === 6 && server.botCount === 4, 'a bot made room for Bob');
  });

  it('validates inputs, acks them, and an eaten stray shows in the number for everyone', async () => {
    const a = await join('Alice', { rules: FAST, bots: 1 });
    const server = colyseus.getRoomById<OutnumberRoom>(a.room.roomId);
    server.bots.frozen = true;
    await waitFor(() => view(a.room).phase === 'play', 'playing');
    send(a.room, 'input', { x: 9, y: 0, d: 0, s: 1 });
    await waitFor(() => me(a.room).ack === 1, 'ack');
    assert.deepEqual(server.match.players.get(a.room.sessionId)!.input, { x: 1, y: 0, d: 0 }, 'clamped');
    const bad = [null, 'x', { x: 'a', y: 0, d: 0, s: 2 }, { x: 0, y: 0, d: 999, s: 2 }, { x: 0, y: 0, d: 0, s: 1 }];
    for (const b of bad) send(a.room, 'input', b);
    send(a.room, 'input', { x: 0, y: 0, d: 1, s: 3 });
    await waitFor(() => me(a.room).ack === 3, 'garbage and stale dropped');
    await waitFor(() => a.fx.some((e) => e.k === 'dash') && me(a.room).cd > 0, 'the dash');
    const prey = [...server.match.strays.values()].find((s) => s.kind === 0)!;
    const before = me(a.room).n;
    send(a.room, 'dev', { cmd: 'place', x: prey.x, y: prey.y });
    await waitFor(() => a.fx.some((e) => e.k === 'eat' && e.p === -1 && e.by === me(a.room).slot), 'eaten');
    await waitFor(() => me(a.room).n > before, 'the number grew');
    assert.equal(view(a.room).strays.get(String(prey.id)), undefined);
  });

  it('a reloaded page counts its inputs from 1 again and still steers', async () => {
    const a = await join('Alice', { rules: FAST, bots: 1 });
    const server = colyseus.getRoomById<OutnumberRoom>(a.room.roomId);
    send(a.room, 'input', { x: 1, y: 0, d: 0, s: 300 });
    await waitFor(() => server.match.players.get(a.room.sessionId)!.input.x === 1, 'steering');
    a.room.reconnection.enabled = false;
    const token = a.room.reconnectionToken;
    await a.room.leave(false);
    await waitFor(() => !server.match.players.get(a.room.sessionId)!.connected, 'dropped');
    const back = await colyseus.sdk.reconnect(token);
    opened.push(back);
    back.onMessage('*', () => {});
    await waitFor(() => server.match.players.get(a.room.sessionId)!.connected, 'back in the same seat');
    send(back, 'input', { x: -1, y: 0, d: 0, s: 1 });
    await waitFor(() => server.match.players.get(a.room.sessionId)!.input.x === -1, 'steering again');
  });

  it('people who join a running match do not take its bots away; they go once it is over', async () => {
    const a = await join('Alice', { rules: { countdownTime: 0.1 } });
    const server = colyseus.getRoomById<OutnumberRoom>(a.room.roomId);
    server.bots.frozen = true;
    await waitFor(() => server.match.phase === 'play', 'running');
    assert.equal(server.botCount, 6 - 1);
    for (const name of ['Bob', 'Cat', 'Dan']) await join(name);
    assert.equal(server.match.players.size, 8);
    assert.equal(server.botCount, Math.min(6 - 1, 4), 'only bots whose seats are needed leave');
    assert.equal(server.match.phase, 'play');
    server.match.phase = 'over';
    server.match.timer = 0.01;
    await waitFor(() => server.match.phase === 'countdown', 'the next match');
    assert.equal(server.botCount, Math.max(0, 6 - 4));
  });

  it('a private room waits for Start with a code, without bots', async () => {
    const a = await join('Alice', { private: true, rules: FAST });
    const server = colyseus.getRoomById<OutnumberRoom>(a.room.roomId);
    assert.match(view(a.room).code, /^[A-Z0-9]{6}$/);
    const b = await colyseus.sdk.joinById(a.room.roomId, { username: 'Bob', code: view(a.room).code });
    opened.push(b);
    b.onMessage('*', () => {});
    await waitFor(() => view(a.room).players.size === 2, 'Bob is in');
    assert.equal(view(a.room).phase, 'waiting');
    assert.equal(server.botCount, 0);
    send(b, 'start');
    await waitFor(() => view(a.room).phase === 'play', 'started');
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
    const a = await join('Ann', { rules: FAST, bots: 0 });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play', 'playing');
    send(b.room, 'dev', { cmd: 'place', x: 0, y: 0, n: 60 });
    send(a.room, 'dev', { cmd: 'place', x: 0, y: 0.2, n: 80 });
    await waitFor(() => view(a.room).phase === 'over', '80 + 30 is past the goal', 8000);
    assert.equal(view(a.room).winner, a.room.sessionId);
    await waitFor(() => a.results.length === 1 && b.results.length === 1, 'both told');
    assert.deepEqual(b.results[0], {
      matchId: `${a.room.roomId}:1`,
      recorded: false,
      reason: 'guest',
    });
    assert.equal(a.results[0]!.recorded, true);
    const r = results[0]!;
    assert.equal(r.winnerUserId, ANN);
    assert.deepEqual(r.leaderboardDeltas, { wins: { [ANN]: 1 } });
    assert.deepEqual(r.leaderboardScores, { streak: { [ANN]: 1 } });
    assert.ok(r.players.find((p) => p.userId === ANN)!.achievements!.includes('century'));
    await waitFor(() => view(a.room).match === 2, 'the next match');
  });

  it('results leave bots out, and a bot winner means no winner', () => {
    const st = (id: string, bot: boolean, placement: number): Standing => ({
      id,
      name: id,
      bot,
      placement,
      number: 50,
      bites: 3,
      deaths: 1,
      bestRun: 2,
      dashBites: 0,
      payback: false,
    });
    const summary: MatchSummary = {
      match: 3,
      winner: 'bot:1',
      reason: 'goal',
      duration: 44.44,
      standings: [st('bot:1', true, 1), st('s1', false, 2)],
    };
    const base = { matchId: 'r:3', gameId: 'outnumber', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = outnumberMatchResult(summary, base, () => ({ userId: ANN, guest: false }));
    assert.equal(result.winnerUserId, null);
    assert.deepEqual(result.leaderboardDeltas, {});
    assert.deepEqual(result.leaderboardScores, { streak: { [ANN]: 2 } });
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.placement]),
      [['s1', 2]],
    );
    assert.deepEqual(outnumberResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: eight players and the strays', async () => {
    const a = await join('Alice', { rules: FAST, bots: 7 });
    await waitFor(() => view(a.room).phase === 'play' && view(a.room).players.size === 8, 'eight players');
    let bytes = 0;
    const conn = (a.room as unknown as { connection: { events: { onmessage: (e: { data: ArrayBuffer }) => void } } })
      .connection;
    const orig = conn.events.onmessage;
    conn.events.onmessage = (e) => {
      bytes += e.data.byteLength;
      orig(e);
    };
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 1500));
    const rate = bytes / ((performance.now() - t0) / 1000);
    conn.events.onmessage = orig;
    console.info(`      outnumber: ${(rate / 1024).toFixed(1)} KB/s per client with 8 players`);
    assert.ok(rate > 0 && rate < 8 * 1024, `${rate} B/s`);
  });
});
