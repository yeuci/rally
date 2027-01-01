import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BotDriver,
  GolfMatch,
  type GolfPlayerView,
  type GolfStateView,
  type PuttMessage,
} from '@rally/game-golf-server';
import { Forecast } from '../src/forecast.ts';

/** What a page gets of a match: numbers as float32, a while later. */
function snapshot(m: GolfMatch): GolfStateView {
  const f = Math.fround;
  const players = new Map<string, GolfPlayerView>();
  for (const [id, p] of m.players) {
    const b = m.green?.ball(id);
    const { name, slot, points, gained, order, seq, place, connected, bot } = p;
    players.set(id, {
      ...{ name, slot, points, gained, order, seq, place, connected, bot, guest: false, playing: !!b },
      ...{ x: f(b?.x ?? 0), z: f(b?.z ?? 0), vx: f(b?.vx ?? 0), vz: f(b?.vz ?? 0) },
      ...{ safeX: f(b?.safeX ?? 0), safeZ: f(b?.safeZ ?? 0), frozen: b?.frozen ?? 0 },
      ...{ sunk: b?.sunk ?? false, strokes: b?.strokes ?? 0 },
    });
  }
  const { phase, timer, match, round, cup, next } = m;
  return {
    ...{ phase, timer, match, round, cup, next, rounds: 6, hole: m.green?.hole.id ?? 0, step: m.green?.step ?? 0 },
    ...{ winner: '', code: '', isPrivate: false, maxPlayers: 8, players },
  };
}

/** A room and a page with `lag` ms each way, in simulated time. */
class Line {
  now = 0;
  readonly match: GolfMatch;
  readonly page = new Forecast();
  bots: BotDriver | null = null;
  private readonly lag: number;
  private readonly down: { at: number; state: GolfStateView }[] = [];
  private readonly up: { at: number; message: PuttMessage }[] = [];
  /** Largest move of our ball from one frame to the next beyond what its speed explains. */
  jump = 0;
  readonly news: string[] = [];
  private last: { x: number; z: number; v: number } | null = null;

  constructor(lag: number, hole: number, players = 2) {
    this.lag = lag;
    this.match = new GolfMatch({ seed: 4, rules: { hole, readyTime: 0.2 } });
    for (let i = 0; i < players; i++) this.match.addPlayer(`p${i}`, `P${i}`, i > 0);
    this.page.me = 'p0';
  }
  run(ms: number, each: () => void = () => {}) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 1000 / 60;
      const ticks = Math.floor((this.now * 30) / 1000);
      while (this.up.length && this.up[0]!.at <= this.now) this.match.ask('p0', this.up.shift()!.message);
      while (this.match.tick < ticks) {
        this.bots?.think();
        this.match.step(1 / 30);
        // Patches leave at 20 Hz, whatever the tick.
        if (this.match.tick % 3 !== 2) this.down.push({ at: this.now + this.lag, state: snapshot(this.match) });
      }
      while (this.down.length && this.down[0]!.at <= this.now)
        this.page.observe(this.down.shift()!.state, this.now, this.lag * 2);
      for (const e of this.page.advance(this.now, 1 / 60)) this.news.push(`${e.type} ${e.id}`);
      const at = { x: 0, z: 0 };
      if (this.page.place('p0', at)) {
        const b = this.page.green!.ball('p0')!;
        const v = Math.hypot(b.vx, b.vz);
        const l = this.last;
        if (l && !b.sunk) this.jump = Math.max(this.jump, Math.hypot(at.x - l.x, at.z - l.z) - Math.max(v, l.v) / 60);
        this.last = { ...at, v };
      }
      each();
    }
  }
  putt(dx: number, dz: number, power: number): PuttMessage | null {
    const message = this.page.putt({ dx, dz, power });
    if (message) this.up.push({ at: this.now + this.lag, message });
    return message;
  }
}

