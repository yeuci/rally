import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOULDER,
  BURNS,
  type Board,
  EMPTY,
  GATE_CAPACITY,
  GATE_H,
  GATE_Y,
  GOLD,
  KingSim,
  LAVA,
  PITCH,
  STONE,
  WALL,
  WATER,
  buildBoard,
  mulberry32,
  type Seat,
  type SimEvent,
} from '../src/sim.ts';

const bots = (n: number, level: Seat['level'] = 'normal'): Seat[] =>
  Array.from({ length: n }, (_, i) => ({ name: `Bot ${i}`, kind: 'bot', level }));
const people = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: 'human' }));

/** An empty board: vaults with kings, closed gates, nothing above. */
function bare(players = 2): Board {
  const { board, pins } = buildBoard(players, new Array<boolean>(players).fill(true), mulberry32(1), 1);
  for (const p of pins) for (let x = p.x0; x <= p.x1; x++) board.set(x, p.y, EMPTY);
  for (let i = 0; i < board.cell.length; i++) {
    if (board.cell[i]! >= LAVA && board.cell[i]! <= BOULDER) {
      board.cell[i] = EMPTY;
      board.id[i] = 0;
    }
  }
  board.boulders = [];
  return board;
}
const count = (b: Board, kind: number) => b.cell.reduce((n, c) => n + (c === kind ? 1 : 0), 0);
const settle = (b: Board, max = 900) => {
  for (let i = 0; i < max && b.still < 30; i++) b.step();
};
/** Fill king `k`'s gate chamber with `n` cells of `kind`. */
function pour(b: Board, k: number, kind: number, n: number, from = 0) {
  for (let i = 0; i < n; i++) {
    const at = i + from;
    b.set(k * PITCH + 1 + (at % (PITCH - 1)), GATE_Y + 1 + Math.floor(at / (PITCH - 1)), kind, 100 + at);
  }
}

test('a contraption: 4 pins a king plus 2, every chamber closed, the contents at rest until a pin goes', () => {
  for (const n of [2, 3, 6]) {
    const { board, pins } = buildBoard(n, new Array<boolean>(n).fill(true), mulberry32(9), 1);
    assert.equal(pins.length, 4 * n + 2);
    for (const p of pins) for (let x = p.x0; x <= p.x1; x++) assert.equal(board.at(x, p.y), WALL);
    const before = [LAVA, WATER, GOLD, BOULDER].map((k) => count(board, k));
    settle(board);
    assert.deepEqual(
      [LAVA, WATER, GOLD, BOULDER].map((k) => count(board, k)),
      before,
      'nothing leaks',
    );
    assert.ok(before[0]! > 0 && before[1]! > 0, 'lava and water are always dealt');
  }
});

test('nothing is lost or made when a pin goes, except lava and water that meet', () => {
  const sim = new KingSim(people(3), 5);
  const kinds = [LAVA, WATER, GOLD, STONE, BOULDER];
  const start = kinds.map((k) => count(sim.board, k));
  const gold = sim.pins.find((p) => p.content === 'gold')!;
  sim.pull(gold.id);
  for (let i = 0; i < 600 && sim.phase === 'flow'; i++) sim.advance(1 / 60);
  const after = kinds.map((k) => count(sim.board, k));
  assert.equal(after[2]! + sim.players.reduce((n, p) => n + p.gold, 0), start[2]);
  assert.equal(after[4], start[4]);
  const stone = after[3]!;
  assert.equal(after[0], start[0]! - stone);
  assert.equal(after[1], start[1]! - stone);
});

test('every id stays unique as things flow (the scene follows drops by id)', () => {
  const sim = new KingSim(bots(4), 11);
  for (let i = 0; i < 60 * 12 && !sim.finished; i++) {
    sim.advance(1 / 60);
    if (i % 30) continue;
    const seen = new Set<number>();
    for (let c = 0; c < sim.board.cell.length; c++) {
      const kind = sim.board.cell[c]!;
      if (kind < LAVA || kind > STONE) continue;
      const id = sim.board.id[c]!;
      assert.ok(id > 0 && !seen.has(id), `id ${id} at tick ${i}`);
      seen.add(id);
    }
  }
});

