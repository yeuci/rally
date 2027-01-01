import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  Square,
  newRunner,
  type MatchSummary,
  type ResultMessage,
  type ScarfStateView,
} from '@rally/game-scarf-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { scarfMatchResult, scarfResultFor, type ScarfRoom } from '../src/rooms/ScarfRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { readyTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as ScarfStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('ScarfRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('scarf', { username, ...options });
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
    const server = colyseus.getRoomById<ScarfRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 5 && view(a.room).phase === 'ready', 'four bots and a square');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, match, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, match, serverVersion },
      { gameId: 'scarf', players: 1, maxPlayers: 6, phase: 'ready', bots: 4, match: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 13, 'the scarf room came with server v13');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 3 && view(b.room).players.size === 5, 'one bot left');
    await waitFor(() => me(b.room).playing, 'he is on the square at once');
  });

  it('a step happens in the frame it is dated with, a page runs on from any patch, and an end is caught', async () => {
    const a = await join('Alice', { bots: 0, rules: { readyTime: 0, seed: 5 } });
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play' && view(b.room).phase === 'play', 'playing');
    for (const bad of [null, 'x', { match: 1 }, { match: 1, seq: 1, at: 0, kind: 'steer', dir: 'a', go: true }])
      send(a.room, 'act', bad);
    send(a.room, 'dev', { cmd: 'place', name: 'guest-Alice', x: -3, z: 3.2 });
    await waitFor(() => Math.abs(me(a.room).z - 3.2) < 1e-3, 'there');
    const at = view(a.room).frame + 16;
    send(a.room, 'act', { match: 1, seq: 1, at, kind: 'steer', dir: 2, go: true });
    send(a.room, 'act', { match: 1, seq: 2, at, kind: 'dash' });
    await waitFor(() => view(b.room).players.get(a.room.sessionId)!.seq === 2, 'Bob sees it');
    const v = view(a.room);
    const mine = new Square(v.seed, v.goAt, true);
    mine.frame = at;
    mine.add(newRunner('a', -3, 3.2, me(a.room).dir));
    mine.act(mine.runners[0]!, { kind: 'steer', dir: 2, go: true });
    mine.act(mine.runners[0]!, { kind: 'dash' });
    await waitFor(() => view(a.room).frame > at + 30, 'a while later');
    while (mine.frame < view(a.room).frame) mine.advance();
    const [c, there] = [mine.runners[0]!, me(a.room)];
    // Wool on the way makes it a little heavier.
    if (there.length === c.length) assert.deepEqual([c.x, c.z, c.vx, c.vz], [there.x, there.z, there.vx, there.vz]);
    assert.equal(there.dashAt, at);
    send(a.room, 'act', { match: 1, seq: 3, at: 0, kind: 'steer', dir: 2, go: false });
    send(b.room, 'dev', { cmd: 'length', name: 'guest-Bob', metres: 12 });
    send(b.room, 'dev', { cmd: 'place', name: 'guest-Bob', x: 3.5, z: 11 });
    const end = () => me(b.room);
    // Where it was before he was put there is still known for a moment.
    await waitFor(() => Math.hypot(end().ex - 3.5, end().ez + 1) < 0.5, 'the end of it is known');
    send(a.room, 'dev', { cmd: 'place', name: 'guest-Alice', x: me(b.room).ex, z: me(b.room).ez });
    await waitFor(() => me(a.room).prey === b.room.sessionId && me(b.room).thief === a.room.sessionId, 'caught');
    await waitFor(() => me(b.room).length < 11 && me(a.room).length > 5.5, 'unravelling');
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
    const a = await join('Ann', { bots: 1, rules: { ...FAST, minPlayers: 3, seed: 5 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    send(a.room, 'dev', { cmd: 'freeze', on: true });
    await waitFor(() => view(a.room).phase === 'play' && view(a.room).players.size === 3, 'playing');
    send(a.room, 'dev', { cmd: 'timer', secs: 30, match: 7 });
    await new Promise((res) => setTimeout(res, 120));
    assert.ok(view(a.room).timer > 40, 'a timer meant for another match changes nothing');
    send(a.room, 'dev', { cmd: 'length', name: 'ann', metres: 41 });
    await waitFor(() => me(a.room).length === 41, 'a long one');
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
    assert.deepEqual(r.leaderboardScores, { length: { [ANN]: 410 } });
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.deepEqual(ann.achievements, ['first_win', 'not_a_stitch', 'long_story']);
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner; the length goes on a board of its own', () => {
    const st = {
      bot: false,
      whole: true,
      stolen: 4,
      catches: 2,
      lost: 1,
      shaken: 1,
      longest: 20,
      gold: 0,
      behind: false,
    };
    const summary: MatchSummary = {
      match: 3,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, length: 18.2 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, length: 18.2, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, length: 3 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'scarf', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = scarfMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 1, 120.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, { length: { [ANN]: 182 } }]);
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest, s.player.placement]),
      [
        ['s1', false, 1],
        ['s2', true, 3],
      ],
    );
    assert.deepEqual(scarfResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: six on the square', async () => {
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
    console.info(`      scarf: ${(rate / 1024).toFixed(1)} KB/s per client with six on the square`);
    assert.ok(rate > 0 && rate < 12 * 1024, `${rate} B/s`);
  });
});
