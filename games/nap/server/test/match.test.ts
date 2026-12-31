import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BotDriver,
  DT,
  INK_BY_ROUND,
  MAX_PLAYERS,
  NapMatch,
  Pen,
  ROUNDS,
  STAGES,
  encodeLine,
  inkFor,
  matchAchievements,
  mulberry32,
  pickStages,
  pointsFor,
  sanitizeRules,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
} from '../src/index.ts';

const FAST: Partial<MatchRules> = { drawTime: 5, scoreTime: 0.1, overTime: 0.2 };
function match(n = 2, rules: Partial<MatchRules> = {}, seed = 1) {
  const m = new NapMatch({ seed, rules: { ...FAST, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  m.step(DT);
  return m;
}
const P = (m: NapMatch, i = 0) => m.players.get(`p${i}`)!;
const hint = (m: NapMatch) => {
  const pen = new Pen(m.stage, m.ink);
  for (const [x, y] of m.stage.hint) pen.to({ x, y });
  return encodeLine(pen.points);
};
function until(m: NapMatch, done: () => boolean, seconds = 30) {
  const events: MatchEvent[] = [];
  for (let t = 0; t < seconds && !done(); t += DT) events.push(...m.step(DT));
  assert.ok(done(), `never: ${done}`);
  return events;
}

test('a round: draw, both ready, the swarm at once; asleep earns more than awake; the next round has less ink', () => {
  const m = match(2, { stage: 0 });
  assert.deepEqual([m.phase, m.round, m.match], ['draw', 1, 1]);
  assert.equal(m.ink, inkFor(m.stage, 1));
  assert.ok(m.draw('p0', 1, hint(m)));
  assert.ok(m.setReady('p0', 1, true) && P(m).ready);
  m.step(DT);
  assert.equal(m.phase, 'draw', 'waiting for the other');
  assert.ok(m.setReady('p1', 1, true));
  assert.equal(P(m, 1).ready, false, 'nothing drawn, nothing done');
  assert.ok(m.draw('p1', 1, '-400,900;-400,920;-400,940;-400,960'));
  m.setReady('p1', 1, true);
  m.step(DT);
  assert.equal(m.phase, 'swarm');
  const events = until(m, () => m.phase === 'score');
  assert.deepEqual(
    events.filter((e) => e.type === 'woke').map((e) => e.id),
    ['p1'],
  );
  const [a, b] = [P(m), P(m, 1)];
  assert.ok(a.woke === -1 && a.slept === 1 && a.gained > 100 && a.gained < 150, `${a.gained}`);
  assert.ok(b.woke > 0 && b.slept === 0 && b.gained < 40);
  assert.deepEqual([a.place, b.place], [1, 2]);
  const ink = m.ink;
  until(m, () => m.round === 2);
  assert.ok(m.phase === 'draw' && m.ink < ink && a.line.length === 0 && !a.ready && a.board === null);
});

test('lines: only in the draw phase, for this round, before Done; a new one replaces the old', () => {
  const m = match(2, { stage: 0 });
  assert.equal(m.draw('p0', 2, hint(m)), false, 'another round');
  assert.equal(m.draw('nobody', 1, hint(m)), false);
  assert.equal(m.draw('p0', 1, 'junk'), false);
  assert.ok(m.draw('p0', 1, '-400,900;-400,920;-400,940'));
  assert.equal(P(m).line.length, 3);
  assert.ok(m.draw('p0', 1, hint(m)) && P(m).line.length > 10);
  m.setReady('p0', 1, true);
  assert.equal(m.draw('p0', 1, ''), false, 'done is done');
  m.setReady('p0', 1, false);
  assert.ok(m.draw('p0', 1, '') && P(m).line.length === 0, 'unless you take it back');
  until(m, () => m.phase === 'swarm');
  assert.equal(m.draw('p0', 1, hint(m)), false, 'too late');
});

test('everyone awake ends the swarm early; whoever is disconnected is not waited for', () => {
  const m = match(2, { stage: 0 });
  m.setConnected('p1', false);
  m.draw('p0', 1, '-400,900;-400,920;-400,940');
  m.setReady('p0', 1, true);
  m.step(DT);
  assert.equal(m.phase, 'swarm');
  until(m, () => m.phase === 'score');
  assert.ok(m.timer <= 0.1 && P(m).woke > 0 && P(m).woke < 300);
});

test('joining: in the draw phase you play at once, during the swarm from the next round; leaving is fine', () => {
  const m = match(2);
  assert.ok(m.addPlayer('p2', 'P2')!.playing);
  until(m, () => m.phase === 'swarm');
  const late = m.addPlayer('p3', 'P3')!;
  assert.equal(late.playing, false);
  m.removePlayer('p1');
  until(m, () => m.phase === 'draw');
  assert.ok(late.playing && late.rounds === 0);
  for (let i = 4; i < 12; i++) m.addPlayer(`p${i}`, 'x');
  assert.equal(m.players.size, MAX_PLAYERS);
  assert.equal(new Set([...m.players.values()].map((p) => p.slot)).size, MAX_PLAYERS);
});

test('a whole match: the last round counts twice, places and the winner, then the next one from zero', () => {
  const m = match(3, { rounds: 2, stage: 0, drawTime: 1 });
  let over: MatchSummary | null = null;
  for (let i = 0; i < 30 * 40 && !over; i++) {
    if (m.phase === 'draw' && P(m).line.length === 0) m.draw('p0', m.round, hint(m));
    for (const e of m.step(DT)) if (e.type === 'matchOver') over = e.summary;
  }
  assert.ok(over);
  assert.equal(over.winner, 'p0');
  const s = over.standings[0]!;
  assert.deepEqual([s.id, s.placement, s.slept, s.bestRow, s.alone], ['p0', 1, 2, 2, true]);
  assert.ok(P(m).gained > 200, 'twice');
  assert.deepEqual(
    over.standings.slice(1).map((x) => [x.placement, x.slept]),
    [
      [2, 0],
      [2, 0],
    ],
    'equal boards, equal places',
  );
  until(m, () => m.match === 2);
  assert.ok(P(m).points === 0 && m.round === 1);
});

test('whoever comes for the last swarm is not in the match; swarms can come from a source of their own', () => {
  let n = 0;
  const m = new NapMatch({ seed: 1, swarmSeed: () => 1000 + ++n, rules: { ...FAST, rounds: 2, drawTime: 0.1 } });
  m.addPlayer('p0', 'A');
  m.addPlayer('p1', 'B');
  until(m, () => m.phase === 'draw');
  assert.equal(m.seed, 1001);
  until(m, () => m.round === 2 && m.phase === 'swarm');
  assert.equal(m.seed, 1002);
  m.addPlayer('late', 'C');
  let over: MatchSummary | null = null;
  for (let i = 0; i < 900 && !over; i++) for (const e of m.step(DT)) if (e.type === 'matchOver') over = e.summary;
  assert.deepEqual(over!.standings.map((s) => s.id).sort(), ['p0', 'p1']);
  assert.equal(m.players.get('late')!.place, 0);
});

test('stages: easy ones first, no repeats; less ink in every round', () => {
  for (let seed = 1; seed < 40; seed++) {
    const ids = pickStages(ROUNDS, mulberry32(seed));
    assert.equal(new Set(ids).size, ROUNDS);
    assert.deepEqual(
      ids.map((id) => STAGES[id]!.tier),
      [1, 1, 2, 2, 3, 3],
    );
  }
  for (const s of STAGES) {
    const ink = INK_BY_ROUND.map((_, i) => inkFor(s, i + 1));
    for (let i = 1; i < ink.length; i++) assert.ok(ink[i]! < ink[i - 1]!, `${s.name} ${ink}`);
  }
});

test('points: sleeping beats waking however late, saved ink counts, the last round doubles', () => {
  assert.equal(pointsFor(true, 1, 0, false), 100);
  assert.equal(pointsFor(true, 1, 0.5, false), 125);
  assert.equal(pointsFor(false, 0.99, 1, false), 40);
  assert.equal(pointsFor(true, 1, 0.5, true), 250);
});

test('rooms: a private one waits for Start and needs two', () => {
  const m = new NapMatch({ rules: { ...FAST, autoStart: false } });
  m.addPlayer('p0', 'A');
  assert.equal(m.requestStart(), false);
  m.addPlayer('p1', 'B');
  m.step(DT);
  assert.equal(m.phase, 'waiting');
  assert.ok(m.requestStart());
  m.step(DT);
  assert.equal(m.phase, 'draw');
});

test('achievements and rules from outside', () => {
  const standing = {
    id: 'a',
    name: 'A',
    bot: false,
    placement: 1,
    points: 800,
    slept: 6,
    bestRow: 6,
    rounds: 6,
    thrifty: true,
    acorns: true,
    hard: true,
    alone: true,
  };
  const summary: MatchSummary = { match: 1, rounds: 6, duration: 100, winner: 'a', standings: [standing] };
  assert.deepEqual(matchAchievements(summary, 'a'), [
    'first_win',
    'deep_sleep',
    'thrifty',
    'hard_hat',
    'light_sleeper',
    'sole_snorer',
  ]);
  assert.deepEqual(matchAchievements(summary, 'b'), []);
  assert.deepEqual(sanitizeRules({ rounds: 99, stage: 3.2, drawTime: 'x', junk: 1, autoStart: false }), {
    rounds: ROUNDS,
    stage: 3,
    autoStart: false,
  });
});

test('bots: whole matches end, nobody is always asleep, and no seat has an advantage', () => {
  let slept = 0,
    rounds = 0;
  const wins = [0, 0, 0, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const m = new NapMatch({ seed });
    const bots = new BotDriver(m, seed + 100);
    for (let i = 0; i < 4; i++) m.addPlayer(`b${i}`, `B${i}`, true);
    let over: MatchSummary | null = null;
    for (let t = 0; t < 240 && !over; t += DT) {
      bots.think();
      for (const e of m.step(DT)) if (e.type === 'matchOver') over = e.summary;
    }
    assert.ok(over, `seed ${seed} never ended`);
    for (const s of over.standings) {
      slept += s.slept;
      rounds += s.rounds;
    }
    if (over.winner) wins[Number(over.winner.slice(1))]!++;
  }
  assert.ok(slept / rounds > 0.4 && slept / rounds < 0.75, `slept through ${slept} of ${rounds}`);
  assert.ok(Math.max(...wins) < 20, wins.join());
});