test('lava and water turn to stone, one for one', () => {
  const b = bare();
  pour(b, 0, WATER, 11);
  pour(b, 0, LAVA, 11, 11);
  settle(b);
  assert.equal(count(b, LAVA), 0);
  assert.equal(count(b, WATER), 0);
  assert.equal(count(b, STONE), 11);
});

test('gold and stone sink through water; a boulder pushes loose stuff aside and loses none of it', () => {
  const b = bare();
  pour(b, 0, WATER, 33);
  pour(b, 0, GOLD, 11, 33);
  settle(b);
  for (let x = 1; x < PITCH; x++) assert.equal(b.at(x, GATE_Y + 1), GOLD, `gold at the bottom, x ${x}`);
  const c = bare();
  pour(c, 0, GOLD, 22);
  c.boulders.push({ id: 60000, x: 4, y: GATE_Y + 6, dir: 1 });
  for (let dy = 0; dy < 5; dy++)
    for (let dx = 0; dx < 5; dx++)
      if (!((dx === 0 || dx === 4) && (dy === 0 || dy === 4))) c.set(4 + dx, GATE_Y + 6 + dy, BOULDER, 60000);
  settle(c);
  assert.equal(count(c, GOLD), 22);
  assert.equal(count(c, BOULDER), 21);
  assert.equal(c.boulders[0]!.y, GATE_Y + 1, 'the boulder sank to the gate');
});

test('a gate holds until it is full, then drops everything on its king', () => {
  const sim = new KingSim(people(2), 3);
  sim.board = bare();
  pour(sim.board, 0, GOLD, GATE_CAPACITY - 1);
  assert.ok(sim.strain(0) < 1 && sim.strain(0) > 0.9);
  sim.phase = 'flow';
  let events: SimEvent[] = [];
  for (let i = 0; i < 60; i++) events = events.concat(sim.advance(1 / 60));
  assert.ok(!events.some((e) => e.type === 'gate'), 'one short: it holds');
  sim.phase = 'flow';
  sim.board.set(6, GATE_Y + GATE_H, GOLD, 999);
  sim.board.wake();
  for (let i = 0; i < 400 && sim.phase === 'flow'; i++) events = events.concat(sim.advance(1 / 60));
  assert.ok(events.some((e) => e.type === 'gate' && e.king === 0));
  assert.equal(sim.players[0]!.gold, GATE_CAPACITY, 'all the gold reaches the king');
  assert.equal(sim.board.gateOpen[0], false, 'the gate goes back in');
});

test('lava finishes a king, a few drops only singe, and water over your own king saves you', () => {
  const run = (lava: number, water: number) => {
    const sim = new KingSim(people(2), 3);
    sim.board = bare();
    if (water) pour(sim.board, 0, WATER, water);
    pour(sim.board, 0, LAVA, lava, water);
    if (GATE_CAPACITY > lava + water) pour(sim.board, 0, GOLD, GATE_CAPACITY - lava - water, lava + water);
    sim.phase = 'flow';
    for (let i = 0; i < 700 && sim.phase === 'flow'; i++) sim.advance(1 / 60);
    return sim;
  };
  assert.equal(run(30, 0).players[0]!.alive, false);
  assert.equal(run(BURNS - 1, 0).players[0]!.alive, true);
  const saved = run(20, 38);
  assert.equal(saved.players[0]!.alive, true);
});

test('between turns the vaults of the living are swept: nothing deadly is left lying beside a king', () => {
  let swept = 0;
  for (let seed = 0; seed < 6; seed++) {
    const sim = new KingSim(bots(4, 'easy'), seed * 97 + 5);
    let before = sim.phase;
    for (let i = 0; i < 60 * 400 && !sim.finished; i++) {
      sim.advance(1 / 60);
      if (before === 'flow' && sim.phase === 'aim') {
        for (const p of sim.players) {
          if (!p.alive) continue;
          swept++;
          for (let y = 0; y < GATE_Y; y++) {
            for (let x = p.index * PITCH + 1; x < (p.index + 1) * PITCH; x++) {
              const c = sim.board.at(x, y);
              assert.ok(c !== LAVA && c !== WATER && c !== STONE && c !== GOLD, `king ${p.index}: ${c} at ${x},${y}`);
            }
          }
        }
      }
      before = sim.phase;
    }
  }
  assert.ok(swept > 50, `${swept} vaults looked at`);
});

