import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARRIVAL_BONUS,
  BotDriver,
  DT,
  MAX_COUNT,
  MAX_PLAYERS,
  ORB_COUNT,
  RING_RADIUS,
  RING_Y,
  ROWS,
  RateWindow,
  START_COUNT,
  SurgeMatch,
  TRACK_HALF,
  TRACK_LENGTH,
  applyGate,
  buildOrbs,
  buildTrack,
  clampStick,
  crowdRadius,
  gateLabel,
  isGood,
  matchAchievements,
  moveCrowd,
  panelsFor,
  parseInput,
  ringRadiusAt,
  runSpeed,
  sanitizeRules,
  type Gate,
  type MatchEvent,
  type MatchSummary,
} from '../src/index.ts';

const FAST = { countdownTime: 0, readyTime: 0, overTime: 0.2 };
function started(ids: string[], seed = 1) {
  const m = new SurgeMatch({ seed, rules: FAST });
  for (const id of ids) m.addPlayer(id, id.toUpperCase());
  while (m.phase !== 'race') m.step(DT);
  return m;
}
const crowd = (m: SurgeMatch, id: string) => m.crowds.get(id)!;
/** Nothing on the track: only what a test puts there. */
function clear(m: SurgeMatch, gates: Gate[] = []) {
  m.track = { panels: m.track.panels, gates, saws: [] };
  m.taken = new Int8Array(gates.length).fill(-1);
}
function inRing(m: SurgeMatch, at: Record<string, { x: number; y: number; n: number }>) {
  clear(m);
  m.orbs = [];
  for (const [id, p] of Object.entries(at)) {
    Object.assign(crowd(m, id), { x: p.x, y: RING_Y + p.y, n: p.n, status: 'ring', entered: p.n });
  }
  const events: MatchEvent[] = [];
  while (m.phase !== 'fight') events.push(...m.step(DT));
  return events;
}
const gate = (g: Partial<Gate>): Gate => ({ id: 0, row: 0, col: 0, y: 10, x0: -7, x1: 7, op: 'add', v: 5, ...g });
const run = (m: SurgeMatch, seconds: number) => {
  const events: MatchEvent[] = [];
  for (let t = 0; t < seconds; t += DT) events.push(...m.step(DT));
  return events;
};

test('the track: the same for a seed, gates span it, every row has a good gate, red ones come late', () => {
  assert.deepEqual(buildTrack(5, 4), buildTrack(5, 4));
  assert.notDeepEqual(buildTrack(5, 4), buildTrack(6, 4));
  for (let seed = 0; seed < 200; seed++) {
    for (const panels of [2, 3, 4]) {
      const t = buildTrack(seed, panels);
      assert.equal(t.gates.length, ROWS * panels);
      for (let row = 0; row < ROWS; row++) {
        const gates = t.gates.filter((g) => g.row === row);
        assert.equal(gates[0]!.x0, -TRACK_HALF);
        assert.ok(Math.abs(gates.at(-1)!.x1 - TRACK_HALF) < 1e-9);
        assert.ok(gates.some(isGood), `seed ${seed} row ${row}`);
        assert.ok(gates.filter((g) => !isGood(g)).length <= (row < 2 ? 0 : 1));
      }
      for (const s of t.saws) assert.ok(Math.abs(s.x) + s.amp + s.r < TRACK_HALF + 0.5, 'saws stay on the track');
    }
    const orbs = buildOrbs(seed);
    assert.equal(orbs.length, ORB_COUNT);
    for (const o of orbs) assert.ok(Math.hypot(o.x, o.y - RING_Y) < RING_RADIUS);
  }
  assert.deepEqual([2, 3, 4, 5, 8].map(panelsFor), [2, 3, 3, 4, 4]);
});

test('gates: + × − ÷, never below one runner or over the cap', () => {
  assert.equal(applyGate(10, { op: 'add', v: 7 }), 17);
  assert.equal(applyGate(10, { op: 'mul', v: 3 }), 30);
  assert.equal(applyGate(10, { op: 'sub', v: 30 }), 1);
  assert.equal(applyGate(11, { op: 'div', v: 2 }), 6);
  assert.equal(applyGate(300, { op: 'mul', v: 2 }), MAX_COUNT);
  assert.equal(gateLabel({ op: 'mul', v: 2 }), '×2');
});

