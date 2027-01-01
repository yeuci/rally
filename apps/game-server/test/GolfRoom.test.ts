import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  Green,
  HOLES,
  newBall,
  powerFor,
  type GolfStateView,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-golf-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { golfMatchResult, golfResultFor, type GolfRoom } from '../src/rooms/GolfRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { readyTime: 0.1, scoreTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as GolfStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('GolfRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('golf', { username, ...options });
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
    const a = await join('Alice', { rules: { readyTime: 60 } });
    const server = colyseus.getRoomById<GolfRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 4 && view(a.room).phase === 'ready', 'three bots and a hole');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, round, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, round, serverVersion },
      { gameId: 'golf', players: 1, maxPlayers: 8, phase: 'ready', bots: 3, round: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 10, 'the golf room came with server v10');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 2 && view(b.room).players.size === 4, 'one bot left');
    await waitFor(() => me(b.room).playing, 'he has a ball at once');
  });

  it('a putt happens in the step it is dated with, and a page can carry on from any patch', async () => {
    const a = await join('Alice', { bots: 0, rules: { readyTime: 0, hole: 0 } });
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play' && view(b.room).phase === 'play', 'playing');
    for (const bad of [null, 'x', { round: 1 }, { round: 1, seq: 1, at: 0, dx: 'a', dz: 0, power: 1 }])
      send(a.room, 'putt', bad);
    const at = view(a.room).step + 16;
    const start = { x: me(a.room).x, z: me(a.room).z };
    send(a.room, 'putt', { round: 1, seq: 1, at, dx: 0.1, dz: -1, power: 0.5 });
    await waitFor(() => me(b.room).playing && view(b.room).players.get(a.room.sessionId)!.seq === 1, 'Bob sees it');
    // Bob's page, from the first patch he got of it.
    const v = view(b.room);
    const green = new Green(HOLES[v.hole]!, v.cup);
    green.step = v.step;
    v.players.forEach((p, id) => {
      const { x, z, vx, vz, safeX, safeZ, strokes } = p;
      green.add({ ...newBall(id, [0, 0]), x, z, vx, vz, safeX, safeZ, strokes });
    });
    // Alice's page, which hit the ball herself.
    const mine = new Green(HOLES[v.hole]!, v.cup);
    mine.step = at;
    mine.add(newBall('a', [start.x, start.z]));
    mine.putt(mine.balls[0]!, { dx: 0.1, dz: -1, power: 0.5 });
    await waitFor(() => view(a.room).step > at + 90, 'a while later');
    const now = view(a.room);
    while (green.step < now.step) green.advance();
    while (mine.step < now.step) mine.advance();
    const there = me(a.room);
    for (const g of [green.ball(a.room.sessionId)!, mine.balls[0]!])
      assert.deepEqual([g.x, g.z, g.vx, g.vz], [there.x, there.z, there.vx, there.vz]);
    assert.ok(Math.hypot(there.x - start.x, there.z - start.z) > 1 && there.strokes === 1);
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
    await waitFor(() => view(a.room).phase === 'ready', 'started');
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
    const a = await join('Ann', { bots: 1, rules: { ...FAST, minPlayers: 3, rounds: 1, hole: 0 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    send(a.room, 'dev', { cmd: 'freeze', on: true });
    await waitFor(() => view(a.room).phase === 'play' && view(a.room).players.size === 3, 'playing');
    const [x, z] = HOLES[0]!.cups[view(a.room).cup]!;
    send(a.room, 'dev', { cmd: 'place', name: 'ann', x: x - 0.9, z });
    await waitFor(() => Math.abs(me(a.room).x - x + 0.9) < 1e-3, 'close to the cup');
    send(a.room, 'putt', { round: 1, seq: 1, at: 0, dx: 1, dz: 0, power: powerFor(1.1) });
    await waitFor(() => me(a.room).sunk && me(a.room).order === 1, 'in');
    send(a.room, 'dev', { cmd: 'timer', secs: 0.05, match: 7 });
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(view(a.room).timer > 10, 'a timer meant for another match changes nothing');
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
    // First in, with one putt, on the last hole.
    assert.deepEqual(r.leaderboardScores, { score: { [ANN]: 26 } });
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.deepEqual(ann.achievements, ['first_win', 'ace']);
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner, and late comers do not enter the score board', () => {
    const st = { bot: false, sunk: 3, firsts: 0, aces: 0, helped: 0, drowned: 0, late: false };
    const summary: MatchSummary = {
      match: 3,
      rounds: 6,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, points: 40, rounds: 4 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, points: 40, rounds: 6, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, points: 9, rounds: 6 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'golf', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = golfMatchResult(summary, base, (id) =>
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
    assert.deepEqual(golfResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: eight balls on the go', async () => {
    const a = await join('Alice', { bots: 7, rules: { readyTime: 0, hole: 7 } });
    await waitFor(() => view(a.room).players.size === 8 && view(a.room).phase === 'play', 'playing');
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
    const rate = bytes / ((performance.now() - t0) / 1000);
    conn.events.onmessage = orig;
    console.info(`      golf: ${(rate / 1024).toFixed(1)} KB/s per client with eight balls on the go`);
    assert.ok(rate > 0 && rate < 12 * 1024, `${rate} B/s`);
  });
});
