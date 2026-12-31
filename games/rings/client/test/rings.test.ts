import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FRESH,
  dailyText,
  finishDay,
  finishLevel,
  isSunday,
  keepDay,
  msToNext,
  openDay,
  parseProgress,
  points,
  puzzleNumber,
  sentDay,
  streakNow,
  weekday,
} from '../src/daily.ts';
import { notches, ringAt } from '../src/grip.ts';
import { DAILY, PRACTICE } from '../src/puzzles.ts';
import { Puzzle, decode, encode, linksOf, solve } from '../src/rings.ts';

test('a turn turns the linked rings the other way, and no others', () => {
  // A row of three: the outer two are not linked with each other.
  const p = new Puzzle([
    { x: 0, y: 0, gap: 6 },
    { x: 1, y: 0, gap: 3 },
    { x: 2, y: 0, gap: 0 },
  ]);
  assert.deepEqual(p.links, [
    { a: 0, b: 1, dir: 0 },
    { a: 1, b: 2, dir: 0 },
  ]);
  p.turn(0, 1);
  assert.deepEqual(p.gaps, [7, 2, 0]);
  p.turn(0, -1);
  assert.deepEqual(p.gaps, [6, 3, 0], 'and back');
  assert.equal(p.moves, 2);
  p.turn(1, 1);
  assert.deepEqual(p.gaps, [5, 4, 11]);
});

test('a link is open while a gap is on one of the two crossings', () => {
  for (const dir of [0, 3] as const) {
    for (let g = 0; g < 12; g++) {
      const two = (a: number, b: number) =>
        new Puzzle([
          { x: 0, y: 0, gap: a },
          { x: dir ? 0 : 1, y: dir ? 1 : 0, gap: b },
        ]);
      // The other ring's gap points away.
      const a = two(g, dir);
      assert.equal(a.isOpen(a.links[0]!), g === dir + 1 || g === (dir + 11) % 12, `first ring, ${dir}, gap ${g}`);
      const b = two(dir + 6, g);
      assert.equal(b.isOpen(b.links[0]!), g === dir + 5 || g === dir + 7, `second ring, ${dir}, gap ${g}`);
    }
  }
});

test('a ring slips off when all its links are open, which can free the next', () => {
  const p = new Puzzle([
    { x: 0, y: 0, gap: 2 },
    { x: 1, y: 0, gap: 9 },
    { x: 2, y: 0, gap: 3 },
  ]);
  assert.deepEqual(p.turn(0, -1), [[0]], 'the other two still hold');
  assert.equal(p.left, 2);
  assert.equal(p.turn(0, 1), null, 'gone: it does not turn, and that is not a move');
  assert.equal(p.moves, 1);
  // The last two only hold each other: they go together.
  assert.deepEqual(p.turn(1, 1), [[1, 2]]);
  assert.equal(p.solved, true);
  p.reset();
  assert.equal(p.left, 3);
  assert.equal(p.moves, 2, 'starting over keeps the moves');
});

test('state and restore: a go continues where it was; nonsense is refused', () => {
  const { rings, solution } = decode(DAILY[6]!);
  const p = new Puzzle(rings);
  for (const m of solution.slice(0, 5)) p.turn(m.ring, m.dir);
  const q = new Puzzle(rings);
  assert.equal(q.restore(p.state, p.moves), true);
  for (const m of solution.slice(5)) q.turn(m.ring, m.dir);
  assert.equal(q.solved, true);
  assert.equal(q.moves, solution.length);
  for (const bad of ['', '...', 'x'.repeat(rings.length), '.'.repeat(rings.length)])
    assert.equal(new Puzzle(rings).restore(bad, 3), false, bad);
});

test('every puzzle hangs together, holds at first and is solved by its solution', () => {
  const shapes = new Set<string>();
  for (const text of [...DAILY, ...PRACTICE]) {
    const { rings, solution } = decode(text);
    assert.equal(encode(rings, solution), text);
    shapes.add(text.split(':')[0]!);
    const reached = new Set([0]);
    const links = linksOf(rings);
    for (let i = 0; i < rings.length; i++)
      for (const l of links) if (reached.has(l.a) || reached.has(l.b)) reached.add(l.a).add(l.b);
    assert.equal(reached.size, rings.length, `${text} is one piece`);
    assert.ok(Math.max(...rings.map((r) => r.x)) <= 2 && Math.max(...rings.map((r) => r.y)) <= 3, `${text} fits`);
    const p = new Puzzle(rings);
    assert.deepEqual(p.settle(), [], `${text} holds`);
    for (const m of solution) {
      assert.equal(p.solved, false);
      assert.ok(p.turn(m.ring, m.dir), `${text}: turns a ring that is there`);
    }
    assert.equal(p.solved, true, text);
  }
  assert.equal(shapes.size, DAILY.length + PRACTICE.length, 'no puzzle twice');
});

test('the solutions are as short as they get (every 8th day, so each weekday, and every 5th level)', () => {
  for (const text of [...DAILY.filter((_, i) => i % 8 === 0), ...PRACTICE.filter((_, i) => i % 5 === 0)]) {
    const { rings, solution } = decode(text);
    assert.equal(solve(rings, solution.length - 1), null, text);
  }
});

