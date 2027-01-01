import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_LEAP } from '@rally/game-stairs-server';
import { PER_STEP, SLACK, isTap, leapOf } from '../src/gesture.ts';

const U = 0.02;

test('a resting finger holds on, a flick up leaps, the further the more steps', () => {
  assert.equal(leapOf(100, 500, 104, 490, U), null, 'a finger is never quite still');
  assert.deepEqual(leapOf(100, 500, 100, 500 - SLACK, U), { n: 1, dx: 0 });
  assert.equal(leapOf(100, 500, 100, 500 - SLACK - PER_STEP, U)!.n, 2);
  assert.equal(leapOf(100, 500, 100, 0, U)!.n, MAX_LEAP, 'no further than that');
  assert.equal(leapOf(100, 500, 100, 560, U), null, 'pulled down: called off');
});

test('sideways goes with the finger, as far as one leap gets', () => {
  assert.ok(Math.abs(leapOf(100, 500, 150, 440, U)!.dx - 1) < 1e-9);
  assert.equal(leapOf(100, 500, -400, 440, U)!.dx, -2.4);
  assert.deepEqual(leapOf(100, 500, 150, 498, U), { n: 1, dx: 1 }, 'straight to the side: one step up on the way');
});

test('a tap is short and stays where it is', () => {
  assert.ok(isTap(120, 3));
  assert.ok(!isTap(400, 3));
  assert.ok(!isTap(120, 30));
});
