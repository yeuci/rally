import assert from 'node:assert/strict';
import type { ColyseusTestServer } from '@colyseus/testing';
import { SignJWT } from 'jose';
import {
  PADS,
  type FxBatch,
  type FxEvent,
  type MatchSummary,
  type ResultMessage,
  type KeepStateView,
} from '@rally/game-keep-server';
import type appConfig from '../src/app.config.js';
import { createAuthenticator } from '../src/auth.js';
import { setMatchResultSink, type MatchResult, type RecordedMatch } from '../src/results.js';
import { RallyRoom } from '../src/rooms/RallyRoom.js';
import { keepMatchResult, keepResultFor, type KeepRoom } from '../src/rooms/KeepRoom.js';
import { resetRateLimits } from '../src/routes.js';
import { SERVER_VERSION } from '../src/version.js';
import { waitFor } from './fakes.js';
import { testServer } from './server.js';

/** Fast rules so a night fits in a test. */
const FAST = { firstCalm: 0.3, calmTime: 0.2, overTime: 0.6 };
const ANN = '0b7f6f2e-6a51-4c39-9a8e-2b8f1b3c9d10';
const secret = 'test-secret-with-at-least-32-characters!!';

const view = (r: { state: unknown }) => r.state as KeepStateView;
const send = (r: unknown, type: string, message?: unknown) =>
  (r as { send(type: string, message?: unknown): void }).send(type, message);
const me = (r: { state: unknown; sessionId: string }) => view(r).players.get(r.sessionId)!;

