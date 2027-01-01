import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  Field,
  Ice,
  newWalker,
  unpack,
  type IceStateView,
  type MatchSummary,
  type ResultMessage,
} from '@rally/game-ice-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { iceMatchResult, iceResultFor, type IceRoom } from '../src/rooms/IceRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a match fits in a test. */
const FAST = { readyTime: 0.1, scoreTime: 0.1, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as IceStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('IceRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('ice', { username, ...options });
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
    const server = colyseus.getRoomById<IceRoom>(a.room.roomId);
    await waitFor(() => view(a.room).players.size === 4 && view(a.room).phase === 'ready', 'three bots and fresh ice');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, bots, round, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, bots, round, serverVersion },
      { gameId: 'ice', players: 1, maxPlayers: 6, phase: 'ready', bots: 3, round: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 12, 'the ice room came with server v12');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => server.botCount === 2 && view(b.room).players.size === 4, 'one bot left');
    await waitFor(() => me(b.room).playing, 'he is on the ice at once: it has not begun');
  });

  it('a step happens in the frame it is dated with, and a page can carry on from any patch', async () => {
    const a = await join('Alice', { bots: 0, rules: { readyTime: 0, seed: 5 } });
    const b = await join('Bob');
    await waitFor(() => view(a.room).phase === 'play' && view(b.room).phase === 'play', 'playing');
    for (const bad of [null, 'x', { round: 1 }, { round: 1, seq: 1, at: 0, kind: 'steer', dir: 'a', go: true }])
      send(a.room, 'act', bad);
    const at = view(a.room).frame + 16;
    const { x, z } = me(a.room);
    const v = view(a.room);
    // Towards the middle and past it.
    const dir = (me(a.room).dir + 32) % 64;
    send(a.room, 'act', { round: 1, seq: 1, at, kind: 'steer', dir, go: true });
    await waitFor(() => view(b.room).players.get(a.room.sessionId)!.seq === 1, 'Bob sees it');
    const mine = new Ice(new Field(v.seed, v.goAt), true);
    mine.frame = at;
    mine.add(newWalker('a', x, z, 0));
    mine.act(mine.walkers[0]!, { kind: 'steer', dir, go: true });
    await waitFor(() => view(a.room).frame > at + 30, 'a while later');
    while (mine.frame < view(a.room).frame) mine.advance();
    const [c, there] = [mine.walkers[0]!, me(a.room)];
    assert.deepEqual([c.x, c.z, c.vx, c.vz], [there.x, there.z, there.vx, there.vz]);
    // Sawn off, and both pages know which cells are gone.
    send(a.room, 'dev', { cmd: 'place', name: 'guest-Bob', x: 0, z: 6 });
    send(a.room, 'dev', { cmd: 'saw', name: 'guest-Alice', from: [-7, 4.5], to: [7, 4.5] });
    await waitFor(() => view(b.room).floes.length > 0 && me(b.room).mode === 1, 'Bob floats');
    const server = colyseus.getRoomById<IceRoom>(a.room.roomId).match.ice!.field;
    const page = new Field(v.seed, v.goAt);
    view(b.room).floes.forEach((f) => page.breakOff(unpack(f.cells), f.at, f.by));
    assert.deepEqual(page.ice, server.ice);
    assert.ok(!page.on(0, 6) && page.floes[0]!.by === a.room.sessionId);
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
    const a = await join('Ann', { bots: 1, rules: { ...FAST, minPlayers: 3, fish: 1, seed: 5 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    send(a.room, 'dev', { cmd: 'freeze', on: true });
    await waitFor(() => view(a.room).phase === 'play' && view(a.room).players.size === 3, 'playing');
    send(a.room, 'dev', { cmd: 'timer', secs: 30, match: 7 });
    await new Promise((res) => setTimeout(res, 120));
    assert.ok(view(a.room).timer > 40, 'a timer meant for another match changes nothing');
    for (const name of ['guest-Bob', 'Biscuit']) send(a.room, 'dev', { cmd: 'place', name, x: 0, z: 6 });
    send(a.room, 'dev', { cmd: 'place', name: 'ann', x: 0, z: 0 });
    send(a.room, 'dev', { cmd: 'saw', name: 'ann', from: [-7, 4.5], to: [7, 4.5] });
    await waitFor(() => view(a.room).dry === a.room.sessionId, 'the last one dry');
    await waitFor(() => view(a.room).phase === 'over', 'the end', 14_000);
    assert.equal(view(a.room).winner, a.room.sessionId);
    await waitFor(() => a.results.length === 1 && b.results.length === 1, 'both told');
    assert.deepEqual(b.results[0], { matchId: `${a.room.roomId}:1`, recorded: false, reason: 'guest' });
    assert.equal(a.results[0]!.recorded, true);
    const r = results[0]!;
    assert.equal(r.players.length, 2, 'the bot is left out');
    assert.equal(r.winnerUserId, ANN);
    assert.deepEqual(r.leaderboardDeltas, { wins: { [ANN]: 1 } });
    assert.deepEqual(r.leaderboardScores, { dunks: { [ANN]: 2 } });
    const ann = r.players.find((p) => p.userId === ANN)!;
    assert.deepEqual(ann.achievements, ['first_win', 'bone_dry', 'two_birds']);
    await waitFor(() => view(a.room).match === 2, 'the next match');
  }).timeout(25_000);

  it('a shared first place has no winner; only those who sent somebody under are on that board', () => {
    const st = { bot: false, dips: 3, own: 0, haul: 1, close: 0 };
    const summary: MatchSummary = {
      match: 3,
      rounds: 6,
      duration: 120.44,
      winner: null,
      standings: [
        { ...st, id: 's1', name: 'Ann', placement: 1, fish: 2, rounds: 4, dunks: 5 },
        { ...st, id: 'b1', name: 'Biscuit', placement: 1, fish: 2, rounds: 6, dunks: 5, bot: true },
        { ...st, id: 's2', name: 'Bob', placement: 3, fish: 0, rounds: 6, dunks: 0 },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'ice', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = iceMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 6, 120.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, { dunks: { [ANN]: 5 } }]);
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest, s.player.placement]),
      [
        ['s1', false, 1],
        ['s2', true, 3],
      ],
    );
    assert.deepEqual(iceResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: six on the ice', async () => {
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
    console.info(`      ice: ${(rate / 1024).toFixed(1)} KB/s per client with six on the ice`);
    assert.ok(rate > 0 && rate < 12 * 1024, `${rate} B/s`);
  });
});
