import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BALL_LENGTH,
  BALLS,
  BotDriver,
  CATCH_WAIT,
  DASH_FRAMES,
  DASH_WAIT,
  DIR,
  FRAME_HZ,
  GOLD_EVERY,
  GOLD_LENGTH,
  GRASP,
  KEPT,
  MAX_LEAD,
  ROOM,
  SAFE_FRAMES,
  SHORTEST,
  SOLIDS,
  SPEED,
  START_LENGTH,
  STITCH,
  ScarfMatch,
  Snap,
  Square,
  TICK_HZ,
  THREAD,
  UNRAVEL,
  Yarn,
  around,
  ballAt,
  blocked,
  dirOf,
  free,
  goldAt,
  matchAchievements,
  newRunner,
  sanitizeRules,
  start,
  type MatchEvent,
  type MatchRules,
  type Runner,
  type SimEvent,
} from '../src/index.ts';

/** A square that is open, with its wool out of the way. */
function square(seed = 5) {
  const sq = new Square(seed, 0);
  sq.ball = () => ({ x: 99, z: 99 });
  return sq;
}
function put(sq: Square, id: string, x: number, z: number, dir = 0): Runner {
  const r = newRunner(id, x, z, dir);
  sq.add(r);
  return r;
}
function run(sq: Square, frames: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < frames; i++) {
    sq.advance();
    out.push(...sq.events);
    sq.events.length = 0;
  }
  return out;
}

test('the square: nobody starts in a thing, wool lies where one can get it, and ways are blocked by what stands there', () => {
  for (let n = 2; n <= 6; n++)
    for (let i = 0; i < n; i++) {
      const s = start(i, n);
      assert.ok(free(s.x, s.z, 0.4), `place ${i} of ${n}`);
    }
  for (let seed = 0; seed < 20; seed++) {
    for (let i = 0; i < BALLS; i++) {
      const { x, z } = ballAt(seed, i, seed);
      assert.ok(free(x, z, 0.5));
    }
    const g = goldAt(seed, 3);
    assert.ok(free(g.x, g.z, 0.5));
  }
  for (const s of SOLIDS) {
    const [x, z] = around(s.x + 0.01, s.z, 0.3);
    assert.ok(free(x, z, 0.29), `out of the ${s.kind}`);
    const r = s.r || Math.max(s.w, s.d);
    assert.ok(blocked(s.x - r - 1, s.z, s.x + r + 1, s.z), `${s.kind} in the way`);
    assert.ok(blocked(s.x, s.z - r - 1, s.x, s.z + r + 1));
  }
  assert.ok(!blocked(-3, 3, 3, 3) && !blocked(2, 2, 2, 2));
  for (let d = 0; d < 64; d++) assert.equal(dirOf(...DIR[d]!), d);
});

test('a scarf trails behind, as long as it is, and goes round a lamp post', () => {
  const y = new Yarn();
  y.lay(0, 4, -1, 0, 4);
  assert.ok(Math.abs(y.end.x + 4.2) < 0.31, `${y.end.x}`);
  for (let i = 1; i <= 100; i++) y.pull(i * 0.05, 4, 4);
  assert.ok(Math.abs(y.end.x - 1) < 0.02 && Math.abs(y.end.z - 4) < 0.05);
  // Longer: what is new comes off the end as it is pulled along.
  y.pull(5, 4, 8);
  assert.equal(y.at.length, (Math.ceil(8 / STITCH) + 1) * 2);
  y.pull(5, 4, 2);
  assert.ok(Math.abs(y.end.x - 3) < 0.02, 'and shorter from the end');
  // Round the lamp at (4.8, 4.6): no stitch ever lies in it.
  const lamp = SOLIDS.find((s) => s.kind === 'lamp' && s.x > 0 && s.z > 0)!;
  const z = new Yarn();
  z.lay(lamp.x - 1, lamp.z - 0.6, -1, 0, 6);
  for (let i = 0; i <= 200; i++) {
    const a = -1.6 + i * 0.03;
    z.pull(lamp.x + Math.cos(a) * 0.6, lamp.z + Math.sin(a) * 0.6, 6);
    for (let k = 0; k < z.at.length; k += 2)
      assert.ok(Math.hypot(z.at[k]! - lamp.x, z.at[k + 1]! - lamp.z) > lamp.r + 0.05);
  }
});

