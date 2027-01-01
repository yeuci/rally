import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import { SnowReader, Street, type MatchSummary, type ResultMessage, type YardStateView } from '@rally/game-yard-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { yardMatchResult, yardResultFor, type YardRoom } from '../src/rooms/YardRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { readyTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as YardStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('YardRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('yard', { username, ...options });
    opened.push(room);
    const got: ResultMessage[] = [];
    room.onMessage('result', (m: ResultMessage) => got.push(m));
    const letters: Uint8Array[] = [];
    room.onMessage('snow', (b: Uint8Array) => letters.push(Uint8Array.from(b)));
    await room.waitForInitialState();
    send(room, 'profile', { username });
    return { room, results: got, letters };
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
    const server = colyseus.getRoomById<YardRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 4 && view(a.room).phase === 'ready', 'three bots and a street');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, match, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, match, serverVersion },
      { gameId: 'yard', players: 1, maxPlayers: 6, phase: 'ready', bots: 3, match: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 14, 'the yard room came with server v14');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 2 && view(b.room).players.size === 4, 'one bot left');
    await waitFor(() => me(b.room).playing, 'he has its garden at once');
    assert.equal(view(b.room).gardens, 4);
  });

  it('snow and ploughs arrive together, and a page that carries on from there gets what the server gets', async () => {
    const a = await join('Alice', { bots: 0, rules: { readyTime: 0, seed: 5 } });
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play' && view(b.room).phase === 'play', 'playing');
    for (const bad of [null, 'x', { match: 1 }, { match: 1, seq: 1, at: 0, kind: 'steer', dir: 'a', go: true }])
      send(a.room, 'act', bad);
    a.letters.length = 0;
    send(a.room, 'snow');
    await waitFor(() => a.letters.some((l) => l[0] === 1), 'all of the snow');
    const v = view(a.room);
    const sky = { seed: v.seed, gardens: v.gardens, goAt: v.goAt, stormAt: v.stormAt };
    const reader = new SnowReader(sky);
    const read = () => {
      for (const l of a.letters.splice(0)) if (reader.frame >= 0 || l[0] === 1) assert.ok(reader.read(l), 'in order');
    };
    read();
    await waitFor(() => (read(), reader.frame === v.frame), 'snow and state of one frame');

    const at = v.frame + 14;
    send(a.room, 'act', { match: 1, seq: 1, at, kind: 'steer', dir: (me(a.room).head + 90) & 1023, go: true });
    const mine = new Street(v.seed, v.gardens, v.goAt, { page: true });
    (mine as { stormAt: number }).stormAt = v.stormAt;
    mine.snow.copyFrom(reader.snow);
    mine.frame = reader.frame;
    v.players.forEach((p, id) => {
      const { garden, x, z, v: speed, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt } = p;
      mine.add({ id, garden, x, z, v: speed, head, want, go, heaveAt, hx, hz, flying, stuckAt, salt });
    });
    const p = mine.plough(a.room.sessionId)!;
    while (mine.frame < at) mine.advance();
    mine.act(p, { kind: 'steer', dir: (p.head + 90) & 1023, go: true });
    await waitFor(() => (read(), v.frame > at + 40 && reader.frame === v.frame), 'a while later');
    while (mine.frame < v.frame) mine.advance();
    const there = me(a.room);
    assert.deepEqual([p.x, p.z, p.v, p.head], [there.x, there.z, there.v, there.head]);
    assert.ok(p.v > 1);
    assert.deepEqual(mine.snow.h, reader.snow.h);
    assert.ok(Math.hypot(p.x - p.hx, 0) >= 0);

    // And over the fence with it.
    await waitFor(() => view(a.room).players.get(a.room.sessionId)!.seq === 1, 'dealt with');
    send(a.room, 'dev', { cmd: 'depth', name: 'guest-Alice', units: 40 });
    send(a.room, 'dev', { cmd: 'place', name: 'guest-Alice', x: 0, z: me(a.room).garden === 0 ? 5 : -5, head: 0 });
    send(a.room, 'act', { match: 1, seq: 2, at: 0, kind: 'heave' });
    await waitFor(() => me(a.room).flying > 200, 'in the air');
    await waitFor(() => me(a.room).flying === 0, 'and down');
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
    send(a.room, 'dev', { cmd: 'depth', name: 'ann', units: 0 });
    await new Promise((res) => setTimeout(res, 120));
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
    assert.deepEqual(r.leaderboardScores, {}, 'she has not moved any');
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.deepEqual(ann.achievements, ['first_win', 'spotless']);
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner; what was dumped goes on a board of its own', () => {
    const st = { bot: false, whole: true, buried: 1, dug: 0, sacks: 2, behind: false };
    const summary: MatchSummary = {
      match: 3,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, depth: 4.2, sent: 512 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, depth: 4.2, sent: 90, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, depth: 13, sent: 0 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'yard', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = yardMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 1, 120.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, { dumped: { [ANN]: 512 } }]);
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest, s.player.placement]),
      [
        ['s1', false, 1],
        ['s2', true, 3],
      ],
    );
    assert.deepEqual(yardResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: six on the street', async () => {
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
    console.info(`      yard: ${(rate / 1024).toFixed(1)} KB/s per client with six on the street`);
    assert.ok(rate > 0 && rate < 16 * 1024, `${rate} B/s`);
  });
});
