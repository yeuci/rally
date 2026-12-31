import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  KINDS,
  LIMIT_RANGE,
  LiftSim,
  PASSENGERS,
  STRANDS,
  type BotLevel,
  type Seat,
  type SimEvent,
  strandsParted,
} from '../src/sim.ts';

const humans = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, kind: 'human' }));
const bots = (levels: BotLevel[]): Seat[] =>
  levels.map((level, i) => ({ name: `Bot ${i + 1}`, kind: 'bot' as const, level }));

/** Run frames of `dt` until `until` holds; returns the events seen on the way. */
function run(sim: LiftSim, until: (s: LiftSim) => boolean, dt = 1 / 60, max = 600): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let t = 0; t < max && !until(sim); t += dt) seen.push(...sim.advance(dt));
  assert.ok(until(sim), 'reached');
  return seen;
}
const choosing = (s: LiftSim) => s.phase === 'choose' || s.finished;
/** The current player sends `kind`, and the match runs on to the next choice. */
function send(sim: LiftSim, kind: Parameters<LiftSim['send']>[0]): SimEvent[] {
  assert.ok(sim.send(kind), `${kind} can go`);
  return run(sim, choosing);
}

test('seat 0 starts; a turn puts one passenger in and passes the phone', () => {
  const sim = new LiftSim(humans(3), 1);
  const opening = run(sim, choosing);
  assert.deepEqual(opening, [
    { type: 'arrive', lift: 1 },
    { type: 'turn', player: 0 },
  ]);
  assert.equal(sim.send('bear'), true);
  assert.equal(sim.phase, 'board');
  assert.equal(sim.load, 0, 'no weight until they are inside');
  assert.equal(sim.send('kid'), false, 'one passenger a turn');
  const events = run(sim, choosing);
  assert.deepEqual(
    events.map((e) => e.type),
    ['board', 'inside', 'turn'],
  );
  assert.equal(sim.load, PASSENGERS.bear.weight);
  assert.equal(sim.current, 1);
  assert.deepEqual(sim.players[0]!.hand, ['ninja', 'kid', 'chef', 'knight']);
  assert.equal(sim.players[0]!.carried, 6);
  assert.equal(sim.send('bear'), true, 'everybody has their own five');
});

test('strands part one by one at fixed shares of a hidden limit, and the fifth takes the lift', () => {
  assert.deepEqual([0, 0.61, 0.62, 0.8, 0.95, 1, 1.3].map(strandsParted), [0, 0, 1, 2, 4, 5, 5]);
  for (let seed = 1; seed <= 40; seed++) {
    const sim = new LiftSim(humans(2), seed);
    const rated = sim.rated;
    run(sim, choosing);
    const strands: number[] = [];
    let before = 0;
    while (!sim.finished) {
      before = sim.load;
      const p = sim.currentPlayer;
      for (const e of send(sim, p.hand[0]!)) if (e.type === 'strand') strands.push(e.left);
    }
    assert.deepEqual(strands, [4, 3, 2, 1, 0], `seed ${seed}`);
    // The weight that snapped it is on the far side of the limit, the one before it on the near side.
    assert.ok(before < rated * LIMIT_RANGE[1], `held ${before} of ${rated}`);
    assert.ok(sim.load >= rated * LIMIT_RANGE[0], `snapped at ${sim.load} of ${rated}`);
  }
});

test('whoever snaps the cable is out; the rest get a new lift, fresh passengers and their stop back', () => {
  const sim = new LiftSim(humans(3), 5);
  run(sim, choosing);
  let events: SimEvent[] = [];
  while (sim.lift === 1) {
    if (sim.canStop && sim.current === 1) {
      assert.ok(sim.stop());
      events = run(sim, choosing);
    } else events = send(sim, sim.currentPlayer.hand.at(-1)!);
  }
  const snap = events.find((e) => e.type === 'snap')!;
  assert.ok(snap.type === 'snap');
  const loser = sim.players[snap.player]!;
  assert.equal(loser.alive, false);
  assert.equal(loser.place, 3);
  assert.equal(sim.load, 0);
  assert.equal(sim.parted, 0);
  assert.ok(sim.rated < new LiftSim(humans(3), 5).rated, 'a smaller lift for two');
  for (const p of sim.players) {
    assert.deepEqual(p.hand, KINDS);
    assert.equal(p.canStop, true);
  }
  while (!sim.finished) send(sim, sim.currentPlayer.hand.at(-1)!);
  assert.deepEqual([...sim.players].map((p) => p.place).sort(), [1, 2, 3]);
  assert.equal(sim.players[sim.winner!]!.place, 1);
  assert.equal(sim.send('ninja'), false, 'the match is over');
  assert.deepEqual(sim.advance(1), []);
});

