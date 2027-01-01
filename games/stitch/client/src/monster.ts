import { Entity, Quat, Vec3 } from 'playcanvas';
import { SHAPES } from './looks.ts';
import { Y, Z, clamp, ease, euler, growing, lerp, turnAbout } from './maths.ts';
import { PartView, type World, bendy, drawEye, tint } from './part.ts';
import { type BodyId, type Build, type Part, YOU, root as rootSlot } from './rules.ts';

/** A sewn monster that is alive: it breathes, wobbles, walks on whatever it has, falls over and gets up again. */

const v = new Vec3();
const size = new Vec3();
const at = new Vec3();
const q = new Quat();
const r = new Quat();
const HALF = new Quat().setFromAxisAngle(Z, 180);

interface Socket {
  entity: Entity;
  at: Vec3;
}
/** Springs: a value, how fast it goes, and how it is pulled back. */
class Spring {
  value: number;
  speed = 0;
  private readonly pull: number;
  private readonly drag: number;
  private readonly lo: number;
  private readonly hi: number;
  constructor(value: number, pull: number, drag: number, lo = -Infinity, hi = Infinity) {
    [this.value, this.pull, this.drag, this.lo, this.hi] = [value, pull, drag, lo, hi];
  }
  step(to: number, dt: number) {
    this.speed += ((to - this.value) * this.pull - this.speed * this.drag) * dt;
    this.value = clamp(this.value + this.speed * dt, this.lo, this.hi);
  }
}

let born = 1;
export class Monster {
  /** Where it stands. */
  readonly root = new Entity('monster');
  readonly torso = new Entity('torso');
  readonly body: BodyId;
  readonly parts = new Map<string, PartView>();
  /** What it looks at. */
  gaze: Vec3 | null = null;
  /** 0 calm … 1 cross; below zero: pleased. */
  mood = 0;
  /** How fast it walks. */
  pace = 0;
  /** Too heavy by so much: the knees give. */
  over = 0;
  /** It lies on its back while this is set. */
  lying = false;
  /** Out of stuffing. */
  flat = false;
  deaf = 0;
  dancing = false;
  /** Legs are on their way: it lifts itself. */
  rising = false;
  readonly squash = new Spring(1, 190, 11, 0.6, 1.35);
  readonly pitch = new Spring(0, 95, 10, -0.7, 0.7);
  readonly roll = new Spring(0, 95, 10, -0.6, 0.6);
  private readonly height = new Spring(0.62, 130, 15);
  private readonly world: World;
  private readonly shell;
  private readonly sockets = new Map<string, Socket>();
  private readonly cloth;
  private readonly thread;
  private time = born++ * 3.7;
  private gait = 0;
  private hop = 0;
  private hopSpeed = 0;
  private fall = 0;
  private fallSpeed = 0;
  private flash = 0;
  private shut = 0;
  private blink = 2;

  constructor(world: World, build: Build, mine: boolean) {
    this.world = world;
    this.body = build.body;
    this.cloth = tint(mine ? '#ff4d42' : '#3f8fe8');
    this.thread = tint(mine ? '#fff7e6' : '#1d2a4a');
    this.root.addChild(this.torso);
    this.shell = bendy(world, build.body, this.torso, 1);
    for (const p of build.parts) this.put(new PartView(world, p), p, true);
  }
  get shape() {
    return SHAPES[this.body];
  }

  // --- sockets ---
  /** What a part on `slot` is fastened to. Null when there is nothing to fasten it to. */
  anchor(slot: string): Entity | null {
    if (slot.endsWith('+')) return this.parts.get(slot.slice(0, -1))?.tip ?? null;
    return this.socketOf(rootSlot(slot)).entity;
  }
  private socketOf(name: string): Socket {
    let s = this.sockets.get(name);
    if (!s) {
      const [at, dir] = this.shape.at[name]!;
      s = { entity: new Entity(name), at: new Vec3(...at) };
      if (name !== 'legs') s.entity.setLocalRotation(growing(q, dir));
      this.torso.addChild(s.entity);
      this.sockets.set(name, s);
      this.seat(s);
    }
    return s;
  }
  /** Sockets sit on the skin, which breathes. */
  private seat({ entity, at }: Socket) {
    entity.setLocalPosition(v.copy(at).mul(this.shell.entity.getLocalScale()));
  }
  /** Where a socket is in the world; `dir` gets the way it looks. */
  socket(slot: string, out = new Vec3(), dir?: Vec3): Vec3 | null {
    const a = this.anchor(slot);
    if (!a) return null;
    if (dir) a.getRotation().transformVector(dir.set(0, slot === 'legs' ? -1 : 1, 0), dir);
    return out.copy(a.getPosition());
  }
  /** Where the seam can be seen: on one of the legs, if it has legs. */
  seamAt(slot: string, out = new Vec3(), dir?: Vec3): Vec3 {
    this.socket(slot, out, dir);
    const p = this.parts.get(slot);
    if (p?.walking) {
      out.copy(p.legs![1]!.entity.getPosition());
      out.y -= 0.12 * this.root.getLocalScale().y;
    }
    return out;
  }

