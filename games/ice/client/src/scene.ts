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
import { DIR, type Field, HEAL, Mode, REACH, SPEED, cellX, cellZ } from '@rally/game-ice-server';
import {
  type Application,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  type RenderComponent,
  SHADOW_PCF3_32F,
  type StandardMaterial,
  TONEMAP_NEUTRAL,
  Texture,
  Vec3,
} from 'playcanvas';
import { type Actor, LOOKS, SIZES, makeCast } from './folk.ts';
import type { News, Shown } from './forecast.ts';
import type { ClipName, Models } from './models.ts';
import { type CutPoint, SEA, Sheet } from './sheet.ts';

/** What the ice looks like: it is told where everybody is (forecast.ts) and never decides anything. */

/** The seats' colours on cloth, a little deeper than in the HUD: the light bleaches them. */
const CLOTH = ['#ea2f33', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f'] as const;

export interface WalkerShow extends Shown {
  id: string;
  slot: number;
}
export interface Show {
  key: string;
  field: Field;
  /** The ice's clock, with a fraction. */
  frame: number;
  phase: 'waiting' | 'ready' | 'play' | 'score' | 'over';
  walkers: readonly WalkerShow[];
  me: string;
  /** Who stayed dry. */
  dry: string;
}

export interface IceScene {
  update(dt: number, show: Show | null): void;
  event(e: News, me: string): void;
  celebrate(id: string, big: boolean): void;
  /** CSS point of somebody's head; false when it is behind the camera. */
  head(id: string, out: { x: number; y: number }): boolean;
  /** CSS point of a place on the ice. */
  project(x: number, z: number, out: { x: number; y: number }): void;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Store art (dev only): look from here to there; null = the game's own camera. */
  setArtView(view: { from: [number, number, number]; to: [number, number, number]; fov?: number } | null): void;
  trim(): void;
  readonly drawn: { walkers: number; calls: number };
}

interface Body {
  slot: number;
  actor: Actor;
  blob: Entity;
  saw: Entity;
  arms: { left: Arm | null; right: Arm | null };
  yaw: number;
  mode: Mode;
  at: { x: number; y: number; z: number };
  /** Seconds since they went under. */
  wet: number;
  /** In the air between two pieces: how far on, 0 … 1. */
  hop: number;
  spray: number;
  cuts: CutPoint[];
  sawing: boolean;
}

const FOV = 30;
/** How steep the camera looks down. */
const TILT = (57 * Math.PI) / 180;
/** Low in the south-west: long shadows. */
const SUN = new Vec3(-6, 7.2, 4.2);

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const WHITE = rgb('#ffffff', '#eaf7ff', '#cdeaff');
const SPRAY: Burst = {
  ...{ count: 2, colors: WHITE, size: 0.11, spread: [0.05, 0.02, 0.05], speed: 1.1, up: 2.1, life: 0.42, fall: 7 },
  ...{ drag: 1 },
};
const SPARK: Burst = {
  ...{ count: 1, colors: rgb('#ffd28a', '#ffb347'), size: 0.07, spread: [0.03, 0.02, 0.03], speed: 1.6, up: 1.6 },
  ...{ life: 0.25, fall: 6, solid: true },
};
const SPLASH: Burst = {
  ...{ count: 34, colors: rgb('#ffffff', '#bdeeff', '#7fdcf0'), size: 0.3, spread: [0.35, 0.05, 0.35], speed: 1.9 },
  ...{ up: 4.6, life: 0.85, fall: 9, drag: 0.6 },
};
const CHIPS: Burst = {
  ...{ count: 26, colors: WHITE, size: 0.28, spread: [1, 0.05, 1], speed: 1.9, up: 2, life: 0.7, fall: 5, drag: 1 },
};
const PUFF: Burst = {
  ...{ count: 7, colors: WHITE, size: 0.2, spread: [0.2, 0.02, 0.2], speed: 1.1, up: 0.9, life: 0.4, fall: 2, drag: 2 },
};
const confetti = (color: Color, count: number): Burst => ({
  ...{
    count,
    colors: [color, ...rgb('#ffffff', '#ffd24a', '#ff8fb8', '#7fd4ff')],
    size: 0.19,
    spread: [1.1, 0.4, 1.1],
  },
  ...{ speed: 2.4, up: 5, life: 2, fall: 5, drag: 0.9, solid: true },
});

/** A cousin of the penguin's, who came to watch. Nobody else knows of them: every page has its own. */
interface Chick {
  entity: Entity;
  x: number;
  z: number;
  dir: number;
  /** Seconds until they think of something else, and what they are up to. */
  wait: number;
  go: 'stand' | 'waddle' | 'slide';
}

export function createIceScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): IceScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.0;
  scene.skyboxIntensity = 0.72;
  const root = new Entity('thin ice');
  app.root.addChild(root);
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
      shadowDistance: 90,
      normalOffsetBias: 0.05,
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
  const sun = lamp(new Color(1, 0.87, 0.7), 1.35, SUN, options.shadows ?? true);

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 2, farClip: 130, clearColor: new Color(0.1, 0.38, 0.48) });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);

  // --- things, cut out of their sheet ---
  const skin = clayMaterial('things', models.skins.things, env, null);
  const all = models.things.instantiateRenderEntity({ castShadows: true });
  for (const r of all.findComponents('render') as RenderComponent[]) r.receiveShadows = false;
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
  const sheet = new Sheet(app, root, models, env, thing);
  // Icebergs all round, out of everybody's way.
  for (const [name, x, z, size, turn] of [
    ['berg_a', -9.6, -10.5, 1.15, 20],
    ['berg_b', -3.6, -12.6, 1.1, 120],
    ['berg_a', 5.2, -14.2, 1.5, 200],
    ['berg_b', 9.4, -7.2, 1.2, 50],
    ['berg_b', -9.2, 1.6, 0.9, 260],
    ['berg_b', 9.2, 4.6, 0.8, 300],
    ['berg_b', -7.6, 10.4, 1.0, 10],
    ['berg_b', 4.4, 11.6, 0.9, 80],
  ] as const) {
    const e = thing(name);
    e.setLocalPosition(x, SEA + 0.02, z);
    e.setLocalEulerAngles(0, turn, 0);
    e.setLocalScale(size, size, size);
    root.addChild(e);
  }

  const cloth = CLOTH.map((c) => {
    const s = new Color().fromString(c);
    return new Color(s.r ** 2.2, s.g ** 2.2, s.b ** 2.2);
  });
  const people = new Entity('people');
  root.addChild(people);
  const cast = makeCast(models, people, env);
  const flecks = new Flecks(app, root);
  flecks.enabled = options.effects ?? true;
  const blobMaterial = makeBlobMaterial(app);
  const flat = (material: StandardMaterial, name: string) => {
    const e = new Entity(name);
    e.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
    e.render!.material = material;
    root.addChild(e);
    return e;
  };

  // --- the ring under our own feet ---
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 13;
  g.beginPath();
  g.arc(64, 64, 54, 0, 7);
  g.stroke();
  const ring = new Texture(app.graphicsDevice, { name: 'ring', width: 128, height: 128, mipmaps: true });
  ring.setSource(canvas);
  const mark = makeBlobMaterial(app);
  mark.opacityMap = ring;
  mark.opacity = 0.9;
  mark.depthBias = -3;
  mark.slopeDepthBias = -3;
  mark.update();
  const marker = flat(mark, 'marker');

  const prize = thing('fish');
  root.addChild(prize);
  const chicks: Chick[] = Array.from({ length: 5 }, () => {
    const entity = thing('chick');
    entity.setLocalScale(1.05, 1.05, 1.05);
    root.addChild(entity);
    return { entity, x: 0, z: 0, dir: 0, wait: 0, go: 'stand' };
  });

  // --- state ---
  const bodies = new Map<string, Body>();
  let time = 0;
  let shake = 0;
  let canShake = true;
  let shadows = options.shadows ?? true;
  let key = '';
  let field: Field | null = null;
  let frameNo = 0;
  let art: Parameters<IceScene['setArtView']>[0] = null;
  const focus = { x: 0, z: 0, far: 0, set: false };
  /** The middle of the ice, and how far it reaches from there. */
  const extent = { x: 0, z: 0, wide: 6, deep: 8, version: -1 };
  function measure(ice: Field) {
    if (extent.version === ice.version) return;
    extent.version = ice.version;
    let [x0, x1, z0, z1] = [99, -99, 99, -99];
    for (let n = 0; n < ice.ice.length; n++) {
      if (!ice.ice[n]) continue;
      const [x, z] = [cellX(n), cellZ(n)];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    if (x1 < x0) return;
    Object.assign(extent, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, wide: (x1 - x0) / 2, deep: (z1 - z0) / 2 });
  }

  function arrive(c: WalkerShow): Body {
    const color = cloth[c.slot % cloth.length]!;
    const actor = cast.take(LOOKS[c.slot % LOOKS.length]!, color);
    const saw = thing('saw');
    setSeatColor(saw, color);
    saw.setLocalScale(1.18, 1.18, 1.18);
    actor.root.addChild(saw);
    const b: Body = {
      ...{ slot: c.slot, actor, blob: flat(blobMaterial, 'blob'), saw, yaw: yawOf(c.dir), mode: c.mode },
      arms: { left: armOf(actor.body, 'l'), right: armOf(actor.body, 'r') },
      ...{ at: { x: c.x, y: 0, z: c.z }, wet: 0, hop: 0, spray: 0, cuts: [], sawing: false },
    };
    bodies.set(c.id, b);
    return b;
  }
  function leave(id: string, b: Body) {
    b.blob.destroy();
    b.saw.destroy();
    cast.give(b.actor);
    bodies.delete(id);
  }
  const yawOf = (dir: number) => (Math.atan2(DIR[dir]![0], DIR[dir]![1]) * 180) / Math.PI;
  const play = (b: Body, clip: ClipName, blend = 0.14, speed = 1) => {
    if (b.actor.clip !== clip) cast.play(b.actor, clip, blend, Math.random(), speed);
    else b.actor.body.anim!.speed = speed;
  };

  function move(b: Body, c: WalkerShow, show: Show, dt: number) {
    const { root: at, body } = b.actor;
    const won = c.id === show.dry && (show.phase === 'score' || show.phase === 'over');
    b.mode = c.mode;
    let yaw = won ? 0 : yawOf(c.dir);
    let y = 0;
    let [pitch, roll] = [0, 0];
    const out = c.mode === Mode.out;
    b.saw.enabled = !out && !won;
    if (out) {
      // Bobbing about, head above the water, until the round is over.
      b.wet += dt;
      const dive = Math.min(1, b.wet / 0.5);
      y = SEA - 0.5 - Math.sin(dive * Math.PI) * 0.9 + Math.sin(time * 2.4 + b.slot) * 0.05;
      roll = Math.sin(time * 3 + b.slot * 2) * 7;
      play(b, 'Cheer', 0.2, 1.4);
      yaw = 0;
    } else {
      b.wet = 0;
      const ground = sheet.ground(c.x, c.z, c.mode === Mode.ride ? c.floe : -1, frameNo);
      // Over the gap: up in the air, as long as there is nothing below.
      b.hop += ((ground === null ? 1 : 0) - b.hop) * Math.min(1, dt * 11);
      y = (ground ?? SEA * 0.3) + Math.sin(Math.min(1, b.hop) * Math.PI * 0.5) * 0.42;
      if (won) play(b, 'Cheer');
      else if (b.hop > 0.5) play(b, 'Jump_Idle', 0.08);
      else if (c.speed > 0.5) play(b, 'Running_A', 0.12, 0.35 + (c.speed / SPEED) * 0.85);
      else play(b, 'Idle', 0.2);
      if (c.mode === Mode.ride) roll = Math.sin(time * 16) * 5;
      pitch = Math.min(1, c.speed / SPEED) * 5;
    }
    let turn = (((yaw - b.yaw) % 360) + 540) % 360;
    turn -= 180;
    b.yaw += turn * Math.min(1, dt * 14);
    Object.assign(b.at, { x: c.x, y, z: c.z });
    at.setLocalPosition(c.x, y, c.z);
    at.setLocalEulerAngles(0, b.yaw, 0);
    body.setLocalEulerAngles(pitch, 0, roll);

    // Both hands on the saw, its tip on the ice.
    if (b.saw.enabled) {
      const busy = c.go && c.speed > 0.5;
      const buzz = busy ? Math.sin(time * 90 + b.slot) * 0.012 : Math.sin(time * 50) * 0.003;
      b.saw.setLocalPosition(-0.04, (busy ? 0.5 : 0.56) + buzz, 0.24);
      b.saw.setLocalEulerAngles(busy ? 33 : 18, 0, 0);
      const { left, right } = b.arms;
      if (left && right) {
        reach(right, hold(b.saw, 0, 0.06, -0.33), side(at, -0.7, -0.5));
        reach(left, hold(b.saw, 0, 0.2, 0.09), side(at, 0.9, -0.4));
      }
    }
    b.blob.setLocalPosition(c.x, 0.016, c.z);
    b.blob.setLocalScale(shadows ? 0.85 : 1.25, 1, shadows ? 0.85 : 1.25);
    b.blob.enabled = !out && b.hop < 0.3;
  }
  const palm = new Vec3();
  /** A place on the saw, in the world. */
  const hold = (saw: Entity, x: number, y: number, z: number) =>
    saw.getWorldTransform().transformPoint(palm.set(x, y, z));
  const pole = new Vec3();
  const side = (at: Entity, x: number, y: number) => at.getWorldTransform().transformVector(pole.set(x, y, -0.2));

  /** The cuts follow the saw's tip as it is drawn: the ones the server knows are the same, but for a hair. */
  function cut(b: Body, c: WalkerShow, show: Show, dt: number) {
    const d = DIR[c.dir]!;
    const [x, z] = [c.x + d[0] * REACH, c.z + d[1] * REACH];
    const on = show.phase === 'play' && c.mode === Mode.walk && c.go && c.speed > 0.5;
    while (b.cuts.length && show.frame - b.cuts[0]!.at > HEAL) b.cuts.shift();
    if (!on) {
      b.sawing = false;
      return;
    }
    const last = b.cuts.at(-1);
    if (!b.sawing || !last || Math.hypot(x - last.x, z - last.z) > 0.09) {
      // A sharp turn swings the blade across in no time: that is one long stroke.
      b.cuts.push({ x, z, at: show.frame, start: !b.sawing || !last });
      b.sawing = true;
    }
    b.spray -= dt;
    if (b.spray <= 0 && show.field.on(x, z)) {
      b.spray = 0.035;
      flecks.burst({ x, y: 0.06, z }, SPRAY);
      if (Math.random() < 0.35) flecks.burst({ x: x - d[0] * 0.2, y: 0.25, z: z - d[1] * 0.2 }, SPARK);
    }
  }

  function wander(k: Chick, dt: number, show: Show | null) {
    const { entity } = k;
    if (!field || !show) {
      entity.enabled = false;
      return;
    }
    const safe = field.on(k.x, k.z);
    // Nobody in front of a picture.
    entity.enabled = safe && (!art || Math.hypot(k.x - art.from[0], k.z - art.from[2]) > 4.5);
    if (!safe) return;
    k.wait -= dt;
    // Out of the way of anybody with a chainsaw.
    const near = show.walkers.find((w) => w.mode !== Mode.out && Math.hypot(w.x - k.x, w.z - k.z) < 1.1);
    if (near && k.go !== 'slide') {
      k.dir = Math.atan2(k.x - near.x, k.z - near.z);
      k.go = 'slide';
      k.wait = 0.8;
    } else if (k.wait < 0) {
      k.go = k.go === 'stand' ? 'waddle' : 'stand';
      k.wait = 0.8 + Math.random() * 2.4;
      k.dir = Math.random() * 6.283;
    }
    const v = k.go === 'slide' ? 3 : k.go === 'waddle' ? 0.6 : 0;
    const [x, z] = [k.x + Math.sin(k.dir) * v * dt, k.z + Math.cos(k.dir) * v * dt];
    if (field.on(x + Math.sin(k.dir) * 0.4, z + Math.cos(k.dir) * 0.4)) [k.x, k.z] = field.around(x, z);
    else k.dir += 2.4;
    const waddle = k.go === 'waddle' ? Math.sin(time * 13 + k.x) * 9 : 0;
    entity.setLocalPosition(k.x, k.go === 'slide' ? 0.17 : 0, k.z);
    entity.setLocalEulerAngles(0, (k.dir * 180) / Math.PI, 0);
    entity.rotateLocal(k.go === 'slide' ? 78 : 0, 0, waddle);
  }

  const eye = new Vec3();
  const aimAt = new Vec3();
  function look(show: Show | null, dt: number) {
    const { width, height } = app.graphicsDevice.canvas.getBoundingClientRect();
    const [w, h] = [Math.max(1, width), Math.max(1, height)];
    const mine = show?.walkers.find((c) => c.id === show.me);
    const winner = show?.walkers.find((c) => c.id === show.dry);
    // All of the ice is in sight all the time, closer up the less there is of it; the camera only leans towards us.
    if (show) measure(show.field);
    const half = Math.tan((FOV * Math.PI) / 360);
    const full = show?.phase === 'ready' || !show;
    const wide = full ? 6.15 : Math.max(3.6, extent.wide + 0.9);
    const deep = full ? 8.2 : Math.max(4.6, extent.deep + 1.6);
    const to = winner ?? (mine && mine.mode !== Mode.out ? mine : undefined);
    const k = winner ? 0.75 : to ? 0.1 : 0;
    const [cx, cz] = full ? [0, 0] : [extent.x, extent.z];
    const x = cx + ((to?.x ?? cx) - cx) * k;
    const z = cz + ((to?.z ?? cz) - cz) * k * 1.4;
    const want = Math.max(wide / (half * (w / h)), deep / half) * (winner ? 0.85 : 1);
    if (!focus.set) Object.assign(focus, { x, z, far: want, set: true });
    const ease = 1 - Math.exp(-2.2 * dt);
    focus.x += (x - focus.x) * ease;
    focus.z += (z - focus.z) * ease;
    focus.far += (want - focus.far) * ease * 0.6;
    if (art) {
      camera.camera!.fov = art.fov ?? FOV;
      camera.setPosition(...art.from);
      camera.lookAt(...art.to);
      return;
    }
    const { far } = focus;
    aimAt.set(focus.x, 0, focus.z + 0.1);
    eye.set(focus.x, Math.sin(TILT) * far, focus.z + Math.cos(TILT) * far);
    if (shake > 0.002) {
      eye.x += Math.sin(time * 71) * shake * 0.8;
      eye.y += Math.cos(time * 83) * shake * 0.8;
    }
    camera.camera!.fov = FOV;
    camera.setPosition(eye);
    camera.lookAt(aimAt);
  }

  const world = new Vec3();
  const screen = new Vec3();
  return {
    update(dt, show) {
      time += dt;
      shake *= Math.exp(-dt * 6);
      field = show?.field ?? null;
      frameNo = show?.frame ?? 0;
      if (show && show.key !== key) {
        key = show.key;
        focus.set = false;
        extent.version = -1;
        flecks.clear();
        for (const b of bodies.values()) b.cuts.length = 0;
        for (const k of chicks) {
          for (let i = 0; i < 30; i++) {
            [k.x, k.z] = [(Math.random() - 0.5) * 9, (Math.random() - 0.5) * 13];
            if (show.field.clear(k.x, k.z, 0.5) && Math.hypot(k.x, k.z) > 3.6) break;
          }
        }
      }
      sheet.update(dt, field, frameNo);
      const seen = new Set<string>();
      for (const c of show?.walkers ?? []) {
        seen.add(c.id);
        let b = bodies.get(c.id);
        if (b && b.slot !== c.slot) {
          leave(c.id, b);
          b = undefined;
        }
        b ??= arrive(c);
        move(b, c, show!, dt);
        cut(b, c, show!, dt);
      }
      for (const [id, b] of bodies) if (!seen.has(id)) leave(id, b);
      // What has floated away took its cuts along.
      if (field) {
        const ice = field;
        for (const b of bodies.values()) {
          // As the ice is drawn, that is: a cell on its own more or less does not show.
          const shows = (x: number, z: number) =>
            ice.on(x, z) ||
            Number(ice.on(x - 0.25, z)) +
              Number(ice.on(x + 0.25, z)) +
              Number(ice.on(x, z - 0.25)) +
              Number(ice.on(x, z + 0.25)) >
              2;
          // The line stays until the gap it has become is there to see.
          for (const p of b.cuts) if (!p.gone && !shows(p.x, p.z)) p.gone = frameNo;
          const kept = b.cuts.filter((p) => !p.gone || frameNo - p.gone < 14);
          if (kept.length === b.cuts.length) continue;
          kept.forEach((p) => (p.start ||= !kept.includes(b.cuts[b.cuts.indexOf(p) - 1]!)));
          // The blade may be over the water: it is the next point that is on the ice.
          if (b.cuts.at(-1) !== kept.at(-1)) b.sawing = b.sawing && field.on(b.at.x, b.at.z);
          b.cuts = kept;
        }
        sheet.draw(
          [...bodies.values()].map((b) => b.cuts),
          frameNo,
        );
      } else sheet.draw([], 0);

      const mine = show ? bodies.get(show.me) : undefined;
      marker.enabled = !!mine && mine.mode !== Mode.out && mine.hop < 0.5 && show!.phase !== 'over' && !art;
      if (marker.enabled) {
        const alarm = mine!.mode === Mode.ride;
        const size = 1.15 + Math.sin(time * (alarm ? 18 : 4)) * (alarm ? 0.16 : 0.04);
        mark.emissive = alarm ? new Color(1, 0.1, 0.05) : cloth[mine!.slot % cloth.length]!;
        mark.update();
        marker.setLocalPosition(mine!.at.x, Math.max(0.03, mine!.at.y + 0.03), mine!.at.z);
        marker.setLocalScale(size, 1, size);
      }
      const winner = show && (show.phase === 'score' || show.phase === 'over') ? bodies.get(show.dry) : undefined;
      prize.enabled = !!winner && winner.mode !== Mode.out;
      if (winner) {
        prize.setLocalPosition(winner.at.x, winner.at.y + 2.25 + Math.sin(time * 4) * 0.08, winner.at.z);
        prize.setLocalEulerAngles(0, time * 110, 14);
        prize.setLocalScale(1.5, 1.5, 1.5);
      }
      for (const k of chicks) wander(k, dt, show);
      flecks.update(dt);
      look(show, dt);
    },
    event(e, me) {
      if (e.type === 'break') {
        const { floe } = e;
        const big = Math.min(1, floe.cells.length / 300);
        // Along the crack it throws up chips.
        for (let i = 0; i < 2 + big * 5; i++) {
          const n = floe.cells[Math.floor(Math.random() * floe.cells.length)]!;
          flecks.burst(
            { x: ((n % 48) + 0.5) * 0.25 - 6, y: 0.1, z: (Math.floor(n / 48) + 0.5) * 0.25 - 8 },
            { ...CHIPS, count: 5, spread: [0.3, 0.05, 0.3] },
          );
        }
        if (canShake) shake = Math.max(shake, 0.1 + big * 0.35);
        return;
      }
      const b = bodies.get(e.id);
      if (!b) return;
      if (e.type === 'splash') {
        flecks.burst({ x: b.at.x, y: SEA, z: b.at.z }, SPLASH);
        if (e.id === me && canShake) shake = Math.max(shake, 0.5);
      } else if (e.type === 'saved') flecks.burst({ x: b.at.x, y: 0.05, z: b.at.z }, PUFF);
    },
    celebrate(id, big) {
      const b = bodies.get(id);
      if (b)
        flecks.burst({ x: b.at.x, y: 2, z: b.at.z }, confetti(rgb(CLOTH[b.slot % CLOTH.length]!)[0]!, big ? 90 : 50));
    },
    head(id, out) {
      const b = bodies.get(id);
      if (!b) return false;
      camera.camera!.worldToScreen(world.set(b.at.x, b.at.y + SIZES[b.actor.name].tall + 0.25, b.at.z), screen);
      out.x = screen.x;
      out.y = screen.y;
      return screen.z > 0;
    },
    project(x, z, out) {
      camera.camera!.worldToScreen(world.set(x, 0, z), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    setQuality(q) {
      shadows = q.shadows;
      sun.light!.castShadows = q.shadows;
      flecks.enabled = q.effects;
      if (!q.effects) flecks.clear();
      canShake = q.shake;
    },
    setArtView(v) {
      art = v;
    },
    trim() {
      cast.trim();
    },
    get drawn() {
      return { walkers: bodies.size, calls: app.stats.drawCalls.total };
    },
  };
}