test('stopping at a floor lets the last two out, once per lift, and passes the turn', () => {
  const sim = new LiftSim(humans(2), 3);
  run(sim, choosing);
  assert.equal(sim.stop(), false, 'nobody to let out');
  send(sim, 'knight');
  assert.equal(sim.stop(), false, 'one is not enough');
  send(sim, 'chef');
  send(sim, 'kid');
  assert.equal(sim.load, 9);
  assert.equal(sim.current, 1);
  assert.ok(sim.stop());
  assert.equal(sim.send('ninja'), false, 'the stop was the turn');
  const events = run(sim, choosing);
  const floor = events.find((e) => e.type === 'floor')!;
  assert.ok(floor.type === 'floor');
  assert.deepEqual(
    floor.riders.map((r) => r.kind),
    ['chef', 'kid'],
  );
  assert.equal(sim.load, 4);
  assert.equal(sim.current, 0);
  send(sim, 'ninja');
  assert.equal(sim.current, 1);
  assert.equal(sim.canStop, false, 'used up');
  send(sim, 'ninja');
  assert.equal(sim.canStop, true, 'the other player still has theirs');
});

test('strands do not grow back when people get out', () => {
  const sim = new LiftSim(humans(2), 11);
  run(sim, choosing);
  while (sim.parted === 0) send(sim, sim.currentPlayer.hand.at(-1)!);
  const { parted } = sim;
  assert.ok(sim.stop());
  run(sim, choosing);
  assert.equal(sim.parted, parted);
});

test('a hand of five is dealt again when it is empty', () => {
  // Light first and a stop whenever there is one: long enough for five turns each.
  for (let seed = 1; seed < 60; seed++) {
    const sim = new LiftSim(humans(6), seed);
    run(sim, choosing);
    const sent = new Map<number, number>();
    while (sim.lift === 1 && !sim.finished) {
      const p = sim.currentPlayer;
      const n = sent.get(p.index) ?? 0;
      assert.equal(p.hand.length, 5 - (n % 5));
      if (sim.canStop) {
        sim.stop();
        run(sim, choosing);
        continue;
      }
      sent.set(p.index, n + 1);
      send(sim, p.hand[0]!);
    }
  }
});

test('out of time: the lightest passenger goes by itself', () => {
  const sim = new LiftSim(humans(2), 1, 'blind');
  run(sim, choosing);
  assert.equal(sim.turnLeft, 10);
  const seen = run(sim, (s) => s.current === 1);
  const board = seen.find((e) => e.type === 'board')!;
  assert.ok(board.type === 'board' && board.rider.kind === 'ninja');
  assert.equal(sim.rules.dial, false);
});

test('what the strands say narrows the risk down, and it is never wrong', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const sim = new LiftSim(humans(2), seed);
    run(sim, choosing);
    while (!sim.finished) {
      const kind = sim.currentPlayer.hand[seed % sim.currentPlayer.hand.length]!;
      const w = PASSENGERS[kind].weight;
      const risk = sim.risk(w);
      assert.ok(risk >= 0 && risk <= 1);
      const snapped = send(sim, kind).some((e) => e.type === 'snap');
      if (risk === 0) assert.equal(snapped, false, `seed ${seed}: called safe`);
      if (risk === 1) assert.equal(snapped, true, `seed ${seed}: called certain`);
    }
  }
});

test('the same seed and choices give the same match at any frame rate', () => {
  const play = (dts: number[]) => {
    const sim = new LiftSim(bots(['hard', 'normal', 'easy', 'normal']), 42);
    const log: string[] = [];
    for (let i = 0; !sim.finished && i < 200_000; i++) {
      for (const e of sim.advance(dts[i % dts.length]!)) log.push(JSON.stringify(e));
    }
    return { log, tick: sim.tick, carried: sim.players.map((p) => p.carried) };
  };
  const at60 = play([1 / 60]);
  assert.ok(at60.log.length > 40);
  for (const dts of [[1 / 30], [1 / 144], [0.007, 0.03, 0.016]]) {
    const other = play(dts);
    assert.deepEqual(other.log, at60.log);
    assert.deepEqual(other.carried, at60.carried);
  }
});

test('a long stall does not skip turns', () => {
  const sim = new LiftSim(humans(2), 1);
  run(sim, choosing);
  sim.advance(60);
  assert.ok(sim.turnLeft > 14, `turn timer at ${sim.turnLeft}`);
});

test('bots always finish, in a sensible time; harder ones win more', () => {
  /** How often one `level` bot wins against `others` of another level, against its fair share (1). */
  const against = (level: BotLevel, other: BotLevel, players: number) => {
    let wins = 0;
    const matches = 100 * players;
    for (let m = 0; m < matches; m++) {
      const me = m % players;
      const sim = new LiftSim(bots(Array.from({ length: players }, (_, i) => (i === me ? level : other))), m * 13 + 1);
      run(sim, (s) => s.finished, 0.25);
      if (sim.winner === me) wins++;
    }
    return (wins / matches) * players;
  };
  for (const players of [3, 6]) {
    const hard = against('hard', 'normal', players);
    const easy = against('easy', 'normal', players);
    assert.ok(hard > 1.1, `hard wins ${hard} × its share among ${players}`);
    assert.ok(easy < 0.9, `easy wins ${easy} × its share among ${players}`);
  }
  for (let n = 2; n <= 6; n++) {
    const sim = new LiftSim(bots(Array.from({ length: n }, () => 'normal')), n);
    run(sim, (s) => s.finished, 0.25);
    assert.ok(sim.tick / 60 < 280);
  }
});

test('two to six players', () => {
  assert.throws(() => new LiftSim(humans(1), 1), /2 to 6/);
  assert.throws(() => new LiftSim(humans(7), 1), /2 to 6/);
  assert.equal(STRANDS.at(-1), 1);
});