test('running: a long scarf is heavy, nobody runs through things or each other, and a dash is a dash', () => {
  const sq = square();
  const a = put(sq, 'a', -8, 3.2);
  sq.act(a, { kind: 'steer', dir: 0, go: true });
  run(sq, 60);
  assert.ok(a.vx > SPEED * 0.9 && a.vx < SPEED);
  a.length = 40;
  run(sq, 60);
  assert.ok(a.vx < SPEED * 0.8, 'heavier');
  a.length = START_LENGTH;
  const before = a.x;
  assert.ok(sq.act(a, { kind: 'dash' }));
  assert.ok(!sq.act(a, { kind: 'dash' }), 'not twice');
  run(sq, DASH_FRAMES);
  assert.ok(a.x - before > (DASH_FRAMES / 60) * SPEED * 1.4);
  run(sq, DASH_WAIT - DASH_FRAMES - 1);
  assert.ok(!sq.canDash(a));
  run(sq, 1);
  assert.ok(sq.canDash(a));
  const other = square();
  const b = put(other, 'b', -3, 0);
  other.act(b, { kind: 'steer', dir: 0, go: true });
  const c = put(other, 'c', -6, 0);
  other.act(c, { kind: 'steer', dir: 0, go: true });
  run(other, 200);
  assert.ok(Math.hypot(b.x, b.z) > 1.8, 'not into the tree');
  assert.ok(Math.hypot(b.x - c.x, b.z - c.z) > ROOM * 0.7, 'not into each other, even with a tree behind them');
});

test('wool makes it longer and comes back somewhere else; the golden one comes now and then', () => {
  const sq = new Square(5, 0);
  const at = { ...sq.ball(3) };
  const r = put(sq, 'a', at.x, at.z);
  const [e] = run(sq, 1);
  assert.deepEqual(e, { type: 'wool', id: 'a', gold: false });
  assert.equal(r.length, Math.fround(START_LENGTH + BALL_LENGTH));
  assert.notDeepEqual(sq.ball(3), at);
  const g = square();
  const b = put(g, 'b', 6, 6);
  assert.equal(g.golden, null);
  run(g, GOLD_EVERY * 2 + 1);
  const golden = g.golden as { x: number; z: number } | null;
  Object.assign(b, golden);
  assert.deepEqual(run(g, 1), [{ type: 'wool', id: 'b', gold: true }]);
  assert.equal(b.length, START_LENGTH + GOLD_LENGTH);
  assert.equal(g.golden, null, 'they do not pile up');
});

/** `a` right at the end of `b`'s scarf. */
function caught(length = 20) {
  const sq = square();
  const b = put(sq, 'b', 3.4, 3.2, 0);
  b.length = length;
  b.yarn.lay(3.1, 3.2, -1, 0, length);
  const a = put(sq, 'a', b.yarn.end.x - 0.4, b.yarn.end.z);
  return { sq, a, b };
}

