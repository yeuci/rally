import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type ActionMessage,
  BotDriver,
  SPEED,
  TURN,
  YardMatch,
  type YardStateView,
  depthOf,
} from '@rally/game-yard-server';
import { Forecast, type News, type Shown } from '../src/forecast.ts';
import { LocalTeller, viewOf } from '../src/local.ts';

/** A room and a page with `lag` ms each way, in simulated time. */
class Line {
  now = 0;
  ticks = 0;
  readonly match: YardMatch;
  readonly page = new Forecast();
  bots: BotDriver | null = null;
  /** Drop what the room sends. */
  deaf = false;
  asked = 0;
  private readonly lag: number;
  private readonly teller = new LocalTeller();
  private readonly down: { at: number; state?: YardStateView; snow?: Uint8Array }[] = [];
  private readonly up: { at: number; message?: ActionMessage }[] = [];
  /** The largest move of anybody from one frame to the next, in metres. */
  jump = 0;
  readonly news: News[] = [];
  private last = new Map<string, Shown>();

  constructor(lag: number, players = 2, seed = 5) {
    this.lag = lag;
    this.match = new YardMatch({ seed: 4, rules: { seed, readyTime: 0.2 } });
    for (let i = 0; i < players; i++) this.match.addPlayer(`p${i}`, `P${i}`, i > 0);
    this.page.me = 'p0';
    this.page.ask = () => {
      this.asked++;
      this.up.push({ at: this.now + lag });
    };
  }
  run(ms: number, each: () => void = () => {}) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 1000 / 60;
      const ticks = Math.floor((this.now * 30) / 1000);
      while (this.up.length && this.up[0]!.at <= this.now) {
        const { message } = this.up.shift()!;
        if (message) this.match.ask('p0', message);
        else {
          const snow = this.teller.all();
          if (snow) this.down.push({ at: this.now + this.lag, snow });
        }
      }
      while (this.ticks < ticks) {
        this.ticks++;
        this.bots?.think();
        this.match.step(1 / 30);
        // Patches leave at 20 Hz, whatever the tick, and the snow just before each.
        if (this.ticks % 3 === 2) continue;
        const snow = this.teller.next(this.match);
        if (snow && !this.deaf) this.down.push({ at: this.now + this.lag, snow });
        if (!this.deaf) this.down.push({ at: this.now + this.lag, state: viewOf(this.match, () => false) });
      }
      while (this.down.length && this.down[0]!.at <= this.now) {
        const { state, snow } = this.down.shift()!;
        if (snow) this.page.letter(snow);
        if (state) this.page.observe(state, this.now, this.lag * 2);
      }
      this.news.push(...this.page.advance(this.now, 1 / 60));
      for (const { id } of this.page.street?.ploughs ?? []) {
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
    return this.page.street!.plough('p0')!;
  }
  get there() {
    return this.match.street!.plough('p0')!;
  }
}

test('we drive and heave at once, and the server gets the same, snow and all: at 20, 80 and 120 ms each way', () => {
  for (const lag of [20, 80, 120]) {
    const line = new Line(lag);
    line.run(1600);
    const from = line.here.head;
    assert.ok(line.act({ kind: 'steer', dir: from, go: true }));
    line.run(1000 / 20);
    assert.ok(line.here.v > 0, `${lag} ms: on our way before the server can have answered`);
    const before = line.page.street!.snow.h.slice();
    line.run(1000 / 10);
    assert.notDeepEqual(line.page.street!.snow.h, before, 'and the snow goes before us');
    line.run(900);
    assert.ok(line.page.heave.ready, `${line.page.street!.load(line.here)} units`);
    assert.ok(line.act({ kind: 'heave' }));
    assert.ok(!line.act({ kind: 'heave' }), 'one at a time');
    line.run(1000 / 20);
    assert.equal(line.news.filter((n) => n.type === 'heave' && n.id === 'p0').length, 1);
    assert.ok(line.here.flying > 150 && line.page.heave.wind < 0.1);
    line.act({ kind: 'steer', dir: (from + 300) % TURN, go: true });
    line.run(1200);
    line.act({ kind: 'steer', dir: 0, go: false });
    line.run(1500);
    const { here, there } = line;
    assert.deepEqual(
      [here.x, here.z, here.head, here.v, here.heaveAt],
      [there.x, there.z, there.head, 0, there.heaveAt],
    );
    assert.equal(line.news.filter((n) => n.type === 'land').length, 1, 'it came down once');
    assert.equal(line.asked, 0, 'no snow was ever missing');
    // Nothing faster than a plough was ever drawn.
    assert.ok(line.jump < (SPEED / 60) * 1.25, `${lag} ms: a jump of ${line.jump}`);
  }
});

