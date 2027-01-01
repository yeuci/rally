import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type ActionMessage,
  BotDriver,
  DASH_SPEED,
  GOLD_EVERY,
  SPEED,
  START_LENGTH,
  ScarfMatch,
  type ScarfStateView,
  goldAt,
} from '@rally/game-scarf-server';
import { Forecast, type News, type Shown } from '../src/forecast.ts';
import { viewOf } from '../src/local.ts';

/** A room and a page with `lag` ms each way, in simulated time. */
class Line {
  now = 0;
  ticks = 0;
  readonly match: ScarfMatch;
  readonly page = new Forecast();
  bots: BotDriver | null = null;
  private readonly lag: number;
  private readonly down: { at: number; state: ScarfStateView }[] = [];
  private readonly up: { at: number; message: ActionMessage }[] = [];
  private readonly ends = new Map<string, { x: number; z: number }>();
  /** The largest move of anybody from one frame to the next, in units. */
  jump = 0;
  readonly news: News[] = [];
  private last = new Map<string, Shown>();

  constructor(lag: number, players = 2, seed = 5) {
    this.lag = lag;
    this.match = new ScarfMatch({ seed: 4, rules: { seed, readyTime: 0.2 } });
    for (let i = 0; i < players; i++) this.match.addPlayer(`p${i}`, `P${i}`, i > 0);
    this.page.me = 'p0';
  }
  run(ms: number, each: () => void = () => {}) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 1000 / 60;
      const ticks = Math.floor((this.now * 30) / 1000);
      while (this.up.length && this.up[0]!.at <= this.now) this.match.ask('p0', this.up.shift()!.message);
      while (this.ticks < ticks) {
        this.ticks++;
        this.bots?.think();
        this.match.step(1 / 30);
        // Patches leave at 20 Hz, whatever the tick; where the ends are is only known now and then.
        const state = viewOf(this.match, () => false, this.ends);
        if (this.ticks % 3 !== 2) this.down.push({ at: this.now + this.lag, state });
      }
      while (this.down.length && this.down[0]!.at <= this.now)
        this.page.observe(this.down.shift()!.state, this.now, this.lag * 2);
      this.news.push(...this.page.advance(this.now, 1 / 60));
      for (const { id } of this.page.square?.runners ?? []) {
        const at = {} as Shown;
        this.page.show(id, at);
        const l = this.last.get(id);
        if (l) this.jump = Math.max(this.jump, Math.hypot(at.x - l.x, at.z - l.z));
        this.last.set(id, { ...at });
      }
      each();
    }
  }
  act(action: Parameters<Forecast['act']>[0]): boolean {
    const message = this.page.act(action);
    if (message) this.up.push({ at: this.now + this.lag, message });
    return message !== null;
  }
  get here() {
    return this.page.square!.runner('p0')!;
  }
  get there() {
    return this.match.square!.runner('p0')!;
  }
}
const told = (line: Line, type: News['type'], id?: string) =>
  line.news.filter((n) => n.type === type && (!id || n.id === id)).length;

test('our first step and our sprint are at once, and the server gets the same: no correction at 20, 80 and 120 ms each way', () => {
  for (const lag of [20, 80, 120]) {
    const line = new Line(lag);
    line.run(1600);
    const dir = line.here.dir;
    assert.ok(line.act({ kind: 'steer', dir, go: true }));
    line.run(1000 / 20);
    assert.ok(line.here.go, `${lag} ms: on our way before the server can have answered`);
    line.run(250);
    assert.ok(line.act({ kind: 'dash' }));
    assert.ok(!line.act({ kind: 'dash' }), 'one at a time');
    line.run(1000 / 20);
    assert.equal(told(line, 'dash', 'p0'), 1);
    assert.ok(line.page.wind < 0.1);
    line.act({ kind: 'steer', dir: (dir + 20) % 64, go: true });
    line.run(300);
    line.act({ kind: 'steer', dir: 0, go: false });
    line.run(1500);
    const { here, there } = line;
    assert.deepEqual(
      [here.x, here.z, here.dir, here.go, here.dashAt],
      [there.x, there.z, there.dir, there.go, there.dashAt],
    );
    // Nothing faster than a sprint was ever drawn.
    assert.ok(line.jump < (DASH_SPEED / 60) * 1.15, `${lag} ms: a jump of ${line.jump}`);
  }
});

