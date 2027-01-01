import { type Burst, Flecks, clayMaterial, makeBlobMaterial, makeSurroundings, meshesOf } from '@rally/game-kit';
import { Mode, type Stairs, TOP, laneOf } from '@rally/game-stairs-server';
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
import { BELL, type Bathroom, RISE, RUN, makeBathroom } from './bathroom.ts';
import { type Actor, LOOKS, SIZES, makeCast } from './contestants.ts';
import type { News, Shown } from './forecast.ts';
import type { ClipName, Models } from './models.ts';

/** What the staircase looks like: it is told where everybody is (forecast.ts) and never decides anything. */

/** The seats' colours on cloth, a little deeper than in the HUD: the light bleaches them. */
const CLOTH = ['#ea2f33', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f'] as const;

export interface ClimberShow extends Shown {
  id: string;
  slot: number;
}
export interface Show {
  key: string;
  stairs: Stairs;
  /** The staircase's clock, with a fraction. */
  frame: number;
  phase: 'waiting' | 'ready' | 'play' | 'score' | 'over';
  /** Seconds left in the phase, and how long getting ready takes in all. */
  timer: number;
  readyTime: number;
  climbers: readonly ClimberShow[];
  me: string;
  /** Whose bell it was. */
  ringer: string;
  /** Where our leap would go. */
  aim: { s: number; x: number; risky: boolean; live: boolean } | null;
}

export interface StairsScene {
  update(dt: number, show: Show | null): void;
  event(e: News, me: string): void;
  celebrate(slot: number, big: boolean): void;
  shake(v: number): void;
  /** CSS point of somebody's head; false when it is behind the camera. */
  head(id: string, out: { x: number; y: number }): boolean;
  /** CSS point of a place on a step. */
  project(s: number, x: number, out: { x: number; y: number }): void;
  /** How far across the stairs a finger moves with every px. */
  readonly unitsPerPx: number;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Store art (dev only): look from here to there; null = the game's own camera. */
  setArtView(view: { from: [number, number, number]; to: [number, number, number]; fov?: number } | null): void;
  trim(): void;
  readonly drawn: { climbers: number; calls: number };
}

interface Body {
  slot: number;
  actor: Actor;
  blob: Entity;
  yaw: number;
  /** Turned upside down so far, degrees. */
  roll: number;
  crouch: boolean;
  mode: Mode;
  at: { x: number; y: number; z: number };
  suds: number;
}

const FOV = 34;
/** Where the baked sun stands (scripts/sculpt/bathroom.py). */
const SUN = new Vec3(-4.5, 10, 7);

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const WHITE = rgb('#ffffff', '#eef8ff', '#cfeaff');
const POP: Burst = {
  ...{ count: 14, colors: WHITE, size: 0.24, spread: [0.3, 0.08, 0.22], speed: 1.6, up: 2.2, life: 0.65, fall: 5 },
  ...{ drag: 1.2, grow: 0.3 },
};
const STEPPED: Burst = {
  ...{ count: 5, colors: WHITE, size: 0.13, spread: [0.2, 0.02, 0.15], speed: 0.9, up: 0.7, life: 0.35, fall: 2 },
  ...{ drag: 2 },
};
const BUBBLES: Burst = {
  ...{ count: 5, colors: rgb('#ffffff', '#bfe8ff', '#ffd9ec'), size: 0.1, spread: [0.4, 0.15, 0.3], speed: 0.35 },
  ...{ up: 0.9, life: 1.8, fall: -0.4, drag: 1 },
};
const STARS: Burst = {
  ...{ count: 10, colors: rgb('#fff2a8', '#ffffff', '#ffd24a'), size: 0.13, spread: [0.2, 0.2, 0.1], speed: 2.4 },
  ...{ up: 1.6, life: 0.45, fall: 5, drag: 1, solid: true },
};
const confetti = (color: Color, count: number): Burst => ({
  ...{
    count,
    colors: [color, ...rgb('#ffffff', '#ffd24a', '#ff8fb8', '#7fd4ff')],
    size: 0.17,
    spread: [1.4, 0.5, 0.5],
  },
  ...{ speed: 2.6, up: 4.2, life: 2.2, fall: 4.5, drag: 0.9, solid: true },
});

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

export function createStairsScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): StairsScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.2;
  scene.skyboxIntensity = 1.1;
  const root = new Entity('stairs');
  app.root.addChild(root);
  const env = makeSurroundings(app, models.reflections);

  // --- light for what moves; the room has its own baked in ---
  const lamp = (color: Color, intensity: number, from: Vec3, shadows = false) => {
    const e = new Entity('light');
    e.addComponent('light', {
      type: 'directional',
      color,
      intensity,
      castShadows: shadows,
      shadowResolution: 1024,
      shadowType: SHADOW_PCF3_32F,
      shadowDistance: 42,
      normalOffsetBias: 0.04,
      shadowBias: 0.2,
      // As dark as the baked ones: there the sky still lights the steps.
      shadowIntensity: 0.45,
      mask: MASK_AFFECT_DYNAMIC,
    });
    root.addChild(e);
    e.setPosition(from);
    e.lookAt(Vec3.ZERO);
    // A light shines along its −y.
    e.rotateLocal(90, 0, 0);
    return e;
  };
  const sun = lamp(new Color(1, 0.92, 0.78), 1.75, SUN, options.shadows ?? true);
  lamp(new Color(0.7, 0.86, 1), 0.7, new Vec3(6, 6, 8));

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 1, farClip: 80, clearColor: new Color(0.72, 0.87, 0.85) });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);

  // --- things that move, cut out of their sheet ---
  const skin = clayMaterial('things', models.skins.things, env, null);
  const sheet = models.things.instantiateRenderEntity({ castShadows: true });
  for (const r of sheet.findComponents('render') as RenderComponent[]) {
    r.castShadows = true;
    r.receiveShadows = false;
  }
  for (const mi of meshesOf(sheet)) {
    mi.material = skin;
    mi.mask = MASK_AFFECT_DYNAMIC;
  }
  const thing = (name: string) => {
    const found = sheet.findByName(name) as Entity | null;
    if (!found) throw new Error(`no model of ${name}`);
    return found.clone() as Entity;
  };
  const room: Bathroom = makeBathroom(app, root, models, env, thing);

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

  // --- where our leap goes: a ring on the step ---
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const disc = (r: number, alpha: number) => {
    g.fillStyle = `rgba(255,255,255,${alpha})`;
    g.beginPath();
    g.arc(64, 64, r, 0, 7);
    g.fill();
  };
  disc(60, 1);
  g.globalCompositeOperation = 'destination-out';
  disc(44, 1);
  g.globalCompositeOperation = 'source-over';
  disc(44, 0.35);
  disc(20, 1);
  const target = new Texture(app.graphicsDevice, { name: 'target', width: 128, height: 128, mipmaps: true });
  target.setSource(canvas);
  const glowing = (color: Color) => {
    const m = makeBlobMaterial(app);
    m.opacityMap = target;
    m.emissive = color;
    m.opacity = 0.95;
    // Over the suds: one has to see it.
    m.depthTest = false;
    m.update();
    return m;
  };
  const [safe, risky] = [glowing(new Color(0.12, 1, 0.2)), glowing(new Color(1, 0.06, 0.05))];
  const marker = flat(safe, 'marker');

  // --- state ---
  const bodies = new Map<string, Body>();
  let time = 0;
  let shake = 0;
  let canShake = true;
  let shadows = options.shadows ?? true;
  let swing = 0;
  let key = '';
  let art: Parameters<StairsScene['setArtView']>[0] = null;
  const focus = { s: 0, x: 0, set: false };
  let far = 1;
  let unitsPerPx = 0.017;

  function arrive(c: ClimberShow): Body {
    const actor = cast.take(LOOKS[c.slot % LOOKS.length]!, cloth[c.slot % cloth.length]!);
    const b: Body = {
      ...{ slot: c.slot, actor, blob: flat(blobMaterial, 'blob'), yaw: 180, roll: 0, crouch: false, mode: Mode.stand },
      ...{ at: { x: c.x, y: 0, z: 0 }, suds: 0 },
    };
    bodies.set(c.id, b);
    return b;
  }
  function leave(id: string, b: Body) {
    b.blob.destroy();
    cast.give(b.actor);
    bodies.delete(id);
  }
  const play = (b: Body, clip: ClipName, blend = 0.12, at = 0, speed = 1) => {
    if (b.actor.clip !== clip) cast.play(b.actor, clip, blend, at, speed);
    else b.actor.body.anim!.speed = speed;
  };

  function move(b: Body, c: ClimberShow, show: Show, dt: number) {
    const { root: at, body } = b.actor;
    const tall = SIZES[b.actor.name].tall;
    let y = c.s * RISE;
    const z = -c.s * RUN;
    let [pitch, yaw, tilt] = [0, 180, 0];
    let up = 0;
    const entered = b.mode !== c.mode;
    b.mode = c.mode;
    if (c.mode !== Mode.stand) b.crouch = false;
    // Where the wave or the feet are, nothing floats: only what they do differs.
    switch (c.mode) {
      case Mode.leap: {
        if (entered) cast.play(b.actor, 'Jump_Idle', 0.06, 0.2);
        const arc = Math.sin(c.t * Math.PI);
        up = arc * (0.3 + c.n * 0.17);
        pitch = (0.5 - c.t) * 34;
        break;
      }
      case Mode.wobble:
        play(b, 'Hit_B', 0.08, 0.15, 1.3);
        tilt = Math.sin(time * 25) * (13 + c.t * 30);
        pitch = Math.sin(time * 17) * 8;
        break;
      case Mode.fall:
        play(b, 'Jump_Idle', 0.08, 0, 1.8);
        // Head over heels, in a cloud of suds.
        b.roll += dt * 560;
        up = tall * 0.34 + Math.abs(Math.sin(c.s * Math.PI)) * 0.26;
        b.suds -= dt;
        if (b.suds <= 0) {
          b.suds = 0.05;
          flecks.burst({ x: c.x, y: y + up, z }, { ...STEPPED, count: 2, size: 0.26, life: 0.6 });
        }
        break;
      case Mode.up:
        if (entered) cast.play(b.actor, 'Lie_StandUp', 0.04, 0.3, 3.2);
        yaw = 0;
        break;
      case Mode.rang:
        play(b, 'Cheer', 0.15);
        yaw = 0;
        break;
      default: {
        const hold = c.held && show.phase !== 'ready';
        const idle =
          show.phase === 'over' || (show.phase === 'score' && c.id === show.ringer)
            ? 'Cheer'
            : SIZES[b.actor.name].idle;
        if (hold && !b.crouch) cast.play(b.actor, 'PickUp', 0.07, 0.42, 0);
        else if (!hold) play(b, idle, 0.14);
        b.crouch = hold;
        if (show.phase === 'ready' || show.phase === 'over' || (show.phase === 'score' && c.id === show.ringer))
          yaw = 0;
        if (show.phase === 'ready' && show.timer < 1.2) yaw = 180;
      }
    }
    if (c.mode !== Mode.fall) b.roll = 0;
    // The wave lifts nobody, but it shakes whoever holds on.
    const wave = show.stairs.waveS(show.frame);
    if (c.held && Math.abs(wave - c.s) < 1.3) tilt += Math.sin(time * 40) * 5;
    let turn = (((yaw - b.yaw) % 360) + 540) % 360;
    turn -= 180;
    b.yaw += turn * Math.min(1, dt * (c.mode === Mode.stand ? 9 : 16));
    y += up;
    Object.assign(b.at, { x: c.x, y, z });
    at.setLocalPosition(c.x, y, z);
    if (c.mode === Mode.fall) {
      // Round their middle, not round their feet.
      at.setLocalEulerAngles(b.roll, 0, Math.sin(time * 6 + b.slot) * 25);
      body.setLocalPosition(0, -tall * 0.4, 0);
      body.setLocalEulerAngles(0, 180, 0);
    } else {
      at.setLocalEulerAngles(-pitch, 0, tilt);
      body.setLocalPosition(0, 0, 0);
      body.setLocalEulerAngles(0, b.yaw, 0);
    }
    // With real shadows this is only the dark right under the feet.
    b.blob.setLocalPosition(c.x, Math.round(c.s) * RISE + 0.014, z + 0.02);
    const s = (shadows ? 0.7 : 1.0) * (1 - Math.min(0.5, up * 0.5));
    b.blob.setLocalScale(s, 1, Math.min(s, RUN * 0.98));
    b.blob.enabled = c.mode !== Mode.fall && c.mode !== Mode.leap;
  }

  const eye = new Vec3();
  const aimAt = new Vec3();
  function frame(show: Show | null, dt: number) {
    const { width, height } = app.graphicsDevice.canvas.getBoundingClientRect();
    const [w, h] = [Math.max(1, width), Math.max(1, height)];
    // Narrow phones look from further away, so that the stairs are always seen from rail to rail.
    far = Math.max(1, Math.min(2, 0.83 / (w / h)));
    unitsPerPx = (2 * 13.4 * far * Math.tan((FOV * Math.PI) / 360) * (w / h)) / w;
    const mine = show?.climbers.find((c) => c.id === show.me);
    const winner = show?.climbers.find((c) => c.id === show.ringer);
    let s = mine ? mine.s : 3 + Math.sin(time * 0.1) * 3;
    let speed = 4.5;
    if (mine?.mode === Mode.leap) speed = 7;
    if (show?.phase === 'ready') {
      // First a look at the bell, then all the way down.
      const f = smooth(clamp01((show.readyTime - show.timer - 0.55) / Math.max(0.1, show.readyTime - 1.35)));
      s = TOP * (1 - f);
      speed = 40;
    } else if ((show?.phase === 'score' || show?.phase === 'over') && winner) {
      s = winner.s;
      speed = 3;
    }
    const x = (mine?.x ?? 0) * 0.12;
    if (!focus.set) Object.assign(focus, { s, x, set: true });
    const k = 1 - Math.exp(-speed * dt);
    focus.s += (s - focus.s) * k;
    focus.x += (x - focus.x) * k;
    if (art) {
      camera.camera!.fov = art.fov ?? FOV;
      camera.setPosition(...art.from);
      camera.lookAt(...art.to);
      return;
    }
    const [y, z] = [focus.s * RISE, -focus.s * RUN];
    eye.set(focus.x, y + 7.8 * far, z + 12 * far);
    aimAt.set(focus.x * 0.6, y + 1.4, z - 2);
    if (shake > 0.002) {
      eye.x += Math.sin(time * 71) * shake * 0.5;
      eye.y += Math.cos(time * 83) * shake * 0.5;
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
      swing *= Math.exp(-dt * 0.55);
      if (show && show.key !== key) {
        key = show.key;
        focus.set = false;
        flecks.clear();
        swing = 0;
      }
      const seen = new Set<string>();
      for (const c of show?.climbers ?? []) {
        seen.add(c.id);
        let b = bodies.get(c.id);
        if (b && b.slot !== c.slot) {
          leave(c.id, b);
          b = undefined;
        }
        move(b ?? arrive(c), c, show!, dt);
      }
      for (const [id, b] of bodies) if (!seen.has(id)) leave(id, b);
      const aim = show?.aim;
      marker.enabled = !!aim;
      if (aim) {
        marker.render!.material = aim.risky ? risky : safe;
        const size = (aim.live ? 1.12 : 0.75) + Math.sin(time * 9) * 0.05;
        marker.setLocalPosition(aim.x, aim.s * RISE + 0.05, -aim.s * RUN);
        marker.setLocalScale(size, 1, size * 0.85);
      }
      // What a phone shows of it, and a little more.
      room.update(dt, show?.stairs ?? null, show?.frame ?? 0, focus.s - 9, focus.s + 26, swing);
      if (show) {
        const wave = show.stairs.waveS(show.frame);
        if (wave < TOP && wave > 0 && Math.random() < dt * 14)
          flecks.burst(
            { x: (Math.random() - 0.5) * 5, y: wave * RISE + 0.8, z: -wave * RUN },
            { ...BUBBLES, count: 2 },
          );
      }
      flecks.update(dt);
      frame(show, dt);
    },
    event(e, me) {
      const b = bodies.get(e.id);
      if (!b) return;
      const mine = e.id === me;
      const at = b.at;
      if (e.type === 'leap') flecks.burst(at, STEPPED);
      else if (e.type === 'land') flecks.burst(at, e.wet ? { ...POP, count: 9, speed: 1.1, up: 1.2 } : STEPPED);
      else if (e.type === 'fall') {
        flecks.burst({ x: at.x, y: at.y + 0.4, z: at.z }, POP);
        flecks.burst({ x: at.x, y: at.y + 0.5, z: at.z }, BUBBLES);
        if (mine && canShake) shake = Math.max(shake, 0.42);
      } else if (e.type === 'floor') flecks.burst(at, { ...POP, count: 8 });
      else if (e.type === 'caught') {
        flecks.burst({ x: at.x, y: at.y + 0.8, z: at.z }, STARS);
        if ((mine || e.faller === me) && canShake) shake = Math.max(shake, 0.25);
      } else if (e.type === 'ring') swing = 1;
    },
    celebrate(slot, big) {
      flecks.burst(
        { x: 0, y: BELL.y - 0.6, z: BELL.z + 0.6 },
        confetti(rgb(CLOTH[slot % CLOTH.length]!)[0]!, big ? 90 : 45),
      );
    },
    shake(v) {
      if (canShake) shake = Math.max(shake, v);
    },
    head(id, out) {
      const b = bodies.get(id);
      if (!b) return false;
      camera.camera!.worldToScreen(world.set(b.at.x, b.at.y + SIZES[b.actor.name].tall + 0.2, b.at.z), screen);
      out.x = screen.x;
      out.y = screen.y;
      return screen.z > 0;
    },
    project(s, x, out) {
      camera.camera!.worldToScreen(world.set(x, s * RISE, -s * RUN), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    get unitsPerPx() {
      return unitsPerPx;
    },
    setQuality(q) {
      shadows = q.shadows;
      sun.light!.castShadows = q.shadows;
      room.setQuality({ shadows });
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
      return { climbers: bodies.size, calls: app.stats.drawCalls.total };
    },
  };
}

/** Whether a leap over `n` steps to there would land on soap. */
export const isRisky = (stairs: Stairs, s: number, x: number, n: number) => n > 1 && stairs.foam(s, laneOf(x)) > 0;