  // --- parts ---
  put(view: PartView, data: Part, still = false) {
    const { slot } = data;
    view.data = data;
    view.slot = slot;
    view.show = 1;
    view.left = 1;
    view.act = null;
    view.asleep = false;
    view.resize();
    this.anchor(slot)!.addChild(view.root);
    view.root.setLocalPosition(0, 0, 0);
    const low = slot === 'legs';
    view.walking = low && !!view.legs;
    view.legs?.forEach((m, i) => {
      m.entity.setLocalPosition((i ? 1 : -1) * (view.walking ? this.shape.hips : 0.15), 0, 0);
      m.entity.setLocalEulerAngles(0, 0, 0);
    });
    // What stands on the ground below its seam grows the other way.
    view.root.setLocalRotation(low === view.upside ? Quat.IDENTITY : HALF);
    this.parts.set(slot, view);
    if (!still) {
      view.pop = 1;
      this.squash.speed -= 2.2;
      this.shake(0.5);
    }
  }
  /** Take a part off; it stays where it is, in the world. */
  take(slot: string): PartView | null {
    const p = this.parts.get(slot);
    if (!p) return null;
    this.parts.delete(slot);
    const at = p.root.getPosition().clone();
    const turn = p.root.getRotation().clone();
    (p.root.parent as Entity | null)?.removeChild(p.root);
    p.root.setLocalPosition(at);
    p.root.setLocalRotation(turn);
    p.walking = false;
    p.slot = '';
    p.legs?.forEach((m, i) => {
      m.entity.setLocalPosition((i ? 1 : -1) * 0.16, 0, 0);
      m.entity.setLocalEulerAngles(0, 0, 0);
    });
    return p;
  }
  shake(k: number) {
    for (const p of this.parts.values()) p.kick(((p.phase % 2) - 1) * k * 4, ((p.phase % 1.3) - 0.6) * k * 4, k);
  }
  hurt(k: number) {
    this.squash.speed -= k * 2.2;
    this.pitch.speed -= k * 2.5;
    this.flash = Math.min(0.34, 0.1 + k * 0.16);
    this.squint(0.4 + k * 0.3);
    this.shake(k * 0.35);
  }
  squint(k: number) {
    this.shut = Math.max(this.shut, k);
  }
  jump(speed: number) {
    this.hopSpeed = speed;
    this.hop = Math.max(this.hop, 0.01);
  }
  /** Comes down from `height`. */
  drop(height: number) {
    this.hop = height;
    this.hopSpeed = 0;
  }
  get onGround() {
    return this.hop <= 0;
  }
  center(out = new Vec3()): Vec3 {
    return this.torso.getWorldTransform().transformPoint(out.set(0, this.shape.tall * 0.5, 0.1), out);
  }
  /** Where a blow lands that nothing stops. */
  front(out = new Vec3()): Vec3 {
    return this.torso.getWorldTransform().transformPoint(out.set(0, this.shape.tall * 0.42, 0.45), out);
  }

