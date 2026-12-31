import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARENA_HALF,
  BLOCKS,
  BotDriver,
  DASH_COOLDOWN,
  DT,
  FLIP_EVERY,
  FLIP_TIME,
  GOAL,
  MAX_PLAYERS,
  MATCH_TIME,
  OutnumberMatch,
  PROTECT_TIME,
  RESPAWN_TIME,
  SPAWNS,
  START_NUMBER,
  STRAYS,
  biteOf,
  collide,
  isFree,
  matchAchievements,
  moveHero,
  parseInput,
  radiusOf,
  sanitizeRules,
  sees,
  speedOf,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
  type Mover,
  type Standing,
} from '../src/index.ts';

const FAST: Partial<MatchRules> = { countdownTime: 0, overTime: 0.2, strays: false };
function started(ids: string[], rules: Partial<MatchRules> = {}, seed = 1) {
  const m = new OutnumberMatch({ seed, rules: { ...FAST, ...rules } });
  for (const id of ids) m.addPlayer(id, id.toUpperCase());
  while (m.phase !== 'play') m.step(DT);
  return m;
}
const P = (m: OutnumberMatch, id: string) => m.players.get(id)!;
const put = (m: OutnumberMatch, id: string, x: number, y: number, n: number) => Object.assign(P(m, id), { x, y, n });
function run(m: OutnumberMatch, seconds: number, until?: (e: MatchEvent) => boolean) {
  const events: MatchEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    events.push(...m.step(DT));
    if (until && events.some(until)) break;
  }
  return events;
}
const eats = (events: MatchEvent[]) => events.filter((e) => e.type === 'eat');
const mover = (o: Partial<Mover> = {}): Mover => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  n: 5,
  dash: 0,
  cd: 0,
  d: 0,
  dir: 0,
  ...o,
});

test('the arena is the same from every side; spawns are clear; walls stop you and hide you', () => {
  for (const b of BLOCKS) {
    for (const [sx, sy] of [
      [-1, 1],
      [1, -1],
    ] as const) {
      assert.ok(BLOCKS.some((o) => o.x === (sx * b.x || 0) && o.y === (sy * b.y || 0) && o.hw === b.hw));
    }
  }
  for (const s of SPAWNS) assert.ok(isFree(s.x, s.y, radiusOf(GOAL)), JSON.stringify(s));
  const p = { x: 5, y: 5 };
  collide(p, 0.6);
  assert.ok(isFree(p.x, p.y, 0.59), 'pushed out of the block it stood in');
  const far = { x: 99, y: -99 };
  collide(far, 1);
  assert.deepEqual(far, { x: ARENA_HALF - 1, y: -(ARENA_HALF - 1) });
  assert.equal(sees(0, 5, 10, 5), false, 'a block between');
  assert.equal(sees(0, 0, 0, 8), true);
});

test('moving: big is slower, screen-down is −y, a dash goes once per request and then cools down', () => {
  assert.ok(speedOf(5) > speedOf(50) && speedOf(50) > speedOf(100));
  const m = mover();
  for (let i = 0; i < 30; i++) moveHero(m, { x: 0, y: 1, d: 0 }, DT);
  assert.ok(Math.abs(m.vy + speedOf(5)) < 0.01 && m.y < -4);
  const slow = mover({ y: 2 });
  const fast = mover({ y: 2 });
  for (let i = 0; i < 12; i++) {
    moveHero(slow, { x: 1, y: 0, d: 0 }, DT);
    moveHero(fast, { x: 1, y: 0, d: 1 }, DT);
  }
  assert.ok(fast.x > slow.x * 1.6, `${fast.x} vs ${slow.x}`);
  assert.ok(fast.dash === 0 && fast.cd > DASH_COOLDOWN - 0.5);
  moveHero(fast, { x: 1, y: 0, d: 2 }, DT);
  assert.equal(fast.dash, 0, 'still cooling down');
  const still = mover({ dir: Math.PI / 2 });
  for (let i = 0; i < 6; i++) moveHero(still, { x: 0, y: 0, d: 1 }, DT);
  assert.ok(still.y > 1 && Math.abs(still.x) < 0.01, 'with the stick let go it dashes the way they last headed');
});

test('the higher number eats the lower one: half changes hands, never below the start', () => {
  const m = started(['a', 'b']);
  put(m, 'a', 0, 0, 20);
  put(m, 'b', 0.3, 0, 19);
  assert.deepEqual(eats(m.step(DT)), [{ type: 'eat', by: 'a', id: 'b', x: 0.3, y: 0, gain: 9 }]);
  assert.deepEqual([P(m, 'a').n, P(m, 'b').n, P(m, 'b').status], [29, 10, 'down']);
  put(m, 'a', 0, 0, 20);
  Object.assign(P(m, 'b'), { x: 0.3, y: 0, n: 5, status: 'up', protect: 0 });
  m.step(DT);
  assert.deepEqual([P(m, 'a').n, P(m, 'b').n], [22, START_NUMBER]);
  assert.equal(biteOf(1), 1, 'even a 1 is worth something');
});

