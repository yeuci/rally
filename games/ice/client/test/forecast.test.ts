import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ActionMessage, BotDriver, IceMatch, type IceStateView, Mode, SPEED } from '@rally/game-ice-server';
import { Forecast, type Shown } from '../src/forecast.ts';
import { viewOf } from '../src/local.ts';

/** A room and a page with `lag` ms each way, in simulated time. */
class Line {
  now = 0;
  ticks = 0;
  readonly match: IceMatch;
  readonly page = new Forecast();
  bots: BotDriver | null = null;
  private readonly lag: number;
  private readonly down: { at: number; state: IceStateView }[] = [];
  private readonly up: { at: number; message: ActionMessage }[] = [];
  /** The largest move of anybody from one frame to the next, in units. */
  jump = 0;
  readonly news: string[] = [];
  private last = new Map<string, Shown>();

  constructor(lag: number, players = 2) {
    this.lag = lag;
    this.match = new IceMatch({ seed: 4, rules: { seed: 5, readyTime: 0.2 } });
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
        // Patches leave at 20 Hz, whatever the tick.
        if (this.ticks % 3 !== 2) this.down.push({ at: this.now + this.lag, state: viewOf(this.match, () => false) });
      }
      const key = this.page.key;
      while (this.down.length && this.down[0]!.at <= this.now)
        this.page.observe(this.down.shift()!.state, this.now, this.lag * 2);
      if (key !== this.page.key) this.last = new Map();
      for (const e of this.page.advance(this.now, 1 / 60))
        this.news.push(e.type === 'break' ? e.type : `${e.type} ${e.id}`);
      for (const w of this.page.ice?.walkers ?? []) {
        const at = {} as Shown;
        this.page.show(w.id, at);
        const l = this.last.get(w.id);
        if (l) this.jump = Math.max(this.jump, Math.hypot(at.x - l.x, at.z - l.z));
        this.last.set(w.id, at);
      }
      each();
    }
  }
  act(action: Parameters<Forecast['act']>[0]): boolean {
    const message = this.page.act(action);
    if (message) this.up.push({ at: this.now + this.lag, message });
    return message !== null;
  }
}
const told = (line: Line, what: string) => line.news.filter((n) => n === what).length;

test('our first step is at once, and the server gets the same: no correction at 20, 80 and 120 ms each way', () => {
  for (const lag of [20, 80, 120]) {
    const line = new Line(lag);
    line.run(1600);
    const dir = (line.page.ice!.walker('p0')!.dir + 32) % 64;
    assert.ok(line.act({ kind: 'steer', dir, go: true }));
    line.run(1000 / 20);
    assert.ok(line.page.ice!.walker('p0')!.go, `${lag} ms: on our way before the server can have answered`);
    line.run(300);
    line.act({ kind: 'steer', dir: (dir + 20) % 64, go: true });
    line.run(300);
    line.act({ kind: 'steer', dir: 0, go: false });
    line.run(1500);
    const [here, there] = [line.page.ice!.walker('p0')!, line.match.ice!.walker('p0')!];
    assert.deepEqual([here.x, here.z, here.dir, here.go], [there.x, there.z, there.dir, there.go]);
    // Nothing faster than walking was ever drawn.
    assert.ok(line.jump < (SPEED / 60) * 1.15, `${lag} ms: a jump of ${line.jump}`);
  }
});

test('rivals we could not know of are caught up with smoothly, and the ice is the same in the end', () => {
  const line = new Line(80, 6);
  line.match.players.forEach((p) => (p.bot = p.id !== 'p0'));
  line.bots = new BotDriver(line.match, 3);
  let breaks = 0;
  const seen = new Set<string>();
  line.run(13_000, () => {
    for (const f of line.match.ice?.field.floes ?? []) seen.add(`${line.match.round}:${f.id}`);
  });
  breaks = seen.size;
  assert.ok(breaks > 3 && line.jump < 0.3, `${breaks} breaks, a jump of ${line.jump.toFixed(2)}`);
  line.bots.frozen = true;
  for (const w of line.match.ice!.walkers) w.go = false;
  line.run(1500);
  const { ice } = line.match;
  assert.deepEqual(line.page.field!.ice, ice!.field.ice);
  for (const w of ice!.walkers) {
    const at = {} as Shown;
    line.page.show(w.id, at);
    if (w.mode !== Mode.out) assert.ok(Math.hypot(at.x - w.x, at.z - w.z) < 0.02);
  }
  assert.equal(told(line, 'break'), breaks, 'every piece told once');
  assert.ok(line.news.some((n) => n.startsWith('ride')) && line.news.some((n) => n.startsWith('saved')));
});

test('without word from the server nobody runs away, and a new round has new ice', () => {
  const line = new Line(40);
  line.run(1500);
  const { page } = line;
  line.act({ kind: 'steer', dir: 0, go: true });
  const { frame } = page.ice!;
  for (let i = 0; i < 600; i++) page.advance(line.now + i * 16, 1 / 60);
  assert.ok(page.ice!.frame - frame < 1000);
  page.observe({ ...viewOf(line.match, () => false), round: 2, seed: 9, frame: 0 }, line.now + 9999, 80);
  assert.ok(page.ice!.frame < 40 && page.key.endsWith(':2') && page.field!.seed === 9);
});