test('a gate works once: the first crowd through takes it, the next gets nothing', () => {
  const m = started(['a', 'b']);
  clear(m, [gate({ op: 'mul', v: 3 })]);
  Object.assign(crowd(m, 'a'), { x: -3, y: 6 });
  Object.assign(crowd(m, 'b'), { x: 3, y: 1 });
  const events = run(m, 2);
  assert.equal(crowd(m, 'a').n, START_COUNT * 3);
  assert.equal(crowd(m, 'b').n, START_COUNT);
  assert.equal(events.filter((e) => e.type === 'gate').length, 1);
  assert.equal(m.taken[0], crowd(m, 'a').slot);
});

test('two crowds at a gate in the same tick: the smaller one gets it', () => {
  const m = started(['a', 'b']);
  clear(m, [gate({ v: 50 })]);
  // The big one is slower, so put both a hair before the line.
  Object.assign(crowd(m, 'a'), { x: -4, y: 9.99, n: 60 });
  Object.assign(crowd(m, 'b'), { x: 4, y: 9.99, n: 20 });
  m.step(DT);
  assert.equal(crowd(m, 'b').n, 70);
  assert.equal(crowd(m, 'a').n, 60);
});

test('a big crowd runs slower than a small one; the stick steers across and never off the track', () => {
  assert.ok(runSpeed(10) > runSpeed(100) && runSpeed(100) > runSpeed(300));
  const c = { x: 0, y: 0, vx: 0, vy: 0, n: 10 };
  for (let i = 0; i < 90; i++) moveCrowd(c, { x: 1, y: 0 }, DT);
  assert.ok(c.x > 5 && c.x < TRACK_HALF);
  assert.ok(Math.abs(c.y - runSpeed(10) * 3) < 0.01, 'steering does not slow it');
  moveCrowd(c, { x: 0, y: 1 }, DT);
  assert.ok(c.vy > 0, 'no stopping or turning back on the track');
});

test('saws cost runners while they touch, but the leader always gets through', () => {
  const m = started(['a', 'b']);
  clear(m);
  m.track.saws.push({ y: 12, x: 0, amp: 0, period: 3, phase: 0, r: 1.15 });
  Object.assign(crowd(m, 'a'), { x: 0, y: 4, n: 60 });
  Object.assign(crowd(m, 'b'), { x: 6, y: 4, n: 3 });
  const events = run(m, 2.5);
  const lost = events.reduce((n, e) => n + (e.type === 'saw' && e.id === 'a' ? e.lost : 0), 0);
  assert.ok(lost > 10 && crowd(m, 'a').n === 60 - lost, `lost ${lost}`);
  assert.equal(crowd(m, 'a').lost, lost);
  assert.equal(crowd(m, 'b').n, 3, 'clear of it');
});

test('arrival: the first three get a bonus, nobody fights until everyone is in', () => {
  const m = started(['a', 'b', 'c', 'd']);
  clear(m);
  ['a', 'b', 'c', 'd'].forEach((id, i) => Object.assign(crowd(m, id), { x: 0, y: TRACK_LENGTH - 0.1 - i * 4 }));
  const events: MatchEvent[] = [];
  while (m.phase === 'race') events.push(...m.step(DT));
  const got = events.flatMap((e) => (e.type === 'arrive' ? [[e.id, e.place, e.bonus]] : []));
  assert.deepEqual(got, [
    ['a', 1, ARRIVAL_BONUS[0]],
    ['b', 2, ARRIVAL_BONUS[1]],
    ['c', 3, ARRIVAL_BONUS[2]],
    ['d', 4, 0],
  ]);
  assert.equal(crowd(m, 'a').n, START_COUNT + ARRIVAL_BONUS[0]);
  assert.equal(crowd(m, 'd').entered, START_COUNT);
});

test('the fight: touching crowds lose the same number; the bigger one wins with what is left', () => {
  const m = started(['a', 'b']);
  inRing(m, { a: { x: -0.4, y: 0, n: 50 }, b: { x: 0.4, y: 0, n: 30 } });
  const events = run(m, 6);
  const over = events.find((e) => e.type === 'matchOver')!;
  assert.ok(over.type === 'matchOver');
  assert.equal(over.summary.winner, 'a');
  assert.deepEqual(
    over.summary.standings.map((s) => [s.id, s.placement, s.beaten]),
    [
      ['a', 1, 1],
      ['b', 2, 0],
    ],
  );
  assert.ok(events.some((e) => e.type === 'out' && e.id === 'b' && e.by === 'a'));
});

