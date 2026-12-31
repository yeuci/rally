import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pull } from '../src/aim.ts';

test('pulling back putts the other way, harder the further, and a tap is nothing', () => {
  assert.equal(pull(100, 100, 105, 104), null);
  const soft = pull(100, 100, 100, 140)!;
  const hard = pull(100, 100, 100, 400)!;
  assert.ok(soft.dz < 0 && Math.abs(soft.dx) < 1e-9, 'pulled down the screen: up the hole');
  assert.ok(soft.power < 0.25 && hard.power === 1);
  const left = pull(100, 100, 180, 100)!;
  assert.ok(left.dx < 0 && Math.abs(left.dz) < 1e-9);
  const p = pull(100, 100, 160, 180)!;
  assert.ok(Math.abs(Math.hypot(p.dx, p.dz) - 1) < 1e-9);
  assert.ok(pull(0, 0, 0, 60, 100)!.power > pull(0, 0, 0, 60, 165)!.power, 'a short screen needs shorter pulls');
});
