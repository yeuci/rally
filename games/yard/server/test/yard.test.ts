import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BODY,
  BOT_FILL,
  BotDriver,
  DIR,
  Ground,
  HEAVE_FRAMES,
  HEAVE_WAIT,
  HIGHEST,
  ISLAND,
  KERB,
  LAP,
  MAX_LEAD,
  NOWHERE,
  ROAD,
  ROOM,
  SALT,
  SALT_EVERY,
  SALT_FIRST,
  SPEED,
  STUCK_FRAMES,
  Snow,
  SnowReader,
  SnowTeller,
  Street,
  TICK_HZ,
  TURN,
  VERGE,
  YardMatch,
  applyChanges,
  between,
  councilAt,
  dirOf,
  matchAchievements,
  middleOf,
  newPlough,
  packChanges,
  rimOf,
  sanitizeRules,
  type MatchRules,
  type MatchSummary,
  type Plough,
  type SimEvent,
} from '../src/index.ts';

/** A street with the same snow everywhere, on which nobody has begun yet. */
function street(gardens = 4, units = 14, seed = 5) {
  const s = new Street(seed, gardens, 0);
  for (const n of s.ground.cells) s.snow.h[n] = units;
  return s;
}
function put(s: Street, id: string, garden: number, x?: number, z?: number, head?: number): Plough {
  const p = newPlough(id, garden, s.ground);
  if (x !== undefined) Object.assign(p, { x: Math.fround(x), z: Math.fround(z!) });
  if (head !== undefined) Object.assign(p, { head, want: head });
  s.add(p);
  return p;
}
function run(s: Street, frames: number): SimEvent[] {
  for (let i = 0; i < frames; i++) s.advance();
  return s.events.splice(0);
}
/** As if it did not snow, and the council were on holiday. */
function calm(s: Street) {
  s.snow.fall = () => {};
  (s as unknown as { council(): void }).council = () => {};
  (s as unknown as { salt(): void }).salt = () => {};
  return s;
}
function match(n: number, rules: Partial<MatchRules> = {}, seed = 3) {
  const m = new YardMatch({ seed, rules: { readyTime: 0.1, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  return m;
}
const until = (m: YardMatch, phase: string, most = 20_000) => {
  for (let i = 0; i < most && m.phase !== phase; i++) m.step(1 / TICK_HZ);
  assert.equal(m.phase, phase);
};

test('the ground: gardens of one size, each with its own two neighbours, round a road and an island', () => {
  for (let n = 2; n <= 6; n++) {
    const g = new Ground(n);
    const [lo, hi] = [Math.min(...g.size), Math.max(...g.size)];
    assert.ok(hi - lo <= 14, `${n}: ${g.size.join(' ')}`);
    for (let i = 0; i < n; i++) {
      const d = DIR[middleOf(i, n)]!;
      assert.equal(g.garden(d[0] * 5, d[1] * 5), i);
      assert.equal(g.owner[g.cell(d[0] * 5, d[1] * 5)], i);
    }
    assert.equal(g.owner[g.cell(0, 2)], ROAD);
    assert.equal(g.cell(0, 0), -1, 'no snow on the island');
    assert.equal(g.cell(g.rim + 0.3, 0), -1);
    assert.equal(g.cell(99, -99), -1);
    for (const c of g.cells) {
      const { x, z } = g.place(c);
      assert.equal(g.cell(x, z), c);
      assert.ok(Math.hypot(x, z) >= ISLAND && Math.hypot(x, z) < rimOf(n));
    }
  }
  assert.ok(middleOf(0, 4) === TURN / 4, 'the first is towards us');
});

test('headings: the short way round', () => {
  assert.equal(between(10, 20), 10);
  assert.equal(between(TURN - 5, 5), 10);
  assert.equal(between(5, TURN - 5), -10);
  assert.equal(dirOf(1, 0), 0);
  assert.equal(dirOf(0, 1), TURN / 4);
  assert.equal(dirOf(-1, 0), TURN / 2);
});

test('snow slides until it is no steeper than it can be, and none is lost', () => {
  const s = new Snow(new Ground(4));
  s.pour(4, 4, 6000, 0, 0);
  assert.equal(s.total, 6000);
  assert.ok(Math.max(...s.h) <= HIGHEST, 'what does not fit lies next to it');
  for (let f = 0; f < 3000; f++) s.slide(f);
  assert.equal(s.total, 6000);
  assert.ok(Math.max(...s.h) < 170, 'a heap, not a tower');
  for (let n = 0; n < s.h.length; n++) if (s.ground.owner[n] === NOWHERE) assert.equal(s.h[n], 0);
});

test('what does not fit goes to the nearest place, whatever side of the street it is on', () => {
  for (const [x, z] of [
    [0, 7.7],
    [0, -7.7],
    [7.7, 0],
    [-7.7, 0],
  ] as const) {
    const s = new Snow(new Ground(4));
    // Against the wall, outwards: nowhere to go that way.
    s.pour(x, z, 4000, Math.sign(x), Math.sign(z));
    for (let n = 0; n < s.h.length; n++) {
      if (!s.h[n]) continue;
      const at = s.ground.place(n);
      assert.ok(Math.hypot(at.x - x, at.z - z) < 2, `${at.x} ${at.z} is far from ${x} ${z}`);
    }
  }
});

test('the blade takes snow along, never any away, and a big heap is slow', () => {
  const s = calm(street(4, 14));
  const p = put(s, 'a', 0, -4.5, 5.2, 0);
  const before = s.snow.total;
  s.act(p, { kind: 'steer', dir: 0, go: true });
  run(s, 25);
  const fast = p.v;
  run(s, 75);
  assert.equal(s.snow.total, before);
  assert.ok(s.load(p) > 500, `${s.load(p)}`);
  assert.ok(p.v < SPEED * 0.8 && p.v < fast + 0.2, `${p.v} after ${fast}`);
  const behind = s.ground.cell(p.x - 1.5, p.z);
  assert.ok(s.snow.h[behind]! < 4, 'the grass can be seen');
  // On an empty street it goes as fast as it can.
  const t = calm(street(4, 0));
  const q = put(t, 'a', 0, -4.5, 5.2, 0);
  t.act(q, { kind: 'steer', dir: 0, go: true });
  run(t, 60);
  assert.ok(Math.abs(q.v - SPEED) < 0.01);
});

test('whoever pushes it into a garden is remembered for it', () => {
  const s = calm(street(4, 14));
  // From the bottom garden towards the one on the right.
  const p = put(s, 'a', 0, 1.5, 5.5, dirOf(1, -0.3));
  s.act(p, { kind: 'steer', dir: dirOf(1, -0.3), go: true });
  const was = s.snow.sums();
  run(s, 110);
  const now = s.snow.sums();
  const right = s.ground.garden(6, 0);
  assert.ok(now[right]! > was[right]! + 300 && now[0]! < was[0]! - 300);
  assert.ok(s.moved[right]! > 300, `${s.moved[right]}`);
  assert.ok(s.moved[0]! < -300);
});

test('a plough turns on the spot before it drives off, and stays on the street', () => {
  const s = calm(street(3, 0));
  const p = put(s, 'a', 0, 0, 5, 0);
  s.act(p, { kind: 'steer', dir: TURN / 2, go: true });
  run(s, 45);
  assert.equal(p.head, TURN / 2);
  assert.ok(Math.hypot(p.x, p.z - 5) < 1.2, 'in a tight bend');
  run(s, 400);
  assert.ok(Math.hypot(p.x, p.z) <= s.ground.rim + VERGE + 1e-3);
  // Into the island: round it or not at all.
  s.act(p, { kind: 'steer', dir: dirOf(-p.x, -p.z), go: true });
  run(s, 400);
  assert.ok(Math.hypot(p.x, p.z) >= ISLAND + BODY - 1e-3);
  s.act(p, { kind: 'steer', dir: p.head, go: false });
  run(s, 120);
  assert.equal(p.v, 0);
});

test('nobody drives through anybody, nor through the council', () => {
  const s = calm(street(4, 0));
  const a = put(s, 'a', 0, -1.5, 5, 0);
  const b = put(s, 'b', 1, 1.5, 5, TURN / 2);
  s.act(a, { kind: 'steer', dir: 0, go: true });
  s.act(b, { kind: 'steer', dir: TURN / 2, go: true });
  run(s, 200);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > ROOM * 0.85);
  for (let i = 0; i < LAP; i++) {
    s.act(a, { kind: 'steer', dir: dirOf(-a.x, -a.z), go: true });
    run(s, 1);
    const c = councilAt(s.seed, s.frame, s.goAt);
    assert.ok(Math.hypot(a.x - c.x, a.z - c.z) > 1.0, `frame ${s.frame}`);
  }
});

test('heaving: over the fence in one throw, again only after a while, and whoever stands there is stuck', () => {
  const s = calm(street(4, 30));
  const p = put(s, 'a', 0, -1, 5, 0);
  const q = put(s, 'b', 1, p.x + 4.4, 5, 0);
  assert.equal(s.act(p, { kind: 'heave' }), true);
  const before = s.snow.total + p.flying;
  const { flying } = p;
  assert.ok(flying > 300, `${flying}`);
  assert.equal(s.act(p, { kind: 'heave' }), false, 'not twice');
  const ev = run(s, HEAVE_FRAMES + 1);
  const land = ev.find((e) => e.type === 'land');
  assert.deepEqual(land, { type: 'land', id: 'a', amount: flying, hit: ['b'] });
  assert.equal(s.snow.total, before, 'all of it came down');
  s.act(q, { kind: 'steer', dir: 0, go: true });
  const { x } = q;
  run(s, STUCK_FRAMES - 3);
  assert.equal(q.x, x, 'dig first');
  run(s, 30);
  assert.ok(q.x > x);
  assert.equal(s.canHeave(p), false);
  s.frame = p.heaveAt + HEAVE_WAIT;
  for (const n of s.ground.cells) s.snow.h[n] = 30;
  assert.equal(s.act(p, { kind: 'heave' }), true);
  // With nothing before the blade there is nothing to heave.
  const t = calm(street(4, 0));
  const r = put(t, 'a', 0);
  assert.equal(t.act(r, { kind: 'heave' }), false);
});

test('salt comes to the gate of whoever needs it most, and melts what the blade touches until it is used up', () => {
  const s = street(4, 20);
  s.snow.fall = () => {};
  (s as unknown as { council(): void }).council = () => {};
  for (const n of s.ground.cells) if (s.ground.owner[n] === 2) s.snow.h[n] = 40;
  const ps = [0, 1, 2, 3].map((g) => put(s, `p${g}`, g));
  run(s, SALT_FIRST);
  const { sack } = s;
  assert.equal(sack.at, SALT_FIRST);
  assert.equal(s.ground.garden(sack.x, sack.z), 2);
  assert.ok(Math.abs(Math.hypot(sack.x, sack.z) - KERB) < 1);
  const p = ps[0]!;
  Object.assign(p, { x: sack.x, z: sack.z });
  const ev = run(s, 1);
  assert.deepEqual(ev, [{ type: 'salt', id: 'p0' }]);
  assert.equal(s.sack.at, 0);
  assert.equal(p.salt, SALT);
  const before = s.snow.total;
  // Out into the deep snow with it, and back and forth until there is none left.
  for (let i = 0; i < 40 && p.salt; i++) {
    s.act(p, { kind: 'steer', dir: dirOf(-p.x, -p.z) + (i % 2 ? 340 : 600), go: true });
    run(s, 40);
  }
  assert.equal(p.salt, 0);
  assert.equal(s.snow.total, before - SALT);
  // Nobody has to fetch one before the next can come, but there is only ever one.
  run(s, SALT_FIRST + SALT_EVERY * 2 - s.frame);
  assert.ok(s.sack.at > 0);
});

test('the council goes round all day and throws the road into the gardens', () => {
  const s = street(4, 20);
  s.snow.fall = () => {};
  const before = s.snow.sums();
  const total = s.snow.total;
  run(s, LAP + 5);
  assert.equal(s.snow.total, total);
  const after = s.snow.sums();
  for (let g = 0; g < 4; g++) assert.ok(after[g]! > before[g]!, `garden ${g}`);
  const a = councilAt(9, 100, 100);
  const b = councilAt(9, 100 + LAP, 100);
  assert.deepEqual([a.x, a.z], [b.x, b.z]);
});

test('the wire: changes only, and a page that reads them has the same snow to the last flake', () => {
  const was = new Uint8Array(1000);
  const now = was.slice();
  for (const n of [0, 1, 300, 811, 812, 999]) now[n] = n % 250 || 7;
  const bytes = packChanges(was, now);
  assert.ok(bytes.length < 20);
  const got = was.slice();
  assert.equal(applyChanges(got, bytes), true);
  assert.deepEqual(got, now);
  assert.equal(applyChanges(new Uint8Array(10), Uint8Array.of(12, 1)), false);
  assert.equal(applyChanges(new Uint8Array(10), Uint8Array.of(3)), false);

  const m = new YardMatch({ seed: 4, rules: { readyTime: 0.1, playTime: 20 } });
  const bots = new BotDriver(m, 5);
  for (let i = 0; i < 4; i++) m.addPlayer(`b${i}`, `B${i}`, true);
  m.step(1 / TICK_HZ);
  const s = m.street!;
  const sky = { seed: s.seed, gardens: 4, goAt: s.goAt, stormAt: s.stormAt };
  const teller = new SnowTeller(s.snow, sky, s.frame);
  const reader = new SnowReader(sky);
  const late = new SnowReader(sky);
  assert.equal(reader.read(teller.all()), true);
  let sent = 0;
  let n = 0;
  for (let i = 0; m.phase !== 'over'; i++) {
    bots.think();
    m.step(1 / TICK_HZ);
    if (i % 3 === 2) continue;
    const news = teller.news(s.snow, s.frame);
    sent += news.length;
    n++;
    assert.equal(reader.read(news), true);
    if (i === 201) {
      assert.equal(late.read(news), false, 'this one has missed the beginning');
      assert.equal(late.read(teller.all()), true);
    } else if (i > 201) assert.equal(late.read(news), true);
  }
  const last = teller.news(s.snow, s.frame);
  assert.ok(reader.read(last) && late.read(last));
  assert.deepEqual(reader.snow.h, s.snow.h);
  assert.deepEqual(late.snow.h, s.snow.h);
  assert.equal(reader.frame, s.frame);
  assert.ok((sent / n) * 20 < 9000, `${((sent / n) * 20) | 0} bytes a second`);
});

test('a match: gardens are drawn, the least snow wins, and the worst neighbour is named', () => {
  const m = match(3);
  until(m, 'play');
  const s = m.street!;
  assert.equal(s.ground.gardens, 3);
  calm(s);
  const gardenOf = (id: string) => s.plough(id)!.garden;
  for (const n of s.ground.cells)
    s.snow.h[n] = [4, 30, 12][['p0', 'p1', 'p2'].findIndex((p) => gardenOf(p) === s.ground.owner[n])] ?? 0;
  s.moved[gardenOf('p0') * 3 + gardenOf('p1')] = 9000;
  s.moved[gardenOf('p2') * 3 + gardenOf('p1')] = 400;
  m.setTimer(0.01);
  let summary: MatchSummary | null = null;
  for (const e of m.step(1 / TICK_HZ)) if (e.type === 'matchOver') summary = e.summary;
  assert.equal(m.phase, 'over');
  assert.equal(m.winner, 'p0');
  assert.deepEqual(
    summary!.standings.map((x) => [x.id, x.placement, Math.round(x.depth)]),
    [
      ['p0', 1, 2],
      ['p2', 2, 6],
      ['p1', 3, 15],
    ],
  );
  const loser = m.players.get('p1')!;
  assert.deepEqual([loser.giver, loser.given], ['p0', 720]);
  assert.equal(m.players.get('p0')!.sent, 720);
  assert.deepEqual(matchAchievements(summary!, 'p0'), ['first_win', 'spotless']);
  assert.deepEqual(matchAchievements(summary!, 'nobody'), []);
  until(m, 'waiting');
  until(m, 'ready');
  assert.equal(m.match, 2);
  assert.equal(m.players.get('p1')!.given, 0);
});

test('as deep as shown is a tie, and nobody has won', () => {
  const m = match(2);
  until(m, 'play');
  calm(m.street!);
  for (const n of m.street!.ground.cells) m.street!.snow.h[n] = 10;
  m.setTimer(0);
  m.step(1 / TICK_HZ);
  assert.equal(m.winner, null);
  assert.deepEqual(
    [...m.players.values()].map((p) => p.place),
    [1, 1],
  );
});

test('whoever comes in the middle moves into an empty house; without one they watch until the next match', () => {
  const m = match(3);
  until(m, 'play');
  const { garden } = m.street!.plough('p1')!;
  m.addPlayer('late', 'Late');
  assert.equal(m.street!.plough('late'), undefined);
  m.removePlayer('p1');
  m.addPlayer('ann', 'Ann');
  assert.equal(m.street!.plough('ann')!.garden, garden);
  assert.equal(m.players.get('ann')!.whole, false);
  assert.equal(m.act('late', { kind: 'heave' }), false);
  m.setTimer(0);
  m.step(1 / TICK_HZ);
  assert.equal(m.players.get('late')!.place, 0);
  until(m, 'waiting');
  until(m, 'play');
  assert.equal(m.street!.ground.gardens, 4);
  assert.ok(m.street!.plough('late'));
});

test('actions: dated, in order, and nothing else gets through', () => {
  const m = match(2);
  until(m, 'play');
  const { frame } = m.street!;
  const good = { match: 1, seq: 1, at: frame + 5, kind: 'steer', dir: 700, go: true };
  for (const bad of [
    null,
    'x',
    { ...good, match: 2 },
    { ...good, seq: 0 },
    { ...good, seq: 1.5 },
    { ...good, at: NaN },
    { ...good, dir: 'a' },
    { ...good, go: 1 },
    { ...good, kind: 'fly' },
  ])
    assert.equal(m.ask('p0', bad), false, JSON.stringify(bad));
  assert.equal(m.ask('p0', good), true);
  assert.equal(m.ask('p0', good), false, 'once');
  assert.equal(m.ask('p0', { ...good, seq: 2, at: 1e9, dir: -3 }), true);
  m.step(1 / TICK_HZ);
  assert.equal(m.players.get('p0')!.seq, 0);
  while (m.street!.frame < frame + 8) m.step(1 / TICK_HZ);
  assert.equal(m.players.get('p0')!.seq, 1);
  assert.equal(m.street!.plough('p0')!.want, 700);
  while (m.street!.frame < frame + MAX_LEAD + 2) m.step(1 / TICK_HZ);
  assert.equal(m.street!.plough('p0')!.want, TURN - 3);
  m.setConnected('p0', false);
  assert.equal(m.street!.plough('p0')!.go, false);
});

test('rules from outside: only known ones, within reason', () => {
  assert.deepEqual(sanitizeRules({ playTime: 1e9, readyTime: -3, minPlayers: 2.4, autoStart: 'no', x: 1, seed: 7 }), {
    playTime: 600,
    readyTime: 0,
    minPlayers: 2,
    seed: 7,
  });
  assert.deepEqual(sanitizeRules(null), {});
});

test('bots: no garden is better than another, and whoever does nothing is snowed in', () => {
  const wins = [0, 0, 0, 0];
  const depth = [0, 0, 0, 0];
  let idle = 0;
  const games = 24;
  for (let g = 0; g < games; g++) {
    const m = new YardMatch({ seed: Math.imul(g + 1, 2654435761) >>> 0, rules: { readyTime: 0.1 } });
    const bots = new BotDriver(m, Math.imul(g + 9, 1103515245) >>> 0);
    // In every other one somebody has gone to bed.
    const asleep = g % 2 === 1;
    for (let i = 0; i < BOT_FILL; i++) m.addPlayer(`b${i}`, `B${i}`, !(asleep && i === 0));
    while (m.phase !== 'over') {
      bots.think();
      m.step(1 / TICK_HZ);
    }
    if (asleep) {
      idle += m.players.get('b0')!.place === BOT_FILL ? 1 : 0;
      continue;
    }
    for (const q of m.street!.ploughs) {
      depth[q.garden]! += m.players.get(q.id)!.depth / (games / 2);
      if (m.winner === q.id) wins[q.garden]!++;
    }
  }
  assert.ok(idle >= games / 2 - 1, `${idle} of ${games / 2}`);
  assert.ok(Math.max(...depth) < Math.min(...depth) * 1.6, depth.map((d) => d.toFixed(1)).join(' '));
  assert.ok(Math.max(...wins) < games / 2 - 2, wins.join(' '));
});