  update(dt: number) {
    this.time += dt;
    const t = this.time;
    const legs = this.parts.get('legs');
    const wheels = legs?.id === 'pram';
    const walks = !!legs?.walking;
    const moving = Math.abs(this.pace) > 0.02;
    const over = clamp(this.over / 20);
    // Standing height: on legs, on whatever else is sewn there, or on its bottom.
    const long = legs ? legs.length * legs.scale : 0;
    const stand = legs
      ? (walks || wheels ? long - 0.07 : long * 0.92 - 0.06) * (1 - over * 0.28)
      : this.rising
        ? 0.56
        : 0.02;
    this.gait += dt * this.pace * 7.2;
    const g = this.gait;
    let [bob, waddle] = [0, 0];
    if (moving && walks) {
      bob = Math.abs(Math.sin(g)) * 0.075;
      waddle = Math.sin(g) * 0.085;
    } else if (moving && wheels) bob = Math.sin(t * 23) * 0.012;
    else if (moving) {
      bob = Math.abs(Math.sin(g * 1.4)) * 0.09;
      waddle = Math.sin(g * 1.4) * 0.05;
    }
    if (over > 0 && legs) waddle += Math.sin(t * (7 + over * 9)) * 0.035 * (0.5 + over);
    waddle += Math.sin(t * 1.3) * 0.012;
    this.height.step(stand, dt);
    this.squash.step(1, dt);
    this.pitch.step(0, dt);
    this.roll.step(0, dt);
    if (this.hop > 0 || this.hopSpeed > 0) {
      this.hopSpeed -= 15 * dt;
      this.hop += this.hopSpeed * dt;
      if (this.hop <= 0) {
        if (this.hopSpeed < -1) this.squash.speed -= 2.4;
        this.hop = this.hopSpeed = 0;
      }
    }
    // Falling over: back it goes, with a bounce.
    const want = this.lying ? 1 : 0;
    this.fallSpeed += ((want - this.fall) * (want ? 46 : 60) - this.fallSpeed * (want ? 6.5 : 11)) * dt;
    this.fall = Math.max(-0.08, this.fall + this.fallSpeed * dt);
    if (want && this.fall > 1) {
      this.fall = 2 - this.fall;
      this.fallSpeed *= -0.35;
    }
    const f = this.fall;
    const full = this.squash.value * (1 + Math.sin(t * 2.1) * 0.012);
    const wide = (1 / Math.sqrt(full)) * (this.flat ? 1.22 : 1);
    this.shell.entity.setLocalScale(wide, full * (this.flat ? 0.55 : 1), wide);
    const up = this.height.value;
    const y = lerp(up + bob + this.hop, this.shape.deep * 0.94, clamp(f)) + Math.sin(clamp(f) * Math.PI) * 0.18;
    this.torso.setLocalPosition(0, y, f * 0.1);
    const kicking = f > 0.8 ? Math.sin(t * 9) * 0.05 : 0;
    const tilt = this.roll.value + waddle * (1 - f) + f * 0.18 + kicking;
    this.torso.setLocalRotation(euler(q, -f * 1.45 + this.pitch.value * (1 - f) + (moving ? 0.05 : 0), 0, tilt));
    this.shell.flex[1] = this.flash;
    this.flash = Math.max(0, this.flash - dt * 4.5);
    for (const s of this.sockets.values()) this.seat(s);

    if (legs) {
      if (walks) this.step(legs, dt, { f, moving, waddle, over, bob, t });
      legs.update(dt, t);
      if (wheels)
        for (const m of legs.wheels) m.entity.rotateLocal((this.pace * 3.6 + (f > 0.5 ? 9 : 0)) * dt * 57.3, 0, 0);
      if (wheels) legs.meshes[0]!.bend.set([0, 0, 1]);
    }
    // Those nearest the body first: what hangs on an accordion goes where that goes.
    for (const p of this.parts.values()) {
      if (p === legs) continue;
      if (moving || this.hop) p.kick(Math.sin(g + p.phase) * dt * 6, Math.cos(g * 2 + p.phase) * dt * 5);
      p.mood = this.mood;
      if (p.id === 'bell') {
        p.pendulum.vx += -this.pitch.speed * dt * 4 + (moving ? Math.sin(g) * dt * 9 : 0);
        p.pendulum.vz += -this.roll.speed * dt * 4 + (moving ? Math.cos(g) * dt * 6 : 0);
      }
      p.update(dt, t);
    }
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.2 + ((t * 7.3) % 1) * 3.4;
    this.shut = Math.max(0, this.shut - dt * 1.8);
  }
  /** One foot before the other; on its back it kicks the air; and it kicks out when it is told to. */
  private step(
    p: PartView,
    dt: number,
    now: { f: number; moving: boolean; waddle: number; over: number; bob: number; t: number },
  ) {
    const { f, moving, waddle, over, bob, t } = now;
    if (p.act && (p.act.t += dt) > 0.4) p.act = null;
    const a = p.act;
    const kicking = f > 0.5;
    p.legs!.forEach((m, i) => {
      const side = i ? 1 : -1;
      const ph = this.gait + i * Math.PI;
      const wild = t * 13 + i * 2.4;
      const lift = moving ? Math.max(0, Math.cos(ph)) : 0;
      let pitch = kicking
        ? -0.5 + Math.sin(wild) * 0.75
        : moving
          ? -Math.sin(ph) * 0.55
          : Math.sin(t * 1.3 + i) * 0.02 - this.pitch.value;
      const roll = side * 0.05 - (kicking ? 0 : this.roll.value + waddle);
      let bend = kicking ? Math.sin(wild + 1) * 0.7 : -lift * 0.9 - over * 0.5;
      const reach = (this.height.value + bob + 0.07) / (p.length * p.scale);
      let long = clamp(reach * (1 - lift * 0.28), 0.55, 1.5);
      if (a && i === a.leg) {
        const k =
          a.t < -0.07
            ? -0.5 * ease(clamp((a.t + a.hit) / a.hit))
            : a.t < 0.09
              ? 1
              : 1 - ease(clamp((a.t - 0.09) / 0.3));
        pitch = -k * 1.45;
        long *= 1 + Math.max(0, k) * 0.75;
        bend *= 1 - Math.max(0, k);
      }
      m.entity.setLocalRotation(euler(r, pitch, 0, roll));
      m.bend.set([0, bend, long]);
    });
  }