test('rivals and snow are where the server has them, near enough, in a match of bots at 80 ms', () => {
  const line = new Line(80, 4);
  line.match.players.forEach((p) => (p.bot = true));
  line.bots = new BotDriver(line.match, 3);
  const past: { frame: number; at: Map<string, [number, number]>; depths: number[] }[] = [];
  const off: number[] = [];
  let worst = 0;
  const depths = (sums: number[], size: readonly number[]) => sums.map((u, g) => depthOf(u, size[g]!));
  line.run(30_000, () => {
    const { street } = line.page;
    if (!street) return;
    const at = new Map<string, [number, number]>();
    for (const p of street.ploughs) {
      const s = {} as Shown;
      line.page.show(p.id, s);
      at.set(p.id, [s.x, s.z]);
    }
    past.push({ frame: street.frame, at, depths: depths(street.snow.sums(), street.ground.size) });
    // The page shows what will be: compare when the server gets there.
    const real = line.match.street!;
    while (past.length && past[0]!.frame <= real.frame) {
      const p = past.shift()!;
      if (p.frame !== real.frame) continue;
      for (const q of real.ploughs) off.push(Math.hypot(p.at.get(q.id)![0] - q.x, p.at.get(q.id)![1] - q.z));
      depths(real.snow.sums(), real.ground.size).forEach(
        (d, g) => (worst = Math.max(worst, Math.abs(d - p.depths[g]!))),
      );
    }
  });
  assert.ok(off.length > 400, `${off.length}`);
  off.sort((a, b) => a - b);
  assert.ok(off[Math.floor(off.length * 0.5)]! < 0.08, `half of them within ${off[off.length >> 1]!.toFixed(3)} m`);
  assert.ok(
    off[Math.floor(off.length * 0.95)]! < 0.45,
    `nearly all within ${off[Math.floor(off.length * 0.95)]!.toFixed(2)} m`,
  );
  assert.ok(worst < 1.6, `the count is off by ${worst.toFixed(2)} cm at most`);
});

test('after a gap the page asks for all of the snow, and goes on', () => {
  const line = new Line(60, 3);
  line.match.players.forEach((p) => (p.bot = true));
  line.bots = new BotDriver(line.match, 3);
  line.run(3000);
  line.deaf = true;
  line.run(1500);
  const { frame } = line.page.street!;
  line.run(500);
  assert.equal(line.page.street!.frame, frame, 'it does not run on into nothing');
  line.deaf = false;
  line.run(1500);
  assert.equal(line.asked, 1);
  assert.ok(line.page.street!.frame > frame + 60);
  line.match.setTimer(0.01);
  line.run(600);
  assert.deepEqual(line.page.street!.snow.h, line.match.street!.snow.h, 'when time is up both have the same');
  assert.ok(!line.act({ kind: 'steer', dir: 0, go: true }), 'and nothing more happens');
});

test('the next match starts afresh', () => {
  const line = new Line(40, 2);
  line.match.rules.overTime = 0.3;
  line.run(1000);
  line.match.setTimer(0.01);
  line.run(2500);
  assert.match(line.page.key, /^2:/);
  assert.equal(line.page.street!.closed, false);
  assert.ok(line.act({ kind: 'steer', dir: 5, go: true }));
  assert.ok(line.page.council);
});
