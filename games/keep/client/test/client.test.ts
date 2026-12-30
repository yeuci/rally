import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, KEEP, PADS, moveHero, type ResultMessage } from '@rally/game-keep-server';
import { LocalMatch } from '../src/local.ts';
import { Predictor } from '../src/predict.ts';
import { MatchResultView, parseResultMessage, resultLine } from '../src/result.ts';

test('prediction: at zero latency it is the server; with latency it is ahead by the round trip', () => {
  const p = new Predictor();
  const server = { x: 0, y: 0, vx: 0, vy: 0 };
  const stick = { x: 0.8, y: 0 };
  p.recordStick(-500, stick);
  p.rebase(server, 0);
  for (let i = 0; i < 9; i++) moveHero(server, stick, DT);
  const at = p.sample(300)!;
  assert.ok(Math.abs(at.x - server.x) < 0.05 && Math.abs(at.y - server.y) < 0.05, JSON.stringify([at, server]));
  p.rttMs = 100;
  assert.ok(p.sample(300)!.x > at.x + 0.3);
});

test('prediction: you never see yourself inside the keep, and a new night is not blended', () => {
  const p = new Predictor();
  const m = { x: 0, y: KEEP.y + KEEP.hh + 1, vx: 0, vy: 0 };
  p.recordStick(0, { x: 0, y: -1 });
  p.rebase(m, 0);
  assert.ok(p.sample(390)!.y > KEEP.y + KEEP.hh + 0.4);
  p.recordStick(391, { x: 0, y: 0 });
  p.rebase({ ...m, y: 10 }, 400, 400);
  assert.ok(p.sample(400)!.y > 9.5, 'snapped');
  p.reset();
  assert.equal(p.sample(500), null);
});

test('the store-art night: a seed always gives the same picture, in the shape the room sends', () => {
  const at = (ticks: number) => {
    const m = new LocalMatch(['You', 'Biscuit'], 4);
    for (let i = 0; i < ticks; i++) m.tick();
    return m.state;
  };
  const a = at(1500);
  assert.deepEqual(a, at(1500));
  assert.equal(a.pads.size, PADS.length);
  assert.ok(a.wave >= 1 && a.players.size === 2);
});

test('results: shapes are checked, the line says what happened, a late one never shows on the next match', () => {
  const ok = parseResultMessage({
    matchId: 'r:1',
    recorded: true,
    boards: { dawns: { score: 3, rank: 4 }, score: { score: 2120, rank: 2 }, junk: 5 },
    unlocked: [{ key: 'first_dawn', title: 'First Light', icon: '' }, { nope: 1 }],
  }) as ResultMessage;
  assert.equal(resultLine(ok).text, 'Dawns #4 · Best night 2120 (#2) · 🏅 First Light unlocked');
  assert.equal(resultLine({ matchId: 'x', recorded: false, reason: 'guest' }).kind, 'guest');
  for (const bad of [null, 1, {}, { matchId: 'x', recorded: false, reason: 'no' }, { matchId: 4, recorded: true }]) {
    assert.equal(parseResultMessage(bad), null);
  }
  const v = new MatchResultView();
  v.observe('wave', 0);
  assert.equal(v.current(), null);
  v.receive(ok, 900);
  v.observe('over', 1000);
  assert.equal(v.current(), ok, 'arrived just before the patch');
  v.observe('waiting', 9000);
  v.observe('over', 60_000);
  assert.equal(v.current(), 'pending');
});
