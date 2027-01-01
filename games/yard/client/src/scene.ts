import {
  type Arm,
  type Burst,
  Flecks,
  armOf,
  clayMaterial,
  makeBlobMaterial,
  makeSurroundings,
  meshesOf,
  reach,
  setSeatColor,
} from '@rally/game-kit';
import { HEAVE_FAR, PALETTE, type Snow, TURN, groundFor } from '@rally/game-yard-server';
import {
  type Application,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Quat,
  type RenderComponent,
  SHADOW_PCF3_32F,
  TONEMAP_NEUTRAL,
  Texture,
  Vec3,
} from 'playcanvas';
import { Flock } from './flock.ts';
import { type Actor, LOOKS, SIZES, makeCast } from './folk.ts';
import type { News, Shown } from './forecast.ts';
import type { ClipName, Models } from './models.ts';
import { makePlace, yawOf } from './place.ts';

/** What the cul-de-sac looks like: it is told where everybody is (forecast.ts) and never decides anything. */

/** The seats' colours on lacquer and cloth, a little deeper than in the HUD: the light bleaches them. */
const PAINT = ['#e8262f', '#1a72ee', '#f5a006', '#0ea65c', '#7a3fe6', '#f0459a'] as const;

export interface PloughShow extends Shown {
  id: string;
  slot: number;
}
export interface Show {
  key: string;
  phase: 'waiting' | 'ready' | 'play' | 'over';
  ploughs: readonly PloughShow[];
  me: string;
  /** Who has won. */
  winner: string;
  gardens: number;
  /** Whose garden one sees from: one's own, or the first. */
  seat: number;
  snow: Snow;
  storm: boolean;
  council: { x: number; z: number; head: number; way: number } | null;
  sack: { at: number; x: number; z: number } | null;
  /** We could heave now: show where to. */
  aim: boolean;
}

export interface YardScene {
  update(dt: number, show: Show | null): void;
  event(e: News, me: string): void;
  celebrate(id: string, big: boolean): void;
  /** CSS point of somebody's head; false when it is behind the camera. */
  head(id: string, out: { x: number; y: number }): boolean;
  /** CSS point of a place on the street. */
  project(x: number, z: number, out: { x: number; y: number }): void;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Store art (dev only): look from here to there; null = the game's own camera. */
  setArtView(view: { from: [number, number, number]; to: [number, number, number]; fov?: number } | null): void;
  trim(): void;
  readonly drawn: { ploughs: number; calls: number };
}

interface Body {
  slot: number;
  garden: number;
  root: Entity;
  /** Leans and shakes. */
  cab: Entity;
  blade: Entity;
  actor: Actor;
  arms: { left: Arm | null; right: Arm | null };
  clod: Entity;
  heap: Entity;
  at: { x: number; y: number; z: number };
  /** Where their last heave went off. */
  thrown: { x: number; z: number };
  yaw: number;
  /** Degrees the front wheels are turned, and how far all of them have rolled. */
  steer: number;
  roll: number;
  lean: number;
  pitch: number;
  /** 0 … 1: the blade is thrown up. */
  toss: number;
  puff: number;
  spray: number;
}

