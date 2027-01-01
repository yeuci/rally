import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIR, Ground, TURN, middleOf } from '@rally/game-yard-server';
import { parseResultMessage, resultLine } from '../src/result.ts';
import { LEASH, SLACK, Steering, Stick, onStreet } from '../src/stick.ts';

test('the finger: a little is nothing, further is a way to go, and it pulls the middle along', () => {
  const s = new Stick();
  assert.equal(s.dir, null);
  s.down(100, 100);
  s.move(100 + SLACK - 1, 100);
  assert.equal(s.dir, null);
  s.move(140, 100);
  assert.equal(s.dir, 0, 'right');
  s.move(100, 140);
  assert.equal(s.dir, TURN / 4, 'down the screen');
  s.move(400, 140);
  assert.ok(Math.abs(Math.hypot(s.x - s.x0, s.y - s.y0) - LEASH) < 1e-9);
  s.move(380 - LEASH, 140);
  assert.ok(Math.abs(s.dir! - TURN / 2) < 60, 'turned round at once');
  s.up();
  assert.equal(s.dir, null);
});

test('everybody has their own garden at the bottom: up the screen is towards the road, whoever one is', () => {
  for (let n = 2; n <= 6; n++)
    for (let g = 0; g < n; g++) {
      const d = DIR[onStreet((TURN * 3) / 4, g, n)]!;
      const mid = DIR[middleOf(g, n)]!;
      assert.ok(d[0] * mid[0] + d[1] * mid[1] < -0.999, `garden ${g} of ${n}`);
      // And to the right lives the next one.
      const r = DIR[onStreet(0, g, n)]!;
      const at = [mid[0] * 5 + r[0] * 5, mid[1] * 5 + r[1] * 5] as const;
      if (n === 4) assert.equal(new Ground(n).garden(at[0] + r[0], at[1] + r[1]), (g + 1) % n);
    }
});

test('only what is new is sent, and not too often; starting and stopping at once', () => {
  const s = new Steering();
  assert.equal(s.offer(null, 0), null);
  const first = s.offer(8, 0)!;
  assert.deepEqual(first, { kind: 'steer', dir: 8, go: true });
  s.sent(first, 0);
  assert.equal(s.offer(8, 500), null);
  assert.equal(s.offer(16, 10), null, 'too soon');
  assert.deepEqual(s.offer(16, 60), { kind: 'steer', dir: 16, go: true });
  assert.deepEqual(s.offer(null, 11), { kind: 'steer', dir: 8, go: false });
  s.reset();
  assert.ok(s.offer(8, 12), 'said again');
});

test('the result line', () => {
  const r = parseResultMessage({
    matchId: 'a:1',
    recorded: true,
    boards: { wins: { score: 3, rank: 2 }, dumped: { score: 940, rank: 5 }, odd: { score: 'x' } },
    unlocked: [{ key: 'spotless', title: 'Spotless', icon: '🧹' }, { key: 4 }],
  })!;
  assert.deepEqual(resultLine(r), {
    kind: 'recorded',
    text: 'Wins #2 · Most dumped 940 kg (#5) · 🧹 Spotless unlocked',
  });
  assert.equal(parseResultMessage({ matchId: 'a', recorded: false, reason: 'no' }), null);
  assert.equal(resultLine('pending').kind, 'pending');
});
