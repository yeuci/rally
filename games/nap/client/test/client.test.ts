import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, STEPS_PER_TICK, decodeLine, stageAt, type ResultMessage } from '@rally/game-nap-server';
import { Boards } from '../src/boards.ts';
import { LocalMatch } from '../src/local.ts';
import { Pad } from '../src/pad.ts';
import { MatchResultView, parseResultMessage, resultLine } from '../src/result.ts';

test('the pad: a new stroke replaces the old one once it is a line, a tap does not, a new round is a clean sheet', () => {
  const sent: string[] = [];
  const pad = new Pad((l) => sent.push(l));
  const stage = stageAt(0, false);
  pad.begin('1:1', stage, 6);
  pad.down({ x: -3, y: 6 });
  pad.move({ x: -1, y: 6 });
  pad.flush(1000);
  assert.equal(sent.length, 1, 'sent while drawing');
  pad.move({ x: 0, y: 6 });
  pad.flush(1050);
  assert.equal(sent.length, 1, 'not too often');
  pad.up();
  pad.flush(1060);
  assert.equal(sent.length, 2, 'but at once when the finger lifts');
  assert.equal(decodeLine(sent[1]!).length, pad.points.length);
  assert.ok(Math.abs(pad.left - 0.5) < 0.05, `${pad.left}`);
  const before = pad.points;
  pad.down({ x: 3, y: 9 });
  assert.equal(pad.points, before, 'a tap keeps the line');
  pad.up();
  assert.equal(pad.points, before);
  pad.down({ x: 3, y: 9 });
  pad.move({ x: 1, y: 9 });
  assert.ok(pad.points !== before && pad.points[0]!.x === 3);
  pad.up();
  pad.clear();
  pad.flush(1070);
  assert.equal(sent.at(-1), '', 'rubbed out');
  pad.down({ x: 3, y: 9 });
  pad.move({ x: 1, y: 9 });
  pad.begin('1:2', stage, 5);
  assert.ok(!pad.drawing && pad.points.length === 0 && pad.left === 1);
});

test('replayed boards wake in the step the match says, also for someone who comes in late', () => {
  let woke = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const m = new LocalMatch(['A', 'B', 'C', 'D'], seed);
    const live = new Boards();
    while (m.match.phase !== 'score') {
      m.tick();
      if (m.match.phase !== 'swarm') continue;
      const st = m.state;
      live.update(st, stageAt(st.stage, st.mirror), (st.tick - st.swarmAt) * STEPS_PER_TICK - 7.5);
    }
    const st = m.state;
    const late = new Boards();
    for (const boards of [live, late]) boards.update(st, stageAt(st.stage, st.mirror), 9999);
    st.players.forEach((p, id) => {
      assert.equal(live.get(id)!.woke, p.woke);
      assert.equal(late.get(id)!.woke, p.woke);
      if (p.woke > 0) woke++;
    });
    assert.ok(m.match.time < 40 / DT);
  }
  assert.ok(woke > 0, 'some did wake up');
});

test('results: shapes are checked, the line says what happened, a late one never shows on the next match', () => {
  const ok = parseResultMessage({
    matchId: 'r:1',
    recorded: true,
    boards: { wins: { score: 3, rank: 4 }, score: { score: 712, rank: 2 }, junk: 5 },
    unlocked: [{ key: 'deep_sleep', title: 'Deep Sleep', icon: '' }, { nope: 1 }],
  }) as ResultMessage;
  assert.equal(resultLine(ok).text, 'Wins #4 · Best match 712 (#2) · 🏅 Deep Sleep unlocked');
  assert.equal(resultLine({ matchId: 'x', recorded: false, reason: 'guest' }).kind, 'guest');
  for (const bad of [null, 1, {}, { matchId: 'x', recorded: false, reason: 'no' }, { matchId: 4, recorded: true }]) {
    assert.equal(parseResultMessage(bad), null);
  }
  const v = new MatchResultView();
  v.observe('swarm', 0);
  assert.equal(v.current(), null);
  v.receive(ok, 900);
  v.observe('over', 1000);
  assert.equal(v.current(), ok, 'arrived just before the patch');
  v.observe('waiting', 9000);
  v.observe('over', 60_000);
  assert.equal(v.current(), 'pending');
});
