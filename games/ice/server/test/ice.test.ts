import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BotDriver,
  CRUMB,
  DIR,
  FISH,
  FRAME_HZ,
  Field,
  GX,
  HEAL,
  Ice,
  IceMatch,
  MAX_LEAD,
  Mode,
  RIDE_FRAMES,
  ROOM,
  SPEED,
  THAW_LEAVES,
  TICK_HZ,
  cellAt,
  cellX,
  cellZ,
  dirOf,
  matchAchievements,
  newWalker,
  pack,
  sanitizeRules,
  unpack,
  type MatchEvent,
  type MatchRules,
  type SimEvent,
  type Walker,
} from '../src/index.ts';

/** Ice that is open, with nothing standing on it. */
function ice(seed = 5) {
  const field = new Field(seed, 0);
  field.things.length = 0;
  return new Ice(field);
}
function put(st: Ice, id: string, x: number, z: number, dir = 0): Walker {
  const w = newWalker(id, x, z, dir);
  st.add(w);
  return w;
}
function run(st: Ice, frames: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < frames; i++) {
    st.advance();
    out.push(...st.events);
    st.events.length = 0;
  }
  return out;
}
/** Right across, at this height. */
const across = (st: Ice, z: number, by = '') => st.field.saw(-7, z, 7, z, st.frame || 1, by);

test('the ice hangs together, has room for what stands on it, and packs small', () => {
  for (let seed = 0; seed < 60; seed++) {
    const f = new Field(seed, 0);
    assert.ok(f.mass > 1500 && f.mass < 2800, `${f.mass} cells`);
    assert.equal(f.split(1).length, 0);
    assert.ok(f.things.length >= 4, `${f.things.length} things`);
    for (const t of f.things) assert.ok(f.stands(t) && f.clear(t.x, t.z, t.r));
    for (let i = 0; i < 6; i++) assert.ok(f.on(DIR[i * 10]![0] * 2, DIR[i * 10]![1] * 2.9), 'room to start');
  }
  for (let n = 0; n < 3000; n += 37) assert.equal(cellAt(cellX(n), cellZ(n)), n);
  for (let d = 0; d < 64; d++) assert.equal(dirOf(...DIR[d]!), d);
  const some = [5, 6, 7, 90, 300, 301];
  assert.equal(pack(some), '5.3 2i.1 8c.2');
  assert.deepEqual(unpack(pack([...some].reverse())), some);
  assert.deepEqual(unpack(''), []);
});

test('walking: it takes a moment to get going, and ends at the shore, at a thing and at somebody', () => {
  const st = ice();
  const w = put(st, 'a', 0, 0);
  st.act(w, { kind: 'steer', dir: 0, go: true });
  run(st, 5);
  assert.ok(w.vx > 0.5 && w.vx < SPEED * 0.6, 'slippery');
  run(st, 300);
  assert.ok(st.field.on(w.x, w.z) && !st.field.on(w.x + 0.3, w.z), 'stands at the shore');
  assert.equal(w.mode, Mode.walk);
  const b = put(st, 'b', 0, 2, 32);
  st.field.things.push({ kind: 'igloo', x: -2, z: 2, r: 0.95, turn: 0 });
  st.act(b, { kind: 'steer', dir: 32, go: true });
  run(st, 120);
  assert.ok(b.x > -0.76, 'not into the igloo');
  st.act(b, { kind: 'steer', dir: 32, go: false });
  const c = put(st, 'c', 1.5, 2);
  st.act(c, { kind: 'steer', dir: 32, go: true });
  run(st, 120);
  assert.ok(c.x - b.x > ROOM - 0.05, 'not into somebody');
});

test('whoever is pushed over the edge has to get back, and whoever pushed gets the credit', () => {
  const st = ice();
  let edge = 0;
  while (st.field.on(edge + 0.1, 0)) edge += 0.1;
  const a = put(st, 'a', edge - 0.05, 0);
  const b = put(st, 'b', edge - 0.7, 0);
  st.closed = true;
  st.act(b, { kind: 'steer', dir: 0, go: true });
  const events = run(st, 60);
  assert.ok(events.some((e) => e.type === 'slip' && e.id === 'a'));
  const end = run(st, RIDE_FRAMES).find((e) => e.type === 'splash')!;
  assert.deepEqual([end.id, end.by, a.mode], ['a', 'b', Mode.out]);
});

