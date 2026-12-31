import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type BotLevel,
  DeclareSim,
  MODE_RULES,
  type Seat,
  type SimEvent,
  THINGS_IN_BAG,
  roundsFor,
  shows,
} from '../src/sim.ts';
import { CASE, FORBIDDEN_NAMES, THING_NAMES, distanceTo, inside, samples, thingDef } from '../src/things.ts';

const humans = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, kind: 'human' }));
const bots = (levels: BotLevel[]): Seat[] =>
  levels.map((level, i) => ({ name: `Bot ${i + 1}`, kind: 'bot' as const, level }));

function run(sim: DeclareSim, until: (s: DeclareSim) => boolean, dt = 1 / 60, max = 1200): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let t = 0; t < max && !until(sim); t += dt) seen.push(...sim.advance(dt));
  assert.ok(until(sim), 'reached');
  return seen;
}
/** Everybody packs as dealt; stops at the first look. */
function toScanner(sim: DeclareSim) {
  while (sim.phase === 'pass' || sim.phase === 'pack') {
    sim.ready();
    sim.zip();
  }
  run(sim, (s) => s.phase === 'spot');
}

test('every outline fits the case at any angle, and can be tapped in its middle', () => {
  for (const name of [...THING_NAMES, ...FORBIDDEN_NAMES]) {
    const def = thingDef(name);
    for (let a = 0; a < 6.3; a += 0.37) {
      const at = inside(def, { x: 9, y: -9, angle: a });
      for (const [px, py] of samples(def)) {
        const x = at.x + px * Math.cos(a) - py * Math.sin(a);
        const y = at.y + px * Math.sin(a) + py * Math.cos(a);
        assert.ok(Math.abs(x) <= CASE.w / 2 + 1e-9 && Math.abs(y) <= CASE.h / 2 + 1e-9, `${name} at ${a.toFixed(2)}`);
      }
    }
    assert.ok(distanceTo(def, { x: 0, y: 0, angle: 0 }, 0, 0) <= 0.12, `${name}: its middle is on it`);
  }
});

test('everybody gets the same things and one forbidden one; people pack in turn, the others looking away', () => {
  const sim = new DeclareSim(humans(3), 5);
  assert.deepEqual(sim.bags[0], sim.bags[1]);
  assert.notEqual(sim.bags[0], sim.bags[1]);
  assert.equal(sim.bags[0]!.length, THINGS_IN_BAG + 1);
  assert.equal(sim.bags[0]!.filter((p) => p.forbidden).length, 1);
  assert.equal(sim.phase, 'pass');
  run(sim, () => true);
  for (let i = 0; i < 900; i++) sim.advance(1 / 15);
  assert.equal(sim.phase, 'pass', 'the phone travels at its own pace');
  assert.equal(sim.zip(), false);
  assert.equal(sim.ready(), true);
  assert.equal(sim.ready(), false);
  assert.equal(sim.zip(), true);
  assert.equal(sim.phase, 'pass');
  assert.equal(sim.current, 1);
  sim.ready();
  const events = run(sim, (s) => s.current === 2);
  assert.deepEqual(events.at(-2), { type: 'zipped', player: 1 }, 'the time ran out');
});

test('packing moves things, keeps them inside the case and puts the last one on top', () => {
  const sim = new DeclareSim(humans(2), 3);
  assert.equal(sim.move(0, { x: 1 }), false, 'not before the phone is there');
  sim.ready();
  const id = sim.bag[0]!.id;
  assert.equal(sim.move(id, { x: 50, y: 0, angle: 1 }), true);
  const top = sim.bag.at(-1)!;
  assert.equal(top.id, id);
  assert.ok(top.x < CASE.w / 2);
  assert.equal(top.angle, 1);
  assert.equal(sim.move(id, { x: NaN }), false);
  assert.equal(sim.move(99, { x: 0 }), false);
  assert.ok(!sim.bags[1]!.some((p) => p.id === id && p.angle === 1), 'only in this bag');
  assert.equal(sim.bag.length, THINGS_IN_BAG + 1);
});

test('one tap each: a find is a point for the rival, a miss one for the smuggler, a clean sweep one more', () => {
  const sim = new DeclareSim(humans(3), 8);
  toScanner(sim);
  const { owner } = sim;
  const at = sim.contraband();
  assert.notEqual(sim.current, owner);
  assert.equal(sim.tap(9, 9), false, 'outside the case');
  assert.equal(sim.tap(at.x, at.y), true);
  const second = sim.current;
  assert.notEqual(second, owner);
  sim.tap(at.x > 0 ? -2.1 : 2.1, at.y);
  const first = sim.taps[0]!.player;
  assert.equal(sim.phase, 'reveal');
  assert.deepEqual(
    sim.taps.map((t) => t.hit),
    [true, false],
  );
  assert.equal(sim.players[first]!.points, 1);
  assert.equal(sim.players[second]!.points, 0);
  assert.equal(sim.players[owner]!.points, 1);
  run(sim, (s) => s.phase === 'spot');
  assert.notEqual(sim.owner, owner);
  const next = sim.owner;
  const before = sim.players[next]!.points;
  const events = run(sim, (s) => s.phase === 'reveal');
  assert.deepEqual(
    sim.taps.map((t) => t.x),
    [null, null],
    'nobody tapped in time',
  );
  assert.equal(sim.players[next]!.points, before + 3);
  assert.equal(events.filter((e) => e.type === 'reveal' && e.sweep).length, 1);
});