test('catch the end and it unravels into yours, until the thread is too long or held for too long', () => {
  const { sq, a, b } = caught(8);
  const first = run(sq, 1);
  assert.deepEqual(first, [{ type: 'catch', id: 'a', prey: 'b' }]);
  assert.deepEqual([a.prey, b.thief], ['b', 'a']);
  run(sq, 30);
  assert.ok(Math.abs(8 - b.length - (UNRAVEL * 30) / 60) < 0.01);
  assert.ok(Math.abs(a.length - START_LENGTH - ((UNRAVEL * 30) / 60) * KEPT) < 0.01);
  // The end goes as it gets shorter, and a thief who stands still loses it.
  const snap = run(sq, GRASP).find((e) => e.type === 'snap')!;
  assert.deepEqual([snap.why, a.prey, b.thief], [Snap.long, '', '']);
  assert.ok(Math.hypot(b.yarn.end.x - a.x, b.yarn.end.z - a.z) > THREAD - 0.2);
  // Staying at it does not help for ever.
  const long = caught(30);
  const end: SimEvent[] = [];
  for (let i = 0; i < GRASP + 20 && !end.length; i++) {
    const { x, z } = long.b.yarn.end;
    Object.assign(long.a, { x: Math.fround(x), z: Math.fround(z) });
    end.push(...run(long.sq, 1).filter((e) => e.type === 'snap'));
  }
  assert.ok(end[0]?.type === 'snap' && end[0].won > ((UNRAVEL * GRASP) / 60) * KEPT * 0.95);
});

test('something in between cuts the thread; then there is a moment of peace; and a short one cannot be caught', () => {
  const { sq, a, b } = caught(20);
  run(sq, 2);
  // The far side of a lamp post.
  b.length = 3.2;
  Object.assign(b, { x: -8.7, z: 4.6, dir: 32 });
  b.yarn.lay(-8.4, 4.6, 1, 0, 3.2);
  Object.assign(a, { x: -4.1, z: 4.6 });
  sq.runners.forEach((r) => (r.go = false));
  const e = run(sq, 1).find((q) => q.type === 'snap');
  assert.ok(e?.type === 'snap' && e.why === Snap.blocked);
  const again = caught(20);
  run(again.sq, 1);
  again.a.caughtAt = -GRASP;
  run(again.sq, 1);
  assert.equal(again.b.thief, '');
  const catches: number[] = [];
  for (let i = 0; i < SAFE_FRAMES + 20; i++) {
    const { x, z } = again.b.yarn.end;
    Object.assign(again.a, { x: Math.fround(x), z: Math.fround(z) });
    if (run(again.sq, 1).some((q) => q.type === 'catch')) catches.push(i);
  }
  assert.ok(catches[0]! >= Math.max(CATCH_WAIT, SAFE_FRAMES) - 3, `after ${catches[0]} frames`);
  const short = caught(SHORTEST);
  assert.deepEqual(run(short.sq, 30), []);
  // All of it gone: that is the end of it, too.
  const last = caught(SHORTEST + 0.6);
  const done = run(last.sq, 60).find((q) => q.type === 'snap');
  assert.ok(done?.type === 'snap' && done.why === Snap.done);
  assert.ok(Math.abs(last.b.length - SHORTEST) < 1e-3);
});

test('a page that carries on from any frame runs the very same way', () => {
  const m = new ScarfMatch({ seed: 9 });
  const bots = new BotDriver(m, 4);
  for (let i = 0; i < 6; i++) m.addPlayer(`b${i}`, `B${i}`, true);
  let checked = 0;
  for (let i = 0; i < 1500; i++) {
    bots.think();
    m.step(1 / TICK_HZ);
    if (i % 7 || !m.square) continue;
    const sq = m.square;
    const page = new Square(sq.seed, sq.goAt, true);
    page.frame = sq.frame;
    const sent = new Float32Array(5);
    for (const r of sq.runners) {
      sent.set([r.x, r.z, r.vx, r.vz, r.length]);
      const [x, z, vx, vz, length] = sent as unknown as [number, number, number, number, number];
      page.add({ ...r, x, z, vx, vz, length, yarn: new Yarn() });
    }
    const events = m.step(1 / TICK_HZ);
    page.advance();
    page.advance();
    if (events.length) continue;
    checked++;
    const flat = (r: Runner) => [r.id, r.x, r.z, r.vx, r.vz];
    // Who is being unravelled gets lighter meanwhile: a hair's breadth.
    page.runners.forEach((r, k) => {
      const s = sq.runners[k]!;
      if (sq.runners.some((q) => q.prey)) assert.ok(Math.hypot(r.x - s.x, r.z - s.z) < 0.002);
      else assert.deepEqual(flat(r), flat(s));
    });
  }
  assert.ok(checked > 60, `${checked} times`);
});

