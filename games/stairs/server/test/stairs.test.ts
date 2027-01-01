import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BELLS,
  BotDriver,
  Cause,
  DUCK_FALL,
  EDGE,
  FRAME_HZ,
  LANES,
  MAX_LEAD,
  MAX_LEAP,
  Mode,
  ROOM,
  Stairs,
  StairsMatch,
  TICK_HZ,
  TOP,
  UP_FRAMES,
  WAVE_FALL,
  foamAt,
  laneOf,
  laneX,
  leapFrames,
  matchAchievements,
  newClimber,
  sanitizeRules,
  slipFall,
  type Climber,
  type MatchEvent,
  type MatchRules,
} from '../src/index.ts';

/** A staircase that has begun, with a climber on step `s`; `n` waves are kept away. */
function stairs(seed = 5, level = 1) {
  const st = new Stairs(seed, level);
  st.waveAt = 1e9;
  return st;
}
function put(st: Stairs, id: string, s: number, x: number): Climber {
  const c = newClimber(id, x);
  c.s = s;
  st.add(c);
  return c;
}
const run = (st: Stairs, frames: number) => {
  for (let i = 0; i < frames; i++) st.advance();
};
/** A lane of a step that is soapy, or dry. */
const spot = (st: Stairs, s: number, wet: boolean) =>
  laneX(Array.from({ length: LANES }, (_, l) => l).find((l) => st.foam(s, l) > 0 === wet)!);

test('every step has a dry lane and a soapy one, the wave moves them, and lanes and places agree', () => {
  for (let seed = 1; seed < 40; seed++)
    for (let s = 1; s < TOP; s++) {
      const row = Array.from({ length: LANES }, (_, l) => foamAt(seed, 4, seed % 3, s, l));
      assert.ok(row.some((f) => f === 0) && row.some((f) => f > 0.5), `seed ${seed}, step ${s}`);
    }
  for (let l = 0; l < LANES; l++) assert.equal(laneOf(laneX(l)), l);
  assert.deepEqual([laneOf(-99), laneOf(99)], [0, LANES - 1]);
  const st = new Stairs(3, 1);
  const before = Array.from({ length: LANES }, (_, l) => st.foam(9, l));
  st.frame = st.waveAt;
  while (st.waveS() >= 9) st.frame++;
  const after = Array.from({ length: LANES }, (_, l) => st.foam(9, l));
  assert.notDeepEqual(after, before);
  assert.equal(st.foam(5, 0), foamAt(3, 1, 0, 5, 0), 'not there yet');
  st.washed = 1;
  st.waveAt = 1e9;
  assert.deepEqual(
    Array.from({ length: LANES }, (_, l) => st.foam(9, l)),
    after,
    'and it stays',
  );
});

test('a leap: over the steps asked for, in its time; one step is always safe, and nobody leaves the stairs', () => {
  const st = stairs();
  const c = put(st, 'a', 4, spot(st, 5, true));
  assert.ok(st.act(c, { kind: 'leap', n: 1, dx: 0 }));
  assert.ok(!st.act(c, { kind: 'leap', n: 1, dx: 0 }), 'not in the air');
  run(st, leapFrames(1) - 1);
  assert.equal(c.mode, Mode.leap);
  assert.ok(c.s > 4.8 && c.s < 5);
  run(st, 1);
  assert.deepEqual([c.s, c.mode], [5, Mode.stand], 'on soap, but only one step');
  st.act(c, { kind: 'leap', n: 99, dx: -99 });
  run(st, leapFrames(MAX_LEAP));
  assert.equal(c.s, 5 + MAX_LEAP);
  st.act(c, { kind: 'leap', n: 1, dx: -99 });
  run(st, leapFrames(1));
  assert.equal(c.x, Math.fround(-EDGE));
});

