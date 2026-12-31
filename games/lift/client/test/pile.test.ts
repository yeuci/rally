import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pile, closest } from '../src/pile.ts';
import { rng } from '../src/sim.ts';

const BOX = { half: 2, height: 4.4 };
/** Radius and height, about the passengers'. */
const SIZES = [
  [0.3, 1.25],
  [0.33, 1.4],
  [0.42, 1.8],
  [0.45, 1.95],
  [0.62, 2.3],
] as const;

function fill(n: number, seed: number): Pile {
  const random = rng(seed);
  const pile = new Pile(BOX, random);
  for (let i = 0; i < n; i++) {
    const [r, tall] = SIZES[Math.floor(random() * SIZES.length)]!;
    pile.add(i, r, tall, pile.gap(r).x);
    for (let k = 0; k < 80; k++) pile.advance(1 / 60);
  }
  return pile;
}

test('nobody leaves the cabin or blows up, however full it gets', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const pile = fill(16, seed);
    pile.jolt(4);
    for (let k = 0; k < 60; k++) pile.advance(1 / 60);
    for (const b of pile.bodies) {
      assert.ok([b.x, b.y, b.angle].every(Number.isFinite));
      assert.ok(Math.abs(b.x) < BOX.half && b.y > 0 && b.y < BOX.height, `${b.x}, ${b.y}`);
      assert.ok(b.press >= 0 && b.press <= 1);
    }
  }
});

test('the pile comes to rest', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const pile = fill(9, seed);
    for (let k = 0; k < 120; k++) pile.advance(1 / 60);
    const before = pile.bodies.map((b) => [b.x, b.y] as const);
    for (let k = 0; k < 30; k++) pile.advance(1 / 60);
    pile.bodies.forEach((b, i) => assert.ok(Math.hypot(b.x - before[i]![0], b.y - before[i]![1]) < 0.15));
  }
});

test('one alone stands on the floor; the next goes where there is room', () => {
  const pile = new Pile(BOX, rng(4));
  assert.ok(Math.abs(pile.gap(0.6).x) < 1e-9, 'an empty cabin: the middle');
  pile.add(1, 0.62, 2.3, -1);
  for (let k = 0; k < 120; k++) pile.advance(1 / 60);
  assert.ok(Math.abs(pile.bodies[0]!.y - 1.15) < 0.15, `stands at ${pile.bodies[0]!.y}`);
  assert.ok(pile.gap(0.3).x > pile.bodies[0]!.x + 0.6, 'beside, not on top');
  assert.equal(pile.remove(1)?.id, 1);
  assert.equal(pile.remove(1), null);
});

test('the same seed piles up the same at any frame rate', () => {
  const play = (dt: number) => {
    const pile = new Pile(BOX, rng(9));
    for (let i = 0; i < 5; i++) {
      pile.add(i, 0.4, 1.7, pile.gap(0.4).x);
      for (let t = 0; t < 1 - 1e-9; t += dt) pile.advance(dt);
    }
    return pile.bodies.map((b) => [b.x.toFixed(3), b.y.toFixed(3)]);
  };
  assert.deepEqual(play(1 / 30), play(1 / 60));
});

test('closest points of two segments', () => {
  assert.deepEqual(closest([0, 0, 0, 2], [1, 1, 3, 1]), [0.5, 0]);
  assert.deepEqual(closest([0, 0, 0, 1], [0, 3, 0, 5]), [1, 0]);
  assert.deepEqual(closest([0, 0, 0, 0], [1, 0, 1, 2]), [0, 0]);
});