test('the helmet takes the first boulder, the second is the end', () => {
  const sim = new KingSim(people(3), 3);
  const drop = () => {
    sim.board = bare(3);
    sim.board.openGate(1);
    sim.board.boulders.push({ id: 60000, x: PITCH + 4, y: GATE_Y + 3, dir: 1 });
    for (let dy = 0; dy < 5; dy++)
      for (let dx = 0; dx < 5; dx++)
        if (!((dx === 0 || dx === 4) && (dy === 0 || dy === 4)))
          sim.board.set(PITCH + 4 + dx, GATE_Y + 3 + dy, BOULDER, 60000);
    sim.phase = 'flow';
    for (let i = 0; i < 300 && sim.phase === 'flow'; i++) sim.advance(1 / 60);
  };
  drop();
  assert.equal(sim.players[1]!.alive, true);
  assert.equal(sim.players[1]!.helmet, false);
  assert.ok(sim.dented.has(1));
  drop();
  assert.equal(sim.players[1]!.alive, false);
});

test('the same match at 30, 60 and 144 fps and with jittery frames is identical, cell for cell', () => {
  const play = (dts: () => number) => {
    const sim = new KingSim(bots(4), 77);
    const log: string[] = [];
    let guard = 0;
    while (!sim.finished && guard++ < 200_000) for (const e of sim.advance(dts())) log.push(JSON.stringify(e));
    return { log, winner: sim.winner, pulls: sim.pulls, cells: [...sim.board.cell].join('') };
  };
  const base = play(() => 1 / 60);
  const rng = mulberry32(3);
  for (const other of [play(() => 1 / 30), play(() => 1 / 144), play(() => 0.004 + rng() * 0.05)]) {
    assert.deepEqual(other.log, base.log);
    assert.equal(other.cells, base.cells);
    assert.equal(other.winner, base.winner);
  }
});

test('matches always end with one winner and everyone placed, whatever the table', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    for (let seed = 0; seed < 4; seed++) {
      const sim = new KingSim(bots(n, seed % 2 ? 'easy' : 'normal'), seed * 131 + n);
      let t = 0;
      while (!sim.finished && t < 600) {
        sim.advance(1 / 60);
        t += 1 / 60;
      }
      assert.ok(sim.finished, `${n} kings, seed ${seed}: ended`);
      assert.deepEqual(
        sim.players.map((p) => p.place!).sort(),
        Array.from({ length: n }, (_, i) => i + 1),
      );
      assert.equal(sim.players[sim.winner!]!.place, 1);
      assert.ok(sim.alive.length <= 1);
    }
  }
});

test('a person who runs out of time pulls a pin anyway; nobody can pull on another turn or twice', () => {
  const sim = new KingSim(people(2), 21);
  const first = sim.current;
  for (let t = 0; t < 12.2 && sim.pulls === 0; t += 1 / 60) sim.advance(1 / 60);
  assert.equal(sim.pulls, 1);
  assert.equal(sim.pull(sim.pins.find((p) => !p.pulled)!.id), false, 'not while things flow');
  while (sim.phase === 'flow') sim.advance(1 / 60);
  assert.equal(sim.current, 1 - first);
  assert.equal(sim.pull(sim.pins.find((p) => p.pulled)!.id), false, 'that pin is gone');
});

test('hard bots beat easy ones, and looking ahead does not disturb the real board', () => {
  let hard = 0;
  const games = 16;
  for (let seed = 0; seed < games; seed++) {
    const seats: Seat[] = [0, 1].map((i) => ({ name: `${i}`, kind: 'bot', level: (i + seed) % 2 ? 'hard' : 'easy' }));
    const sim = new KingSim(seats, seed * 37 + 1);
    while (!sim.finished) sim.advance(1 / 60);
    if (seats[sim.winner!]!.level === 'hard') hard++;
  }
  assert.ok(hard >= games * 0.6, `hard won ${hard} of ${games}`);
  const sim = new KingSim(people(4), 8);
  const before = [...sim.board.cell].join('');
  for (const p of sim.pins) sim.judge(0, p);
  assert.equal([...sim.board.cell].join(''), before);
});