// --- the match -----------------------------------------------------------------------------------------------------
function match(n: number, rules: Partial<MatchRules> = {}) {
  const m = new ScarfMatch({ seed: 3, rules: { readyTime: 0, seed: 5, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  until(m, () => m.phase === 'play');
  return m;
}
function until(m: ScarfMatch, ok: () => boolean, secs = 5): MatchEvent[] {
  const events: MatchEvent[] = [];
  for (let i = 0; i < secs * TICK_HZ; i++) {
    if (ok()) return events;
    events.push(...m.step(1 / TICK_HZ));
  }
  assert.ok(ok(), 'in time');
  return events;
}
const R = (m: ScarfMatch, i: number) => m.square!.runner(`p${i}`)!;

test('the longest scarf wins when the time is up, as long as shown is as long, and then the next match starts', () => {
  const m = match(3, { playTime: 2, overTime: 0.2 });
  R(m, 1).length = 9.04;
  R(m, 0).length = 7.5;
  R(m, 2).length = 7.52;
  const { summary } = until(m, () => m.phase === 'over').find((e) => e.type === 'matchOver')!;
  assert.equal(summary.winner, 'p1');
  assert.deepEqual(
    summary.standings.map((s) => [s.id, s.placement, s.length]),
    [
      ['p1', 1, 9],
      ['p0', 2, 7.5],
      ['p2', 2, 7.5],
    ],
  );
  assert.deepEqual(matchAchievements(summary, 'p1'), ['first_win', 'not_a_stitch']);
  assert.deepEqual(matchAchievements(summary, 'p2'), []);
  const s = { ...summary.standings[0]!, behind: true, lost: 3, longest: 41, catches: 20, shaken: 18 };
  assert.deepEqual(matchAchievements({ ...summary, standings: [s] }, 'p1'), [
    ...['first_win', 'comeback', 'long_story', 'sticky_fingers', 'slippery'],
  ]);
  until(m, () => m.match === 2 && m.phase === 'play');
  assert.deepEqual([R(m, 1).length, m.players.get('p1')!.place], [START_LENGTH, 0]);
});

test('what is won and lost is counted, and who was behind', () => {
  const m = match(3, { playTime: 6 });
  const [a, b] = [R(m, 0), R(m, 1)];
  b.length = 15;
  R(m, 2).length = 9;
  const { x, z } = b.yarn.end;
  Object.assign(a, { x: Math.fround(x), z: Math.fround(z) });
  until(m, () => m.players.get('p1')!.lost > 0);
  const [p, q] = [m.players.get('p0')!, m.players.get('p1')!];
  assert.ok(p.catches === 1 && p.stolen > 1 && p.stolen === q.lost && q.shaken === 1);
  R(m, 2).length = 3;
  until(m, () => m.timer < 1.9);
  assert.deepEqual(
    [0, 1, 2].map((i) => m.players.get(`p${i}`)!.behind),
    [false, false, true],
  );
});

test('an action happens in the frame it is dated with, not twice, and not too far ahead', () => {
  const m = match(2);
  const sq = m.square!;
  const at = sq.frame + 7;
  const steer = { match: 1, kind: 'steer', dir: 16, go: true };
  assert.ok(m.ask('p0', { ...steer, seq: 1, at }));
  assert.ok(!m.ask('p0', { ...steer, seq: 1, at }), 'the same one again');
  for (const bad of [
    ...[null, 7, {}, { ...steer, seq: 2 }, { ...steer, seq: 2.5, at }, { ...steer, match: 9, seq: 2, at }],
    ...[
      { ...steer, seq: 2, at, kind: 'fly' },
      { ...steer, seq: 2, at, dir: NaN },
      { ...steer, seq: 2, at, go: 1 },
    ],
  ])
    assert.ok(!m.ask('p0', bad), JSON.stringify(bad));
  assert.ok(m.ask('p0', { match: 1, kind: 'dash', seq: 2, at }));
  until(m, () => R(m, 0).dashAt > 0);
  assert.equal(R(m, 0).dashAt, at);
  const now = sq.frame;
  assert.ok(m.ask('p1', { match: 1, kind: 'dash', seq: 1, at: now + 5000 }));
  until(m, () => R(m, 1).dashAt > 0);
  assert.equal(R(m, 1).dashAt, now + MAX_LEAD);
});

test('people come and go: a late one joins in, a lost connection stands still, and a leaver lets go', () => {
  const m = match(3);
  m.addPlayer('late', 'Late');
  assert.equal(m.square!.runner('late')!.length, START_LENGTH);
  assert.equal(m.players.get('late')!.whole, false);
  m.act('p0', { kind: 'steer', dir: 3, go: true });
  m.setConnected('p0', false);
  assert.equal(R(m, 0).go, false);
  Object.assign(R(m, 0), { prey: 'p1' });
  Object.assign(R(m, 1), { thief: 'p0' });
  m.removePlayer('p0');
  assert.equal(R(m, 1).thief, '');
  for (let i = 0; i < 9; i++) m.addPlayer(`x${i}`, 'X');
  assert.equal(m.players.size, 6);
});

test('bots: no seat is better, the lead goes back and forth, and nobody stands about', () => {
  const wins = [0, 0, 0, 0, 0];
  const [N, seen] = [40, { catches: 0, leads: 0, still: 0, ticks: 0, top: 0 }];
  for (let i = 0; i < N; i++) {
    const m = new ScarfMatch({ seed: i + 1 });
    const bots = new BotDriver(m, i * 7 + 3);
    for (let k = 0; k < 5; k++) m.addPlayer(`b${k}`, `B${k}`, true);
    let leader = '';
    for (let over = false; !over;) {
      bots.think();
      for (const e of m.step(1 / TICK_HZ)) {
        if (e.type === 'sim' && e.event.type === 'catch') seen.catches++;
        if (e.type !== 'matchOver') continue;
        over = true;
        seen.top += e.summary.standings[0]!.length / N;
        if (e.summary.winner) wins[+e.summary.winner.slice(1)]!++;
      }
      if (m.phase !== 'play') continue;
      const list = m.square!.runners;
      const first = list.reduce((a, b) => (b.length > a.length ? b : a)).id;
      if (first !== leader) seen.leads++;
      leader = first;
      seen.ticks += list.length;
      seen.still += list.filter((r) => Math.hypot(r.vx, r.vz) < 0.5).length;
    }
  }
  assert.ok(
    wins.every((w) => w >= 2),
    `wins ${wins}`,
  );
  assert.ok(seen.catches / N > 30 && seen.leads / N > 8, `${seen.catches / N} catches, ${seen.leads / N} leaders`);
  assert.ok(seen.still / seen.ticks < 0.06, `${((seen.still / seen.ticks) * 100).toFixed(1)} % standing`);
  assert.ok(seen.top > 15 && seen.top < 40, `${seen.top.toFixed(1)} m`);
});

test('rules from outside are checked', () => {
  assert.deepEqual(sanitizeRules({ playTime: 'x', readyTime: -3, seed: 4, autoStart: false, evil: 1 }), {
    ...{ readyTime: 0, seed: 4, autoStart: false },
  });
  assert.deepEqual(sanitizeRules(null), {});
  assert.equal(FRAME_HZ / TICK_HZ, 2);
});