test('rivals and their scarves are where the server has them, near enough, in a whole match of bots at 80 ms', () => {
  const line = new Line(80, 5);
  line.match.players.forEach((p) => (p.bot = true));
  line.bots = new BotDriver(line.match, 3);
  const off: number[] = [];
  const ends: Map<string, [number, number]>[] = [];
  let frames = 0;
  line.run(40_000, () => {
    const { square } = line.match;
    // The page shows what will be: compare with what the server has when it gets there.
    const now = new Map<string, [number, number]>();
    for (const r of line.page.square?.runners ?? []) {
      const at = {} as Shown;
      line.page.show(r.id, at);
      now.set(r.id, [at.tail.at(-2)!, at.tail.at(-1)!]);
    }
    ends.push(now);
    const ahead = Math.round((line.page.frame || 0) - (square?.frame ?? 0));
    const then = ends.at(-1 - Math.max(0, ahead));
    if (++frames < 400 || frames % 15 || !then) return;
    for (const r of square!.runners) {
      const e = then.get(r.id);
      if (e) off.push(Math.hypot(e[0] - r.yarn.end.x, e[1] - r.yarn.end.z));
    }
  });
  off.sort((a, b) => a - b);
  const [half, most] = [off[off.length >> 1]!, off[Math.floor(off.length * 0.95)]!];
  assert.ok(half < 0.25 && most < 1.2, `the ends are off by ${half.toFixed(2)}, and ${most.toFixed(2)} at worst`);
  // A sprint that nobody could foresee has to be caught up with.
  assert.ok(line.jump < 0.6, `a jump of ${line.jump.toFixed(2)}`);
  const catches = [...line.match.players.values()].reduce((n, p) => n + p.catches, 0);
  assert.ok(catches > 20 && Math.abs(told(line, 'catch') - catches) <= 3, `${told(line, 'catch')} of ${catches} told`);
  assert.ok(Math.abs(told(line, 'catch') - told(line, 'snap')) <= 5, 'what was caught snapped');
  assert.ok(told(line, 'wool') > 10);
});

test('what we run over is ours at once, told once, and back if the server never heard of it', () => {
  const line = new Line(100);
  line.run(1500);
  const ball = line.page.ball(0)!;
  // Put us right beside it, there and here.
  const { there } = line;
  there.x = Math.fround(ball.x - 1.6);
  there.z = Math.fround(ball.z);
  line.run(600);
  const before = told(line, 'wool', 'p0');
  line.act({ kind: 'steer', dir: 0, go: true });
  let gone = 0;
  let longer = 0;
  line.run(900, () => {
    gone ||= line.page.ball(0)?.taken === ball.taken ? 0 : line.now;
    longer ||= line.here.length > START_LENGTH + 0.1 ? line.now : 0;
  });
  assert.ok(gone > 0 && longer > gone + 60, 'gone before the server has answered');
  assert.equal(told(line, 'wool', 'p0') - before, 1, 'told once');
  assert.equal(line.page.ball(0)!.taken, ball.taken + 1, 'and the next one lies elsewhere');

  // A page that only dreams of it gets it back.
  const other = new Forecast();
  other.me = 'p0';
  const state = viewOf(line.match, () => false, new Map());
  const at = other.observe(state, 0, 80) ?? null;
  assert.equal(at, null);
  const next = other.ball(1)!;
  Object.assign(other.square!.runner('p0')!, { x: next.x, z: next.z, vx: 0, vz: 0, go: false });
  assert.equal(other.advance(1, 1 / 60).filter((n) => n.type === 'wool').length, 1);
  assert.equal(other.ball(1), null);
  other.advance(900, 1 / 60);
  assert.ok(other.ball(1));
});

test('the golden ball is told when it goes, and nobody runs away without word from the server', () => {
  const line = new Line(40);
  line.run(900);
  line.match.square!.frame += GOLD_EVERY;
  line.run(600);
  const gold = line.page.golden!;
  assert.deepEqual(gold, goldAt(5, 1));
  const p1 = line.match.square!.runner('p1')!;
  Object.assign(p1, { x: Math.fround(gold.x - 1.2), z: Math.fround(gold.z) });
  line.run(200);
  Object.assign(p1, { x: Math.fround(gold.x), z: Math.fround(gold.z) });
  line.run(400);
  assert.equal(line.page.golden, null);
  assert.ok(line.news.some((n) => n.type === 'wool' && n.gold && n.id === 'p1'));

  line.act({ kind: 'steer', dir: 16, go: true });
  const { frame } = line.page.square!;
  const { x, z } = line.here;
  for (let i = 0; i < 600; i++) line.page.advance(line.now + i * 16, 1 / 60);
  assert.ok(line.page.square!.frame - frame < 1000);
  assert.ok(Math.hypot(line.here.x - x, line.here.z - z) < SPEED * 20);
  line.page.observe({ ...viewOf(line.match, () => false, new Map()), match: 2, frame: 0 }, line.now + 9999, 80);
  assert.ok(line.page.square!.frame < 40 && line.page.key === '2');
});
