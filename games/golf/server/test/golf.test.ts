import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BALL,
  BotDriver,
  DRIP_STEPS,
  GolfMatch,
  Green,
  HOLES,
  KERB,
  MAX_LEAD,
  MAX_PLAYERS,
  ROUNDS,
  Route,
  heightAt,
  inOutline,
  isWet,
  matchAchievements,
  mulberry32,
  newBall,
  pickHoles,
  pointsFor,
  powerFor,
  sanitizeRules,
  teeSpot,
  walkerAt,
  type Hole,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
  type SimEvent,
} from '../src/index.ts';

const DT = 1 / 30;
const FAST: Partial<MatchRules> = { readyTime: 0, scoreTime: 0.1, overTime: 0.2 };
const hole = (key: string) => HOLES.find((h) => h.key === key)!;

function green(h: Hole, ...at: (readonly [number, number])[]) {
  const g = new Green(h, 0);
  at.forEach((p, i) => g.add(newBall(`p${i}`, p)));
  return g;
}
function roll(g: Green, steps = 600): SimEvent[] {
  for (let i = 0; i < steps; i++) g.advance();
  return g.events.splice(0);
}
function match(n = 2, rules: Partial<MatchRules> = {}, seed = 1) {
  const m = new GolfMatch({ seed, rules: { ...FAST, ...rules } });
  for (let i = 0; i < n; i++) m.addPlayer(`p${i}`, `P${i}`);
  m.step(DT);
  m.step(DT);
  return m;
}
const P = (m: GolfMatch, i = 0) => m.players.get(`p${i}`)!;
const B = (m: GolfMatch, i = 0) => m.green!.ball(`p${i}`)!;
function until(m: GolfMatch, done: () => boolean, seconds = 30) {
  const events: MatchEvent[] = [];
  for (let t = 0; t < seconds && !done(); t += DT) events.push(...m.step(DT));
  assert.ok(done(), `never: ${done}`);
  return events;
}
/** Put a ball just short of the cup and tap it in. */
function tapIn(m: GolfMatch, i: number) {
  const [x, z] = m.green!.cup;
  Object.assign(B(m, i), { x: x + 0.8, z, vx: 0, vz: 0 });
  assert.ok(m.putt(`p${i}`, { dx: -1, dz: 0, power: powerFor(1) }));
  until(m, () => P(m, i).order > 0, 3);
}

test('every hole is sound: the tees and cups are free, there is a way from any tee to any cup, and heights are gentle', () => {
  HOLES.forEach((h, i) => {
    assert.equal(h.id, i);
    for (let c = 0; c < h.cups.length; c++) {
      const cup = h.cups[c]!;
      assert.ok(inOutline(...cup, h.outline) && !isWet(h, ...cup), `${h.key} cup ${c}`);
      const route = new Route(h, cup);
      for (let t = 0; t < MAX_PLAYERS; t++) {
        const spot = teeSpot(h, t);
        const far = route.from(...spot);
        assert.ok(far > 9 && far < 40, `${h.key}: ${far} from tee ${t} to cup ${c}`);
        const way = route.path(...spot);
        assert.ok(way.length > 5 && way.every(([x, z]) => inOutline(x, z, h.outline) && !isWet(h, x, z)));
      }
      const g = green(h, ...Array.from({ length: MAX_PLAYERS }, (_, t) => teeSpot(h, t)));
      const before = g.balls.map((b) => [b.x, b.z]);
      roll(g, 300);
      assert.deepEqual(
        g.balls.map((b) => [b.x, b.z]),
        before,
        `${h.key}: balls stay where they are put`,
      );
    }
    assert.ok(heightAt(h, h.tee[0], h.tee[1]) === 0);
  });
});

test('nothing gets out: hard putts from everywhere in every direction stay on every hole', () => {
  const rng = mulberry32(5);
  for (const h of HOLES)
    for (let n = 0; n < 40; n++) {
      const g = green(h, ...Array.from({ length: 6 }, (_, t) => teeSpot(h, t)));
      for (let k = 0; k < 4; k++) {
        for (const b of g.balls) {
          const a = rng() * Math.PI * 2;
          g.putt(b, { dx: Math.sin(a), dz: Math.cos(a), power: 1 });
        }
        for (let i = 0; i < 90; i++) {
          g.advance();
          for (const b of g.balls)
            assert.ok(inOutline(b.x, b.z, h.outline) && Number.isFinite(b.vx + b.vz), `${h.key}: ${b.x}, ${b.z}`);
        }
        g.events.length = 0;
      }
    }
});