test('equal numbers shoulder each other aside', () => {
  const m = started(['a', 'b']);
  put(m, 'a', 0, 0, 20);
  put(m, 'b', 0.2, 0, 20);
  assert.deepEqual(eats(m.step(DT)), []);
  const d = Math.hypot(P(m, 'a').x - P(m, 'b').x, P(m, 'a').y - P(m, 'b').y);
  assert.ok(Math.abs(d - radiusOf(20) * 2) < 0.01);
});

test('the eaten player comes back away from danger, protected for a moment both ways', () => {
  const m = started(['a', 'b']);
  put(m, 'a', 18, 7, 40);
  put(m, 'b', 18, 7.2, 30);
  m.step(DT);
  assert.equal(P(m, 'b').status, 'down');
  const events = run(m, RESPAWN_TIME + 0.1, (e) => e.type === 'spawn');
  assert.equal(events.filter((e) => e.type === 'spawn').length, 1);
  const b = P(m, 'b');
  assert.ok(Math.hypot(b.x - 18, b.y - 7) > 25, 'the far side');
  put(m, 'a', b.x, b.y, 40);
  assert.deepEqual(eats(m.step(DT)), [], 'cannot be eaten yet');
  b.n = 60;
  assert.deepEqual(eats(m.step(DT)), [], 'and cannot eat yet');
  assert.equal(eats(run(m, PROTECT_TIME + 0.1, (e) => e.type === 'eat')).length, 1);
});

test('the flip: on a clock, announced, and while it lasts the lower number eats the higher one', () => {
  const m = started(['a', 'b']);
  const events = run(m, FLIP_EVERY + 0.1, (e) => e.type === 'flip');
  assert.deepEqual(events.at(-1), { type: 'flip', on: true });
  put(m, 'a', 0, 0, 50);
  put(m, 'b', 0.3, 0, 6);
  const [bite] = eats(m.step(DT));
  assert.ok(bite?.type === 'eat' && bite.by === 'b' && bite.id === 'a' && bite.gain === 25);
  assert.deepEqual([P(m, 'a').n, P(m, 'b').n], [25, 31]);
  const back = run(m, FLIP_TIME + 0.1, (e) => e.type === 'flip');
  assert.deepEqual(back.at(-1), { type: 'flip', on: false });
  assert.ok(m.flipIn > FLIP_EVERY - 1);
  assert.equal(m.beats({ n: 9 }, { n: 8 }), true);
});

test('strays: small ones are food and come back, big ones bite, and a flip does not change them', () => {
  const m = started(['a', 'b'], { strays: true });
  assert.equal(
    m.strays.size,
    STRAYS.reduce((n, k) => n + k.count, 0),
  );
  for (const s of m.strays.values()) assert.ok(isFree(s.x, s.y, radiusOf(s.n)), 'not in a wall');
  const small = [...m.strays.values()].find((s) => s.kind === 0)!;
  const guard = [...m.strays.values()].find((s) => s.kind === 2)!;
  m.flip = 3;
  put(m, 'a', small.x, small.y, 10);
  assert.ok(eats(m.step(DT)).some((e) => e.type === 'eat' && e.id === null && e.by === 'a'));
  assert.equal(P(m, 'a').n, 10 + biteOf(small.n));
  assert.ok(!m.strays.has(small.id));
  put(m, 'b', guard.x, guard.y, 9);
  assert.ok(eats(m.step(DT)).some((e) => e.type === 'eat' && e.by === null && e.id === 'b'));
  assert.deepEqual([P(m, 'b').n, P(m, 'b').deaths], [5, 1]);
  put(m, 'a', -21, -21, 5);
  run(m, 7);
  assert.equal(
    m.strays.size,
    STRAYS.reduce((n, k) => n + k.count, 0),
    'another one came in',
  );
});

test('a guard comes for you when it sees you, and goes home after', () => {
  const m = started(['a', 'b']);
  put(m, 'b', 20, 20, 5);
  m.strays.set(1, { id: 1, kind: 2, x: 0, y: 0, n: 20, tx: 0, ty: 0, until: 0, homeX: 0, homeY: 0 });
  put(m, 'a', 0, 4.5, 10);
  run(m, 0.5);
  const s = m.strays.get(1)!;
  assert.ok(s.y > 1, `chasing: ${s.y}`);
  put(m, 'a', -20, -20, 10);
  run(m, 6);
  assert.ok(Math.hypot(s.x, s.y) < 0.5, 'home');
});

test('reaching the goal ends it at once; otherwise the highest number when time is up', () => {
  const m = started(['a', 'b']);
  put(m, 'a', 0, 0, 90);
  put(m, 'b', 0.2, 0, 40);
  const over = m.step(DT).find((e) => e.type === 'matchOver');
  assert.ok(over?.type === 'matchOver');
  assert.deepEqual([over.summary.reason, over.summary.winner, over.summary.standings[0]!.number], ['goal', 'a', GOAL]);
  assert.deepEqual(matchAchievements(over.summary, 'a'), ['first_win', 'century', 'untouched']);
  run(m, 0.3);
  assert.equal(m.match, 2, 'and the next one starts');
  assert.equal(P(m, 'a').n, START_NUMBER);

  const t = started(['a', 'b', 'c'], { matchTime: 1 });
  put(t, 'a', 0, 0, 12);
  put(t, 'c', 19, 0, 30);
  const end = run(t, 2, (e) => e.type === 'matchOver').at(-1)!;
  assert.ok(end.type === 'matchOver' && end.summary.reason === 'time');
  assert.deepEqual(
    end.summary.standings.map((s) => s.id),
    ['c', 'a', 'b'],
  );
});

