import { Quat, Vec3 } from 'playcanvas';
import type { Labels } from './labels.ts';
import { LOOKS } from './looks.ts';
import { clamp, euler, lerp } from './maths.ts';
import { Monster } from './monster.ts';
import type { PartView } from './part.ts';
import { type Build, type Fight, type FightEvent, PARTS, START, type Side } from './rules.ts';
import { tintOf } from './skin.ts';
import type { Sounds } from './sound.ts';
import { BURSTS, type Shot, type Stage, type Waves } from './stage.ts';

/** Shows a fight that is already decided: the events of rules.ts, one after the other, as two monsters in a ring. */

/** They meet on a line that runs a little towards us. */
const LINE = new Vec3(Math.cos(0.92), 0, -Math.sin(0.92));
const TURN = [38, -26] as const;
/** So many units apart, for so many steps. */
const apart = (gap: number) => 2.5 + (gap - 1) * 0.37;
const BUTTONS = ['#e8432f', '#2f86ff', '#ffc93d', '#fff3dc', '#1fae6b', '#9a5cf0'].map(tintOf);
const MOTH = tintOf('#cdbfae');
const EDGE = 3.8;
const HEAVY = ['bell', 'pan', 'rake', 'ram', 'donkey'];
/** Steps of this long at most, or springs break. */
const STEP = 0.034;

interface Loose {
  view: PartView;
  side: Side;
  slot: string;
  v: Vec3;
  spin: Vec3;
  still: boolean;
  /** On its way into a pig. */
  eaten: { t: number; by: PartView; from: Vec3 } | null;
}
interface Bit {
  at: Vec3;
  v: Vec3;
  turn: Vec3;
  spin: number;
  t: number;
  tint: (typeof BUTTONS)[number];
  size: number;
}
interface Moth {
  side: Side;
  a: number;
  r: number;
  h: number;
  w: number;
  f: number;
  t: number;
}
const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

export class Bout {
  readonly fight: Fight;
  /** Stuffing left, 0 … 1. */
  readonly left: [number, number] = [1, 1];
  fast = false;
  private readonly stage: Stage;
  private readonly labels: Labels;
  private readonly sounds: Sounds;
  private readonly waves: Waves;
  private readonly monsters: [Monster, Monster];
  private readonly places: [number, number] = [0, 0];
  private readonly loose: Loose[] = [];
  private readonly bits: Bit[] = [];
  private readonly swarm: Moth[] = [];
  private readonly later: { in: number; do: () => void }[] = [];
  /** The fight's own clock: they walk in before it starts. */
  private t = -1.9;
  /** Next event to happen, and next to draw back for. */
  private next = 0;
  private ahead = 0;
  private rate = 1;
  private slow = 0;
  private slowRate = 1;
  private sinceSlow = 9;
  private focus: Vec3 | null = null;
  private gap = START;
  private pushed: Side = 1;
  /** Seconds since it was decided. */
  private ended = -1;
  /** The camera may rest on the winner. */
  resting = false;
  announce: (text: string) => void = () => {};

  constructor(
    stage: Stage,
    labels: Labels,
    sounds: Sounds,
    waves: Waves,
    builds: readonly [Build, Build],
    fight: Fight,
  ) {
    [this.stage, this.labels, this.sounds, this.waves, this.fight] = [stage, labels, sounds, waves, fight];
    this.monsters = [0, 1].map((side) => {
      const m = new Monster(stage.world, builds[side]!, side === 0);
      stage.root.addChild(m.root);
      this.places[side as Side] = (side ? 0.5 : -0.5) * apart(START);
      m.root.setLocalPosition(LINE.clone().mulScalar(this.places[side as Side]));
      m.root.setLocalEulerAngles(0, TURN[side as Side], 0);
      m.drop(1.6);
      m.mood = 0.75;
      return m;
    }) as [Monster, Monster];
    this.after(1, () => announceGrudge(this));
    sounds.enter();
    stage.places.cheer(0.7);
  }
  monster(side: Side): Monster {
    return this.monsters[side];
  }
  part(side: Side, slot: string): PartView | undefined {
    return this.monsters[side].parts.get(slot);
  }
  private after(s: number, f: () => void) {
    this.later.push({ in: s, do: f });
  }
  say(at: Vec3, text: string, color?: string, weak?: boolean) {
    this.labels.say(at, text, color, weak);
  }

