import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ActionMessage, BotDriver, Mode, StairsMatch, type StairsStateView } from '@rally/game-stairs-server';
import { Forecast, type Shown } from '../src/forecast.ts';
import { viewOf } from '../src/local.ts';

/** A room and a page with `lag` ms each way, in simulated time. */
class Line {
  now = 0;
  ticks = 0;
  readonly match: StairsMatch;
  readonly page = new Forecast();
  bots: BotDriver | null = null;
  private readonly lag: number;
  private readonly down: { at: number; state: StairsStateView }[] = [];
  private readonly up: { at: number; message: ActionMessage }[] = [];
  /** The largest move of anybody from one frame to the next, in steps. */
  jump = 0;
  readonly news: string[] = [];
  private readonly last = new Map<string, number>();

  constructor(lag: number, players = 2) {
    this.lag = lag;
    this.match = new StairsMatch({ seed: 4, rules: { seed: 5, readyTime: 0.2 } });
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
      while (this.down.length && this.down[0]!.at <= this.now)
        this.page.observe(this.down.shift()!.state, this.now, this.lag * 2);
      for (const e of this.page.advance(this.now, 1 / 60)) this.news.push(`${e.type} ${e.id}`);
      const at = {} as Shown;
      for (const c of this.page.stairs?.climbers ?? []) {
        this.page.show(c.id, at);
        const l = this.last.get(c.id);
        if (l !== undefined) this.jump = Math.max(this.jump, Math.abs(at.s - l));
        this.last.set(c.id, at.s);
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

test('our leap starts at once, and the server gets the same: no correction at 20, 80 and 120 ms each way', () => {
  for (const lag of [20, 80, 120]) {
    const line = new Line(lag);
    line.run(1200);
    line.match.stairs!.waveAt = 1e9;
    line.run(400);
    assert.ok(line.page.canLeap, `${lag} ms: off we go`);
    assert.ok(line.act({ kind: 'leap', n: 1, dx: 0.3 }));
    line.run(1000 / 20);
    const at = {} as Shown;
    line.page.show('p0', at);
    assert.equal(at.mode, Mode.leap, `${lag} ms: in the air before the server can have answered`);
    line.run(1500);
    const [here, there] = [line.page.stairs!.climber('p0')!, line.match.stairs!.climber('p0')!];
    assert.deepEqual([here.s, here.x, here.leaps], [there.s, there.x, there.leaps]);
    assert.equal(here.s, 1);
    // The leap itself is 23 frames a step: nothing faster than that was ever drawn.
    assert.ok(line.jump < 0.09, `${lag} ms: a jump of ${line.jump}`);
    assert.deepEqual([told(line, 'leap p0'), told(line, 'land p0')], [1, 1]);
  }
});

test('grabbing hold in a wobble counts from when we did it', () => {
  const line = new Line(100);
  line.run(1200);
  const st = line.match.stairs!;
  st.waveAt = 1e9;
  const c = st.climber('p0')!;
  // Three up lands on soap in one of the lanes.
  const lane = [-2.2, -1.1, 0, 1.1, 2.2].find((x) => st.foam(3, Math.round(x / 1.1) + 2) > 0)!;
  c.x = Math.fround(lane);
  line.run(400);
  assert.ok(line.act({ kind: 'leap', n: 3, dx: 0 }));
  let grabbed = false;
  line.run(2500, () => {
    if (!grabbed && line.page.stairs!.climber('p0')!.mode === Mode.wobble)
      grabbed = line.act({ kind: 'grip', on: true });
  });
  assert.ok(grabbed);
  assert.deepEqual([c.s, c.falls, line.page.stairs!.climber('p0')!.s], [3, 0, 3]);
  assert.equal(told(line, 'fall p0'), 0);
  assert.equal(told(line, 'steady p0'), 1);
});

test('rivals we could not know of are caught up with smoothly, and both sides agree in the end', () => {
  const line = new Line(80, 6);
  line.match.players.forEach((p) => (p.bot = p.id !== 'p0'));
  line.bots = new BotDriver(line.match, 3);
  line.run(9000);
  assert.ok(line.news.filter((n) => n.startsWith('leap')).length > 30, 'they climb');
  assert.ok(line.jump < 0.75, `a jump of ${line.jump.toFixed(2)} steps`);
  line.bots.frozen = true;
  line.match.stairs!.waveAt = 1e9;
  line.run(4000);
  const flat = (c: { id: string; s: number; x: number; falls: number }) => [c.id, c.s, c.x, c.falls];
  assert.deepEqual(line.page.stairs!.climbers.map(flat), line.match.stairs!.climbers.map(flat));
  for (const c of line.match.stairs!.climbers) {
    assert.equal(told(line, `leap ${c.id}`), c.leaps, `${c.id}: every leap told once`);
    assert.equal(told(line, `fall ${c.id}`), c.falls, `${c.id}: every fall told once`);
  }
});

test('without word from the server nobody runs away, and a new round starts afresh', () => {
  const line = new Line(40);
  line.run(1500);
  const page = line.page;
  const frame = page.stairs!.frame;
  for (let i = 0; i < 600; i++) page.advance(line.now + i * 16, 1 / 60);
  assert.ok(page.stairs!.frame - frame < 1000);
  page.observe({ ...viewOf(line.match, () => false), round: 2, frame: 0 }, line.now + 9999, 80);
  assert.ok(page.stairs!.frame < 40 && page.key.endsWith(':2'));
});