test('the week gets harder, and the calendar is UTC', () => {
  const pars = [0, 1, 2, 3, 4, 5, 6].map((i) => decode(DAILY[i]!).solution.length);
  assert.deepEqual(pars, [4, 5, 6, 6, 7, 7, 8]);
  assert.equal(DAILY.length % 7, 0);
  const monday = Date.UTC(2026, 11, 28);
  assert.equal(new Date(monday).getUTCDay(), 1);
  assert.equal(puzzleNumber(monday), 1);
  assert.equal(puzzleNumber(monday + 86_399_999), 1);
  assert.equal(puzzleNumber(monday + 86_400_000), 2);
  assert.equal(puzzleNumber(0), 1, 'a clock set wrong still gets a puzzle');
  assert.equal(msToNext(monday + 1000), 86_399_000);
  assert.equal(weekday(1), 'Monday');
  assert.equal(weekday(7), 'Sunday');
  assert.equal(isSunday(14), true);
  assert.equal(dailyText(DAILY.length + 1), DAILY[0]);
});

test('points: moves first, the clock only between equals', () => {
  assert.equal(points(7, 7, 5), 1000);
  assert.equal(points(8, 7, 5), 960);
  assert.ok(points(7, 7, 1e6) > points(8, 7, 0), 'slow and short beats quick and long');
  assert.ok(points(9, 7, 60) > points(9, 7, 90));
  assert.ok(points(5000, 7, 1e6) > 0);
});

test('progress: the first go counts, days in a row, and what a save may contain', () => {
  const p = { ...FRESH };
  openDay(p, 3);
  Object.assign(p, { state: '12.', moves: 2, seconds: 9 });
  openDay(p, 3);
  assert.equal(p.moves, 2, 'opened again: still under way');
  finishDay(p, 3, 9, 61.7, 8);
  assert.deepEqual([p.points, p.unsent, p.streak, p.seconds], [954, true, 1, 61]);
  finishDay(p, 3, 8, 1, 8);
  assert.equal(p.points, 954, 'no second go');
  openDay(p, 4);
  assert.deepEqual([p.points, p.moves, p.state], [null, 0, '']);
  finishDay(p, 4, 8, 1, 8);
  assert.equal(p.streak, 2);
  assert.equal(streakNow(p, 5), 2, 'today is still to come');
  assert.equal(streakNow(p, 6), 0, 'a day missed');
  openDay(p, 6);
  finishDay(p, 6, 8, 1, 8);
  assert.deepEqual([p.streak, p.bestStreak, p.solved], [1, 2, 3]);
  assert.deepEqual(parseProgress(p), p);
  assert.deepEqual(parseProgress(null), FRESH);
  assert.deepEqual(parseProgress({ day: -1, points: 'x', practice: [3, NaN] }), { ...FRESH, practice: [3, 0] });
});

test('progress: an update about another day than the save leaves it alone', () => {
  const p = { ...FRESH };
  openDay(p, 5);
  keepDay(p, 4, { state: '123', moves: 7, seconds: 7 });
  finishDay(p, 4, 7, 7, 7);
  assert.deepEqual([p.moves, p.points, p.solved], [0, null, 0]);
  keepDay(p, 5, { state: '123', moves: 7, seconds: 7 });
  assert.deepEqual([p.state, p.moves], ['123', 7]);
  finishDay(p, 5, 8, 9, 8);
  keepDay(p, 5, { state: '1', moves: 1, seconds: 1 });
  assert.equal(p.moves, 8, 'solved is solved');
  sentDay(p, 4);
  assert.equal(p.unsent, true);
  sentDay(p, 5);
  assert.equal(p.unsent, false);
  finishLevel(p, 2, 6);
  finishLevel(p, 2, 9);
  assert.deepEqual(p.practice, [0, 0, 6]);
});

test('a finger takes the ring whose bar it is on, else the nearest', () => {
  // Linked rings: their middles are √3 radii apart.
  const row = [
    { x: 0, y: 0 },
    { x: Math.sqrt(3), y: 0 },
  ];
  assert.equal(ringAt(row, { x: 0.2, y: 0.1 }), 0);
  assert.equal(ringAt(row, { x: 1, y: 0 }), 0, 'its bar, though it is nearer to the other middle');
  assert.equal(ringAt(row, { x: Math.sqrt(3) - 1, y: 0 }), 1);
  assert.equal(ringAt([null, row[1]!], { x: 0.2, y: 0.1 }), null, 'gone');
  assert.equal(ringAt(row, { x: -1.3, y: 0 }), 0, 'just outside');
  assert.equal(ringAt(row, { x: -1.5, y: 0 }), null);
});

test('going round a ring counts, passing its middle does not', () => {
  const at = (deg: number, r = 0.8) => ({
    x: Math.cos((deg * Math.PI) / 180) * r,
    y: Math.sin((deg * Math.PI) / 180) * r,
  });
  assert.ok(Math.abs(notches(at(20), at(50)) - 1) < 1e-9);
  assert.ok(Math.abs(notches(at(170), at(-160)) - 1) < 1e-9, 'over the seam');
  assert.ok(Math.abs(notches(at(-170), at(160)) + 1) < 1e-9);
  assert.equal(notches(at(10), at(190)), 0, 'straight across, in one go');
  let sum = 0;
  for (let i = 0; i < 40; i++)
    sum += Math.abs(notches({ x: -0.8 + i * 0.04, y: 0.07 }, { x: -0.76 + i * 0.04, y: 0.07 }));
  assert.ok(sum < 0.6, `a swipe past the middle is no move: ${sum}`);
  assert.equal(notches({ x: 0.05, y: 0 }, { x: -0.2, y: 0.2 }), 0, 'from the middle');
});
