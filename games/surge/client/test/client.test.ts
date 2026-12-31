import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, moveCrowd, type ResultMessage } from '@rally/game-surge-server';
import { Predictor } from '../src/predict.ts';
import { MatchResultView, parseResultMessage, resultLine } from '../src/result.ts';
import { Steer } from '../src/steer.ts';

test('prediction: at zero latency it is the server; with latency it is ahead by the round trip', () => {
  const p = new Predictor();
  const server = { x: 0, y: 0, vx: 0, vy: 0, n: 30 };
  const stick = { x: 0.8, y: 0 };
  p.recordStick(0, stick);
  p.rebase(server, 13, 0);
  for (let i = 0; i < 9; i++) moveCrowd(server, stick, DT);
  const at = p.sample(300)!;
  assert.ok(Math.abs(at.x - server.x) < 0.05 && Math.abs(at.y - server.y) < 0.05, JSON.stringify([at, server]));
  p.rttMs = 100;
  assert.ok(p.sample(300)!.y > at.y + 0.6);
});

test('prediction: a small correction is blended, a new match is not', () => {
  const p = new Predictor();
  const m = { x: 0, y: 20, vx: 0, vy: 0, n: 10 };
  p.rebase(m, 13, 0);
  p.rebase({ ...m, x: 1 }, 13, 0, 0);
  assert.ok(Math.abs(p.sample(0)!.x) < 0.01, 'still where it was');
  assert.ok(p.sample(390)!.x > 0.9, 'and there soon after');
  p.rebase({ ...m, y: 0 }, 13, 400, 400);
  assert.ok(p.sample(400)!.y < 1, 'snapped back to the start line');
  p.reset();
  assert.equal(p.sample(500), null);
});

test('steering: the crowd goes where the finger drags it, and turning back at the edge answers at once', () => {
  const s = new Steer();
  let x = 2;
  const follow = (dx: number, id = 1) => {
    const body = { x, y: 0, vx: 0, vy: 0, n: 10 };
    for (let i = 0; i < 60; i++) moveCrowd(body, s.stick({ id, dx }, body.x, 0.05, 6.5), DT);
    x = body.x;
  };
  follow(0);
  assert.ok(Math.abs(x - 2) < 0.01, 'no jump when the finger lands');
  follow(-60);
  assert.ok(Math.abs(x + 1) < 0.15, `three units left: ${x}`);
  follow(-900);
  assert.ok(x < -6);
  assert.ok(s.stick({ id: 1, dx: -880 }, x, 0.05, 6.5).x > 0, 'a small move back steers back');
  assert.deepEqual(s.stick({ id: 2, dx: 0 }, x, 0.05, 6.5), { x: 0, y: 0 }, 'a new press starts from here');
});

test('results: shapes are checked, the line says what happened, a late one never shows on the next match', () => {
  const ok = parseResultMessage({
    matchId: 'r:1',
    recorded: true,
    boards: { wins: { score: 3, rank: 4 }, crowd: { score: 212, rank: 2 }, junk: 5 },
    unlocked: [{ key: 'hundred', title: 'Cast of Hundreds', icon: '' }, { nope: 1 }],
  }) as ResultMessage;
  assert.equal(resultLine(ok).text, 'Wins #4 · Best crowd 212 (#2) · 🏅 Cast of Hundreds unlocked');
  assert.equal(resultLine({ matchId: 'x', recorded: false, reason: 'guest' }).kind, 'guest');
  for (const bad of [null, 1, {}, { matchId: 'x', recorded: false, reason: 'no' }, { matchId: 4, recorded: true }]) {
    assert.equal(parseResultMessage(bad), null);
  }
  const v = new MatchResultView();
  v.observe('fight', 0);
  assert.equal(v.current(), null);
  v.receive(ok, 900);
  v.observe('over', 1000);
  assert.equal(v.current(), ok, 'arrived just before the patch');
  v.observe('countdown', 9000);
  v.observe('over', 60_000);
  assert.equal(v.current(), 'pending');
});

test('steering: a finger already down when a race starts does not swerve the crowd', () => {
  const s = new Steer();
  assert.equal(s.stick({ id: 1, dx: 120 }, 0, 0.05, 6.5).x, 0, 'first seen far from where it went down');
  assert.ok(s.stick({ id: 1, dx: 140 }, 0, 0.05, 6.5).x > 0, 'it steers from there');
  s.reset();
  assert.equal(s.stick({ id: 1, dx: 140 }, -3, 0.05, 6.5).x, 0, 'the next race, somewhere else');
});

test('prediction: how far ahead of the last snapshot the crowd is drawn, for the saws', () => {
  const p = new Predictor();
  assert.equal(p.aheadMs(50), null);
  p.rebase({ x: 0, y: 0, vx: 0, vy: 0, n: 10 }, 13, 1000);
  p.rttMs = 80;
  assert.equal(p.aheadMs(1030), 110);
  assert.equal(p.aheadMs(9000), 400, 'never runs away');
});
