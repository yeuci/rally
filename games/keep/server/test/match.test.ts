import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BRUTE,
  BotDriver,
  COSTS,
  DT,
  ENEMIES,
  FIELD_X,
  FIELD_Y,
  GRUNT,
  HERO_HP,
  HERO_RADIUS,
  IMP,
  KEEP,
  KEEP_HP,
  KEEP_REPAIR_HP,
  KeepMatch,
  LANES,
  LANE_LENGTH,
  MAX_PLAYERS,
  MINE_YIELD,
  OGRE,
  PADS,
  PAD_RADIUS,
  RAM,
  SPAWN,
  START_COINS,
  TOTAL_WAVES,
  WALL_HP,
  buildWave,
  laneAt,
  matchAchievements,
  moveHero,
  mulberry32,
  offerFor,
  parseInput,
  sanitizeRules,
  waveBudget,
  type MatchEvent,
  type MatchRules,
  type MatchSummary,
  type PadKind,
} from '../src/index.ts';

const FAST: Partial<MatchRules> = { firstCalm: 9999, overTime: 0.2 };
/** A night in its first calm, which lasts until a test says otherwise. */
function night(ids: string[] = ['a'], rules: Partial<MatchRules> = {}, seed = 1) {
  const m = new KeepMatch({ seed, rules: { ...FAST, ...rules } });
  for (const id of ids) m.addPlayer(id, id.toUpperCase());
  m.step(DT);
  return m;
}
const H = (m: KeepMatch, id = 'a') => m.heroes.get(id)!;
const pad = (m: KeepMatch, kind: PadKind, lane?: number) =>
  m.pads.find((p) => p.kind === kind && (lane === undefined || p.lane === lane))!;
/** Out of reach of everything. */
const away = (m: KeepMatch, id = 'a') => Object.assign(H(m, id), { x: 10, y: -16 });
function run(m: KeepMatch, seconds: number, until?: (e: MatchEvent) => boolean) {
  const events: MatchEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    events.push(...m.step(DT));
    if (until && events.some(until)) break;
  }
  return events;
}
const of = <T extends MatchEvent['type']>(events: MatchEvent[], type: T) =>
  events.filter((e): e is Extract<MatchEvent, { type: T }> => e.type === type);

test('lanes lead from the top to the gate; every pad can be stood on and is clear of the others', () => {
  LANES.forEach((_, lane) => {
    const from = laneAt(lane, 0, 0, { x: 0, y: 0, dir: 0 });
    const to = laneAt(lane, LANE_LENGTH[lane]!, 1.5, { x: 0, y: 0, dir: 0 });
    assert.ok(from.y > FIELD_Y);
    assert.ok(Math.abs(to.x) < KEEP.hw && to.y < KEEP.y + KEEP.hh + 0.7, `at the gate: ${JSON.stringify(to)}`);
    let last = from;
    for (let s = 0.1; s < LANE_LENGTH[lane]!; s += 0.1) {
      const p = laneAt(lane, s, 1, { x: 0, y: 0, dir: 0 });
      if (s > 0.1) assert.ok(Math.hypot(p.x - last.x, p.y - last.y) < 0.75, `a jump at ${s}`);
      last = p;
    }
  });
  for (const p of PADS) {
    const m = { x: p.x, y: p.y, vx: 0, vy: 0 };
    moveHero(m, { x: 0, y: 0 }, DT);
    assert.ok(Math.hypot(m.x - p.x, m.y - p.y) < 0.01, `${p.kind} ${p.id} is blocked`);
    for (const o of PADS) if (o !== p) assert.ok(Math.hypot(o.x - p.x, o.y - p.y) > PAD_RADIUS * 2, `${p.id} ${o.id}`);
    if (p.lane >= 0) {
      const at = laneAt(p.lane, p.at, 0, { x: 0, y: 0, dir: 0 });
      assert.ok(Math.hypot(at.x - p.sx, at.y - p.sy) < 0.01, 'a wall stands on its lane');
    }
  }
});

