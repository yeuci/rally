import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  Stairs,
  TOP,
  leapFrames,
  newClimber,
  type MatchSummary,
  type ResultMessage,
  type StairsStateView,
} from '@rally/game-stairs-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { stairsMatchResult, stairsResultFor, type StairsRoom } from '../src/rooms/StairsRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { readyTime: 0.1, scoreTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as StairsStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('StairsRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('stairs', { username, ...options });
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
    const server = colyseus.getRoomById<StairsRoom>(a.room.roomId);
    await waitFor(
      () => view(a.room).players.size === 4 && view(a.room).phase === 'ready',
      'three bots and a staircase',
    );
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, round, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, round, serverVersion },
      { gameId: 'stairs', players: 1, maxPlayers: 6, phase: 'ready', bots: 3, round: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 11, 'the stairs room came with server v11');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 2 && view(b.room).players.size === 4, 'one bot left');
    await waitFor(() => me(b.room).playing, 'he is on the stairs at once');
  });

  it('a leap happens in the frame it is dated with, and a page can carry on from any patch', async () => {
    const a = await join('Alice', { bots: 0, rules: { readyTime: 0, seed: 5 } });
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play' && view(b.room).phase === 'play', 'playing');
    for (const bad of [null, 'x', { round: 1 }, { round: 1, seq: 1, at: 0, kind: 'leap', n: 'a', dx: 0 }])
      send(a.room, 'act', bad);
    const at = view(a.room).frame + 16;
    const x = me(a.room).x;
    send(a.room, 'act', { round: 1, seq: 1, at, kind: 'leap', n: 3, dx: 0.4 });
    await waitFor(() => view(b.room).players.get(a.room.sessionId)!.seq === 1, 'Bob sees it');
    // Bob's page, from the first patch he got of it.
    const v = view(b.room);
    const page = new Stairs(v.seed, v.round, v.goAt);
    Object.assign(page, { frame: v.frame, washed: v.washed, waveAt: v.waveAt });
    v.players.forEach((p, id) => {
      const { s, x: px, mode, until, to, tx, n, held, falls, leaps } = p;
      const of = { s, x: px, mode, until, to, tx, n, held, falls, leaps };
      page.add(Object.assign(newClimber(id, 0), of));
    });
    // Alice's page, which leapt in that frame itself.
    const mine = new Stairs(v.seed, v.round, v.goAt);
    Object.assign(mine, { frame: at, washed: v.washed, waveAt: v.waveAt });
    mine.add(newClimber('a', x));
    mine.act(mine.climbers[0]!, { kind: 'leap', n: 3, dx: 0.4 });
    assert.equal(mine.climbers[0]!.until, at + leapFrames(3));
    await waitFor(() => view(a.room).frame > at + 90, 'a while later');
    const now = view(a.room);
    while (page.frame < now.frame) page.advance();
    while (mine.frame < now.frame) mine.advance();
    const there = me(a.room);
    for (const c of [page.climber(a.room.sessionId)!, mine.climbers[0]!])
      assert.deepEqual([c.s, c.x, c.mode, c.falls], [there.s, there.x, there.mode, there.falls]);
    assert.equal(there.leaps, 1);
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
    const a = await join('Ann', { bots: 1, rules: { ...FAST, minPlayers: 3, bells: 1, seed: 5 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    send(a.room, 'dev', { cmd: 'freeze', on: true });
    await waitFor(() => view(a.room).phase === 'play' && view(a.room).players.size === 3, 'playing');
    send(a.room, 'dev', { cmd: 'timer', secs: 30, match: 7 });
    await new Promise((res) => setTimeout(res, 120));
    assert.ok(view(a.room).timer > 40, 'a timer meant for another match changes nothing');
    send(a.room, 'dev', { cmd: 'place', name: 'ann', s: TOP - 1, x: 0 });
    await waitFor(() => me(a.room).s === TOP - 1, 'close to the bell');
    send(a.room, 'act', { round: 1, seq: 1, at: 0, kind: 'leap', n: 1, dx: 0 });
    await waitFor(() => view(a.room).ringer === a.room.sessionId, 'rung');
    await waitFor(() => view(a.room).phase === 'over', 'the end', 14_000);
    assert.equal(view(a.room).winner, a.room.sessionId);
    await waitFor(() => a.results.length === 1 && b.results.length === 1, 'both told');
    assert.deepEqual(b.results[0], { matchId: `${a.room.roomId}:1`, recorded: false, reason: 'guest' });
    assert.equal(a.results[0]!.recorded, true);
    const r = results[0]!;
    assert.equal(r.players.length, 2, 'the bot is left out');
    assert.equal(r.winnerUserId, ANN);
    assert.deepEqual(r.leaderboardDeltas, { wins: { [ANN]: 1 } });
    const { climb } = r.leaderboardScores as { climb: Record<string, number> };
    assert.deepEqual(Object.keys(climb), [ANN]);
    assert.ok(climb[ANN]! > 100 && climb[ANN]! < 12_000 && Number.isInteger(climb[ANN]), `${climb[ANN]} ms`);
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.deepEqual(ann.achievements, ['first_win', 'squeaky_clean', 'express']);
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner; only those who rang have a time', () => {
    const st = { bot: false, climbed: 90, falls: 2, swept: 0, strike: 0, caught: 0, clean: false, comeback: false };
    const summary: MatchSummary = {
      match: 3,
      rounds: 6,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, bells: 2, rounds: 4, fastest: 14.0333 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, bells: 2, rounds: 6, fastest: 11, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, bells: 0, rounds: 6, fastest: 0 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'stairs', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = stairsMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 6, 120.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, { climb: { [ANN]: 14033 } }]);
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest, s.player.placement]),
      [
        ['s1', false, 1],
        ['s2', true, 3],
      ],
    );
    assert.deepEqual(stairsResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: six on the stairs', async () => {
    const a = await join('Alice', { bots: 5, rules: { readyTime: 0 } });
    await waitFor(() => view(a.room).players.size === 6 && view(a.room).phase === 'play', 'playing');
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
    console.info(`      stairs: ${(rate / 1024).toFixed(1)} KB/s per client with six on the stairs`);
    assert.ok(rate > 0 && rate < 12 * 1024, `${rate} B/s`);
  });
});
