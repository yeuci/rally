import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, moveHero, type Mover, type ResultMessage } from '@rally/game-outnumber-server';
import { Predictor } from '../src/predict.ts';
import { MatchResultView, parseResultMessage, resultLine } from '../src/result.ts';

const body = (o: Partial<Mover> = {}): Mover => ({
  x: 0,
  y: 2,
  vx: 0,
  vy: 0,
  n: 30,
  dash: 0,
  cd: 0,
  d: 0,
  dir: 0,
  ...o,
});

test('prediction: at zero latency it is the server; with latency it is ahead by the round trip', () => {
  const p = new Predictor();
  const server = body();
  const cmd = { x: 0.8, y: 0, d: 0 };
  p.record(-1000, cmd);
  p.rebase(server, 0);
  for (let i = 0; i < 9; i++) moveHero(server, cmd, DT);
  const at = p.sample(300)!;
  assert.ok(Math.abs(at.x - server.x) < 0.05 && Math.abs(at.y - server.y) < 0.05, JSON.stringify([at, server]));
  p.rttMs = 100;
  assert.ok(p.sample(300)!.x > at.x + 0.4);
});

test('prediction: a dash answers before the server has seen it, once', () => {
  const p = new Predictor();
  p.rttMs = 100;
  p.record(0, { x: 1, y: 0, d: 0 });
  p.rebase(body(), 0);
  assert.equal(p.sample(200)!.dash, 0);
  p.record(200, { x: 1, y: 0, d: 1 });
  assert.ok(p.sample(260)!.dash > 0, 'under way');
  assert.ok(p.sample(260)!.cd > 4);
  // The server has seen it now, and says so: no second one.
  p.rebase(body({ d: 1, dash: 0, cd: 4 }), 700, 700);
  assert.equal(p.sample(720)!.dash, 0);
});

test('prediction: a small correction is blended, a respawn is not', () => {
  const p = new Predictor();
  p.rebase(body(), 0);
  p.rebase(body({ x: 1 }), 0, 0);
  assert.ok(Math.abs(p.sample(0)!.x) < 0.01, 'still where it was');
  assert.ok(p.sample(390)!.x > 0.9, 'and there soon after');
  p.rebase(body({ x: 18 }), 400, 400);
  assert.ok(p.sample(400)!.x > 17, 'snapped to the new place');
  p.reset();
  assert.equal(p.sample(500), null);
});

test('results: shapes are checked, the line says what happened, a late one never shows on the next match', () => {
  const ok = parseResultMessage({
    matchId: 'r:1',
    recorded: true,
    boards: { wins: { score: 3, rank: 4 }, streak: { score: 6, rank: 2 }, junk: 5 },
    unlocked: [{ key: 'hungry', title: 'Still Hungry', icon: '' }, { nope: 1 }],
  }) as ResultMessage;
  assert.equal(resultLine(ok).text, 'Wins #4 · Best run 6 (#2) · 🏅 Still Hungry unlocked');
  assert.equal(resultLine({ matchId: 'x', recorded: false, reason: 'guest' }).kind, 'guest');
  for (const bad of [null, 1, {}, { matchId: 'x', recorded: false, reason: 'no' }, { matchId: 4, recorded: true }]) {
    assert.equal(parseResultMessage(bad), null);
  }
  const v = new MatchResultView();
  v.observe('play', 0);
  assert.equal(v.current(), null);
  v.receive(ok, 900);
  v.observe('over', 1000);
  assert.equal(v.current(), ok, 'arrived just before the patch');
  v.observe('countdown', 9000);
  v.observe('over', 60_000);
  assert.equal(v.current(), 'pending');
});