test('heroes walk, are stopped by the keep, towers and the edge, and come in clear of them', () => {
  const m = { x: 0, y: -8, vx: 0, vy: 0 };
  for (let i = 0; i < 60; i++) moveHero(m, { x: 0, y: 1 }, DT);
  assert.ok(Math.abs(m.y - (KEEP.y + KEEP.hh + HERO_RADIUS)) < 0.01, `${m.y}`);
  const e = { x: 9, y: 9, vx: 0, vy: 0 };
  for (let i = 0; i < 60; i++) moveHero(e, { x: 1, y: 0 }, DT);
  assert.ok(Math.abs(e.x - (FIELD_X - HERO_RADIUS)) < 0.01);
  for (let i = 0; i < 4; i++) {
    const s = { x: SPAWN.x + (i - 1.5) * 1.3, y: SPAWN.y, vx: 0, vy: 0 };
    moveHero(s, { x: 0, y: 0 }, DT);
    assert.ok(Math.abs(s.y - SPAWN.y) < 1e-9);
  }
});

test('standing on a pad pours the shared purse into it; stepping off keeps what was paid', () => {
  const m = night();
  const tower = pad(m, 'archer');
  Object.assign(H(m), { x: tower.x, y: tower.y });
  run(m, 0.3);
  assert.ok(tower.paid > 5);
  const paid = tower.paid;
  away(m);
  run(m, 0.5);
  assert.equal(tower.paid, paid);
  Object.assign(H(m), { x: tower.x, y: tower.y });
  const [built] = of(
    run(m, 2, (e) => e.type === 'built'),
    'built',
  );
  assert.deepEqual(built, { type: 'built', pad: tower.id, level: 1, what: 'build' });
  assert.ok(Math.abs(m.coins + tower.paid - (START_COINS - COSTS.archer[0])) < 0.01, `${m.coins}`);
  assert.equal(H(m).built, 1);
  run(m, 3);
  assert.ok(m.coins < 0.01 && tower.level === 1, 'an empty purse builds nothing');
});

test('two heroes pay twice as fast, from the same purse', () => {
  const m = night(['a', 'b']);
  m.coins = 200;
  const wall = pad(m, 'wall', 1);
  for (const id of ['a', 'b']) Object.assign(H(m, id), { x: wall.x, y: wall.y });
  m.step(DT);
  const two = wall.paid;
  Object.assign(H(m, 'b'), { x: 10, y: -16 });
  const before = wall.paid;
  m.step(DT);
  assert.ok(Math.abs(two - 2 * (wall.paid - before)) < 1e-9);
});

test('offers: by wave, by level, a repair first when a wall is weak', () => {
  const spot = (kind: PadKind) => PADS.find((p) => p.kind === kind)!;
  assert.equal(offerFor(spot('cannon'), { level: 0, strength: 1 }, 1, KEEP_HP), null, 'not in wave 1');
  assert.deepEqual(offerFor(spot('cannon'), { level: 1, strength: 1 }, 2, KEEP_HP), {
    what: 'upgrade',
    cost: COSTS.cannon[1],
  });
  assert.equal(offerFor(spot('mine'), { level: 3, strength: 1 }, 9, KEEP_HP), null);
  assert.equal(offerFor(spot('wall'), { level: 2, strength: 0.4 }, 9, KEEP_HP)!.what, 'repair');
  assert.equal(offerFor(spot('wall'), { level: 2, strength: 0.9 }, 9, KEEP_HP)!.what, 'upgrade');
  assert.equal(offerFor(spot('keep'), { level: 0, strength: 1 }, 9, KEEP_HP), null, 'nothing to mend');
  assert.equal(offerFor(spot('keep'), { level: 0, strength: 1 }, 9, 100)!.what, 'repair');
});

test('heroes shoot the nearest enemy by themselves; it drops coins, and walking over them fills the purse', () => {
  const m = night();
  const e = m.addEnemy({ kind: GRUNT, lane: 1, s: 16, off: 0 });
  Object.assign(H(m), { x: 0, y: -1 });
  const events = run(m, 4, (x) => x.type === 'kill');
  assert.ok(of(events, 'shot').every((s) => s.hero === 'a' && s.target === e.id && s.ticks >= 2));
  assert.equal(of(events, 'kill').length, 1);
  assert.equal(H(m).kills, 1);
  assert.equal(m.drops.size, 1);
  const [coin] = m.drops.values();
  assert.equal(coin!.v, ENEMIES[GRUNT]!.coins);
  Object.assign(H(m), { x: coin!.x, y: coin!.y });
  m.step(DT);
  assert.equal(m.coins, START_COINS + coin!.v);
  assert.equal(m.drops.size, 0);
});