const FOV = 30;
/** How steep the camera looks down. */
const TILT = (62 * Math.PI) / 180;
/** Low, and from behind on the left: every heap has a bright side and a blue one. */
const SUN = new Vec3(-8.5, 6.2, -3.4);
/** The driver's seat, and where the hands hold on. */
const SEAT = new Vec3(0, 0.13, -0.27);
const HELM = new Vec3(0.125, 0.87, -0.02);
const AXLES = { back: { x: 0.42, y: 0.31, z: -0.36 }, front: { x: 0.4, y: 0.215, z: 0.42 } } as const;
const ARC = 2.6;
const HIT = new Color(1, 0.93, 0.2);

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const SNOWY = rgb('#ffffff', '#f2f7ff', '#dbe8ff');
const FUMES = rgb('#8a93a6', '#a9b1c0', '#6e7689');
const SPRAY: Burst = {
  ...{ count: 1, colors: SNOWY, size: 0.3, spread: [0.1, 0.06, 0.1], speed: 0.8, up: 1.1, life: 0.55, fall: 3.4 },
  ...{ drag: 1.2, grow: 0.3 },
};
const SMOKE: Burst = {
  ...{ count: 1, colors: FUMES, size: 0.16, spread: [0.02, 0.02, 0.02], speed: 0.12, up: 0.9, life: 0.8, fall: -0.3 },
  ...{ drag: 1, grow: 0.5 },
};
const HEARTH: Burst = {
  ...{ count: 1, colors: rgb('#ffffff', '#dfe5f2'), size: 0.34, spread: [0.05, 0.02, 0.05], speed: 0.1, up: 0.7 },
  ...{ life: 2.6, fall: -0.1, drag: 0.4, grow: 0.34, toward: [0.25, 0, 0] as const },
};
const STEAM: Burst = {
  ...{ count: 1, colors: rgb('#bfe9ff', '#ffffff', '#8fd4ff'), size: 0.24, spread: [0.5, 0.05, 0.15], speed: 0.3 },
  ...{ up: 1.5, life: 0.6, fall: -0.4, drag: 1.5, grow: 0.5 },
};
const GRAINS: Burst = {
  ...{ count: 2, colors: rgb('#ffffff', '#5fb8ff'), size: 0.07, spread: [0.55, 0.04, 0.1], speed: 1.1, up: 1.9 },
  ...{ life: 0.45, fall: 9, solid: true },
};
const CRASH: Burst = {
  ...{ count: 34, colors: SNOWY, size: 0.42, spread: [0.55, 0.2, 0.55], speed: 2.7, up: 2.6, life: 0.75, fall: 6 },
  ...{ drag: 1.4, grow: 0.5 },
};
const confetti = (color: Color, count: number): Burst => ({
  ...{ count, colors: [color, ...rgb('#ffffff', '#ffd24a', '#ff8fb8', '#7fd4ff')], size: 0.19 },
  ...{ spread: [1.1, 0.4, 1.1], speed: 2.4, up: 5, life: 2, fall: 5, drag: 0.9, solid: true },
});