test('things lying over it hide it, metal more than the rest', () => {
  const sim = new DeclareSim(humans(2), 3);
  const target = { ...sim.contraband(0), x: 0, y: 0, angle: 0 };
  const lay = (name: 'pan' | 'shirt', x: number) => ({
    ...target,
    id: 9,
    forbidden: false,
    name,
    stuff: thingDef(name).stuff,
    x,
  });
  assert.equal(shows(target, [target]), 1);
  assert.equal(shows(target, [target, lay('shirt', 1.9)]), 1, 'beside it');
  const one = shows(target, [target, lay('shirt', 0)]);
  const two = shows(target, [target, lay('shirt', 0), lay('pan', 0.3)]);
  assert.ok(one < 0.9 && two < one, `${one} ${two}`);
});

test('a match ends after its rounds, each with its own forbidden thing, and everybody has a place', () => {
  for (const n of [2, 3, 4, 6]) {
    for (const mode of ['classic', 'old'] as const) {
      const sim = new DeclareSim(bots(Array.from({ length: n }, () => 'normal' as const)), n * 7, mode);
      const events = run(sim, (s) => s.finished, 1 / 10);
      const rounds = events.filter((e) => e.type === 'round');
      assert.equal(rounds.length, roundsFor(n));
      assert.equal(new Set(rounds.map((r) => r.forbidden)).size, rounds.length);
      assert.equal(events.filter((e) => e.type === 'reveal').length, n * roundsFor(n));
      assert.equal(events.filter((e) => e.type === 'tap').length, n * (n - 1) * roundsFor(n));
      assert.deepEqual(
        sim.players.map((p) => p.place).sort(),
        Array.from({ length: n }, (_, i) => i + 1),
      );
      const best = Math.max(...sim.players.map((p) => p.points));
      assert.equal(sim.players[sim.winner!]!.points, best);
    }
  }
});

test('the same match at any frame rate', () => {
  const play = (dt: number) => {
    const sim = new DeclareSim(bots(['easy', 'normal', 'hard', 'normal']), 99);
    run(sim, (s) => s.finished, dt);
    return JSON.stringify([sim.tick, sim.players, sim.bags]);
  };
  const at60 = play(1 / 60);
  assert.equal(play(1 / 30), at60);
  assert.equal(play(1 / 144), at60);
  assert.equal(play(0.071), at60);
});

test('bots: better ones see more and hide better, and nobody always or never finds it', () => {
  const tally = { easy: [0, 0, 0], normal: [0, 0, 0], hard: [0, 0, 0] } as Record<BotLevel, [number, number, number]>;
  const levels: BotLevel[] = ['easy', 'normal', 'hard'];
  for (let seed = 1; seed <= 240; seed++) {
    const seats = levels.map((_, i) => levels[(i + seed) % 3]!);
    const sim = new DeclareSim(bots(seats), seed);
    run(sim, (s) => s.finished, 0.25);
    for (const p of sim.players) {
      const t = tally[p.level!];
      t[0] += p.finds / (2 * sim.rounds);
      t[1] += p.fooled / (2 * sim.rounds);
      t[2] += p.place === 1 ? 1 : 0;
    }
  }
  const rate = (l: BotLevel, k: number) => tally[l][k]! / 240;
  const all = levels.map((l) => [0, 1, 2].map((k) => rate(l, k).toFixed(2)).join('/')).join('  ');
  if (process.env.SHOW) console.log(`finds/fooled/wins: ${all}`);
  for (const k of [0, 1, 2]) {
    assert.ok(rate('easy', k) < rate('normal', k) && rate('normal', k) < rate('hard', k), all);
  }
  for (const l of levels) for (const k of [0, 1]) assert.ok(rate(l, k) > 0.12 && rate(l, k) < 0.88, all);
});

test('the turn timers follow the mode', () => {
  const sim = new DeclareSim([humans(1)[0]!, ...bots(['easy'])], 4, 'old');
  assert.equal(sim.phase, 'pack', 'alone against bots: no passing round');
  assert.equal(sim.timeLeft, MODE_RULES.old.packSeconds);
});