test('a putt rolls about as far as it is meant to, a wall sends it back, sand stops it', () => {
  const g = green(hole('windmill'), [0, 1]);
  const [b] = g.balls;
  assert.ok(g.putt(b!, { dx: 0, dz: -3, power: powerFor(4) }));
  assert.equal(g.putt(b!, { dx: 0, dz: -1, power: 1 }), false, 'not while it rolls');
  const events = roll(g);
  assert.ok(Math.abs(1 - b!.z - 4) < 0.4, `rolled ${1 - b!.z}`);
  assert.deepEqual([events[0]!.type, b!.strokes, b!.vx, b!.vz], ['putt', 1, 0, 0]);
  g.putt(b!, { dx: 1, dz: 0, power: 0.6 });
  assert.ok(roll(g).some((e) => e.type === 'wall'));
  assert.ok(Math.abs(b!.x) <= 2.8 - BALL - KERB + 1e-3);

  const s = green(hole('baker'), [3.2, -9.4]);
  s.putt(s.balls[0]!, { dx: 0, dz: -1, power: powerFor(4) });
  roll(s);
  assert.ok(s.balls[0]!.z > -12.4, `sand is slow: ${s.balls[0]!.z}`);
  for (const bad of [
    { dx: 0, dz: 0, power: 1 },
    { dx: 1, dz: 0, power: 0 },
    { dx: NaN, dz: 0, power: 1 },
  ])
    assert.equal(s.putt(s.balls[0]!, bad), false);
});

test('the cup takes a ball that is slow enough and lets a fast one jump', () => {
  const h = hole('market');
  const [x, z] = h.cups[0];
  const slow = green(h, [x - 2, z]);
  slow.putt(slow.balls[0]!, { dx: 1, dz: 0, power: powerFor(2.4) });
  assert.ok(roll(slow, 200).some((e) => e.type === 'sink' && e.by === '') && slow.balls[0]!.sunk);
  assert.equal(slow.putt(slow.balls[0]!, { dx: 1, dz: 0, power: 1 }), false);
  const fast = green(h, [x - 1.5, z]);
  fast.putt(fast.balls[0]!, { dx: 1, dz: 0, power: 1 });
  roll(fast, 12);
  assert.ok(!fast.balls[0]!.sunk && fast.balls[0]!.x > x);
});

test('a bath: back to where it was hit from, dripping for a second, and whoever pushed it in is known', () => {
  const g = green(hole('pond'), [-1.9, -2.6], [-1.9, 0]);
  const [a, b] = g.balls;
  g.putt(a!, { dx: 0, dz: -1, power: 0.3 });
  const events = roll(g, 60);
  assert.ok(events.some((e) => e.type === 'splash' && e.id === 'p0' && e.by === ''));
  assert.ok(Math.abs(a!.x + 1.9) < 1e-6 && Math.abs(a!.z + 2.6) < 1e-6 && a!.vz === 0);
  assert.equal(g.canPutt(a!), false);
  roll(g, DRIP_STEPS);
  assert.ok(g.canPutt(a!));
  g.putt(b!, { dx: 0, dz: -1, power: 0.75 });
  const pushed = roll(g, 90);
  assert.ok(pushed.some((e) => e.type === 'clack'));
  assert.ok(pushed.some((e) => e.type === 'splash' && e.id === 'p0' && e.by === 'p1'));
  const dry = green(hole('pond'), [0, -2.4]);
  dry.putt(dry.balls[0]!, { dx: 0, dz: -1, power: powerFor(8.5) });
  assert.ok(!roll(dry).some((e) => e.type === 'splash') && dry.balls[0]!.z < -9.3, 'over the bridge');
});

test('hills roll it back, belts carry it on, the mill and the sheep push', () => {
  const hill = green(hole('pudding'), [0, -5.6]);
  hill.putt(hill.balls[0]!, { dx: 0, dz: -1, power: powerFor(5) });
  roll(hill);
  assert.ok(hill.balls[0]!.z > -9.2, `too soft: ${hill.balls[0]!.z}`);
  const belt = green(hole('millrace'), [-3.55, -2]);
  belt.putt(belt.balls[0]!, { dx: 0, dz: -1, power: powerFor(2.4) });
  assert.ok(
    roll(belt, 300).some((e) => e.type === 'wall' && e.hard > 4),
    'carried all the way to the wall',
  );
  const mill = green(hole('windmill'), [1.2, -9.8]);
  assert.ok(roll(mill, 300).some((e) => e.type === 'bump'));
  assert.ok(mill.balls[0]!.x !== Math.fround(1.2));
  const w = hole('sheep').walkers[0]!;
  assert.deepEqual([walkerAt(w, 0, 60).x, walkerAt(w, 0, 60).z], [-2.7, -4.6]);
  assert.ok(Math.abs(walkerAt(w, 60 * w.period * 0.5, 60).x - 2.7) < 1e-6, 'and back');
  const sheep = green(hole('sheep'), [0, -4.6]);
  assert.ok(roll(sheep, 400).some((e) => e.type === 'bump'));
});