test('a cut from shore to shore breaks the smaller part off; one that stops short does not', () => {
  const st = ice();
  const before = st.field.mass;
  st.field.saw(-7, 2, 2, 2, 1, 'a');
  assert.deepEqual(run(st, 6), []);
  across(st, 3, 'a');
  const w = put(st, 'w', 0, 5);
  put(st, 'a', 0, 0);
  const [e] = run(st, 3);
  assert.ok(e?.type === 'break');
  assert.deepEqual([e.floe.by, e.riders], ['a', ['w']]);
  assert.equal(st.field.mass + e.floe.cells.length, before);
  assert.ok(e.floe.dz > 0.9 && !st.field.on(0, 5) && st.field.on(0, 0));
  assert.deepEqual([w.mode, w.until], [Mode.ride, st.frame + RIDE_FRAMES]);
  const z = w.z;
  const end = run(st, RIDE_FRAMES).at(-1)!;
  assert.ok(end.type === 'splash' && end.by === 'a' && end.id === 'w' && w.z > z + 0.5, 'floated off and went under');
});

test('a ring breaks off too, and a cut freezes over', () => {
  const st = ice();
  const ring = (r: number) => {
    for (let i = 0; i < 16; i++) {
      const [a, b] = [DIR[i * 4]!, DIR[((i + 1) % 16) * 4]!];
      st.field.saw(a[0] * r, a[1] * r, b[0] * r, b[1] * r, st.frame || 1, 'a');
    }
  };
  ring(1.5);
  const [e] = run(st, 3);
  assert.ok(e?.type === 'break' && e.floe.cells.length > CRUMB);
  const other = ice();
  other.field.saw(-7, 2, 0, 2, 1, 'a');
  run(other, HEAL + 2);
  other.field.saw(0, 2, 7, 2, other.frame, 'a');
  assert.deepEqual(run(other, 6), [], 'the first half has healed');
});

test('slivers between cuts stay where they are: nobody falls through a hole that does not show', () => {
  const st = ice();
  const { mass } = st.field;
  // There and back again, a hand's breadth apart, and across that.
  st.field.saw(-3, 2, 3, 2, 1, 'a');
  st.field.saw(3, 2, 3, 2.55, 1, 'a');
  st.field.saw(3, 2.55, -3, 2.55, 1, 'a');
  st.field.saw(-3, 2.55, -3, 2, 1, 'a');
  for (let x = -2.5; x < 3; x += 0.6) st.field.saw(x, 1.6, x, 3, 1, 'a');
  assert.deepEqual(run(st, HEAL + 9), []);
  assert.equal(st.field.mass, mass);
});

test('their own saw: walking across does it, and back on the ice in time they are safe', () => {
  const st = ice();
  const w = put(st, 'a', 0, 2, 32);
  st.act(w, { kind: 'steer', dir: 32, go: true });
  run(st, 130);
  st.act(w, { kind: 'steer', dir: 0, go: true });
  let broke: SimEvent | undefined;
  for (let i = 0; i < 300 && !broke; i++) broke = run(st, 1).find((e) => e.type === 'break');
  assert.ok(broke?.type === 'break' && broke.floe.by === 'a', 'sawn right across');
  // Whichever side they were on.
  if (w.mode === Mode.walk) w.z = 2.6;
  const other = ice();
  across(other, 1, 'b');
  const r = put(other, 'r', 0, 1.3);
  run(other, 3);
  assert.equal(r.mode, Mode.ride);
  other.act(r, { kind: 'steer', dir: 48, go: true });
  const saved = run(other, RIDE_FRAMES).find((e) => e.type === 'saved');
  assert.ok(saved?.type === 'saved' && saved.left > 30);
  assert.equal(r.mode, Mode.walk);
});

test('the sun takes the ice bit by bit, and leaves the last of it', () => {
  const st = ice();
  const full = st.field.mass;
  run(st, 23 * FRAME_HZ);
  assert.equal(st.field.mass, full);
  run(st, 60 * FRAME_HZ);
  assert.ok(st.field.mass <= THAW_LEAVES && st.field.mass > 20, `${st.field.mass} cells left`);
});