  /** True once it is over and has been seen. */
  update(dt: number): boolean {
    this.slow = Math.max(0, this.slow - dt);
    this.sinceSlow += dt;
    const want = this.slow > 0 ? this.slowRate : this.fast && this.ended < 0 ? 2.2 : 1;
    this.rate = lerp(this.rate, want, Math.min(1, dt * (this.slow > 0 ? 22 : 7)));
    for (let left = dt * this.rate; left > 1e-4; left -= STEP) this.advance(Math.min(left, STEP));
    if (this.ended >= 0) this.ended += dt;
    for (const m of this.monsters) {
      m.draw();
      if (m.dancing && m.onGround) {
        m.jump(3.1);
        m.roll.speed += rnd(-1.5, 1.5);
      }
    }
    for (const l of this.loose) l.view.drawEyes(null);
    this.drawSmall();
    return this.ended > 2.1;
  }
  private advance(dt: number) {
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i]!;
      if ((l.in -= dt) > 0) continue;
      this.later.splice(i, 1);
      l.do();
    }
    const { events, track } = this.fight;
    this.t += dt;
    const { t } = this;
    // Draw back a moment before every blow lands.
    for (; this.ahead < events.length && events[this.ahead]!.t - 0.26 <= t; this.ahead++)
      this.drawBack(events[this.ahead]!);
    for (; this.next < events.length && events[this.next]!.t <= t; this.next++) this.happen(events[this.next]!);

    // Where they stand: as far apart as the rules say, and whoever walks or is shoved does the moving.
    let gap = START;
    let pace = [0, 0];
    if (t > 0 && track.length) {
      const i = clamp(Math.floor(t * 10) - 1, 0, track.length - 1);
      const [a, b] = [track[i]!, track[Math.min(track.length - 1, i + 1)]!];
      gap = lerp(a[1], b[1], clamp(t * 10 - 1 - i));
      pace = [a[2], a[3]];
    }
    const d = apart(gap) - apart(this.gap);
    this.gap = gap;
    const both = pace[0]! + pace[1]!;
    if (d < 0) {
      const share = both ? pace[0]! / both : this.pushed ? 0 : 1;
      this.places[0] -= d * share;
      this.places[1] += d * (1 - share);
    } else this.places[this.pushed] += (this.pushed ? 1 : -1) * d;
    for (const side of [0, 1] as const) {
      const m = this.monsters[side];
      const at = m.root.getLocalPosition();
      const k = Math.min(1, dt * 14);
      const to = this.places[side];
      m.root.setLocalPosition(at.x + (LINE.x * to - at.x) * k, 0, at.z + (LINE.z * to - at.z) * k);
      m.pace = this.ended < 0 ? pace[side]! * 0.9 : 0;
      m.gaze = this.monsters[1 - side]!.center();
      if (m.deaf > 0) {
        m.deaf -= dt;
        m.pace = 0;
        m.squint(0.5);
        m.shake(0.12);
      }
      m.update(dt);
    }
    this.tumble(dt);
  }

  private drawBack(e: FightEvent) {
    if (e.k !== 'strike' && e.k !== 'splash') return;
    const p = this.part(e.side, e.slot);
    if (!p) return;
    const other = (1 - e.side) as Side;
    const foe = this.monsters[other];
    if (p.id === 'pram') {
      // It drives into them.
      this.monsters[e.side].pitch.speed += 2.2;
      return;
    }
    let to: Vec3;
    if (e.k === 'splash') {
      to = foe.center();
      to.y += 1.1;
      to.lerp(to, p.point(0.5), 0.28);
    } else {
      const q = e.at ? this.part(other, e.at) : undefined;
      to = q ? q.point(0.48) : foe.front();
    }
    p.strike(to, Math.max(0.1, e.t - this.t), HEAVY.includes(p.id));
  }
  private slowly(rate: number, seconds: number, at: Vec3) {
    if (this.sinceSlow < 1.5 && rate > 0.15) return;
    this.sinceSlow = 0;
    this.slow = seconds;
    this.slowRate = rate;
    this.focus = at.clone();
  }
  private spill(at: Vec3, n: number) {
    this.stage.burst(at, BURSTS.fluff(Math.round(n)));
    for (let i = 0; i < n / 3; i++) {
      if (this.bits.length > 70) this.bits.shift();
      const a = rnd(0, 6.28);
      const s = rnd(0.8, 2.4);
      this.bits.push({
        at: at.clone(),
        v: new Vec3(Math.cos(a) * s, rnd(2, 4.4), Math.sin(a) * s),
        turn: new Vec3(rnd(0, 6), rnd(0, 6), 0),
        spin: rnd(4, 13),
        t: 0,
        tint: BUTTONS[Math.floor(rnd(0, 6))]!,
        size: rnd(0.9, 1.6),
      });
    }
  }
  /** Off it flies, and lies about for the rest of the fight. */
  private fling(side: Side, slot: string, high = 1) {
    const view = this.monsters[side].take(slot);
    if (!view) return;
    this.stage.root.addChild(view.root);
    view.jitter = 1.2;
    view.act = null;
    const away = side ? 1 : -1;
    const v = new Vec3(
      LINE.x * away * rnd(0.5, 1.5) + rnd(-0.7, 0.7),
      rnd(4.2, 5.6) * high,
      LINE.z * away * 0.6 + rnd(0.5, 1.8),
    );
    const spin = new Vec3(rnd(-4.5, 4.5), rnd(-2.5, 2.5), rnd(-4.5, 4.5));
    this.loose.push({ view, side, slot, v, spin, still: false, eaten: null });
  }

  private happen(e: FightEvent) {
    const { stage, sounds } = this;
    switch (e.k) {
      case 'start':
        this.announce('Go!');
        sounds.go();
        return;
      case 'grudge':
        return;
      case 'moths':
        for (let i = 0; i < 22; i++)
          this.swarm.push({
            side: (i % 2) as Side,
            ...{ a: rnd(0, 6.28), r: rnd(0.6, 1.3), h: rnd(0.5, 2), w: rnd(1.4, 3.4), f: rnd(0, 6), t: rnd(-0.5, 0) },
          });
        this.announce('Moths!');
        sounds.moths();
        return;
      case 'nibble':
        for (const s of [0, 1] as const) this.left[s] = e.body[s] / this.fight.max[s];
        return;
      case 'end':
        this.finish(e.winner);
        return;
    }
    const { side } = e;
    const other = (1 - side) as Side;
    const [me, foe] = [this.monsters[side], this.monsters[other]];
    if (e.k === 'topple') {
      me.lying = true;
      me.jump(1.6);
      this.say(me.center().add(new Vec3(0, 1, 0)), e.over > 0 ? 'Too heavy!' : 'Timber!', '#ffe27a');
      this.after(0.35, () => {
        stage.shake(0.3);
        stage.burst(me.root.getPosition(), BURSTS.dust(14));
        sounds.thud();
        me.squash.speed -= 4;
      });
      stage.places.cheer(0.6);
      return;
    }
    const p = this.part(side, e.slot);
    switch (e.k) {
      case 'rise':
        me.lying = false;
        me.jump(2.2);
        return;
      case 'strike':
        this.land(e, p);
        return;
      case 'splash': {
        this.pushed = other;
        const [a, c] = [p?.point(0.8) ?? me.center(), foe.center()];
        for (let i = 0; i < 18; i++) {
          const f = i / 18;
          const at = new Vec3().lerp(a, c, f);
          at.y += Math.sin(f * Math.PI) * 0.7 + f * 0.5;
          stage.burst(at, BURSTS.tea());
        }
        stage.burst(c, BURSTS.steam(8));
        for (const [slot, left] of e.all) {
          const q = this.part(other, slot);
          if (!q) continue;
          q.left = left;
          q.flash = 0.25;
          q.hurt();
          q.kick(rnd(-3, 3), 3, 1);
        }
        this.left[other] = e.body / this.fight.max[other];
        foe.hurt(0.2);
        if (p) {
          p.pop = 0.7;
          this.talk(p, LOOKS.teapot.say, '#ffd9a0', false);
        }
        sounds.voice('teapot');
        return;
      }
      case 'tear':
        this.tear(e);
        return;
      case 'chime':
        if (!p) return;
        p.jitter = 0.5;
        p.pop = 1;
        sounds.voice('clock');
        this.say(p.point(1), LOOKS.clock.say, '#ffe27a', true);
        this.waves.ring(p.point(0.75), 1.2);
        return;
      case 'fright':
        if (!p) return;
        p.pop = 1;
        p.jitter = 0.4;
        p.kick(0, 0, 4);
        this.say(p.point(1), '!', '#ffe27a');
        return;
      case 'crow':
        if (!p) return;
        p.kick(0, -7, 7);
        p.pop = 1;
        sounds.voice('rooster');
        this.say(p.point(1), 'Cock-a-doodle!', '#ffd27a');
        foe.deaf = 0.75;
        for (let i = 0; i < 3; i++) this.waves.ring(p.point(0.9), 0.7, i * 0.12);
        return;
      case 'open':
        if (!p) return;
        p.wantOpen = 1;
        p.pop = 0.6;
        return;
      case 'mend': {
        const q = this.part(side, e.at);
        if (p) {
          p.jitter = 0.4;
          this.talk(p, LOOKS.sewing.say, '#b8ffb0', true);
        }
        if (!q) return;
        q.left = e.left;
        q.pop = 0.6;
        stage.burst(q.root.getPosition(), BURSTS.spark(7, '#b8ffb0', '#ffffff'));
        return;
      }
      case 'prick': {
        const q = this.part(other, e.at);
        if (p) p.pop = 1;
        sounds.voice('cactus');
        if (!q) return;
        q.left = e.left;
        q.flash = 0.5;
        q.hurt();
        q.kick(0, -12, 4);
        this.say(q.point(0.9), 'Ow!', '#c9ff9a', true);
        return;
      }
      case 'eat': {
        this.left[side] = e.body / this.fight.max[side];
        const l = this.loose.find((x) => x.slot === e.part && x.side === e.from && !x.eaten);
        if (!p) return;
        if (l) l.eaten = { t: 0, by: p, from: l.view.root.getPosition().clone() };
        this.after(0.45, () => {
          p.pop = 1;
          p.kick(0, 0, 4);
          this.say(p.point(1), 'Om nom nom', '#ffc2c8', true);
          sounds.voice('pig');
        });
      }
    }
  }
  /** Now and then it says what it does. */
  private talk(p: PartView, text: string, color: string, weak: boolean): boolean {
    if (p.quiet > this.t) return false;
    p.quiet = this.t + 3.2;
    this.say(p.point(1).add(new Vec3(0, 0.15, 0)), text, color, weak);
    return true;
  }
  private land(e: Extract<FightEvent, { k: 'strike' }>, p: PartView | undefined) {
    const { stage, sounds } = this;
    const other = (1 - e.side) as Side;
    const foe = this.monsters[other];
    this.pushed = other;
    const q = e.at ? this.part(other, e.at) : undefined;
    const at = q ? q.point(0.4) : foe.front();
    if (e.blocked) {
      if (q) {
        q.wantOpen = 0.25;
        q.pop = 1;
        q.kick(0, -8, -3);
      }
      this.say(at, 'Blocked!', '#9fd8ff', true);
      sounds.block();
      stage.burst(at, BURSTS.spark(6, '#ffffff', '#9fd8ff'));
      return;
    }
    const k = clamp(e.n / 14, 0.15, 1.5);
    if (q) {
      q.left = e.left;
      q.flash = 0.4;
      q.hurt();
      q.kick(LINE.x * (e.side ? -1 : 1) * k * 9, -k * 12, -k * 3);
      foe.hurt(k * 0.35);
      if (e.left > 0 && e.left < 0.5) stage.burst(q.root.getPosition(), BURSTS.fluff(3));
    } else {
      foe.hurt(k * 0.9);
      this.spill(at, 4 + e.n * 0.5);
      this.left[other] = e.left;
    }
    stage.burst(at, BURSTS.spark(4 + Math.round(k * 8)));
    if (k > 0.7) {
      stage.shake(0.16 * k);
      stage.places.cheer(0.25);
    }
    const hard = e.n >= 12 || !!e.big;
    if (p && hard) p.quiet = 0;
    const text = e.big ? 'CHARGE!' : p ? LOOKS[p.id].say : '';
    if (p && this.talk(p, text, hard ? '#ffe27a' : '#ffffff', !hard)) sounds.voice(p.id, 0.8);
    else sounds.hit(k);
    if (p?.id === 'bell') p.pendulum.vx += 16;
  }
  private tear(e: Extract<FightEvent, { k: 'tear' }>) {
    const { stage, sounds } = this;
    this.left[e.side] = e.body / this.fight.max[e.side];
    const first = this.part(e.side, e.slot);
    const at = first?.root.getPosition().clone() ?? this.monsters[e.side].center();
    this.spill(at, 22);
    const fluff = first && LOOKS[first.id].fluff;
    if (fluff) stage.burst(first.point(0.5), BURSTS.feathers(16, fluff));
    if (first?.id === 'balloons') {
      sounds.pop();
      stage.burst(first.point(0.9), BURSTS.confetti(20));
    } else sounds.tear();
    // The furthest first, while there is still something for it to hang on.
    for (const slot of [...e.all].sort((a, b) => b.length - a.length)) this.fling(e.side, slot);
    this.monsters[e.side].hurt(0.8);
    stage.shake(0.36);
    stage.places.cheer(1);
    if (first) {
      const color = e.side ? '#a5ff9a' : '#ffb0a0';
      this.say(new Vec3(at.x, at.y + 0.5, at.z), `${PARTS[first.id].name} off!`, color);
    }
    this.slowly(0.24, 0.75, at);
  }
  private finish(winner: Side) {
    const { stage, sounds } = this;
    const [w, l] = [this.monsters[winner], this.monsters[1 - winner]!];
    const loser = (1 - winner) as Side;
    this.left[loser] = 0;
    this.ended = 0;
    l.flat = true;
    l.lying = false;
    for (const k of [46, 30]) this.spill(l.center(), k);
    stage.shake(0.5);
    stage.places.cheer(1.6);
    stage.burst(w.center().add(new Vec3(0, 1, 0)), BURSTS.confetti(50));
    this.slowly(0.14, 0.9, l.center());
    for (const slot of [...l.parts.keys()].sort((a, b) => b.length - a.length)) this.fling(loser, slot, 0.8);
    w.mood = -0.2;
    w.lying = false;
    w.dancing = true;
    this.announce(winner === 0 ? 'You win!' : 'Beaten!');
    if (winner === 0) sounds.win();
    else sounds.lose();
  }

  /** What came off falls, bounces and comes to rest. */
  private tumble(dt: number) {
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const l = this.loose[i]!;
      const { view, v, spin } = l;
      const e = view.root;
      if (l.eaten) {
        l.eaten.t += dt * 2.3;
        e.setLocalPosition(new Vec3().lerp(l.eaten.from, l.eaten.by.point(0.8), clamp(l.eaten.t)));
        view.show = Math.max(0.05, 1 - l.eaten.t * 0.8);
        if (l.eaten.t > 1) {
          view.destroy();
          this.loose.splice(i, 1);
          continue;
        }
      } else {
        v.y -= 11 * dt;
        const p = e.getLocalPosition().clone().add(v.clone().mulScalar(dt));
        if (p.y < 0.16) {
          p.y = 0.16;
          if (v.y < -1.4) {
            v.set(v.x * 0.6, v.y * -0.42, v.z * 0.6);
            view.kick(rnd(-4.5, 4.5), rnd(-4.5, 4.5), -3);
            this.stage.burst(p, BURSTS.dust(4));
          } else {
            v.set(0, 0, 0);
            l.still = true;
          }
          spin.mulScalar(0.5);
        }
        const far = Math.hypot(p.x, p.z);
        if (far > EDGE) {
          p.x *= EDGE / far;
          p.z *= EDGE / far;
          v.set(v.x * -0.3, v.y, v.z * -0.3);
        }
        e.setLocalPosition(p);
        if (l.still) {
          // On its side, whichever way it fell.
          const yaw = view.phase * 57.3;
          const flat = new Quat().setFromEulerAngles(0, yaw, 0).mul(euler(new Quat(), 1.35, 0, 0));
          e.setLocalRotation(new Quat().slerp(e.getLocalRotation(), flat, Math.min(1, dt * 6)));
        } else e.rotateLocal(spin.x * dt * 57.3, spin.y * dt * 57.3, spin.z * dt * 57.3);
      }
      view.update(dt, this.t + 9);
    }
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!;
      b.t += dt;
      if (b.t > 7) {
        this.bits.splice(i, 1);
        continue;
      }
      b.v.y -= 10 * dt;
      b.at.add(b.v.clone().mulScalar(dt));
      b.turn.x += b.spin * dt;
      if (b.at.y > 0.03) continue;
      b.at.y = 0.03;
      if (b.v.y < -1) b.v.set(b.v.x * 0.6, b.v.y * -0.45, b.v.z * 0.6);
      else {
        b.v.set(0, 0, 0);
        b.spin = 0;
        b.turn.x = 0;
      }
    }
    for (const m of this.swarm) {
      m.t += dt;
      m.a += m.w * dt;
    }
  }
  private readonly q = new Quat();
  private readonly p = new Vec3();
  private readonly s = new Vec3();
  private drawSmall() {
    const { stage, q, p, s } = this;
    for (const b of this.bits) {
      const size = b.size * Math.min(1, (7 - b.t) * 2);
      stage.buttons.add(b.at, euler(q, b.turn.x, b.turn.y, 0), size, b.tint);
    }
    const t = this.t;
    for (const m of this.swarm) {
      const at = this.monsters[m.side].root.getPosition();
      const y = m.h + Math.sin(t * 3 + m.f) * 0.2 + (1 - clamp(m.t / 1.2)) * 4;
      const flap = Math.abs(Math.sin(t * 19 + m.f)) * 0.9 + 0.15;
      p.set(at.x + Math.cos(m.a) * m.r, y, at.z + Math.sin(m.a) * m.r);
      stage.moths.add(p, euler(q, -0.5, -m.a, Math.sin(t * 4 + m.f) * 0.3), s.set(flap, 1, 1), MOTH);
    }
  }

  /** Where to look from. */
  shot(): Shot & { rate: number } {
    const [a, b] = this.monsters.map((m) => m.root.getPosition()) as [Vec3, Vec3];
    const { wide } = this.stage;
    const c = new Vec3().add2(a, b).mulScalar(0.5);
    // A little to the left: whoever stands there is nearer to us.
    c.x -= 0.34;
    let far = (12.4 + a.distance(b) * 1.6) * wide;
    let y = 0.62;
    if (this.resting) {
      c.lerp(c, this.monsters[this.fight.winner].root.getPosition(), 0.7);
      far = 16.5 * wide;
      // The card with the result takes the lower half.
      y = -1.15;
    } else if (this.slow > 0 && this.focus) {
      c.lerp(c, this.focus, 0.45);
      far *= 0.74;
      y = lerp(y, this.focus.y, 0.4);
    }
    return {
      at: new Vec3(c.x, y + far * 0.38, c.z + far * 0.92),
      to: new Vec3(c.x, y, c.z),
      rate: this.slow > 0 ? 7 : 3.2,
    };
  }
  destroy() {
    for (const m of this.monsters) m.destroy();
    for (const l of this.loose) l.view.destroy();
    this.labels.clearWords();
  }
}

/** Whoever sees their own limb on the other one wants it back. */
function announceGrudge(b: Bout) {
  for (const e of b.fight.events) {
    if (e.t > 0) return;
    if (e.k !== 'grudge') continue;
    const other = (1 - e.side) as Side;
    const p = b.part(other, e.slot);
    const m = b.monster(e.side);
    if (!p) continue;
    b.say(m.center().add(new Vec3(0, 1.4, 0)), `That’s my ${PARTS[p.id].name.toLowerCase()}!`, '#ffb0a0');
    m.mood = 1.1;
  }
}