test('a page that carries on from the numbers on the wire gets exactly the same balls', () => {
  for (const h of HOLES) {
    const a = green(h, ...Array.from({ length: 5 }, (_, t) => teeSpot(h, t)));
    a.balls.forEach((b, i) => a.putt(b, { dx: (i - 2) * 0.1, dz: -1, power: 0.6 + i * 0.08 }));
    for (let i = 0; i < 40; i++) a.advance();
    const b = new Green(h, 0);
    b.step = a.step;
    // As the schema carries them: float32 and whole numbers.
    const f = new Float32Array(6);
    for (const o of [...a.balls].reverse()) {
      f.set([o.x, o.z, o.vx, o.vz, o.safeX, o.safeZ]);
      const [x, z, vx, vz, safeX, safeZ] = f as unknown as number[];
      b.add({ ...newBall(o.id, [0, 0]), x: x!, z: z!, vx: vx!, vz: vz!, safeX: safeX!, safeZ: safeZ!, strokes: 1 });
    }
    for (let i = 0; i < 200; i++) {
      a.advance();
      b.advance();
    }
    const pick = (g: Green) => g.balls.map(({ id, x, z, vx, vz, sunk }) => ({ id, x, z, vx, vz, sunk }));
    assert.deepEqual(pick(b), pick(a), h.key);
  }
});

test('a hole: points by order, the clock runs down once somebody is in, and the next hole follows', () => {
  const m = match(3, { hole: 0, rounds: 2 });
  assert.deepEqual([m.phase, m.round, m.match], ['play', 1, 1]);
  assert.ok(m.timer > 70);
  assert.equal(m.next, 0);
  tapIn(m, 1);
  assert.deepEqual([P(m, 1).order, P(m, 1).gained, P(m, 1).aces], [1, 10 + 3, 1]);
  assert.ok(m.timer <= m.rules.closingTime);
  m.putt('p2', { dx: 0, dz: 1, power: 0.05 });
  until(m, () => m.green!.canPutt(B(m, 2)));
  tapIn(m, 2);
  assert.deepEqual([P(m, 2).order, P(m, 2).gained], [2, 8]);
  assert.equal(m.phase, 'play', 'one is still out there');
  until(m, () => m.phase === 'score', 26);
  assert.deepEqual([P(m, 0).order, P(m, 0).gained], [0, 0]);
  until(m, () => m.round === 2);
  assert.equal(m.next, -1, 'the last one');
  // Whoever is behind stands in front.
  const spot = teeSpot(m.green!.hole, 0);
  assert.ok(Math.abs(B(m, 0).x - spot[0]) < 1e-6 && Math.abs(B(m, 0).z - spot[1]) < 1e-6);
  until(m, () => m.phase === 'play');
  tapIn(m, 0);
  assert.equal(P(m, 0).gained, 26, 'the last hole counts twice');
  P(m, 1).connected = P(m, 2).connected = false;
  const events = until(m, () => m.phase === 'over', 2);
  const over = events.find((e) => e.type === 'matchOver')!.summary;
  assert.equal(over.winner, 'p0');
  assert.deepEqual(
    over.standings.map((s) => [s.id, s.placement, s.points, s.rounds]),
    [
      ['p0', 1, 26, 2],
      ['p1', 2, 13, 2],
      ['p2', 3, 8, 2],
    ],
  );
  until(m, () => m.match === 2);
  assert.deepEqual([P(m).points, P(m).aces, m.winner], [0, 0, null]);
});

test("a player's putt happens in the step it is dated with, once, and only if it makes sense", () => {
  const m = match(2, { hole: 4 });
  const { step } = m.green!;
  const ok = { round: 1, seq: 1, at: step + 7, dx: 0, dz: -1, power: 0.5 };
  for (const bad of [
    null,
    'x',
    { ...ok, round: 2 },
    { ...ok, seq: 0 },
    { ...ok, seq: 1.5 },
    { ...ok, dx: 'a' },
    { ...ok, power: Infinity },
  ])
    assert.equal(m.ask('p0', bad), false);
  assert.equal(m.ask('nobody', ok), false);
  assert.ok(m.ask('p0', ok));
  assert.equal(m.ask('p0', ok), false, 'the same one twice');
  // The same putt on a page, in the same step.
  const page = new Green(m.green!.hole, m.cup);
  page.step = step;
  for (const b of m.green!.balls) page.add({ ...b });
  for (let i = 0; i < 40; i++) {
    if (page.step === ok.at) page.putt(page.ball('p0')!, ok);
    page.advance();
  }
  while (m.green!.step < page.step) m.step(DT);
  assert.deepEqual(
    [B(m).x, B(m).z, B(m).vz, P(m).seq],
    [page.ball('p0')!.x, page.ball('p0')!.z, page.ball('p0')!.vz, 1],
  );
  // Too late is now; too early is not very early.
  assert.ok(m.ask('p1', { ...ok, at: 0 }));
  m.step(DT);
  assert.equal(B(m, 1).strokes, 1);
  until(m, () => m.green!.canPutt(B(m)));
  const now = m.green!.step;
  m.ask('p0', { ...ok, seq: 2, at: now + 5000 });
  until(m, () => B(m).strokes === 2, 2);
  assert.ok(m.green!.step - now <= MAX_LEAD + 2);
});