  /** Eyes, ruffs and stitches, into the swarms everybody shares. */
  draw() {
    const { world: W, shape } = this;
    const m = this.shell.entity.getWorldTransform();
    const turn = new Quat().copy(this.shell.entity.getRotation());
    const k = m.getScale(size).x;
    const lid = Math.max(this.blink < 0.14 ? 1 : 0, clamp(this.shut * 2), this.flat ? 1 : 0);
    const [x, y, z, radius] = shape.eyes;
    for (const side of [-1, 1]) {
      m.transformPoint(v.set(side * x, y, z), at);
      drawEye(W, at, turn, radius * (side > 0 ? 1.06 : 0.97) * k, this.gaze, lid, tint(shape.lid), side, this.mood);
    }
    for (const p of this.parts.values()) {
      p.drawEyes(this.gaze);
      this.seam(p);
    }
  }
  private seam(p: PartView) {
    const { stitches, by } = p.data;
    const shown = p.sewn ?? Math.ceil(stitches * clamp(p.left) - 0.001);
    const a = p.root.parent as Entity;
    const m = a.getWorldTransform();
    const turn = new Quat().copy(a.getRotation());
    const scale = m.getScale(size).x;
    const low = p.slot === 'legs';
    const wobble = 1 - 0.05 * Math.sin(p.pop * 9) * p.pop;
    const wide = (p.walking ? 0.9 : p.id === 'pram' ? 1.1 : 0.98) * (0.94 + p.scale * 0.06) * wobble;
    const y = low ? (p.walking ? -0.125 : -0.07) : 0.02;
    // Gold round what somebody else sewed first.
    const cloth = by && by !== YOU ? tint('#ffd34d') : this.cloth;
    for (const x of p.walking ? [-this.shape.hips, this.shape.hips] : [0]) {
      m.transformPoint(v.set(x, y, 0), at);
      this.world.ruffs.add(at, turn, wide * scale, cloth);
      for (let i = 0; i < Math.min(stitches, shown); i++) {
        const th = [0, 0.7, -0.7, 1.4, -1.4][i]!;
        v.set(Math.sin(th) * 0.222 * wide + x, y + (low ? -0.035 : 0.035), Math.cos(th) * 0.222 * wide);
        const big = p.fresh === i ? 1 + p.pop * 1.2 : 1;
        this.world.stitches.add(
          m.transformPoint(v, at),
          q.mul2(turn, turnAbout(r, Y, th)),
          wide * big * scale,
          this.thread,
        );
      }
    }
  }
  destroy() {
    this.root.destroy();
  }
}
