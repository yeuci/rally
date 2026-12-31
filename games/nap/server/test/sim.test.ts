import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  Board,
  HALF_WIDTH,
  HEIGHT,
  INK_BY_ROUND,
  LINE_RADIUS,
  Pen,
  SLEEPER_RADIUS,
  SPACING,
  STAGES,
  STEP_HZ,
  SWARM_STEPS,
  checkLine,
  decodeLine,
  encodeLine,
  inkFor,
  isFree,
  mirrored,
  nearestFree,
  stageAt,
  type Stage,
} from '../src/index.ts';

const drawn = (stage: Stage, ink: number, points: readonly (readonly [number, number])[]) => {
  const pen = new Pen(stage, ink);
  for (const [x, y] of points) pen.to({ x, y });
  return pen;
};
const run = (b: Board, steps = SWARM_STEPS) => {
  while (b.steps < steps && b.asleep) b.step();
  return b;
};

test('stages: the sleeper is clear of the scenery, the hives are free, a mirror twice is the same stage', () => {
  for (const s of STAGES) {
    for (const b of s.boxes) {
      const dx = s.sleeper.x - Math.max(b.x0, Math.min(b.x1, s.sleeper.x)),
        dy = s.sleeper.y - Math.max(b.y0, Math.min(b.y1, s.sleeper.y));
      assert.ok(Math.hypot(dx, dy) >= SLEEPER_RADIUS - 0.011, `${s.name}: the sleeper is in a wall`);
    }
    for (const h of s.hives) {
      assert.ok(isFree(s, h.x, h.y), `${s.name}: a hive in a wall`);
      assert.ok(Math.abs(h.x) < HALF_WIDTH - 0.5 && h.y < HEIGHT - 1);
      assert.ok(Math.hypot(h.x - s.sleeper.x, h.y - s.sleeper.y) > 3, `${s.name}: a hive too close`);
    }
    assert.deepEqual(mirrored(mirrored(s)).boxes, s.boxes);
  }
  for (const tier of [1, 2, 3]) assert.ok(STAGES.filter((s) => s.tier === tier).length >= 4);
});

test('every stage: without a line everyone wakes; its hint holds, also with the ink of the last round and mirrored', () => {
  for (const s of STAGES) {
    let held = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const stage = stageAt(s.id, seed % 2 === 0);
      const bare = run(new Board(stage, [], seed));
      assert.ok(!bare.asleep && bare.woke > 20 && bare.woke < 6 * STEP_HZ, `${s.name}: ${bare.woke}`);
      const pen = drawn(stage, inkFor(stage, INK_BY_ROUND.length), stage.hint);
      assert.ok(!pen.empty, `${s.name}: the hint does not fit the last round's ink`);
      if (run(new Board(stage, pen.points, seed)).asleep) held++;
    }
    assert.ok(held >= 11, `${s.name}: the hint held ${held} of 12 times`);
  }
});

test('boards replay to the last bit from the line as it was sent', () => {
  for (const s of STAGES) {
    const pen = drawn(s, s.ink, s.hint);
    const sent = encodeLine(pen.points);
    const a = new Board(s, pen.points, 99),
      b = new Board(s, decodeLine(sent), 99);
    for (let i = 0; i < SWARM_STEPS; i++) {
      a.step();
      b.step();
    }
    for (const k of ['x', 'y', 'c', 's', 'vx', 'vy', 'w', 'woke'] as const) {
      assert.ok(Object.is(a[k], b[k]), `${s.name}: ${k} ${a[k]} ${b[k]}`);
    }
    assert.deepEqual(a.bees, b.bees);
    assert.deepEqual(a.nuts, b.nuts);
  }
});

test('the simulation uses no function that engines may round differently', () => {
  for (const file of ['sim.ts', 'line.ts']) {
    const code = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[^]*?\*\/|\/\/.*/g, '');
    const used = new Set([...code.matchAll(/Math\.(\w+)/g)].map((m) => m[1]!));
    const fine = new Set(['sqrt', 'min', 'max', 'abs', 'floor', 'round', 'PI']);
    assert.deepEqual(
      [...used].filter((f) => !fine.has(f)),
      [],
      file,
    );
    if (file === 'sim.ts') assert.ok(!code.includes('**'), 'no powers');
  }
});

