import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LONGEST, STITCH, Yarn } from '@rally/game-scarf-server';
import { ACROSS, REPEAT, layRibbon, ribbonMesh, smooth } from '../src/ribbon.ts';
import { LEASH, SLACK, Steering, Stick } from '../src/stick.ts';
import { Tail } from '../src/tail.ts';

test('the finger: a little is nothing, further is a way to go, and it pulls the middle along', () => {
  const s = new Stick();
  assert.equal(s.dir, null);
  s.down(100, 100);
  s.move(100 + SLACK - 1, 100);
  assert.equal(s.dir, null);
  s.move(140, 100);
  assert.equal(s.dir, 0, 'right');
  s.move(100, 140);
  assert.equal(s.dir, 16, 'down the screen');
  s.move(400, 140);
  assert.ok(Math.abs(Math.hypot(s.x - s.x0, s.y - s.y0) - LEASH) < 1e-9);
  s.move(380 - LEASH, 140);
  assert.ok(Math.abs(s.dir! - 32) < 4, 'turned round at once');
  s.up();
  assert.equal(s.dir, null);
});

test('only what is new is sent, and not too often; starting and stopping at once', () => {
  const s = new Steering();
  assert.equal(s.offer(null, 0), null);
  const first = s.offer(5, 0)!;
  assert.deepEqual(first, { kind: 'steer', dir: 5, go: true });
  s.sent(first, 0);
  assert.equal(s.offer(5, 500), null);
  assert.equal(s.offer(6, 10), null, 'too soon');
  assert.deepEqual(s.offer(6, 60), { kind: 'steer', dir: 6, go: true });
  assert.deepEqual(s.offer(null, 11), { kind: 'steer', dir: 5, go: false });
  s.reset();
  assert.ok(s.offer(5, 12), 'said again');
});

test('a ribbon is as wide as asked, lies flat, faces up, and its pattern runs along with it', () => {
  // Round a corner.
  const line = [0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 0, 1, 2, 0, 2];
  const out = ribbonMesh(8);
  layRibbon(out, line, 5, 0.5, 0.05);
  assert.equal(out.rows, 5);
  const at = (row: number, k: number) => [
    ...out.positions.subarray((row * ACROSS + k) * 3, (row * ACROSS + k) * 3 + 3),
  ];
  for (let row = 0; row < 5; row++) {
    const [a, b] = [at(row, 0), at(row, ACROSS - 1)];
    assert.ok(Math.abs(Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) - 0.5) < 1e-6);
    assert.ok(at(row, 2)[1]! > a[1]!, 'higher in the middle');
    for (let k = 0; k < ACROSS; k++) assert.ok(out.normals[(row * ACROSS + k) * 3 + 1]! > 0.5);
  }
  assert.ok(Math.abs(out.uvs[4 * ACROSS * 2 + 1]! - 4 / REPEAT) < 1e-6);
  // Folded back on itself, or all on one spot: still numbers.
  layRibbon(out, [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 5, 0.5, 0.05);
  assert.ok([...out.positions, ...out.normals].every(Number.isFinite));
  // No more than there is room for.
  layRibbon(out, Array(60).fill(1), 20, 0.5, 0.05);
  assert.equal(out.rows, 8);
});

test('a curve goes through every stitch of the scarf', () => {
  const at = [0, 0, 1, 0, 1, 1, 2, 1];
  const out: number[] = [];
  assert.equal(smooth(at, 3, out), 10);
  for (let i = 0; i < 4; i++) assert.deepEqual(out.slice(i * 6, i * 6 + 2), at.slice(i * 2, i * 2 + 2));
  const longest = new Yarn();
  longest.lay(0, 5, 0, 1, LONGEST);
  assert.ok(longest.at.length / 2 <= Math.ceil(LONGEST / STITCH) + 1);
});

test('a scarf whose end we have wrong goes where the server says, without a jump', () => {
  const tail = new Tail();
  tail.lay(-8, 9, 1, 0, 5);
  const step = (frame: number) => tail.pull(frame, -8, 9, 5, 1 / 60);
  for (let f = 1; f <= 12; f++) step(f);
  const from = tail.yarn.end;
  // As long as the last word from there, and half a metre off.
  tail.correct(12, from.x - 0.3, from.z + 0.45);
  tail.correct(12, 99, 99); // the same frame again means nothing
  let [jump, last] = [0, from];
  for (let f = 13; f <= 72; f++) {
    step(f);
    const { end } = tail.yarn;
    jump = Math.max(jump, Math.hypot(end.x - last.x, end.z - last.z));
    last = end;
  }
  assert.ok(Math.hypot(last.x - from.x + 0.3, last.z - from.z - 0.45) < 0.12, 'there');
  assert.ok(jump < 0.08, `a jump of ${jump.toFixed(3)}`);
});