test('towers shoot the enemy closest to the keep; cannons splash; frost slows', () => {
  const m = night();
  away(m);
  Object.assign(pad(m, 'archer'), { level: 1 });
  const back = m.addEnemy({ kind: BRUTE, lane: 0, s: 14, off: 0 });
  const front = m.addEnemy({ kind: BRUTE, lane: 0, s: 16, off: 0 });
  run(m, 0.5);
  assert.ok(front.hp < front.maxHp && back.hp === back.maxHp);

  const c = night();
  away(c);
  Object.assign(pad(c, 'cannon'), { level: 1 });
  const pack = [0, 0.4, 0.8].map((d) => c.addEnemy({ kind: BRUTE, lane: 1, s: 20 + d, off: 0 }));
  run(c, 0.7);
  assert.ok(
    pack.every((x) => x.hp < x.maxHp),
    'all three',
  );

  const f = night();
  away(f);
  Object.assign(pad(f, 'frost'), { level: 1 });
  const cold = f.addEnemy({ kind: BRUTE, lane: 1, s: 20, off: 0 });
  const warm = f.addEnemy({ kind: BRUTE, lane: 0, s: 10, off: 0 });
  const from = [cold.s, warm.s];
  run(f, 1.5);
  assert.ok(cold.s - from[0]! < (warm.s - from[1]!) * 0.8, 'slower than the one out of range');
});

test('a wall holds its lane until it breaks; rams are quick about it and ignore heroes', () => {
  const m = night();
  away(m);
  const wall = pad(m, 'wall', 1);
  Object.assign(wall, { level: 1, hp: WALL_HP[0] });
  const e = m.addEnemy({ kind: GRUNT, lane: 1, s: wall.at - 2, off: 0 });
  run(m, 4);
  assert.ok(e.hitting && e.s < wall.at && wall.hp < WALL_HP[0]);
  const events = run(m, 30, (x) => x.type === 'wallDown');
  assert.equal(of(events, 'wallDown').length, 1);
  assert.equal(wall.level, 0);
  run(m, 1);
  assert.ok(e.s > wall.at, 'and on they walk');
  const r = night();
  const other = pad(r, 'wall', 1);
  Object.assign(other, { level: 1, hp: WALL_HP[0] });
  const ram = r.addEnemy({ kind: RAM, lane: 1, s: other.at - 1.2, off: 0 });
  ram.hp = 1e6;
  Object.assign(H(r), { x: 0, y: 8.2 });
  assert.equal(
    of(
      run(r, 8, (x) => x.type === 'wallDown'),
      'wallDown',
    ).length,
    1,
  );
  assert.equal(H(r).hp, HERO_HP);
});

test('enemies queue behind a wall instead of standing inside one another', () => {
  const m = night();
  away(m);
  const wall = pad(m, 'wall', 1);
  Object.assign(wall, { level: 3, hp: 1e6 });
  for (let i = 0; i < 9; i++) m.addEnemy({ kind: GRUNT, lane: 1, s: wall.at - 2 - i * 0.9, off: (i % 3) * 0.4 - 0.4 });
  run(m, 12);
  const list = [...m.enemies.values()];
  let close = 0;
  for (const a of list) for (const b of list) if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < 0.3) close++;
  assert.ok(close <= 1, `${close} pairs overlap`);
  assert.ok(list.every((e) => e.s < wall.at));
});

test('heroes are hit, go down, come back at the keep, and heal when left alone', () => {
  const m = night(['a'], { respawnTime: 1 });
  const e = m.addEnemy({ kind: BRUTE, lane: 1, s: 15, off: 0 });
  e.hp = e.maxHp = 1e6;
  Object.assign(H(m), { x: 0, y: 3.6 });
  const events = run(m, 12, (x) => x.type === 'down');
  assert.equal(of(events, 'down').length, 1);
  assert.equal(H(m).hp, 0);
  assert.equal(
    of(
      run(m, 1.2, (x) => x.type === 'up'),
      'up',
    ).length,
    1,
  );
  assert.ok(H(m).y < -9 && H(m).hp === HERO_HP);
  H(m).hp = 40;
  H(m).calmFor = 0;
  run(m, 2);
  assert.equal(H(m).hp, 40, 'not at once');
  run(m, 5);
  assert.ok(H(m).hp > 60);
});