test('everyone else leaving ends the match without achievements; a late joiner watches', () => {
  const m = started(['a', 'b']);
  assert.equal(m.addPlayer('late', 'Late')!.status, 'watching');
  m.removePlayer('b');
  const over = m.step(DT).find((e) => e.type === 'matchOver');
  assert.ok(over?.type === 'matchOver' && over.summary.reason === 'alone');
  assert.deepEqual(matchAchievements(over.summary, 'a'), []);
  run(m, 0.3);
  assert.equal(P(m, 'late').status, 'up');
  for (let i = 0; i < 9; i++) m.addPlayer(`x${i}`, 'x');
  assert.equal(m.players.size, MAX_PLAYERS);
});

test('a dash asked for during the countdown does not go off at the start', () => {
  const m = new OutnumberMatch({ seed: 1, rules: { countdownTime: 0.5, strays: false } });
  m.addPlayer('a', 'a');
  m.addPlayer('b', 'b');
  const until = (phase: string) => {
    while (m.phase !== phase) m.step(DT);
  };
  until('countdown');
  m.setInput('a', { x: 0, y: 0, d: 1 });
  until('play');
  m.step(DT);
  assert.deepEqual([m.players.get('a')!.dash, m.players.get('a')!.cd], [0, 0]);
  m.setInput('a', { x: 0, y: 0, d: 2 });
  m.step(DT);
  assert.ok(m.players.get('a')!.dash > 0, 'the next one does');
});

test('private rooms wait for Start, and need two', () => {
  const m = new OutnumberMatch({ rules: { autoStart: false } });
  m.addPlayer('a', 'A');
  assert.equal(m.requestStart(), false);
  m.addPlayer('b', 'B');
  run(m, 1);
  assert.equal(m.phase, 'waiting');
  assert.equal(m.requestStart(), true);
  m.step(DT);
  assert.equal(m.phase, 'countdown');
});

test('achievements: payback, a run of three, a bite from a dash', () => {
  const st = (o: Partial<Standing>): Standing => ({
    id: 'a',
    name: 'A',
    bot: false,
    placement: 2,
    number: 40,
    bites: 0,
    deaths: 2,
    bestRun: 0,
    dashBites: 0,
    payback: false,
    ...o,
  });
  const sum = (s: Standing): MatchSummary => ({ match: 1, winner: 'z', reason: 'goal', duration: 60, standings: [s] });
  assert.deepEqual(matchAchievements(sum(st({ payback: true, bestRun: 3, dashBites: 1 })), 'a'), [
    'hungry',
    'payback',
    'fast_food',
  ]);
  assert.deepEqual(matchAchievements(sum(st({ bestRun: 2 })), 'a'), []);

  const m = started(['a', 'b']);
  put(m, 'a', 0, 0, 20);
  put(m, 'b', 0.2, 0, 10);
  m.step(DT);
  run(m, RESPAWN_TIME + PROTECT_TIME + 0.1);
  put(m, 'b', 0, 0, 60);
  put(m, 'a', 0.2, 0, 20);
  m.step(DT);
  assert.equal(P(m, 'b').payback, true);
});

test('input and rules from outside are checked', () => {
  assert.deepEqual(parseInput({ x: 3, y: 4, d: 7, s: 2 }), { cmd: { x: 0.6, y: 0.8, d: 7 }, seq: 2 });
  for (const bad of [null, {}, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, d: 256, s: 1 }, { x: NaN, y: 0, d: 0, s: 1 }]) {
    assert.equal(parseInput(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(sanitizeRules({ matchTime: 9999, strays: false, minPlayers: 0, junk: 1, overTime: 'x' }), {
    matchTime: 600,
    strays: false,
    minPlayers: 1,
  });
});

test('bots play whole matches: always a result, the same one for the same seed', () => {
  const play = (seed: number, n: number) => {
    const m = new OutnumberMatch({ seed });
    const bots = new BotDriver(m, seed);
    for (let i = 0; i < n; i++) m.addPlayer(`b${i}`, `B${i}`, true);
    for (let t = 0; t < MATCH_TIME + 5; t += DT) {
      bots.think(DT);
      for (const e of m.step(DT)) if (e.type === 'matchOver') return e.summary;
      for (const p of m.players.values()) assert.ok(isFree(p.x, p.y, radiusOf(p.n) - 0.35), `in a wall: ${p.x},${p.y}`);
    }
    return assert.fail('no result');
  };
  for (const n of [2, 5, 8]) {
    const a = play(n, n);
    assert.ok(a.duration > 20, `${a.duration}`);
    assert.deepEqual(play(n, n), a);
  }
});