test('coming and going: whoever comes late plays along, whoever leaves takes their ball, the disconnected hold nobody up', () => {
  const m = match(2, { hole: 0, rounds: 2 });
  assert.equal(m.addPlayer('p2', 'P2')!.rounds, 0);
  assert.ok(m.green!.ball('p2'));
  assert.equal(new Set(m.green!.balls.map((b) => `${b.x},${b.z}`)).size, 3);
  m.setConnected('p1', false);
  tapIn(m, 0);
  m.removePlayer('p2');
  assert.equal(m.green!.balls.length, 2);
  until(m, () => m.phase === 'score', 1);
  for (let i = 2; i < 12; i++) m.addPlayer(`p${i}`, `P${i}`);
  assert.equal(m.players.size, MAX_PLAYERS);
  assert.equal(new Set([...m.players.values()].map((p) => p.slot)).size, MAX_PLAYERS);
  const w = new GolfMatch({ rules: { ...FAST, autoStart: false } });
  w.addPlayer('a', 'A');
  assert.equal(w.requestStart(), false);
  w.addPlayer('b', 'B');
  w.step(DT);
  assert.equal(w.phase, 'waiting');
  assert.ok(w.requestStart());
  w.step(DT);
  assert.equal(w.phase, 'ready');
  assert.equal(w.ask('a', { round: 1, seq: 1, at: 0, dx: 0, dz: -1, power: 1 }), false, 'not before it is opened');
});

test('the draw: six different holes, easy ones first; points and achievements', () => {
  for (let seed = 0; seed < 50; seed++) {
    const ids = pickHoles(ROUNDS, mulberry32(seed));
    assert.equal(new Set(ids).size, ROUNDS);
    const levels = ids.map((id) => HOLES[id]!.level);
    assert.deepEqual(levels, [...levels].sort());
    assert.equal(levels[0], 1);
  }
  assert.deepEqual(
    [pointsFor(1, 1, false), pointsFor(1, 4, true), pointsFor(8, 9, false), pointsFor(0, 9, true)],
    [13, 20, 1, 0],
  );
  const st = {
    name: '',
    bot: false,
    points: 9,
    rounds: 6,
    sunk: 6,
    firsts: 0,
    aces: 0,
    helped: 0,
    drowned: 0,
    late: false,
  };
  const summary: MatchSummary = {
    ...{ match: 1, rounds: 6, duration: 99, winner: 'a' },
    standings: [
      { ...st, id: 'a', placement: 1, firsts: 3, aces: 1, helped: 1, drowned: 1, late: true },
      { ...st, id: 'b', placement: 2, firsts: 2 },
    ],
  };
  assert.deepEqual(matchAchievements(summary, 'a'), [
    'first_win',
    'ace',
    'hat_trick',
    'assist',
    'water_hazard',
    'last_second',
  ]);
  assert.deepEqual([matchAchievements(summary, 'b'), matchAchievements(summary, 'c')], [[], []]);
  assert.deepEqual(sanitizeRules({ rounds: 99, hole: 2.4, autoStart: 'x', playTime: NaN, junk: 1 }), {
    rounds: 6,
    hole: 2,
  });
});

test('bots finish whole matches, nobody is favoured by their seat, and none thinks for long', () => {
  const wins = [0, 0, 0, 0];
  let secs = 0;
  let sunk = 0;
  const N = 24;
  for (let s = 0; s < N; s++) {
    const m = new GolfMatch({ seed: s * 13 + 1 });
    const bots = new BotDriver(m, s + 99);
    for (let i = 0; i < 4; i++) m.addPlayer(`b${i}`, `B${i}`, true);
    let over: MatchSummary | null = null;
    while (!over) {
      bots.think();
      for (const e of m.step(DT)) if (e.type === 'matchOver') over = e.summary;
      assert.ok(m.time < 400);
    }
    secs += over.duration / N;
    for (const st of over.standings) sunk += st.sunk / (N * 4 * ROUNDS);
    if (over.winner) wins[Number(over.winner.slice(1))]!++;
  }
  console.log(
    `      bots: ${secs.toFixed(0)} s a match, ${(sunk * 100).toFixed(0)}% of the balls in, wins by seat ${wins}`,
  );
  assert.ok(secs > 90 && secs < 260 && sunk > 0.8 && sunk < 1);
  assert.ok(wins.every((w) => w >= 1 && w <= N * 0.6));
});