test('waves: a budget that grows, more lanes and kinds as they go, the ogre twice, more for more players', () => {
  const rng = mulberry32(3);
  for (let w = 1; w <= TOTAL_WAVES; w++) {
    const wave = buildWave(w, 1, rng);
    const cost = wave.reduce((n, e) => n + ENEMIES[e.kind]!.cost, 0);
    assert.ok(cost >= waveBudget(w) && cost < waveBudget(w) + 12, `${w}: ${cost}`);
    assert.ok(wave.every((e) => ENEMIES[e.kind]!.from <= w));
    assert.equal(wave.filter((e) => e.kind === OGRE).length, w === 5 || w === 10 ? 1 : 0);
  }
  assert.ok(buildWave(1, 1, rng).every((e) => e.lane === 1 && e.kind === GRUNT));
  assert.equal(new Set(buildWave(8, 1, rng).map((e) => e.lane)).size, 3);
  assert.ok(buildWave(6, 4, rng).length > buildWave(6, 1, rng).length * 1.8);
});

test('the keep falls: the night is lost, counted, and the next one starts afresh', () => {
  const m = night(['a'], { firstCalm: 0 });
  away(m);
  run(m, 0.1);
  assert.equal(m.phase, 'wave');
  m.keep = 5;
  Object.assign(pad(m, 'mine'), { level: 2 });
  m.addEnemy({ kind: IMP, lane: 1, s: LANE_LENGTH[1]! - 1 });
  const events = run(m, 5, (e) => e.type === 'matchOver');
  const [over] = of(events, 'matchOver');
  assert.deepEqual([over!.summary.won, over!.summary.waves, over!.summary.keep], [false, 0, 0]);
  assert.ok(of(events, 'keepHit').length >= 1);
  m.rules.firstCalm = 60;
  run(m, 0.3);
  assert.deepEqual([m.phase, m.match, m.keep, m.coins], ['calm', 2, KEEP_HP, START_COINS]);
  assert.ok(m.pads.every((p) => p.level === 0) && m.enemies.size === 0);
});

test('dawn: the last wave beaten wins, with points for waves and for the keep', () => {
  const m = night(['a', 'b'], { firstCalm: 0, calmTime: 0, waves: 2 });
  let over: MatchSummary | null = null;
  for (let i = 0; i < 30 * 90 && !over; i++) {
    for (const e of m.enemies.values()) e.hp = Math.min(e.hp, 1);
    for (const h of m.heroes.values()) Object.assign(h, { x: -3.5 + h.slot * 0.5, y: 9, hp: HERO_HP });
    for (const e of m.step(DT)) if (e.type === 'matchOver') over = e.summary;
  }
  assert.ok(over?.won);
  assert.equal(over.waves, 2);
  assert.ok(over.score >= 100 + 500 + over.keep * 2);
  assert.deepEqual(matchAchievements(over, 'a'), ['first_dawn', 'not_a_scratch']);
});

test('the mine pays the purse; the keep can be mended for coins', () => {
  const m = night();
  away(m);
  Object.assign(pad(m, 'mine'), { level: 1 });
  run(m, 5.2);
  assert.equal(m.coins, START_COINS + MINE_YIELD[0]);
  m.keep = 100;
  const mend = pad(m, 'keep');
  Object.assign(H(m), { x: mend.x, y: mend.y });
  run(m, 2, (e) => e.type === 'built');
  assert.equal(m.keep, 100 + KEEP_REPAIR_HP);
});

test('rooms: a private one waits for Start (one is enough), late joiners are in at once, four is full', () => {
  const m = new KeepMatch({ rules: { autoStart: false, overTime: 0.1 } });
  assert.equal(m.requestStart(), false, 'nobody there');
  m.addPlayer('a', 'A');
  run(m, 1);
  assert.equal(m.phase, 'waiting');
  assert.equal(m.requestStart(), true);
  m.step(DT);
  assert.equal(m.phase, 'calm');
  assert.equal(m.addPlayer('b', 'B')!.downFor, 0);
  m.keep = 0;
  run(m, 0.3);
  assert.equal(m.phase, 'waiting', 'and waits again after the night');
  for (let i = 0; i < 6; i++) m.addPlayer(`x${i}`, 'x');
  assert.equal(m.heroes.size, MAX_PLAYERS);
});