describe('KeepRoom', () => {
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
    const room = await colyseus.sdk.joinOrCreate('keep', { username, ...options });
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

  it('quick play starts alone, and a friend joins the same night', async () => {
    const a = await join('Alice', { rules: { ...FAST, firstCalm: 30 } });
    const server = colyseus.getRoomById<KeepRoom>(a.room.roomId);
    await waitFor(() => view(a.room).phase === 'calm' && view(a.room).pads.size === PADS.length, 'the night begins');
    await waitFor(() => me(a.room).name === 'guest-Alice', 'renamed');
    const { gameId, players, maxPlayers, phase, wave, serverVersion } = server.metadata;
    assert.deepEqual(
      { gameId, players, maxPlayers, phase, wave, serverVersion },
      { gameId: 'keep', players: 1, maxPlayers: 4, phase: 'calm', wave: 1, serverVersion: SERVER_VERSION },
    );
    assert.ok(SERVER_VERSION >= 8, 'the keep room came with server v8');
    const b = await join('Bob');
    assert.equal(b.room.roomId, a.room.roomId);
    await waitFor(() => view(a.room).players.size === 2 && me(b.room).hp === 100, 'Bob stands beside her');
  });

  it('validates inputs, acks them, and coins paid into a pad build a tower for everyone to see', async () => {
    const a = await join('Alice', { rules: { firstCalm: 60 } });
    const b = await join('Bob');
    const server = colyseus.getRoomById<KeepRoom>(a.room.roomId);
    await waitFor(() => view(a.room).phase === 'calm', 'begun');
    send(a.room, 'input', { x: 9, y: 0, s: 1 });
    await waitFor(() => me(a.room).ack === 1, 'ack');
    assert.deepEqual(server.match.heroes.get(a.room.sessionId)!.input, { x: 1, y: 0 }, 'clamped');
    for (const bad of [null, 'x', { x: 'a', y: 0, s: 2 }, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: -3 }]) {
      send(a.room, 'input', bad);
    }
    send(a.room, 'input', { x: 0, y: 0, s: 3 });
    await waitFor(() => me(a.room).ack === 3, 'garbage and stale dropped');
    const tower = PADS.find((p) => p.kind === 'archer')!;
    const before = view(a.room).coins;
    send(a.room, 'dev', { cmd: 'place', x: tower.x, y: tower.y });
    await waitFor(() => view(b.room).pads.get(String(tower.id))!.level === 1, 'the tower is up');
    await waitFor(() => b.fx.some((e) => e.k === 'built' && e.q === tower.id && e.level === 1), 'its effect');
    assert.ok(view(b.room).coins < before);
    send(a.room, 'dev', { cmd: 'spawn', kind: 0, lane: 1, s: 14 });
    await waitFor(() => b.fx.some((e) => e.k === 'shot') && b.fx.some((e) => e.k === 'kill'), 'and it shoots', 9000);
    await waitFor(() => view(b.room).enemies.size === 0 && view(b.room).drops.size === 1, 'a coin where it fell');
  });

  it('a reloaded page counts its inputs from 1 again and still steers', async () => {
    const a = await join('Alice', { rules: { firstCalm: 60 } });
    const hero = () => colyseus.getRoomById<KeepRoom>(a.room.roomId).match.heroes.get(a.room.sessionId)!;
    send(a.room, 'input', { x: 1, y: 0, s: 300 });
    await waitFor(() => hero().input.x === 1, 'steering');
    a.room.reconnection.enabled = false;
    const token = a.room.reconnectionToken;
    await a.room.leave(false);
    await waitFor(() => !hero().connected, 'dropped');
    const back = await colyseus.sdk.reconnect(token);
    opened.push(back);
    back.onMessage('*', () => {});
    await waitFor(() => hero().connected, 'back in the same seat');
    send(back, 'input', { x: -1, y: 0, s: 1 });
    await waitFor(() => hero().input.x === -1, 'steering again');
  });

  it('a private room waits for Start with a code', async () => {
    const a = await join('Alice', { private: true, rules: FAST });
    assert.match(view(a.room).code, /^[A-Z0-9]{6}$/);
    const b = await colyseus.sdk.joinById(a.room.roomId, { username: 'Bob', code: view(a.room).code });
    opened.push(b);
    b.onMessage('*', () => {});
    await waitFor(() => view(a.room).players.size === 2, 'Bob is in');
    assert.equal(view(a.room).phase, 'waiting');
    send(b, 'start');
    await waitFor(() => view(a.room).phase === 'wave', 'started');
  });

  it('holds till dawn: signed-in results on both boards, guests are told to sign in, the next night starts', async () => {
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
    const a = await join('Ann', { rules: { ...FAST, waves: 1 } });
    colyseus.sdk.auth.token = '';
    const b = await join('Bob');
    const server = colyseus.getRoomById<KeepRoom>(a.room.roomId);
    await waitFor(() => view(a.room).phase === 'wave', 'the first wave');
    send(a.room, 'dev', { cmd: 'clear' });
    await waitFor(() => view(a.room).phase === 'over', 'dawn');
    assert.equal(view(a.room).won, true);
    await waitFor(() => a.results.length === 1 && b.results.length === 1, 'both told');
    assert.deepEqual(b.results[0], { matchId: `${a.room.roomId}:1`, recorded: false, reason: 'guest' });
    assert.equal(a.results[0]!.recorded, true);
    const r = results[0]!;
    assert.equal(r.winnerUserId, null);
    assert.deepEqual(r.leaderboardDeltas, { dawns: { [ANN]: 1 } });
    assert.deepEqual(r.leaderboardScores, { score: { [ANN]: server.match.score } });
    assert.ok(server.match.score >= 1150, 'one wave, dawn and a whole keep');
    assert.ok(r.players.find((p) => p.userId === ANN)!.achievements!.includes('first_dawn'));
    await waitFor(() => view(a.room).match === 2, 'the next night');
  });

  it('a lost night counts for the score but not as a dawn', () => {
    const summary: MatchSummary = {
      match: 3,
      won: false,
      waves: 4,
      keep: 0,
      unharmed: false,
      score: 640,
      duration: 201.44,
      maxed: false,
      standings: [
        { id: 's1', name: 'Ann', kills: 9, coins: 50, built: 3, ogre: false, shared: true },
        { id: 's2', name: 'Bob', kills: 4, coins: 20, built: 1, ogre: false, shared: true },
      ],
    };
    const base = { matchId: 'r:3', gameId: 'keep', roomId: 'r', private: false, startedAt: 'a', endedAt: 'b' };
    const { result, seats } = keepMatchResult(summary, base, (id) =>
      id === 's1' ? { userId: ANN, guest: false } : undefined,
    );
    assert.deepEqual([result.winnerUserId, result.rounds, result.durationSec], [null, 4, 201.4]);
    assert.deepEqual([result.leaderboardDeltas, result.leaderboardScores], [{}, { score: { [ANN]: 640 } }]);
    summary.standings[0]!.shared = false;
    const late = keepMatchResult({ ...summary, won: true }, base, (id) => ({ userId: `user-${id}`, guest: false }));
    assert.deepEqual(
      [late.result.leaderboardDeltas, late.result.leaderboardScores],
      [{ dawns: { 'user-s2': 1 } }, { score: { 'user-s2': 640 } }],
      'whoever came for the end is not on the boards',
    );
    assert.deepEqual(
      seats.map((s) => [s.sessionId, s.player.guest]),
      [
        ['s1', false],
        ['s2', true],
      ],
    );
    assert.deepEqual(keepResultFor('m', { userId: ANN, guest: false }, null), {
      matchId: 'm',
      recorded: false,
      reason: 'unavailable',
    });
  });

  it('stays small on the wire: seventy enemies on the march', async () => {
    const a = await join('Alice', { rules: { firstCalm: 60 } });
    await waitFor(() => view(a.room).phase === 'calm', 'begun');
    const { match } = colyseus.getRoomById<KeepRoom>(a.room.roomId);
    for (let i = 0; i < 70; i++) match.addEnemy({ kind: i % 2, lane: i % 3, s: (i % 20) * 0.4 }).hp = 1e6;
    await waitFor(() => view(a.room).enemies.size === 70, 'all there');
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
    console.info(`      keep: ${(rate / 1024).toFixed(1)} KB/s per client with 70 enemies`);
    assert.ok(rate > 0 && rate < 16 * 1024, `${rate} B/s`);
  });
});