test('our putt starts at once, and the server gets the same: no correction at 20, 80 and 120 ms each way', () => {
  for (const lag of [20, 80, 120]) {
    const line = new Line(lag, 1);
    line.run(1500);
    assert.ok(line.page.canPutt);
    const before = { ...line.page.green!.ball('p0')! };
    line.jump = 0;
    const sent = line.putt(0.05, -1, 0.7)!;
    line.run(34);
    const after = line.page.green!.ball('p0')!;
    assert.ok(after.vz < -5 && after.z < before.z, `rolling after two frames at ${lag} ms`);
    assert.equal(line.page.canPutt, false);
    assert.equal(line.putt(0, -1, 0.7), null, 'and not twice');
    line.run(2500);
    const b = line.match.green!.ball('p0')!;
    assert.equal(line.match.players.get('p0')!.seq, sent.seq);
    assert.equal(b.strokes, 1);
    // Less than it rolls in a single step.
    assert.ok(line.jump < 0.1, `${lag} ms: a jump of ${line.jump}`);
    line.run(4000);
    const page = line.page.green!.ball('p0')!;
    assert.deepEqual([page.x, page.z], [line.match.green!.ball('p0')!.x, line.match.green!.ball('p0')!.z]);
  }
});

test("a rival's putt we could not know of is caught up with smoothly, and their knocks end the same on both sides", () => {
  const line = new Line(70, 0, 5);
  line.bots = new BotDriver(line.match, 3);
  line.run(800);
  let putts = 0;
  line.jump = 0;
  line.run(20_000, () => {
    if (line.match.phase === 'play' && line.page.canPutt && line.putt(Math.sin(putts * 2.4), -1, 0.45)) putts++;
  });
  assert.ok(putts > 3);
  // Every putt is told once, a rival's too.
  if (line.match.round === 1)
    for (const b of line.match.green!.balls)
      assert.ok(
        Math.abs(line.news.filter((n) => n === `putt ${b.id}`).length - b.strokes) <= 1,
        `${b.id}: ${b.strokes}`,
      );
  assert.ok(line.news.some((n) => n.startsWith('putt p2')) && line.news.some((n) => n.startsWith('clack')));
  assert.ok(line.jump < 0.45, `the largest jump of our own ball: ${line.jump.toFixed(2)}`);
  line.bots.frozen = true;
  line.run(6000);
  if (line.page.key !== `${line.match.match}:${line.match.round}`) return;
  for (const b of line.match.green!.balls) {
    const p = line.page.green!.ball(b.id)!;
    assert.deepEqual([p.x, p.z, p.sunk], [b.x, b.z, b.sunk], b.id);
  }
});

test('the preview is the way the ball then takes', () => {
  const line = new Line(40, 0, 1);
  line.match.rules.minPlayers = 1;
  line.run(1500);
  const way = line.page.preview({ dx: 0.4, dz: -1, power: 0.6 }, 50);
  assert.equal(way.length, 50);
  line.putt(0.4, -1, 0.6);
  const start = line.page.green!.step;
  const seen = new Map<number, { x: number; z: number }>();
  line.run(1200, () => {
    const b = line.page.green!.ball('p0')!;
    seen.set(line.page.green!.step - start, { x: b.x, z: b.z });
  });
  for (const n of [10, 25, 50]) if (seen.has(n)) assert.deepEqual(seen.get(n), way[n - 1]);
  assert.ok(seen.has(25) || seen.has(26));
});

test('without word from the server the balls do not run away, and a new hole starts afresh', () => {
  const line = new Line(30, 4);
  line.run(1200);
  line.putt(0, -1, 0.5);
  const { step } = line.page.green!;
  line.page.advance(line.now + 60_000, 1 / 60);
  assert.ok(line.page.green!.step - step <= 91);
  line.match.round = 2;
  line.match.green!.step = 3;
  line.page.observe(snapshot(line.match), line.now + 60_100, 60);
  assert.ok(line.page.green!.step < 30);
  line.match.phase = 'waiting';
  line.page.observe(snapshot(line.match), line.now + 60_200, 60);
  assert.equal(line.page.green, null);
});
