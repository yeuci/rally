import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THICK, heights, under } from '../src/bag.ts';
import { frameShot } from '../src/framing.ts';
import type { Packed } from '../src/sim.ts';
import { FORBIDDEN, THINGS } from '../src/things.ts';

const item = (id: number, name: Packed['name'], x: number, y: number): Packed => ({
  id,
  name,
  x,
  y,
  angle: 0,
  stuff: 'organic',
  forbidden: id === 0,
});

test('everything that can be packed has a thickness', () => {
  assert.deepEqual(Object.keys(THICK).sort(), [...Object.keys(THINGS), ...Object.keys(FORBIDDEN)].sort());
  for (const t of Object.values(THICK)) assert.ok(t > 0.1 && t < 0.7);
});

test('things lie on what is under them, and beside each other on the bottom', () => {
  const [pan, teddy, book] = [item(1, 'pan', -1, 0), item(2, 'teddy', 1.4, 0), item(3, 'book', -1.2, 0)];
  const [a, b, c] = heights([pan, teddy, book]);
  assert.equal(a, 0);
  assert.equal(b, 0);
  assert.ok(c! > 0.1 && c! < THICK.pan);
  assert.ok(heights([book, pan])[1]! > 0, 'whichever comes last is on top');
});

test('a finger gets the topmost thing under it, or the nearest within reach', () => {
  const bag = [item(1, 'pan', 0, 0), item(2, 'book', 0.1, 0), item(3, 'duck', 1.6, 0)];
  const lying = heights(bag);
  const straight = (x: number, y: number) => ({ x, y, dx: 0, dy: 0 });
  assert.equal(under(straight(0.1, 0), bag, lying), 2);
  assert.equal(under(straight(0.85, 0), bag, lying), 1, 'the handle sticks out');
  assert.equal(under(straight(1.6, 0.4), bag, lying), 3, 'just beside the duck');
  assert.equal(under(straight(-2, 1.4), bag, lying), null);
});

test('the camera fits everything between the margins, on any phone', () => {
  const shot = {
    pitch: 30,
    fov: 32,
    top: [[0, 5, -1]],
    bottom: [[0, 0, 3]],
    sides: [
      [-2, 1, 0],
      [2, 1, 0],
    ],
  } as const;
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [1024, 768],
  ] as const) {
    const frame = { w, h, marginTop: 100, marginBottom: 60 };
    const c = frameShot(shot, frame);
    const a = (shot.pitch * Math.PI) / 180;
    const tan = Math.tan((shot.fov * Math.PI) / 360);
    const screen = ([x, y, z]: readonly [number, number, number]) => {
      const [dy, dz] = [y - c.y, z - c.z];
      const depth = -dy * Math.sin(a) - dz * Math.cos(a);
      const up = dy * Math.cos(a) - dz * Math.sin(a);
      return { x: w / 2 + ((x - c.x) / (depth * tan)) * (h / 2), y: h / 2 - (up / (depth * tan)) * (h / 2) };
    };
    assert.ok(screen(shot.top[0]).y >= 99.5);
    assert.ok(screen(shot.bottom[0]).y <= h - 59.5);
    for (const p of shot.sides) assert.ok(screen(p).x > -0.5 && screen(p).x < w + 0.5);
  }
});