test('crowds that fall in the same tick are placed by what they had left', () => {
  const m = started(['a', 'b', 'c']);
  // All on one spot and nearly gone: every one of them falls in the first step.
  inRing(m, { a: { x: 0, y: 0, n: 1 }, b: { x: 0, y: 0, n: 1 }, c: { x: 0, y: 0, n: 1 } });
  Object.assign(crowd(m, 'a'), { worn: 1.3 });
  Object.assign(crowd(m, 'b'), { worn: 1.1 });
  Object.assign(crowd(m, 'c'), { worn: 1.2 });
  const over = run(m, 0.1).find((e) => e.type === 'matchOver')!;
  assert.ok(over.type === 'matchOver');
  assert.deepEqual(
    over.summary.standings.map((s) => s.id),
    ['b', 'c', 'a'],
  );
});

test('two against one: the crowd in both fights loses twice as fast', () => {
  const m = started(['a', 'b', 'c']);
  inRing(m, { a: { x: 0, y: 0, n: 80 }, b: { x: -2.5, y: 0, n: 40 }, c: { x: 2.5, y: 0, n: 40 } });
  for (const id of ['a', 'b', 'c']) assert.ok(crowdRadius(crowd(m, id).n) > 1);
  run(m, 0.5);
  const lost = (id: string, n: number) => n - crowd(m, id).n;
  assert.ok(Math.abs(lost('a', 80) - lost('b', 40) - lost('c', 40)) <= 2);
});

test('equal crowds that would fall together: one of them stands, so there is always a winner', () => {
  const m = started(['a', 'b']);
  inRing(m, { a: { x: -0.2, y: 0, n: 20 }, b: { x: 0.2, y: 0, n: 20 } });
  const over = run(m, 6).find((e) => e.type === 'matchOver');
  assert.ok(over?.type === 'matchOver' && over.summary.winner);
  assert.equal(m.alive().length <= 1 || m.phase !== 'fight', true);
});

test('the ring shrinks, pushes crowds together, and pads in it add runners', () => {
  assert.equal(ringRadiusAt(0), RING_RADIUS);
  assert.ok(ringRadiusAt(60) < 5);
  const m = started(['a', 'b']);
  inRing(m, { a: { x: -9, y: 0, n: 20 }, b: { x: 9, y: 0, n: 20 } });
  m.orbs = [{ id: 0, at: 0, x: -9, y: RING_Y, v: 12 }];
  const events = run(m, 0.2);
  assert.ok(events.some((e) => e.type === 'orb' && e.id === 'a' && e.gain === 12));
  assert.equal(crowd(m, 'a').n, 32);
  assert.equal(m.orbMask, 0);
  m.orbs = [{ id: 1, at: 0, x: 0, y: RING_Y + 11, v: 12 }];
  m.orbMask = 2;
  while (m.ringR > 10.9) m.step(DT);
  assert.equal(m.orbMask, 0, 'a pad the ring has passed is gone');
  const over = run(m, 60).find((e) => e.type === 'matchOver');
  assert.ok(over?.type === 'matchOver' && over.summary.winner === 'a', 'nobody can hide');
});

test('the same seed, joins and inputs replay the same match; bots included', () => {
  const play = () => {
    const m = new SurgeMatch({ seed: 9 });
    const b = new BotDriver(m, 4);
    for (let i = 0; i < 5; i++) m.addPlayer(`b${i}`, `B${i}`, true);
    const log: string[] = [];
    for (let i = 0; i < 30 * 45; i++) {
      b.think(DT);
      for (const e of m.step(DT)) log.push(JSON.stringify(e));
    }
    return log;
  };
  const log = play();
  assert.ok(log.length > 40);
  assert.deepEqual(play(), log);
});