test('achievements', () => {
  const sum = (o: Partial<MatchSummary>, coins = 0, ogre = false): MatchSummary => ({
    match: 1,
    won: false,
    waves: 5,
    keep: 0,
    unharmed: false,
    score: 1,
    duration: 100,
    maxed: false,
    standings: [{ id: 'a', name: 'A', kills: 0, coins, built: 0, ogre, shared: true }],
    ...o,
  });
  assert.deepEqual(matchAchievements(sum({}), 'a'), []);
  assert.deepEqual(matchAchievements(sum({ won: true, keep: 30, maxed: true }, 260, true), 'a'), [
    'first_dawn',
    'by_a_brick',
    'architect',
    'treasurer',
    'ogre_slayer',
  ]);
  assert.deepEqual(matchAchievements(sum({ won: true, keep: 30 }), 'nobody'), []);
  assert.deepEqual(matchAchievements(sum({ won: true, keep: 300 }), 'a'), ['first_dawn'], 'mended is not unharmed');
  const late = sum({ won: true, unharmed: true, maxed: true }, 260);
  late.standings[0]!.shared = false;
  assert.deepEqual(matchAchievements(late, 'a'), ['treasurer'], 'only what they did themselves');
});

test('a night is shared by whoever was there for half of its waves', () => {
  const m = night(['a'], { waves: 10 });
  const at = (wave: number, id: string) => {
    m.wave = wave;
    m.addPlayer(id, id);
  };
  at(6, 'half');
  at(7, 'late');
  m.wave = 10;
  m.keep = 0;
  const [over] = of(run(m, 0.1), 'matchOver');
  assert.deepEqual(Object.fromEntries(over!.summary.standings.map((s) => [s.id, s.shared])), {
    a: true,
    half: true,
    late: false,
  });
  run(m, 0.3);
  assert.equal(H(m, 'late').from, 1, 'the next night is theirs from the start');
});

test('a hero who dropped out stops paying; what was paid on a wall comes back when it falls', () => {
  const m = night();
  const wall = pad(m, 'wall', 1);
  Object.assign(wall, { level: 1, hp: 1, paid: 7 });
  Object.assign(H(m), { x: pad(m, 'archer').x, y: pad(m, 'archer').y });
  m.setConnected('a', false);
  m.coins = 20;
  run(m, 1);
  assert.equal(m.coins, 20);
  away(m);
  Object.assign(m.addEnemy({ kind: 0, lane: 1, s: wall.at - 0.5 }), { hp: 1e6 });
  assert.equal(
    of(
      run(m, 5, (e) => e.type === 'wallDown'),
      'wallDown',
    ).length,
    1,
  );
  assert.deepEqual([m.coins, wall.paid], [27, 0]);
});

test('input and rules from outside are checked', () => {
  assert.deepEqual(parseInput({ x: 3, y: 4, s: 2 }), { stick: { x: 0.6, y: 0.8 }, seq: 2 });
  for (const bad of [null, {}, { x: 0, y: 0, s: -1 }, { x: 'a', y: 0, s: 1 }]) assert.equal(parseInput(bad), null);
  assert.deepEqual(sanitizeRules({ firstCalm: 9999, waves: 99, autoStart: false, junk: 1, calmTime: 'x' }), {
    firstCalm: 600,
    waves: TOTAL_WAVES,
    autoStart: false,
  });
});

test('bot heroes play whole nights: they always end, replay exactly, and are neither hopeless nor a walkover', () => {
  const play = (seed: number, n: number) => {
    const m = new KeepMatch({ seed });
    const bots = new BotDriver(m, 0.7);
    for (let i = 0; i < n; i++) m.addPlayer(`b${i}`, `B${i}`);
    for (let t = 0; t < 900; t += DT) {
      bots.think();
      for (const e of m.step(DT)) if (e.type === 'matchOver') return e.summary;
    }
    return assert.fail('no end');
  };
  assert.deepEqual(play(5, 2), play(5, 2));
  for (const n of [1, 4]) {
    const waves = [1, 2, 3, 4, 5, 6].map((seed) => play(seed, n).waves);
    const mean = waves.reduce((a, b) => a + b, 0) / waves.length;
    assert.ok(mean > 4.5 && mean <= 9.9, `${n} players: ${waves.join()}`);
  }
});