test('a line falls, comes to rest on the ground and stays out of the scenery and the sleeper', () => {
  const s = STAGES[0]!;
  const pen = drawn(s, 9, [
    [-2, 6],
    [2, 6.6],
  ]);
  const b = new Board({ ...s, hives: [], acorns: [] }, pen.points, 1);
  for (let i = 0; i < 600; i++) b.step();
  assert.ok(Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.w) < 0.05, `at rest: ${b.vx} ${b.vy} ${b.w}`);
  for (const p of b.world) {
    assert.ok(p.y > 1 + LINE_RADIUS - 0.05, `in the ground: ${p.y}`);
    assert.ok(Math.hypot(p.x - s.sleeper.x, p.y - s.sleeper.y) > SLEEPER_RADIUS + LINE_RADIUS - 0.05);
  }
  assert.ok(b.asleep, 'a line on the nose wakes nobody');
});

test('acorns wake the sleeper too, unless something is in between', () => {
  const s: Stage = { ...STAGES[0]!, hives: [], acorns: [{ x: 0.2, y: 12, at: 0 }] };
  const bare = run(new Board(s, [], 1));
  assert.equal(bare.by, 'acorn');
  const tent = drawn(s, 9, [
    [-1.9, 1.15],
    [0, 3.4],
    [1.9, 1.15],
  ]);
  assert.ok(run(new Board(s, tent.points, 1)).asleep);
});

test('the pen: even steps, never through anything, slides along walls, stops when the ink is gone', () => {
  const s = STAGES[0]!;
  // Straight through the sleeper and the ground.
  const pen = drawn(s, 6, [
    [-3, 1.75],
    [3, 1.75],
    [3, -4],
    [-3, -4],
  ]);
  assert.ok(pen.points.length > 5);
  pen.points.forEach((p, i) => {
    assert.ok(isFree(s, p.x, p.y, 0.012), JSON.stringify(p));
    const q = pen.points[i - 1];
    if (q) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < SPACING * 1.25);
  });
  const full = drawn(s, 2, [
    [-4, 8],
    [4, 8],
  ]);
  assert.ok(full.empty && Math.abs(full.used - 2) < 1e-9 && full.points.length === 11);
  // A finger under the ground draws along its surface.
  const floor = drawn(s, 6, [
    [-4, 0.2],
    [-2, 0.2],
  ]);
  assert.ok(floor.points.length > 8 && floor.points.every((p) => p.y > 1.1 && p.y < 1.2), JSON.stringify(floor.points));
  for (const st of STAGES) {
    for (let x = -6; x <= 6; x += 0.5) {
      for (let y = -1; y <= 14; y += 0.5) {
        const p = nearestFree(st, { x, y });
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
      }
    }
  }
});

test('lines from outside: garbage is refused, too long or through a wall is cut', () => {
  const s = STAGES[0]!;
  const good = drawn(s, s.ink, s.hint);
  assert.deepEqual(checkLine(encodeLine(good.points), s, s.ink), good.points);
  for (const bad of [null, 5, {}, 'x', '1,2;NaN,3', '1;2', '99999,1', '1,2'.repeat(900)]) {
    assert.equal(checkLine(bad, s, s.ink), null, String(bad).slice(0, 20));
  }
  assert.deepEqual(checkLine('', s, s.ink), []);
  const line = (n: number, step: number) => Array.from({ length: n }, (_, i) => `${-400 + i * step},800`).join(';');
  assert.equal(checkLine(line(40, 20), s, 3)!.length, 16, 'three units of ink');
  assert.deepEqual(checkLine(line(10, 60), s, 9), [], 'jumps are no line');
  const into = checkLine('-300,140;-300,120;-300,100;-300,80', s, 9);
  assert.deepEqual(into, [], 'into the ground: too short to count');
});

test('lines from outside: neither long steps nor points on one spot stretch the ink', () => {
  const stage = stageAt(0, false);
  const row = (step: number) => Array.from({ length: 30 }, (_, i) => ({ x: -4 + i * step, y: 6 }));
  assert.equal(checkLine(encodeLine(row(SPACING)), stage, 12)!.length, 30);
  const long = checkLine(encodeLine(row(0.24)), stage, 12)!;
  assert.ok(long.length < 18, `cut after ${long.length}`);
  assert.deepEqual(checkLine(encodeLine(row(0)), stage, 12), []);
});