test('a long leap onto soap wobbles: hold on and you stay, or down you go', () => {
  for (const hold of [true, false]) {
    const st = stairs();
    const c = put(st, 'a', 10, spot(st, 13, true));
    st.act(c, { kind: 'leap', n: 3, dx: 0 });
    run(st, leapFrames(3));
    assert.equal(c.mode, Mode.wobble);
    run(st, 12);
    if (hold) {
      st.act(c, { kind: 'grip', on: true });
      assert.deepEqual([c.mode, c.s], [Mode.stand, 13]);
      st.act(c, { kind: 'grip', on: false });
      assert.ok(!st.canLeap(c), 'steadying takes a moment');
      run(st, 60);
      assert.ok(st.canLeap(c));
    } else {
      run(st, 300);
      assert.deepEqual([c.s, c.mode, c.falls, c.cause], [13 - slipFall(3), Mode.stand, 1, Cause.slip]);
    }
  }
  const st = stairs();
  const c = put(st, 'a', 10, spot(st, 13, false));
  st.act(c, { kind: 'leap', n: 3, dx: 0 });
  run(st, leapFrames(3));
  assert.equal(c.mode, Mode.stand, 'a dry patch');
});

test('the wave takes everybody who neither holds on nor is in the air', () => {
  const st = stairs();
  st.waveAt = 0;
  const [idle, holds, leaps, floor] = [
    put(st, 'a', 20, -3),
    put(st, 'b', 20, -1),
    put(st, 'c', 20, 1),
    put(st, 'd', 0, 3),
  ];
  st.act(holds, { kind: 'grip', on: true });
  while (st.waveS() > 20.4) st.advance();
  st.act(leaps, { kind: 'leap', n: 1, dx: 0 });
  run(st, 90);
  assert.deepEqual([idle.falls, idle.cause, idle.to], [1, Cause.wave, 20 - WAVE_FALL]);
  assert.deepEqual([holds.falls, leaps.falls, floor.falls], [0, 0, 0]);
  assert.deepEqual([holds.s, leaps.s], [20, 21]);
  run(st, 300);
  assert.equal(st.washed, 1);
  assert.ok(st.waveAt > st.frame, 'the next one is on its way');
});

test('ducks come from the second round on, do not care who holds on, and miss whoever leaps', () => {
  assert.equal(new Stairs(1, 1).ducks(5000).length, 0);
  const st = stairs(9, 3);
  const first = st.duck(0);
  const over = put(st, 'b', 30, first.x);
  const hit = put(st, 'a', 12, first.x);
  const away = put(st, 'c', 12, first.x > 0 ? -3 : 3);
  st.act(hit, { kind: 'grip', on: true });
  st.frame = first.at;
  const at = () => st.ducks().find((d) => d.k === 0)!.s;
  while (at() > 30.9) st.advance();
  st.act(over, { kind: 'leap', n: 1, dx: 0 });
  while (at() > 11) st.advance();
  assert.deepEqual([hit.falls, hit.cause, hit.to], [1, Cause.duck, 12 - DUCK_FALL]);
  assert.deepEqual([over.falls, over.s], [0, 31]);
  assert.equal(away.falls, 0);
});

test('a tumble takes everybody in its way along, and stops at whoever holds on', () => {
  const st = stairs();
  const top = put(st, 'top', 15, 0);
  const mid = put(st, 'mid', 13, 0.4);
  const low = put(st, 'low', 11, 0.2);
  const rock = put(st, 'rock', 9, 0.1);
  const side = put(st, 'side', 13, 3);
  st.act(rock, { kind: 'grip', on: true });
  top.mode = Mode.wobble;
  top.n = 4;
  top.until = 1;
  const events = [];
  for (let i = 0; i < 120; i++) {
    st.advance();
    events.push(...st.events.splice(0));
  }
  assert.deepEqual(
    events.filter((e) => e.type === 'bowl').map((e) => [e.id, e.by, e.swept]),
    [
      ['mid', 'top', 1],
      ['low', 'top', 2],
    ],
  );
  assert.ok(events.some((e) => e.type === 'caught' && e.id === 'rock'));
  assert.deepEqual([rock.s, rock.falls, side.falls], [9, 0, 0]);
  for (const c of [top, mid, low]) assert.ok(c.s >= 7, `${c.id} at ${c.s}`);
});

test('nobody falls off the floor, or stands in somebody', () => {
  const st = stairs();
  const [a, b] = [put(st, 'a', 3, 1), put(st, 'b', 3, 1.2)];
  run(st, 60);
  assert.ok(Math.abs(a.x - b.x) >= ROOM - 0.031);
  a.mode = Mode.wobble;
  a.n = 4;
  a.until = st.frame;
  run(st, 200);
  assert.deepEqual([a.s, a.mode], [0, Mode.stand]);
});