test('every table size ends with one winner and everyone placed; size alone does not decide it', () => {
  let biggest = 0;
  let games = 0;
  for (const n of [2, 3, 5, 8]) {
    for (let seed = 1; seed <= 12; seed++) {
      const m = new SurgeMatch({ seed: seed * 17 });
      const b = new BotDriver(m, seed);
      for (let i = 0; i < n; i++) m.addPlayer(`b${i}`, `B${i}`, true);
      let s: MatchSummary | null = null;
      for (let i = 0; i < 30 * 120 && !s; i++) {
        b.think(DT);
        for (const e of m.step(DT)) if (e.type === 'matchOver') s = e.summary;
        for (const c of m.crowds.values()) assert.ok(c.n <= MAX_COUNT && Number.isInteger(c.n) && Number.isFinite(c.x));
      }
      assert.ok(s, `${n} crowds, seed ${seed}: ended`);
      assert.deepEqual(
        s.standings.map((x) => x.placement),
        Array.from({ length: n }, (_, i) => i + 1),
      );
      if (n < 3) continue;
      games++;
      if (s.standings[0]!.entered === Math.max(...s.standings.map((x) => x.entered))) biggest++;
    }
  }
  assert.ok(biggest < games * 0.75, `the biggest crowd won ${biggest} of ${games}`);
});

test('joining: onto the start line before the gun, watching after it; leaving mid-race ends a two-crowd match', () => {
  const m = new SurgeMatch({ rules: { countdownTime: 1, overTime: 0.2 } });
  m.addPlayer('a', 'A');
  m.addPlayer('b', 'B');
  const until = (phase: SurgeMatch['phase']) => {
    while (m.phase !== phase) m.step(DT);
  };
  until('countdown');
  assert.equal(m.addPlayer('c', 'C')!.status, 'race');
  until('race');
  assert.equal(m.track.panels, 3);
  assert.equal(m.addPlayer('d', 'D')!.status, 'watching');
  m.removePlayer('b');
  m.removePlayer('c');
  const over = run(m, DT).find((e) => e.type === 'matchOver');
  assert.ok(over?.type === 'matchOver' && over.summary.winner === 'a');
  until('countdown');
  assert.equal(crowd(m, 'd').status, 'race', 'in the next match');
});

test('private rooms wait for Start; the room is full at eight', () => {
  const m = new SurgeMatch({ rules: { autoStart: false } });
  m.addPlayer('a', 'A');
  assert.equal(m.requestStart(), false, 'not alone');
  m.addPlayer('b', 'B');
  run(m, 1);
  assert.equal(m.phase, 'waiting');
  assert.equal(m.requestStart(), true);
  m.step(DT);
  assert.equal(m.phase, 'countdown');
  for (let i = 2; i < MAX_PLAYERS; i++) assert.ok(m.addPlayer(`p${i}`, 'P'));
  assert.equal(m.addPlayer('extra', 'X'), null);
});

test('achievements', () => {
  const st = (id: string, over: Partial<MatchSummary['standings'][number]>) => ({
    id,
    name: id,
    bot: false,
    placement: 1,
    entered: 50,
    arrival: 1,
    beaten: 0,
    lost: 5,
    triples: 0,
    ...over,
  });
  const summary = (list: ReturnType<typeof st>[]): MatchSummary => ({
    match: 1,
    winner: list[0]!.id,
    reason: 'last',
    duration: 50,
    standings: list,
  });
  const s = summary([
    st('a', { entered: 40, beaten: 3, triples: 1, lost: 0 }),
    st('b', { entered: 120 }),
    st('c', { entered: 60 }),
  ]);
  assert.deepEqual(matchAchievements(s, 'a'), ['first_win', 'underdog', 'triple', 'clean_run', 'wipeout']);
  assert.deepEqual(matchAchievements(s, 'b'), ['hundred']);
  assert.deepEqual(matchAchievements(s, 'nobody'), []);
  const walkover = summary([st('a', { entered: 0, lost: 0 })]);
  assert.deepEqual(matchAchievements(walkover, 'a'), [], 'everyone else left before the ring');
});

test('input validation, the rate window and rule overrides', () => {
  assert.deepEqual(parseInput({ x: 3, y: 4, s: 1 }), { stick: { x: 0.6, y: 0.8 }, seq: 1 });
  assert.deepEqual(clampStick(0.01, 0.01), { x: 0, y: 0 });
  for (const bad of [null, 5, {}, { x: NaN, y: 0, s: 1 }, { x: 0, y: 0, s: -1 }, { x: 0, y: 0, s: 1.5 }]) {
    assert.equal(parseInput(bad), null);
  }
  const w = new RateWindow(2);
  assert.deepEqual([w.allow(0), w.allow(1), w.allow(2), w.allow(1001)], [true, true, false, true]);
  assert.deepEqual(sanitizeRules({ overTime: -4, minPlayers: 99, autoStart: 'x', evil: 1 }), {
    overTime: 0,
    minPlayers: MAX_PLAYERS,
  });
});