test('a page that is told of the pieces has the very same ice, and walks the very same way', () => {
  const m = new IceMatch({ seed: 12 });
  const bots = new BotDriver(m, 4);
  for (let i = 0; i < 6; i++) m.addPlayer(`b${i}`, `B${i}`, true);
  let page = new Field(0, 0);
  let checked = 0;
  for (let i = 0; i < 1100; i++) {
    bots.think();
    m.step(1 / TICK_HZ);
    const st = m.ice!;
    if (page.seed !== st.field.seed) page = new Field(st.field.seed, st.goAt);
    // Now and then a patch comes in.
    if (i % 7) continue;
    for (const f of st.field.floes.slice(page.floes.length)) {
      page.thaw(f.at);
      page.breakOff(unpack(pack(f.cells)), f.at, f.by);
    }
    page.thaw(st.frame);
    assert.deepEqual(page.ice, st.field.ice);
    assert.deepEqual([page.mass, page.cx, page.cz], [st.field.mass, st.field.cx, st.field.cz]);
    const ahead = new Ice(page, true);
    ahead.frame = st.frame;
    const sent = new Float32Array(4);
    for (const w of st.walkers) {
      sent.set([w.x, w.z, w.vx, w.vz]);
      ahead.add({ ...w, x: sent[0]!, z: sent[1]!, vx: sent[2]!, vz: sent[3]! });
    }
    // The next steps, if nothing happens in them.
    const { version } = page;
    const was = st.walkers.map((w) => `${w.dir} ${w.go} ${w.mode}`).join();
    m.step(1 / TICK_HZ);
    if (m.ice !== st || st.field.version !== version) continue;
    if (was !== st.walkers.map((w) => `${w.dir} ${w.go} ${w.mode}`).join()) continue;
    ahead.advance();
    ahead.advance();
    checked++;
    assert.deepEqual(
      ahead.walkers.map((w) => [w.id, w.x, w.z, w.vx, w.vz]),
      st.walkers.map((w) => [w.id, w.x, w.z, w.vx, w.vz]),
    );
  }
  assert.ok(checked > 40, `${checked} times`);
});