test('a page that carries on from any frame ends up with the very same staircase', () => {
  const m = new StairsMatch({ seed: 21, rules: { readyTime: 0.2 } });
  const bots = new BotDriver(m, 4);
  for (let i = 0; i < 6; i++) m.addPlayer(`p${i}`, `P${i}`, true);
  for (let i = 0; i < 330; i++) {
    bots.think();
    m.step(1 / TICK_HZ);
  }
  const st = m.stairs!;
  const page = new Stairs(st.seed, st.level, st.goAt);
  Object.assign(page, { frame: st.frame, washed: st.washed, waveAt: st.waveAt });
  // As the numbers arrive: float32 and whole ones.
  const sent = new Float32Array(3);
  for (const c of st.climbers) {
    sent.set([c.s, c.x, c.tx]);
    page.add({ ...c, s: sent[0]!, x: sent[1]!, tx: sent[2]! });
  }
  run(st, 400);
  run(page, 400);
  assert.deepEqual(
    page.climbers.map((c) => [c.id, c.s, c.x, c.mode, c.falls]),
    st.climbers.map((c) => [c.id, c.s, c.x, c.mode, c.falls]),
  );
  assert.ok(st.climbers.some((c) => c.leaps > 5));
});

// --- the match -----------------------------------------------------------------------------------------------------
function match(n: number, rules: Partial<MatchRules> = {}) {
  const m = new StairsMatch({ seed: 3, rules: { readyTime: 0, seed: 5, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  until(m, () => m.phase === 'play');
  m.stairs!.waveAt = 1e9;
  return m;
}
function until(m: StairsMatch, ok: () => boolean, secs = 5): MatchEvent[] {
  const events: MatchEvent[] = [];
  for (let i = 0; i < secs * TICK_HZ; i++) {
    if (ok()) return events;
    events.push(...m.step(1 / TICK_HZ));
  }
  assert.ok(ok(), 'in time');
  return events;
}
const C = (m: StairsMatch, i: number) => m.stairs!.climber(`p${i}`)!;
function ring(m: StairsMatch, i: number) {
  C(m, i).s = TOP - 1;
  assert.ok(m.act(`p${i}`, { kind: 'leap', n: 1, dx: 0 }));
  until(m, () => m.phase !== 'play', 2);
}

test('first at the bell takes the round, three bells take the match, and then the next one starts', () => {
  const m = match(3, { scoreTime: 0.1, overTime: 0.2 });
  const p = (i: number) => m.players.get(`p${i}`)!;
  ring(m, 1);
  assert.deepEqual([m.ringer, p(1).bells, p(0).bells, p(1).best], ['p1', 1, 0, TOP]);
  assert.ok(p(1).fastest > 0 && p(1).clean);
  assert.ok(!m.act('p0', { kind: 'leap', n: 1, dx: 0 }), 'the round is over');
  const events: MatchEvent[] = [];
  for (const i of [0, 1, 1]) {
    until(m, () => m.phase === 'play');
    m.stairs!.waveAt = 1e9;
    ring(m, i);
  }
  events.push(...until(m, () => m.phase === 'over'));
  const { summary } = events.find((e) => e.type === 'matchOver')!;
  assert.deepEqual([summary.winner, summary.rounds], ['p1', 4]);
  assert.deepEqual(
    summary.standings.map((s) => [s.id, s.placement, s.bells]),
    [
      ['p1', 1, BELLS],
      ['p0', 2, 1],
      ['p2', 3, 0],
    ],
  );
  assert.deepEqual(matchAchievements(summary, 'p1'), ['first_win', 'squeaky_clean', 'express']);
  assert.deepEqual(matchAchievements(summary, 'p2'), []);
  until(m, () => m.match === 2 && m.phase === 'play');
  assert.deepEqual([p(1).bells, m.round], [0, 1]);
});

test('time up: the highest gets the bell; if two are, nobody does', () => {
  const m = match(2, { playTime: 0.5, rounds: 2, scoreTime: 0 });
  C(m, 0).s = 7;
  until(m, () => m.phase === 'score');
  assert.equal(m.ringer, 'p0');
  until(m, () => m.phase === 'play' && m.round === 2);
  C(m, 0).s = 4;
  C(m, 1).s = 4;
  until(m, () => m.phase === 'score');
  assert.equal(m.ringer, '');
  until(m, () => m.phase === 'over');
  assert.equal(m.winner, 'p0');
});

test('an action happens in the frame it is dated with, not twice, and not too far ahead', () => {
  const m = match(2);
  const st = m.stairs!;
  const at = st.frame + 7;
  const leap = { round: 1, kind: 'leap', n: 2, dx: 0 };
  assert.ok(m.ask('p0', { ...leap, seq: 1, at }));
  assert.ok(!m.ask('p0', { ...leap, seq: 1, at }), 'the same one again');
  for (const bad of [
    ...[null, 7, {}, { ...leap, seq: 2 }, { ...leap, seq: 2.5, at }, { ...leap, round: 9, seq: 2, at }],
    ...[
      { ...leap, seq: 2, at, kind: 'fly' },
      { ...leap, seq: 2, at, dx: NaN },
      { ...leap, seq: 2, at, n: 'x' },
    ],
    { round: 1, seq: 2, at, kind: 'grip' },
  ])
    assert.ok(!m.ask('p0', bad), JSON.stringify(bad));
  until(m, () => C(m, 0).leaps === 1, 1);
  assert.equal(C(m, 0).until, at + leapFrames(2));
  assert.ok(m.ask('p1', { ...leap, seq: 1, at: st.frame + 5000 }));
  const now = st.frame;
  until(m, () => C(m, 1).leaps === 1, 1);
  assert.equal(C(m, 1).until, now + MAX_LEAD + leapFrames(2));
});

test('people come and go: a late one starts on the floor, a lost connection lets go, and a leaver is gone', () => {
  const m = match(2);
  m.addPlayer('late', 'Late');
  assert.equal(m.stairs!.climber('late')!.s, 0);
  m.act('p0', { kind: 'grip', on: true });
  m.setConnected('p0', false);
  assert.equal(C(m, 0).held, false);
  m.removePlayer('p1');
  assert.equal(m.stairs!.climber('p1'), undefined);
  for (let i = 0; i < 9; i++) m.addPlayer(`x${i}`, 'X');
  assert.equal(m.players.size, 6);
});

test('bots: matches come to an end, no seat is better, and they do fall down', () => {
  const wins = [0, 0, 0, 0];
  let falls = 0;
  let swept = 0;
  let time = 0;
  const N = 120;
  for (let i = 0; i < N; i++) {
    const m = new StairsMatch({ seed: i + 1 });
    const bots = new BotDriver(m, i * 7 + 3);
    for (let k = 0; k < 4; k++) m.addPlayer(`b${k}`, `B${k}`, true);
    let over: Extract<MatchEvent, { type: 'matchOver' }> | null = null;
    let ready = false;
    for (let t = 0; t < 900 * TICK_HZ && !over; t++) {
      bots.think();
      for (const e of m.step(1 / TICK_HZ)) {
        if (e.type === 'matchOver') over = e;
        if (e.type === 'phase' && e.phase === 'play') ready = true;
      }
      // Every round's clock starts at zero: nobody may wait for the last one's.
      if (ready && m.phase === 'play' && m.stairs!.frame > m.stairs!.goAt + 60) {
        ready = false;
        assert.ok(
          m.stairs!.climbers.every((c) => c.leaps > 0),
          `round ${m.round}: everybody is off within a second`,
        );
      }
    }
    assert.ok(over, `match ${i} ends`);
    const { summary } = over;
    time += summary.duration / N;
    if (summary.winner) wins[+summary.winner.slice(1)]!++;
    for (const s of summary.standings) {
      falls += s.falls / N;
      swept += s.swept / N;
    }
  }
  assert.ok(
    wins.every((w) => w > N / 4 / 2),
    `wins ${wins}`,
  );
  assert.ok(falls > 25 && swept > 3, `${falls} falls, ${swept} swept away a match`);
  assert.ok(time > 90 && time < 260, `${time.toFixed(0)} s a match`);
});

test('rules from outside are checked', () => {
  assert.deepEqual(sanitizeRules({ bells: 99, playTime: 'x', readyTime: -3, seed: 4, autoStart: false, evil: 1 }), {
    ...{ bells: 7, readyTime: 0, seed: 4, autoStart: false },
  });
  assert.deepEqual(sanitizeRules(null), {});
  assert.ok(UP_FRAMES < FRAME_HZ);
});
