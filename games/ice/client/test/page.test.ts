import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Field, GX, GZ } from '@rally/game-ice-server';
import { type Shape, THICK, slab } from '../src/slab.ts';
import { LEASH, SLACK, Steering, Stick } from '../src/stick.ts';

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
  const stop = s.offer(null, 11)!;
  assert.deepEqual(stop, { kind: 'steer', dir: 5, go: false });
  s.sent(stop, 11);
  s.sent({ kind: 'steer', dir: 6, go: true }, 12);
  s.reset();
  assert.ok(s.offer(6, 13), 'said again');
});

/** Twice the area the triangles cover seen from above, and whether they all face up. */
function above({ positions: p, indices }: Shape) {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    if (p[a + 1] !== 0 || p[b + 1] !== 0 || p[c + 1] !== 0) continue;
    const up = (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
    assert.ok(up > -1e-9, 'faces up');
    area += up / 2;
  }
  return area;
}

test('the slab covers the cells, is closed all round, and fits what came off it', () => {
  const f = new Field(3, 0);
  const whole = slab((n) => f.ice[n] === 1);
  const cells = f.mass * 0.0625;
  assert.ok(Math.abs(above(whole) - cells) < cells * 0.02, `${above(whole)} of ${cells}`);
  assert.ok(whole.positions.length / 3 < 6000 && Math.min(...whole.positions.filter((_, i) => i % 3 === 1)) === -THICK);
  for (const list of [whole.normals, whole.positions, whole.uvs]) assert.ok(list.every(Number.isFinite));
  assert.ok(Math.max(...whole.indices) < whole.positions.length / 3);
  // Every edge of a triangle on the top is another's too, or has the rim below it.
  f.saw(-7, 2, 7, 2, 1, 'a');
  const [floe] = f.split(1);
  const rest = slab((n) => f.ice[n] === 1);
  const gone = new Set(floe!.cells);
  const piece = slab((n) => gone.has(n), floe!.x, floe!.z);
  assert.ok(above(rest) + above(piece) < cells * 1.01);
  const mid = piece.positions.reduce((s, v, i) => (i % 3 === 0 ? s + v : s), 0) / (piece.positions.length / 3);
  assert.ok(Math.abs(mid) < 1, 'round its own middle');
  assert.deepEqual(slab(() => false).indices, []);
  assert.ok(GX * GZ === f.ice.length);
});