export function createYardScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): YardScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 0.78;
  scene.skyboxIntensity = 0.5;
  const root = new Entity('not in my yard');
  app.root.addChild(root);
  /** Everybody has their own garden before them: the street is turned for it, the light and the camera are not. */
  const world = new Entity('street');
  root.addChild(world);
  const env = makeSurroundings(app, models.reflections);

  const lamp = (color: Color, intensity: number, from: Vec3, shadows = false) => {
    const e = new Entity('light');
    e.addComponent('light', {
      type: 'directional',
      color,
      intensity,
      castShadows: shadows,
      shadowResolution: 2048,
      shadowType: SHADOW_PCF3_32F,
      shadowDistance: 60,
      normalOffsetBias: 0.06,
      shadowBias: 0.2,
      shadowIntensity: 0.78,
      mask: MASK_AFFECT_DYNAMIC,
    });
    root.addChild(e);
    e.setPosition(from);
    e.lookAt(Vec3.ZERO);
    // A light shines along its −y.
    e.rotateLocal(90, 0, 0);
    return e;
  };
  const sun = lamp(new Color(1, 0.88, 0.72), 2.3, SUN, options.shadows ?? true);
  // A little from where we look, or nobody would have a face.
  lamp(new Color(0.72, 0.82, 1), 0.42, new Vec3(3, 6, 8));

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 4, farClip: 120, clearColor: new Color(0.86, 0.88, 0.96) });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);
  scene.fog.type = 'linear';
  scene.fog.color = new Color(0.86, 0.88, 0.96);

  // --- things, cut out of their sheet ---
  const skin = clayMaterial('things', models.skins.things, env, null);
  const all = models.things.instantiateRenderEntity({ castShadows: true });
  for (const r of all.findComponents('render') as RenderComponent[]) r.receiveShadows = true;
  for (const mi of meshesOf(all)) {
    mi.material = skin;
    mi.mask = MASK_AFFECT_DYNAMIC;
  }
  const thing = (name: string) => {
    const found = all.findByName(name) as Entity | null;
    if (!found) throw new Error(`no model of ${name}`);
    // A node of its own: the model's says how large its numbers are.
    const e = new Entity(name);
    e.addChild(found.clone());
    return e;
  };
  const place = makePlace(app, world, root, models, env, thing);
  const { drifts } = place;

  const paint = PAINT.map((c) => {
    const s = new Color().fromString(c);
    return new Color(s.r ** 2.2, s.g ** 2.2, s.b ** 2.2);
  });
  const colorOf = (slot: number) => paint[slot % paint.length]!;
  const people = new Entity('people');
  world.addChild(people);
  const cast = makeCast(models, people, env);
  const wheels = {
    back: new Flock(app, world, thing('wheel'), 16),
    front: new Flock(app, world, thing('wheel_small'), 12),
  };
  const flecks = new Flecks(app, root, 420);
  flecks.enabled = options.effects ?? true;
  const blobMaterial = makeBlobMaterial(app);

  // --- the council ---
  const council = new Entity('council');
  council.addChild(thing('council'));
  const chute = thing('chute');
  chute.setLocalPosition(0, 0.56, 0.78);
  council.addChild(chute);
  const beacon = thing('beacon');
  beacon.setLocalPosition(0.2, 1.27, -0.05);
  council.addChild(beacon);
  world.addChild(council);
  const councilWheels = [
    [0.4, 0.31, -0.52],
    [0.4, 0.31, 0.34],
  ] as const;

  // --- salt ---
  const sack = thing('sack');
  world.addChild(sack);

  // --- a ring where our snow would land ---
  const ringOf = (draw: (g: CanvasRenderingContext2D) => void, color: Color) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d')!;
    g.strokeStyle = '#fff';
    draw(g);
    const t = new Texture(app.graphicsDevice, { name: 'ring', width: 128, height: 128, mipmaps: true });
    t.setSource(canvas);
    const m = makeBlobMaterial(app);
    m.opacityMap = t;
    m.opacity = 0.95;
    m.emissive = color;
    m.depthTest = false;
    m.update();
    const e = new Entity('ring');
    e.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
    e.render!.material = m;
    world.addChild(e);
    return { e, m };
  };
  const target = ringOf(
    (g) => {
      g.lineWidth = 12;
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.arc(64, 64, 52, (i * Math.PI) / 3, (i * Math.PI) / 3 + 0.72);
        g.stroke();
      }
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(48, 64);
      g.lineTo(80, 64);
      g.moveTo(64, 48);
      g.lineTo(64, 80);
      g.stroke();
    },
    new Color(1, 1, 1),
  );

  // --- state ---
  const bodies = new Map<string, Body>();
  let time = 0;
  let shake = 0;
  let canShake = true;
  let key = '';
  let art: Parameters<YardScene['setArtView']>[0] = null;
  let painted: (number | null)[] = [];
  let seated = { garden: -1, gardens: 0 };
  let hearth = 0;
  let sackAge = 0;
  let sackAt = 0;
  const focus = { x: 0, z: 0, far: 0, set: false };
  const p = new Vec3();
  const q = new Quat();
  const spin = new Quat();
  const toWorld = (x: number, y: number, z: number, out = new Vec3()) =>
    world.getWorldTransform().transformPoint(out.set(x, y, z), out);
  const wayOut = new Vec3();
  /** A direction on the street, as the camera sees it: for sprays. */
  const wayTo = (x: number, y: number, z: number): [number, number, number] => {
    world.getWorldTransform().transformVector(wayOut.set(x, y, z), wayOut);
    return [wayOut.x, wayOut.y, wayOut.z];
  };
  const here = new Vec3();
  const burst = (x: number, y: number, z: number, b: Burst) => flecks.burst(toWorld(x, y, z, here), b);

  function arrive(c: PloughShow): Body {
    const color = colorOf(c.slot);
    const e = new Entity('plough');
    const cab = new Entity('cab');
    e.addChild(cab);
    cab.addChild(thing('tractor'));
    const blade = new Entity('blade');
    blade.addChild(thing('blade'));
    cab.addChild(blade);
    setSeatColor(cab, color);
    const actor = cast.take(LOOKS[c.slot % LOOKS.length]!, color);
    actor.root.reparent(cab);
    actor.root.setLocalPosition(SEAT);
    const clod = thing('clod');
    const heap = thing('clod');
    for (const x of [clod, heap]) {
      x.enabled = false;
      world.addChild(x);
    }
    const shade = new Entity('blob');
    shade.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
    shade.render!.material = blobMaterial;
    shade.setLocalScale(1.5, 1, 2.1);
    shade.setLocalPosition(0, 0.03, 0);
    e.addChild(shade);
    world.addChild(e);
    const b: Body = {
      ...{ slot: c.slot, garden: c.garden, root: e, cab, blade, actor, clod, heap },
      arms: { left: armOf(actor.body, 'l'), right: armOf(actor.body, 'r') },
      ...{
        at: { x: c.x, y: 0, z: c.z },
        thrown: { x: c.x, z: c.z },
        yaw: yawAt(c.head),
        steer: 0,
        roll: 0,
        lean: 0,
        pitch: 0,
        toss: 0,
      },
      ...{ puff: 0, spray: 0 },
    };
    bodies.set(c.id, b);
    return b;
  }
  function leave(id: string, b: Body) {
    cast.give(b.actor);
    for (const e of [b.root, b.clod, b.heap]) e.destroy();
    bodies.delete(id);
  }
  const yawAt = (head: number) => {
    const a = (head / TURN) * Math.PI * 2;
    return yawOf(Math.cos(a), Math.sin(a));
  };
  const play = (b: Body, clip: ClipName, blend = 0.2, speed = 1) => {
    if (b.actor.clip !== clip) cast.play(b.actor, clip, blend, Math.random(), speed);
  };

  function move(b: Body, c: PloughShow, show: Show, dt: number) {
    const yaw = yawAt(c.head);
    const turned = ((((yaw - b.yaw) % 360) + 540) % 360) - 180;
    b.yaw = yaw;
    const rate = dt > 0 ? turned / dt : 0;
    const ease = Math.min(1, dt * 10);
    b.steer += (Math.max(-32, Math.min(32, rate * 0.16)) - b.steer) * ease;
    b.lean += (Math.max(-5, Math.min(5, rate * 0.025)) - b.lean) * ease;
    b.roll += c.speed * dt;
    Object.assign(b.at, { x: c.x, z: c.z });
    // Up on what the wheels stand on, but the blade scrapes it clean before them.
    const under = Math.min(0.35, drifts.at(c.x, c.z) * 0.6);
    b.at.y += (under - b.at.y) * Math.min(1, dt * 8);
    b.root.setLocalPosition(c.x, b.at.y, c.z);
    b.root.setLocalEulerAngles(0, yaw, 0);
    b.toss = Math.max(0, b.toss - dt * 2.6);
    const up = Math.sin(Math.min(1, b.toss * 1.4) * Math.PI);
    const rumble = Math.sin(time * 47 + b.slot) * 0.006 * (0.4 + Math.min(1, c.speed));
    const shiver = c.stuck > 0 ? Math.sin(time * 52) * 0.05 * Math.min(1, c.stuck * 3) : 0;
    b.pitch += (Math.min(1, c.load / 900) * (c.speed > 0.4 ? 2.6 : 0) - up * 9 - b.pitch) * ease;
    b.cab.setLocalPosition(shiver, rumble, 0);
    b.cab.setLocalEulerAngles(b.pitch, 0, b.lean + shiver * 50);
    b.blade.setLocalPosition(0, up * 0.34, -up * 0.05);
    b.blade.setLocalEulerAngles(-up * 46, 0, 0);

    const won = show.phase === 'over' && c.id === show.winner;
    play(b, won ? 'Cheer' : 'Sit_Chair_Idle');
    b.actor.root.setLocalPosition(SEAT.x, SEAT.y + (won ? 0.42 : 0), SEAT.z);
    const { left, right } = b.arms;
    if (!won && left && right) {
      const m = b.cab.getWorldTransform();
      const wheel = (b.steer / 32) * 0.9;
      for (const [arm, s] of [
        [left, 1],
        [right, -1],
      ] as const) {
        // Round the steering wheel; a fist when somebody has buried them.
        const a = (s > 0 ? 0 : Math.PI) - wheel;
        const fist = c.stuck > 0.05 && s < 0;
        const to = fist
          ? m.transformPoint(p.set(-0.42, 1.28 + Math.sin(time * 22) * 0.08, 0.1), p)
          : m.transformPoint(p.set(Math.cos(a) * HELM.x, HELM.y + Math.sin(a) * 0.05, HELM.z + Math.sin(a) * 0.12), p);
        reach(arm, to.clone(), m.transformVector(new Vec3(s * 0.9, -0.5, -0.2)));
      }
    }

    // Wheels: all of them in two draws.
    const m = new Vec3();
    const base = q.setFromEulerAngles(0, yaw, 0).clone();
    for (const [kind, flock] of [
      ['back', wheels.back],
      ['front', wheels.front],
    ] as const) {
      const { x, y, z } = AXLES[kind];
      for (const s of [-1, 1]) {
        base.transformVector(m.set(x * s, y, z), m);
        spin.setFromEulerAngles((b.roll / y) * (180 / Math.PI), 0, 0);
        q.setFromEulerAngles(0, kind === 'front' ? b.steer : 0, 0);
        flock.add(p.set(c.x + m.x, b.at.y + m.y, c.z + m.z), base.clone().mul(q).mul(spin));
      }
    }

    // Snow that flies.
    const a = (yaw * Math.PI) / 180;
    const [fx, fz] = [Math.sin(a), Math.cos(a)];
    b.spray -= dt;
    if (c.speed > 0.8 && c.load > 60 && b.spray <= 0) {
      b.spray = 0.035;
      const s = Math.random() * 1.7 - 0.85;
      burst(c.x + fx * 1.15 + fz * s, 0.25 + Math.min(0.5, c.load / 2200), c.z + fz * 1.15 - fx * s, {
        ...SPRAY,
        toward: wayTo(fx * c.speed * 0.55 + fz * s * 1.1, 0, fz * c.speed * 0.55 - fx * s * 1.1),
      });
    }
    if (c.salt > 0 && show.phase === 'play') {
      if (Math.random() < dt * 40) burst(c.x + fx * 1.0, 0.2, c.z + fz * 1.0, c.speed > 0.5 ? STEAM : GRAINS);
      if (Math.random() < dt * 30) burst(c.x + fx * 1.0, 0.2, c.z + fz * 1.0, GRAINS);
    }
    b.puff -= dt;
    if (b.puff <= 0) {
      b.puff = c.speed > 0.5 ? 0.09 : 0.32;
      burst(c.x + fx * 0.3 + fz * 0.14, 1.0 + b.at.y, c.z + fz * 0.3 - fx * 0.14, SMOKE);
    }

    // What is in the air, in a high bow.
    b.clod.enabled = c.flight >= 0;
    if (c.flight >= 0) {
      const t = c.flight;
      const [sx, sz] = [b.thrown.x + (c.hx - b.thrown.x) * t, b.thrown.z + (c.hz - b.thrown.z) * t];
      const big = 0.75 + Math.cbrt(c.flying / 600) * 0.45;
      b.clod.setLocalPosition(sx, 0.5 + Math.sin(t * Math.PI) * ARC + (1 - t) * 0.3, sz);
      b.clod.setLocalEulerAngles(t * 250, b.slot * 70, t * 130);
      b.clod.setLocalScale(big, big, big);
      if (Math.random() < dt * 60)
        burst(sx, 0.5 + Math.sin(t * Math.PI) * ARC, sz, { ...SPRAY, size: 0.22, up: 0, speed: 0.5 });
    }
    b.heap.enabled = c.stuck > 0;
    if (c.stuck > 0) {
      const big = 0.4 + Math.min(1, c.stuck * 1.6) * 1.15;
      b.heap.setLocalPosition(c.x + shiver, 0.55 + Math.min(1, c.stuck * 2) * 0.35, c.z);
      b.heap.setLocalEulerAngles(0, yaw + 40, shiver * 60);
      b.heap.setLocalScale(big, big * 0.85, big);
      if (Math.random() < dt * 26) burst(c.x, 1.1, c.z, { ...SPRAY, up: 2.2, speed: 1.6 });
    }
  }

  function town(show: Show, dt: number) {
    const c = show.council;
    council.enabled = !!c;
    if (c) {
      const going = show.phase === 'play' || show.phase === 'ready';
      const a = (c.head / TURN) * Math.PI * 2;
      const [fx, fz] = [Math.cos(a), Math.sin(a)];
      const yaw = yawOf(fx, fz);
      const y = Math.sin(time * 31) * 0.006;
      council.setLocalPosition(c.x, y, c.z);
      council.setLocalEulerAngles(0, yaw, 0);
      // It throws outwards: to one side or the other, by the way it goes round.
      const [ox, oz] = [c.x / Math.hypot(c.x, c.z), c.z / Math.hypot(c.x, c.z)];
      chute.setLocalEulerAngles(0, yawOf(ox, oz) - yaw, 0);
      const flash = (time * 2.2) % 1;
      beacon.setLocalEulerAngles(0, time * 300, 0);
      const s = 1 + (flash < 0.25 ? 0.35 : 0);
      beacon.setLocalScale(s, s, s);
      const base = q.setFromEulerAngles(0, yaw, 0).clone();
      const m = new Vec3();
      councilRoll += going && show.phase === 'play' ? dt * 0.5 : 0;
      for (const [x, y0, z] of councilWheels)
        for (const side of [-1, 1]) {
          base.transformVector(m.set(x * side, y0, z), m);
          spin.setFromEulerAngles((councilRoll / 0.31) * 57.3, 0, 0);
          wheels.back.add(p.set(c.x + m.x, m.y, c.z + m.z), base.clone().mul(spin));
        }
      if (show.phase === 'play' && Math.random() < dt * 38) {
        const [nx, nz] = [c.x + fx * 0.78, c.z + fz * 0.78];
        burst(nx + ox * 0.25, 1.05, nz + oz * 0.25, {
          ...SPRAY,
          ...{ count: 2, size: 0.3, speed: 0.5, up: 1.4, life: 0.85, fall: 5.5, drag: 0.3 },
          toward: wayTo(ox * (2 + Math.random() * 2.2), 1.6, oz * (2 + Math.random() * 2.2)),
        });
      }
    }
    const s = show.sack;
    if (s && s.at !== sackAt) sackAge = 0;
    sackAt = s?.at ?? 0;
    sack.enabled = !!s && show.phase === 'play';
    if (s) {
      sackAge += dt;
      const fall = Math.max(0, 1 - sackAge / 0.5);
      const bob = sackAge < 0.5 ? fall * fall * 7 : Math.abs(Math.sin(sackAge * 3.2)) * 0.22;
      sack.setLocalPosition(s.x, drifts.at(s.x, s.z) * 0.6 + bob, s.z);
      sack.setLocalEulerAngles(0, time * 70, 0);
      sack.setLocalScale(1.35, 1.35, 1.35);
      if (Math.random() < dt * 10)
        burst(s.x, 0.8 + bob, s.z, {
          ...GRAINS,
          count: 1,
          spread: [0.5, 0.4, 0.5],
          up: 0.4,
          speed: 0.2,
          fall: 0,
          life: 0.6,
        });
    }
  }
  let councilRoll = 0;

  /** Haze over what is far behind it all, however far away the camera is. */
  const haze = (far: number) => {
    scene.fog.start = far + 9;
    scene.fog.end = far + 46;
  };
  const eye = new Vec3();
  const aimAt = new Vec3();
  function look(show: Show | null, dt: number) {
    const { width, height } = app.graphicsDevice.canvas.getBoundingClientRect();
    const aspect = Math.max(1, width) / Math.max(1, height);
    const winner = show?.phase === 'over' ? show.ploughs.find((c) => c.id === show.winner) : undefined;
    const to = winner ?? show?.ploughs.find((c) => c.id === show.me);
    const half = Math.tan((FOV * Math.PI) / 360);
    const rim = show ? groundFor(show.gardens).rim : 7;
    toWorld(to?.x ?? 0, 0, to?.z ?? 0, p);
    // All of the circle is before us anyway: it only leans the way we go.
    const x = p.x * (winner ? 1 : 0.62);
    const z = winner ? p.z - 1.2 : p.z * 0.34 - 0.45;
    const far = Math.max(6.1 / (half * aspect), (rim * 1.12) / half) * (winner ? 0.5 : 1);
    if (!focus.set) Object.assign(focus, { x, z, far, set: true });
    const ease = 1 - Math.exp(-(winner ? 2 : 4.5) * dt);
    focus.x += (x - focus.x) * ease;
    focus.z += (z - focus.z) * ease;
    focus.far += (far - focus.far) * (1 - Math.exp(-2 * dt));
    if (art) {
      camera.camera!.fov = art.fov ?? FOV;
      camera.camera!.nearClip = 0.4;
      camera.setPosition(...art.from);
      camera.lookAt(...art.to);
      place.follow(art.to[0], art.to[2], TILT);
      haze(Math.hypot(art.from[0] - art.to[0], art.from[1] - art.to[1], art.from[2] - art.to[2]) + 3);
      return;
    }
    aimAt.set(focus.x, 0, focus.z);
    eye.set(focus.x, Math.sin(TILT) * focus.far, focus.z + Math.cos(TILT) * focus.far);
    if (shake > 0.002) {
      eye.x += Math.sin(time * 71) * shake * 0.8;
      eye.y += Math.cos(time * 83) * shake * 0.8;
    }
    camera.camera!.fov = FOV;
    camera.setPosition(eye);
    camera.lookAt(aimAt);
    place.follow(focus.x, focus.z, TILT);
    haze(focus.far);
  }

  const point = new Vec3();
  const screen = new Vec3();
  return {
    update(dt, show) {
      time += dt;
      shake *= Math.exp(-dt * 6);
      if (show && show.key !== key) {
        key = show.key;
        focus.set = false;
        painted = [];
        flecks.clear();
        place.build(show.gardens);
        drifts.lay(groundFor(show.gardens));
      }
      if (show && (show.seat !== seated.garden || show.gardens !== seated.gardens)) {
        seated = { garden: show.seat, gardens: show.gardens };
        world.setLocalEulerAngles(0, (-show.seat * 360) / show.gardens, 0);
        focus.set = false;
      }
      if (show) {
        // Houses in the colour of whoever lives there.
        for (let g = 0; g < show.gardens; g++) {
          const slot = show.ploughs.find((c) => c.garden === g)?.slot ?? null;
          if (painted[g] === slot) continue;
          painted[g] = slot;
          place.paint(g, slot === null ? null : colorOf(slot));
        }
      }
      place.update(dt, show?.snow ?? null, show?.ploughs ?? [], show?.storm ?? false);
      wheels.back.begin();
      wheels.front.begin();
      const seen = new Set<string>();
      for (const c of show?.ploughs ?? []) {
        seen.add(c.id);
        let b = bodies.get(c.id);
        if (b && (b.slot !== c.slot || b.garden !== c.garden)) {
          leave(c.id, b);
          b = undefined;
        }
        move(b ?? arrive(c), c, show!, dt);
      }
      for (const [id, b] of bodies) if (!seen.has(id)) leave(id, b);
      if (show) town(show, dt);
      else council.enabled = sack.enabled = false;
      wheels.back.end();
      wheels.front.end();

      const mine = show?.ploughs.find((c) => c.id === show.me);
      target.e.enabled = !!mine && !!show?.aim && !art;
      if (target.e.enabled) {
        const a = (mine!.head / TURN) * Math.PI * 2;
        const [x, z] = groundFor(show!.gardens).onto(
          mine!.x + Math.cos(a) * HEAVE_FAR,
          mine!.z + Math.sin(a) * HEAVE_FAR,
        );
        const hit = show!.ploughs.some((c) => c !== mine && Math.hypot(c.x - x, c.z - z) < 1.15);
        const size = 2 + Math.sin(time * (hit ? 16 : 6)) * 0.12;
        target.e.setLocalPosition(x, drifts.at(x, z) + 0.06, z);
        target.e.setLocalEulerAngles(0, time * 40, 0);
        target.e.setLocalScale(size, 1, size);
        target.m.emissive = hit ? HIT : new Color().fromString(PALETTE[mine!.slot % PALETTE.length]!);
        target.m.update();
      }

      hearth -= dt;
      if (hearth <= 0 && place.chimneys.length) {
        hearth = 0.16;
        const c = place.chimneys[Math.floor(Math.random() * place.chimneys.length)]!;
        burst(c.x, c.y, c.z, HEARTH);
      }
      flecks.update(dt);
      look(show, dt);
    },
    event(e, me) {
      if (e.type === 'sack') return;
      const b = bodies.get(e.id);
      if (!b) return;
      if (e.type === 'heave') {
        b.toss = 1;
        const a = (b.yaw * Math.PI) / 180;
        Object.assign(b.thrown, { x: b.at.x + Math.sin(a) * 1.3, z: b.at.z + Math.cos(a) * 1.3 });
        burst(b.thrown.x, 0.5, b.thrown.z, { ...CRASH, count: 16, up: 3.2 });
      } else if (e.type === 'land') {
        burst(e.x, 0.35, e.z, CRASH);
        const near = bodies.get(me);
        if (canShake && near && Math.hypot(near.at.x - e.x, near.at.z - e.z) < 3) shake = Math.max(shake, 0.12);
      } else if (e.type === 'buried') {
        if (e.id === me && canShake) shake = Math.max(shake, 0.4);
      } else
        burst(b.at.x, 0.9, b.at.z, { ...GRAINS, count: 30, spread: [0.5, 0.3, 0.5], up: 3.4, speed: 2, life: 0.8 });
    },
    celebrate(id, big) {
      const b = bodies.get(id);
      if (b) burst(b.at.x, 2, b.at.z, confetti(colorOf(b.slot), big ? 110 : 60));
    },
    head(id, out) {
      const b = bodies.get(id);
      if (!b) return false;
      toWorld(b.at.x, b.at.y + SIZES[b.actor.name].tall + 0.5, b.at.z, point);
      camera.camera!.worldToScreen(point, screen);
      out.x = screen.x;
      out.y = screen.y;
      return screen.z > 0;
    },
    project(x, z, out) {
      camera.camera!.worldToScreen(toWorld(x, 0, z, point), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    setQuality(quality) {
      sun.light!.castShadows = quality.shadows;
      place.setQuality(quality);
      flecks.enabled = quality.effects;
      if (!quality.effects) flecks.clear();
      canShake = quality.shake;
    },
    setArtView(v) {
      art = v;
    },
    trim() {
      cast.trim();
    },
    get drawn() {
      return { ploughs: bodies.size, calls: app.stats.drawCalls.total };
    },
  };
}
