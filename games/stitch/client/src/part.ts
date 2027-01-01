import { Entity, MASK_AFFECT_DYNAMIC, type MeshInstance, Quat, type RenderComponent, Vec3 } from 'playcanvas';
import { LOOKS, type PartLook, SIZE, hangs } from './looks.ts';
import { Y, Z, clamp, ease, euler, lerp, turnAbout } from './maths.ts';
import type { ThingName } from './models.ts';
import type { Loose } from './run.ts';
import { type Bend, type Swarm, type Tint, bendPoint, tintOf } from './skin.ts';

/** What monsters need from the scene: sculptures, and the swarms that draw eyes and stitches for everybody. */
export interface World {
  /** A sculpture of its own, from the sheet. */
  thing(name: ThingName): Entity;
  eyes: Swarm;
  lids: Swarm;
  gleams: Swarm;
  ruffs: Swarm;
  stitches: Swarm;
}

const WHITE: Tint = [1, 1, 1];
const v = new Vec3();
const w = new Vec3();
const size = new Vec3();
const place = new Vec3();
const q = new Quat();
const r = new Quat();
const s = new Quat();
const tints = new Map<string, Tint>();
export const tint = (hex: string): Tint => {
  let t = tints.get(hex);
  if (!t) tints.set(hex, (t = tintOf(hex)));
  return t;
};

/** An eye that looks at `gaze` as far as its socket lets it, with a lid: 0 open … 1 shut, slanted when `mood` is cross. */
export function drawEye(
  world: World,
  at: Vec3,
  turn: Quat,
  radius: number,
  gaze: Vec3 | null,
  lid: number,
  lidTint: Tint,
  side: number,
  mood: number,
) {
  const look = place.set(0, 0, 1);
  if (gaze) {
    look.sub2(gaze, at).normalize();
    r.copy(turn).invert().transformVector(look, look);
    look.z = Math.max(look.z, 0.75);
    look.x = clamp(look.x, -0.55, 0.55);
    look.y = clamp(look.y, -0.45, 0.45);
    look.normalize();
  }
  r.setFromDirections(Z, look);
  s.mul2(turn, r);
  world.eyes.add(at, s, radius, WHITE);
  s.transformVector(size.set(-0.3, 0.42, 0.9), size)
    .mulScalar(radius)
    .add(at);
  world.gleams.add(place.copy(size), s, radius * 0.17, WHITE);
  euler(r, lerp(-1.12, 0.55, lid) + mood * 0.28, 0, side * mood * 0.45);
  s.mul2(turn, r);
  world.lids.add(at, s, radius, lidTint);
}

interface Mesh {
  entity: Entity;
  instance: MeshInstance;
  bend: Bend;
  /** See BEND in skin.ts. */
  flex: Float32Array;
}
/** One bendy sculpture under `parent`. */
export function bendy(world: World, name: ThingName, parent: Entity, len: number, neck = 1): Mesh {
  const entity = world.thing(name);
  parent.addChild(entity);
  const instance = (entity.findComponent('render') as RenderComponent).meshInstances[0]!;
  instance.mask = MASK_AFFECT_DYNAMIC;
  instance.cull = false;
  const bend = new Float32Array([0, 0, 1, len]);
  const flex = new Float32Array([neck, 0, 1, 0]);
  instance.setParameter('bend', bend);
  instance.setParameter('flex', flex);
  return { entity, instance, bend, flex };
}

/** A strike: `t` seconds after it lands (below zero: it is being drawn back). */
interface Act {
  t: number;
  hit: number;
  target: Vec3;
  heavy: boolean;
  /** With which leg. */
  leg: number;
}

let born = 1;

/** One part as one sees it: on a monster, on the shelf, in the hand or flying through the air. */
export class PartView {
  /** Where it is: its seam is the origin, and it grows along y. */
  readonly root = new Entity('part');
  /** What turns when it aims. */
  readonly swing = new Entity('swing');
  readonly look: PartLook;
  readonly meshes: Mesh[] = [];
  /** Both legs, if it is legs. */
  readonly legs: Mesh[] | null = null;
  readonly wheels: Mesh[] = [];
  /** On which the next part is sewn: the far end of an accordion. */
  readonly tip: Entity | null = null;
  readonly phase: number;
  data: Loose;
  /** On which socket, when it is on one. */
  slot = '';
  /** Stitches drawn while it is being sewn on; the real ones otherwise. */
  sewn: number | null = null;
  /** The last stitch pops. */
  fresh = -1;
  /** What is left of its seam, 0 … 1. */
  left = 1;
  /** How large it is shown: smaller on the shelf. */
  show = 1;
  pop = 0;
  jitter = 0;
  flash = 0;
  mood = 0;
  asleep = false;
  /** 0 … 1, and where it wants to be (the umbrella). */
  open = 0.25;
  wantOpen = 0.25;
  walking = false;
  act: Act | null = null;
  /** It may talk again at this moment of the fight. */
  quiet = 0;
  private readonly world: World;
  private readonly bell: Entity | null = null;
  private readonly hat: Entity | null = null;
  private readonly rate: number;
  private readonly lean = { x: 0, z: 0, vx: 0, vz: 0 };
  readonly pendulum = { x: 0, z: 0, vx: 0, vz: 0 };
  private stretch = 1;
  private springing = 0;
  private size: number;
  private blink: number;
  private squeeze = 0;
  private lid = 0;
  private strikes = 0;