// --- the match -----------------------------------------------------------------------------------------------------
function match(n: number, rules: Partial<MatchRules> = {}) {
  const m = new IceMatch({ seed: 3, rules: { readyTime: 0, seed: 5, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  until(m, () => m.phase === 'play');
  return m;
}
function until(m: IceMatch, ok: () => boolean, secs = 5): MatchEvent[] {
  const events: MatchEvent[] = [];
  for (let i = 0; i < secs * TICK_HZ; i++) {
    if (ok()) return events;
    events.push(...m.step(1 / TICK_HZ));
  }
  assert.ok(ok(), 'in time');
  return events;
}
const W = (m: IceMatch, i: number) => m.ice!.walker(`p${i}`)!;
/** Everybody else ends up on a piece that `i` saws off. */
function win(m: IceMatch, i: number) {
  for (const w of m.ice!.walkers) Object.assign(w, w === W(m, i) ? { x: 0, z: -2 } : { z: 5.5 });
  m.ice!.field.saw(-7, 3.5, 7, 3.5, m.ice!.frame, `p${i}`);
  return until(m, () => m.phase !== 'play');
}

test('the last one dry takes the round, three fish take the match, and then the next one starts', () => {
  const m = match(3, { scoreTime: 0.1, overTime: 0.2 });
  const p = (i: number) => m.players.get(`p${i}`)!;
  win(m, 1);
  assert.deepEqual([m.dry, p(1).fish, p(1).dunks, p(1).haul, p(0).dips], ['p1', 1, 2, 2, 1]);
  for (const i of [0, 1, 1]) {
    until(m, () => m.phase === 'play');
    assert.equal(m.ice!.dry.length, 3, 'everybody is back');
    win(m, i);
  }
  const { summary } = until(m, () => m.phase === 'over').find((e) => e.type === 'matchOver')!;
  assert.deepEqual([summary.winner, summary.rounds], ['p1', 4]);
  assert.deepEqual(
    summary.standings.map((s) => [s.id, s.placement, s.fish, s.dunks]),
    [
      ['p1', 1, FISH, 6],
      ['p0', 2, 1, 2],
      ['p2', 3, 0, 0],
    ],
  );
  assert.deepEqual(matchAchievements(summary, 'p1'), ['first_win', 'two_birds', 'lumberjack']);
  assert.deepEqual(matchAchievements(summary, 'p2'), []);
  const own = { ...summary.standings[0]!, dips: 0, own: 1, haul: 0, dunks: 0, close: 4 };
  assert.deepEqual(matchAchievements({ ...summary, standings: [own] }, 'p1'), [
    ...['first_win', 'bone_dry', 'wrong_side', 'wet_socks'],
  ]);
  until(m, () => m.match === 2 && m.phase === 'play');
  assert.deepEqual([p(1).fish, m.round], [0, 1]);
});

test('if the last ones go under together, or time runs out, nobody gets the fish', () => {
  const m = match(2, { scoreTime: 0, rounds: 2, playTime: 3 });
  for (const w of m.ice!.walkers) w.z = 5.5;
  m.ice!.field.saw(-7, 3.5, 7, 3.5, m.ice!.frame, '');
  until(m, () => m.phase !== 'play');
  assert.equal(m.dry, '');
  until(m, () => m.round === 2 && m.phase === 'play');
  until(m, () => m.phase === 'score', 4);
  assert.equal(m.dry, '');
  until(m, () => m.phase === 'over');
  assert.equal(m.winner, null);
});

test('an action happens in the frame it is dated with, not twice, and not too far ahead', () => {
  const m = match(2);
  const st = m.ice!;
  const at = st.frame + 7;
  const steer = { round: 1, kind: 'steer', dir: 16, go: true };
  assert.ok(m.ask('p0', { ...steer, seq: 1, at }));
  assert.ok(!m.ask('p0', { ...steer, seq: 1, at }), 'the same one again');
  for (const bad of [
    ...[null, 7, {}, { ...steer, seq: 2 }, { ...steer, seq: 2.5, at }, { ...steer, round: 9, seq: 2, at }],
    ...[
      { ...steer, seq: 2, at, kind: 'fly' },
      { ...steer, seq: 2, at, dir: NaN },
      { ...steer, seq: 2, at, go: 1 },
    ],
  ])
    assert.ok(!m.ask('p0', bad), JSON.stringify(bad));
  const moved = (i: number) => {
    let frame = 0;
    until(m, () => {
      if (W(m, i).go && !frame) frame = st.frame;
      return frame > 0;
    });
    return frame;
  };
  assert.ok(Math.abs(moved(0) - at) <= 2);
  assert.ok(m.ask('p1', { ...steer, seq: 1, at: st.frame + 5000 }));
  const now = st.frame;
  assert.ok(Math.abs(moved(1) - now - MAX_LEAD) <= 2);
});

test('people come and go: a late one watches, a lost connection stands still, and a leaver is gone', () => {
  const m = match(3);
  m.addPlayer('late', 'Late');
  assert.equal(m.ice!.walker('late'), undefined);
  m.act('p0', { kind: 'steer', dir: 3, go: true });
  m.setConnected('p0', false);
  assert.equal(W(m, 0).go, false);
  m.removePlayer('p1');
  assert.equal(m.ice!.walker('p1'), undefined);
  for (let i = 0; i < 9; i++) m.addPlayer(`x${i}`, 'X');
  assert.equal(m.players.size, 6);
  m.removePlayer('p2');
  until(m, () => m.phase === 'score', 1);
  assert.equal(m.dry, 'p0', 'nobody else is left');
});

test('bots: matches come to an end, no seat is better, and it is the saws that decide', () => {
  const wins = [0, 0, 0, 0];
  const [N, seen] = [60, { splash: 0, sun: 0, rounds: 0, nobody: 0, time: 0 }];
  for (let i = 0; i < N; i++) {
    const m = new IceMatch({ seed: i + 1 });
    const bots = new BotDriver(m, i * 7 + 3);
    for (let k = 0; k < 4; k++) m.addPlayer(`b${k}`, `B${k}`, true);
    let over = false;
    for (let t = 0; t < 900 * TICK_HZ && !over; t++) {
      bots.think();
      for (const e of m.step(1 / TICK_HZ)) {
        if (e.type === 'sim' && e.event.type === 'splash') {
          seen.splash++;
          if (!e.event.by) seen.sun++;
        } else if (e.type === 'phase' && e.phase === 'score') {
          seen.rounds++;
          if (!m.dry) seen.nobody++;
        } else if (e.type === 'matchOver') {
          over = true;
          seen.time += e.summary.duration / N;
          if (e.summary.winner) wins[+e.summary.winner.slice(1)]!++;
        }
      }
    }
    assert.ok(over, `match ${i} ends`);
  }
  assert.ok(
    wins.every((w) => w > N / 4 / 2.5),
    `wins ${wins}`,
  );
  assert.ok(seen.sun < seen.splash / 3, `${seen.sun} of ${seen.splash} by the sun`);
  assert.ok(seen.nobody < seen.rounds / 7, `${seen.nobody} of ${seen.rounds} rounds without a fish`);
  assert.ok(seen.time > 90 && seen.time < 260, `${seen.time.toFixed(0)} s a match`);
});

test('rules from outside are checked', () => {
  assert.deepEqual(sanitizeRules({ fish: 99, playTime: 'x', readyTime: -3, seed: 4, autoStart: false, evil: 1 }), {
    ...{ fish: 7, readyTime: 0, seed: 4, autoStart: false },
  });
  assert.deepEqual(sanitizeRules(null), {});
  assert.equal(GX, 48);
});