  constructor(world: World, data: Loose) {
    this.world = world;
    this.data = data;
    const look = (this.look = LOOKS[data.id]);
    const seed = born++;
    this.phase = (seed * 2.399) % (Math.PI * 2);
    this.rate = 1.4 + ((seed * 0.77) % 1) * 0.7;
    this.blink = 1 + this.phase;
    this.size = SIZE[data.level as 1 | 2 | 3];
    this.root.addChild(this.swing);
    const add = (name: ThingName, len: number, parent = this.swing) => {
      const m = bendy(world, name, parent, len, look.neck ?? 1);
      this.meshes.push(m);
      return m;
    };
    if (look.pair) {
      this.legs = [-1, 1].map((side) => {
        const m = add(look.mesh, -look.len);
        m.entity.setLocalPosition(side * 0.16, 0, 0);
        return m;
      });
    } else add(look.mesh, look.len);
    if (data.id === 'pram') {
      this.wheels = [-1, 1].map((side) => {
        const m = add('wheel', 1);
        m.entity.setLocalPosition(side * 0.4, -0.36, 0);
        return m;
      });
    }
    if (data.id === 'bell') {
      this.bell = new Entity('bell');
      this.swing.addChild(this.bell);
      add('bell', 1, this.bell);
    }
    if (data.id === 'umbrella') this.hat = add('umbrella', 1).entity;
    if (data.id === 'accordion') {
      this.tip = new Entity('tip');
      this.swing.addChild(this.tip);
    }
    this.root.setLocalScale(this.size, this.size, this.size);
  }
  get id() {
    return this.data.id;
  }
  get length() {
    return this.look.len;
  }
  get scale() {
    return this.size;
  }
  private get bend(): Bend {
    return this.meshes[0]!.bend;
  }
  kick(x: number, z: number, up = 0) {
    this.lean.vx += x;
    this.lean.vz += z;
    this.springing += up;
  }
  /** After it has grown. */
  resize() {
    this.size = SIZE[this.data.level as 1 | 2 | 3];
  }
  dim(k: number) {
    for (const m of this.meshes) m.flex[2] = k;
  }
  hurt() {
    this.squeeze = 1;
  }
  /** Strike at a point of the world, to land in `hit` seconds. */
  strike(target: Vec3, hit: number, heavy: boolean) {
    this.act = { t: -hit, hit, target: target.clone(), heavy, leg: this.strikes++ % 2 };
  }

  update(dt: number, time: number) {
    const { look, lean: l, phase, rate } = this;
    l.vx += (-90 * l.x - 9 * l.vx) * dt;
    l.vz += (-90 * l.z - 9 * l.vz) * dt;
    l.x = clamp(l.x + l.vx * dt, -1.4, 1.4);
    l.z = clamp(l.z + l.vz * dt, -1.4, 1.4);
    this.springing += (-160 * (this.stretch - 1) - 13 * this.springing) * dt;
    this.stretch = clamp(this.stretch + this.springing * dt, 0.55, 1.7);
    const sway = look.hose * 0.16;
    let bx = l.x * (0.4 + look.hose) + Math.sin(time * rate + phase) * sway;
    let bz = l.z * (0.4 + look.hose) + Math.sin(time * rate * 1.3 + phase * 2) * sway * 0.7;
    let st = this.stretch * (1 + 0.025 * Math.sin(time * rate * 1.7 + phase));
    let shake = 0;
    if (this.jitter > 0) {
      this.jitter -= dt;
      bx += Math.sin(time * 60) * 0.12 * look.hose;
      shake = Math.sin(time * 55) * 0.1 * Math.min(1, this.jitter * 3);
    }
    const aim = q.set(0, 0, 0, 1);
    const a = this.act;
    if (a && !this.walking) {
      a.t += dt;
      const { t } = a;
      const k = swingOf(t, a.hit);
      if (t > 0.4) this.act = null;
      const to = this.root.getWorldTransform().clone().invert().transformPoint(a.target, v);
      const far = Math.max(0.3, to.length());
      const turn = r.setFromDirections(look.pair ? w.set(0, -1, 0) : Y, to.normalize());
      if (k > 0) {
        aim.slerp(aim, turn, k);
        st = lerp(st, clamp(far / look.len, 0.8, 3.4), k);
        bx *= 1 - k;
        bz *= 1 - k;
      } else {
        aim.slerp(aim, turn.invert(), -k * (a.heavy ? 0.34 : 0.14));
        st *= 1 + k * 0.22;
      }
    }
    const turned = this.swing
      .getLocalRotation()
      .copy(aim)
      .mul(turnAbout(r, Z, shake));
    this.swing.setLocalRotation(turned);

    this.flash = Math.max(0, this.flash - dt * 5);
    for (const m of this.meshes) m.flex[1] = this.flash;
    const bent = this.bend;
    if (this.legs) {
      if (!this.walking) for (const m of this.legs) m.bend.set([bx * 0.5, bz * 0.5, clamp(st, 0.5, 3)]);
    } else bent.set([bx, bz, clamp(st, 0.5, 3.4)]);
    this.pop = Math.max(0, this.pop - dt * 3.2);
    const k = this.size * this.show * (1 + Math.sin(this.pop * Math.PI * 2.5) * this.pop * 0.28);
    this.root.setLocalScale(k, k, k);

    const neck = look.neck ?? 1;
    if (this.bell) {
      const p = this.pendulum;
      p.vx += (-38 * p.x - 1.6 * p.vx) * dt;
      p.vz += (-38 * p.z - 1.6 * p.vz) * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      this.bell.setLocalPosition(bendPoint(v.set(0, 0.86, 0.34), bent, neck));
      // It hangs straight down, whatever it hangs from.
      this.upright(this.bell, euler(r, p.x, 0, p.z));
    }
    if (this.hat) {
      this.open = lerp(this.open, this.wantOpen, Math.min(1, dt * 16));
      this.hat.setLocalScale(this.open, lerp(1.9, 1, this.open), this.open);
      this.hat.setLocalPosition(bendPoint(v.set(0, 0.93, 0), bent, neck));
    }
    if (this.id === 'balloons') {
      const wave = euler(
        r,
        l.z * 0.5 + Math.sin(time * 0.9 + phase) * 0.1,
        0,
        -l.x * 0.5 + Math.sin(time * 1.2) * 0.12,
      );
      this.swing.setLocalRotation(s.copy(this.root.getRotation()).invert().mul(wave));
    }
    if (this.tip) {
      this.tip.setLocalPosition(bendPoint(v.set(0, look.len + 0.01, 0), bent, neck));
      this.tip.setLocalRotation(euler(r, bent[1]!, 0, -bent[0]!));
    }

    // Blink now and then; squeeze the eyes shut when struck.
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.5 + ((phase * 7.7 + time) % 1) * 3.5;
    this.squeeze = Math.max(0, this.squeeze - dt * 3.5);
    this.lid = Math.max(this.blink < 0.13 ? 1 : 0, clamp(this.squeeze * 1.6), this.asleep ? 1 : 0);
  }
  private upright(e: Entity, turn: Quat) {
    e.setLocalRotation(
      s
        .copy((e.parent as Entity).getRotation())
        .invert()
        .mul(turn),
    );
  }

  /** A point along it, in the world: 0 at the seam … 1 at the tip. */
  point(f = 0.6, out = new Vec3()): Vec3 {
    if (this.legs) out.set(0, -this.length * f, 0);
    else bendPoint(out.set(0, this.length * f, 0), this.bend, this.look.neck ?? 1);
    return this.swing.getWorldTransform().transformPoint(out, out);
  }
  drawEyes(gaze: Vec3 | null) {
    const E = this.look.eyes;
    if (!E) return;
    const m = this.swing.getWorldTransform();
    const scale = this.swing.getWorldTransform().getScale(size).x;
    const turn = new Quat().copy(this.swing.getRotation());
    const u = this.bend;
    const th = Math.hypot(u[0]!, u[1]!);
    if (th > 1e-3) turn.mul(turnAbout(r, w.set(u[1]!, 0, -u[0]!).normalize(), th * 0.9));
    for (const side of [-1, 1]) {
      const at = m.transformPoint(bendPoint(new Vec3(side * E[0], E[1], E[2]), u, this.look.neck ?? 1));
      drawEye(this.world, at, turn, E[3] * scale, gaze, this.lid, tint(this.look.lid ?? '#d9d4c8'), side, this.mood);
    }
  }
  /** Standing by itself: legs under it, or its seam down. */
  get upside() {
    return hangs(this.id);
  }
  destroy() {
    this.root.destroy();
  }
}

/** Draw back (below zero), snap out, hold a blink, spring home. */
export function swingOf(t: number, hit: number): number {
  if (t < -0.07) return -ease(clamp((t + hit) / Math.max(0.01, hit - 0.07)));
  if (t < 0) return lerp(-1, 1, ease((t + 0.07) / 0.07));
  return t < 0.09 ? 1 : 1 - ease(clamp((t - 0.09) / 0.3));
}
