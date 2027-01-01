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
import { BALL, HOLES, type Hole, type SimEvent, heightAt, isWet } from '@rally/game-golf-server';
import {
  type Application,
  BLEND_NORMAL,
  CULLFACE_NONE,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  Quat,
  type RenderComponent,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Vec3,
} from 'playcanvas';
import { type Course, type Kit, makeCourse } from './course.ts';
import { type Actor, LOOKS, SIZES, makeCast } from './golfers.ts';
import type { ClipName, Models } from './models.ts';
import { clubRotation, swingAt } from './stance.ts';

/** What the hole looks like: it is told where the balls are (forecast.ts) and never decides anything. */

/** The seats' colours on cloth and on the balls, a little deeper than in the HUD: the light bleaches them. */
const CLOTH = ['#e8341f', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f', '#0aa3b5', '#f06a12'] as const;

export interface BallShow {
  id: string;
  slot: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  sunk: boolean;
  /** Dripping. */
  frozen: boolean;
  order: number;
  strokes: number;
}
export interface Aim {
  /** Unit vector. */
  dx: number;
  dz: number;
  power: number;
  /** Where the ball would go, a point a step. */
  way: readonly { x: number; z: number }[];
  /** False while the ball still rolls. */
  live: boolean;
}
export interface Show {
  key: string;
  hole: number;
  cup: number;
  step: number;
  phase: 'waiting' | 'ready' | 'play' | 'score' | 'over';
  /** Seconds left in the phase, and how long the look at the hole takes in all. */
  timer: number;
  readyTime: number;
  balls: readonly BallShow[];
  me: string;
  canPutt: boolean;
  aim: Aim | null;
}

export interface GolfScene {
  update(dt: number, show: Show | null): void;
  event(e: SimEvent, me: string): void;
  /** Somebody's ball is in: confetti for ours. */
  celebrate(slot: number, big: boolean): void;
  shake(v: number): void;
  /** Whether this hole is on screen (its village may still be on its way). */
  shows(hole: number): boolean;
  /** Load a hole ahead of time. */
  prepare(hole: number): Promise<void>;
  /** CSS point of somebody's head; false when it is off screen. */
  head(id: string, out: { x: number; y: number }): boolean;
  /** CSS point of the cup's flag. */
  flag(out: { x: number; y: number }): void;
  /** CSS point of a place on the grass. */
  project(x: number, z: number, out: { x: number; y: number }): void;
  setMargins(top: number, bottom: number): void;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Store art (dev only): look from here to there; null = the game's own camera. */
  setArtView(view: { from: [number, number, number]; to: [number, number, number]; fov?: number } | null): void;
  trim(): void;
  readonly drawn: { golfers: number; hole: string; calls: number };
}

interface Golfer {
  id: string;
  slot: number;
  actor: Actor;
  club: Entity;
  ball: Entity;
  spin: Quat;
  blob: Entity;
  x: number;
  z: number;
  yaw: number;
  arms: [Arm, Arm] | null;
  /** 0 = the club is carried, 1 = both hands are on it, over the ball. */
  grip: number;
  /** Seconds since they hit the ball, and how far back the club was, radians. */
  swing: number;
  back: number;
  /** Which way they last hit, or mean to. */
  dx: number;
  dz: number;
  /** Seconds since the ball dropped into the cup, −1 = it is not in. */
  sunk: number;
  drip: number;
  trail: { x: number; y: number; z: number }[];
  cheer: number;
  lastX: number;
  lastZ: number;
}

const DEG = 180 / Math.PI;
const FOV = 34;
/** Where the baked sun stands (scripts/sculpt/village.py). */
const SUN = new Vec3(-7, 9, 5);
const TRAIL = 16;
const DOTS = 15;
const MAX_GOLFERS = 8;
/** How far beside the ball they stand to putt. */
const BESIDE = 0.62;
/** How big the club is beside the model, and how long a swing takes. */
const CLUB = 0.62;
const SWING = 0.56;

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const SPLASH: Burst = {
  count: 22,
  colors: rgb('#d8f4ff', '#ffffff', '#8fd6ea'),
  size: 0.17,
  spread: [0.16, 0.05, 0.16],
  speed: 1.5,
  up: 3.6,
  life: 0.75,
  fall: 9,
  drag: 0.3,
};
const TURF_BITS: Burst = {
  count: 7,
  colors: rgb('#7cc45a', '#4e9e3a', '#fff6e6'),
  size: 0.09,
  spread: [0.08, 0.02, 0.08],
  speed: 1.1,
  up: 1.6,
  life: 0.45,
  fall: 6,
  drag: 0.8,
  solid: true,
};
const DUST: Burst = {
  count: 5,
  colors: rgb('#fff6e6', '#e9dcc6'),
  size: 0.2,
  spread: [0.06, 0.05, 0.06],
  speed: 0.7,
  up: 0.6,
  life: 0.4,
  grow: 0.5,
  drag: 2.5,
};
const SPARKS: Burst = {
  count: 9,
  colors: rgb('#fff2a8', '#ffffff', '#ffd24a'),
  size: 0.1,
  spread: [0.05, 0.05, 0.05],
  speed: 2.6,
  up: 1.4,
  life: 0.32,
  fall: 5,
  drag: 1,
  solid: true,
};
const confetti = (color: Color, count: number): Burst => ({
  count,
  colors: [color, ...rgb('#ffffff', '#ffd24a', '#ff8fb8', '#7fd4ff')],
  size: 0.13,
  spread: [0.35, 0.2, 0.35],
  speed: 2.1,
  up: 4.4,
  life: 1.7,
  fall: 6,
  drag: 0.9,
  solid: true,
});

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const turnTo = (from: number, to: number, k: number) => from + (((((to - from) % 360) + 540) % 360) - 180) * k;

export function createGolfScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): GolfScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.22;
  scene.skyboxIntensity = 1.15;
  const root = new Entity('golf');
  app.root.addChild(root);
  const env = makeSurroundings(app, models.reflections);

  // --- light for what moves; the village has its own baked in ---
  const lamp = (color: Color, intensity: number, from: Vec3, shadows = false) => {
    const e = new Entity('light');
    e.addComponent('light', {
      type: 'directional',
      color,
      intensity,
      castShadows: shadows,
      shadowResolution: 1024,
      shadowType: SHADOW_PCF3_32F,
      shadowDistance: 40,
      normalOffsetBias: 0.04,
      shadowBias: 0.2,
      // As dark as the baked ones: there the sky still lights the grass.
      shadowIntensity: 0.7,
      mask: MASK_AFFECT_DYNAMIC,
    });
    root.addChild(e);
    e.setPosition(from);
    e.lookAt(Vec3.ZERO);
    // A light shines along its −y.
    e.rotateLocal(90, 0, 0);
    return e;
  };
  const sun = lamp(new Color(1, 0.9, 0.74), 1.9, SUN, options.shadows ?? true);
  lamp(new Color(0.66, 0.82, 1), 0.7, new Vec3(6, 8, 7));

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 1, farClip: 90, clearColor: new Color(0.66, 0.84, 0.95) });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);

  // --- things that move, cut out of their sheet ---
  const skin = clayMaterial('moving', models.skins.moving, env, null);
  const sheet = models.moving.instantiateRenderEntity({ castShadows: true });
  for (const r of sheet.findComponents('render') as RenderComponent[]) {
    r.castShadows = true;
    r.receiveShadows = true;
  }
  for (const mi of meshesOf(sheet)) {
    mi.material = skin;
    mi.mask = MASK_AFFECT_DYNAMIC;
  }
  const kit: Kit = {
    env,
    thing(name) {
      const found = sheet.findByName(name) as Entity | null;
      if (!found) throw new Error(`no model of ${name}`);
      return found.clone() as Entity;
    },
  };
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

  // --- the ring under our ball, and the dots along its way ---
  const drawn = (size: number, paint: (g: CanvasRenderingContext2D, n: number) => void) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    paint(c.getContext('2d')!, size);
    return c;
  };
  const glowing = (canvas: HTMLCanvasElement, color: Color) => {
    const m = makeBlobMaterial(app);
    m.opacityMap!.setSource(canvas);
    m.emissive = color;
    m.depthTest = true;
    m.depthBias = -4;
    m.slopeDepthBias = -4;
    m.update();
    return m;
  };
  const ringMaterial = glowing(
    drawn(64, (g) => {
      g.strokeStyle = '#fff';
      g.lineWidth = 7;
      g.beginPath();
      g.arc(32, 32, 26, 0, 7);
      g.stroke();
    }),
    new Color(1, 1, 1),
  );
  const ring = flat(ringMaterial, 'ring');
  const dotPicture = drawn(64, (g) => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(32, 32, 27, 0, 7);
    g.fill();
  });
  // Three strengths: soft, firm, and all of it.
  const dotMaterials = [new Color(1, 1, 1), new Color(1, 0.75, 0.12), new Color(1, 0.2, 0.12)].map((c) =>
    glowing(dotPicture, c),
  );
  const dots = Array.from({ length: DOTS }, () => flat(dotMaterials[0]!, 'dot'));

  // --- trails behind the balls: one mesh ---
  const trailMesh = new Mesh(app.graphicsDevice);
  trailMesh.clear(true, false, MAX_GOLFERS * TRAIL * 2, MAX_GOLFERS * (TRAIL - 1) * 6);
  const trailAt = new Float32Array(MAX_GOLFERS * TRAIL * 6);
  const trailColor = new Float32Array(MAX_GOLFERS * TRAIL * 8);
  const trailIndex: number[] = [];
  for (let g = 0; g < MAX_GOLFERS; g++)
    for (let i = 0; i < TRAIL - 1; i++) {
      const a = (g * TRAIL + i) * 2;
      trailIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  const sendTrails = () => {
    trailMesh.setPositions(trailAt);
    trailMesh.setColors(trailColor, 4);
    trailMesh.setIndices(trailIndex);
    trailMesh.update(PRIMITIVE_TRIANGLES, false);
  };
  sendTrails();
  const trailMaterial = new StandardMaterial();
  trailMaterial.useLighting = false;
  trailMaterial.useSkybox = false;
  trailMaterial.diffuse = new Color(0, 0, 0);
  trailMaterial.emissive = new Color(1, 1, 1);
  trailMaterial.emissiveVertexColor = true;
  trailMaterial.opacityVertexColor = true;
  trailMaterial.opacityVertexColorChannel = 'a';
  trailMaterial.blendType = BLEND_NORMAL;
  trailMaterial.depthWrite = false;
  trailMaterial.cull = CULLFACE_NONE;
  trailMaterial.update();
  const trails = new Entity('trails');
  const trailInstance = new MeshInstance(trailMesh, trailMaterial);
  trailInstance.cull = false;
  trails.addComponent('render', { meshInstances: [trailInstance], castShadows: false, receiveShadows: false });
  root.addChild(trails);

  // --- state ---
  const golfers = new Map<string, Golfer>();
  let course: Course | null = null;
  let courseKey = '';
  let hole: Hole = HOLES[0]!;
  let cup = hole.cups[0];
  let time = 0;
  let shake = 0;
  let canShake = true;
  let shadows = options.shadows ?? true;
  let margins = { top: 60, bottom: 40 };
  let art: Parameters<GolfScene['setArtView']>[0] = null;
  const focus = { x: 0, z: 0, set: false };
  const eye = new Vec3();
  const aimAt = new Vec3();
  const wanted = new Set<string>();

  const prepare = async (id: number) => {
    const h = HOLES[id];
    if (!h || wanted.has(h.key)) return;
    wanted.add(h.key);
    try {
      await models.hole(h.key);
    } catch (err) {
      console.warn(`[golf] ${h.key} did not load`, err);
      wanted.delete(h.key);
    }
  };
  function openHole(key: string, id: number, cupIndex: number) {
    const h = HOLES[id] ?? HOLES[0]!;
    const assets = models.ready(h.key);
    if (!assets) {
      void prepare(id);
      return;
    }
    if (courseKey === key && hole.id === h.id) return;
    courseKey = key;
    course?.destroy();
    hole = h;
    cup = h.cups[cupIndex] ?? h.cups[0];
    course = makeCourse(app, root, models, assets, h, cup, kit);
    course.setQuality({ shadows });
    focus.set = false;
    flecks.clear();
    for (const g of golfers.values()) leave(g);
    golfers.clear();
  }

  function leave(g: Golfer) {
    g.club.destroy();
    g.ball.destroy();
    g.blob.destroy();
    cast.give(g.actor);
  }
  function arrive(b: BallShow): Golfer {
    const color = cloth[b.slot % cloth.length]!;
    const actor = cast.take(LOOKS[b.slot % LOOKS.length]!, color);
    const club = kit.thing('club');
    setSeatColor(club, color);
    club.setLocalScale(CLUB, CLUB, CLUB);
    root.addChild(club);
    const [right, left] = [armOf(actor.body, 'r'), armOf(actor.body, 'l')];
    const ball = kit.thing('golfball');
    setSeatColor(ball, color);
    root.addChild(ball);
    const g: Golfer = {
      ...{ id: b.id, slot: b.slot, actor, club, ball, spin: new Quat(), blob: flat(blobMaterial, 'blob') },
      ...{ x: b.x - BESIDE, z: b.z + 0.1, yaw: 90, dx: 0, dz: -1, sunk: -1, drip: 0, trail: [], cheer: 0 },
      ...{ arms: right && left ? ([right, left] as [Arm, Arm]) : null, grip: 0, swing: 9, back: 0 },
      ...{ lastX: b.x, lastZ: b.z },
    };
    golfers.set(b.id, g);
    return g;
  }
  const play = (g: Golfer, clip: ClipName, blend = 0.15, at = 0, speed = 1) => {
    if (g.actor.clip !== clip || at > 0) cast.play(g.actor, clip, blend, at, speed);
    else g.actor.body.anim!.speed = speed;
  };

  const axis = new Vec3();
  const step = new Quat();
  function moveBall(g: Golfer, b: BallShow, dt: number) {
    const ground = heightAt(hole, b.x, b.z);
    let y = ground + BALL;
    if (b.sunk) {
      g.sunk = g.sunk < 0 ? 0 : g.sunk + dt;
      y -= Math.min(0.5, g.sunk * g.sunk * 14);
    } else g.sunk = -1;
    // Dripping: it drops back in from above.
    g.drip = b.frozen ? Math.min(1, g.drip + dt * 2.2) : 0;
    if (b.frozen) y += (1 - smooth(g.drip)) * 1.6;
    g.ball.enabled = g.sunk < 0.5;
    g.ball.setPosition(b.x, y, b.z);
    const [mx, mz] = [b.x - g.lastX, b.z - g.lastZ];
    const d = Math.hypot(mx, mz);
    if (d > 1e-4 && d < 1.5) {
      step.setFromAxisAngle(axis.set(mz / d, 0, -mx / d), (d / BALL) * DEG);
      g.spin.mul2(step, g.spin);
      g.ball.setRotation(g.spin);
    }
    if (d > 1.5) g.trail.length = 0;
    g.lastX = b.x;
    g.lastZ = b.z;
    g.trail.unshift({ x: b.x, y: ground + 0.09, z: b.z });
    if (g.trail.length > TRAIL) g.trail.length = TRAIL;
  }

  function moveGolfer(g: Golfer, b: BallShow, show: Show, dt: number) {
    const speed = Math.hypot(b.vx, b.vz);
    const mine = b.id === show.me;
    if (mine && show.aim) [g.dx, g.dz] = [show.aim.dx, show.aim.dz];
    else if (speed < 0.3 && b.strokes > 0 && g.swing > SWING && !mine) {
      // They look for the cup again.
      const l = Math.hypot(cup[0] - b.x, cup[1] - b.z) || 1;
      g.dx += ((cup[0] - b.x) / l - g.dx) * Math.min(1, dt * 3);
      g.dz += ((cup[1] - b.z) / l - g.dz) * Math.min(1, dt * 3);
    }
    g.swing += dt;
    g.cheer = Math.max(0, g.cheer - dt);
    // Right-handed: the target is on their left, the ball in front of them.
    let tx = b.x + g.dz * BESIDE - g.dx * 0.1;
    let tz = b.z - g.dx * BESIDE - g.dz * 0.1;
    let face = Math.atan2(-g.dz, g.dx) * DEG;
    if (b.sunk) {
      const a = ((g.slot * 45 + 200) / DEG) as number;
      tx = cup[0] + Math.sin(a) * 1.15;
      tz = cup[1] + Math.cos(a) * 1.0 - 0.2;
      face = Math.atan2(camera.getPosition().x - g.x, camera.getPosition().z - g.z) * DEG;
    }
    const [ox, oz] = [tx - g.x, tz - g.z];
    const d = Math.hypot(ox, oz);
    const near = mine && show.aim && speed < 0.3 ? 0.02 : 0.24;
    const swinging = g.swing < SWING;
    if (swinging) g.yaw = turnTo(g.yaw, face, Math.min(1, dt * 20));
    else if (d > near && !(mine && show.aim && d < 0.5 && ((g.x = tx), (g.z = tz), true))) {
      const v = Math.min(d * 5 + 0.6, 6.2);
      const go = Math.min(1, (v * dt) / d);
      g.x += ox * go;
      g.z += oz * go;
      g.yaw = turnTo(g.yaw, Math.atan2(ox, oz) * DEG, Math.min(1, dt * 14));
      play(g, 'Running_A', 0.12, 0, 0.55 + v / 6);
    } else {
      g.yaw = turnTo(g.yaw, face, Math.min(1, dt * 12));
      play(g, b.sunk || g.cheer > 0 ? 'Cheer' : SIZES[g.actor.name].idle, 0.18);
    }
    const y = heightAt(hole, g.x, g.z) - (isWet(hole, g.x, g.z) ? 0.42 : 0);
    g.actor.root.setLocalPosition(g.x, y, g.z);
    // Over the ball once they stand there and it lies still.
    const over = swinging || (!b.sunk && speed < 0.3 && d < 0.3 && !b.frozen);
    g.grip += ((over ? 1 : 0) - g.grip) * Math.min(1, dt * (over ? 16 : 9));
    const pull = mine && show.aim ? 0.25 + show.aim.power * 0.95 : 0;
    if (!swinging) g.back += (pull - g.back) * Math.min(1, dt * 18);
    const phi = swinging ? swingAt(g.swing, g.back) : -g.back;
    g.actor.body.setLocalEulerAngles(g.grip * 11, g.yaw + phi * 13 * g.grip, 0);
    hold(g, y, phi);
    // With real shadows this is only the dark right under the feet.
    g.blob.setLocalPosition(g.x + 0.02, y + 0.015, g.z);
    const s = shadows ? 0.72 : 1.15;
    g.blob.setLocalScale(s, 1, s);
  }

  const [target, down, face, down2] = [new Vec3(), new Vec3(), new Vec3(), new Vec3()];
  const rotation = new Quat();
  const pole = new Vec3();
  /** The club, and the hands on it. */
  function hold(g: Golfer, y: number, phi: number) {
    const hand = g.arms?.[0].hand;
    if (!hand || !g.arms) return;
    const [fx, fz] = [Math.sin((g.yaw * Math.PI) / 180), Math.cos((g.yaw * Math.PI) / 180)];
    // Carried: out of the fist and up over the shoulder.
    const at = hand.getPosition().clone();
    down2.set(-fx * 0.25, 0.95, -fz * 0.25);
    face.set(g.dx, 0, g.dz);
    if (g.grip > 0.01) {
      const tall = SIZES[g.actor.name].tall;
      target.set(g.x + fx * 0.25, y + tall * 0.37, g.z + fz * 0.25);
      target.lerp(at, target, g.grip);
      // Elbows out: right-handed, the right hand below the left.
      reach(
        g.arms[1],
        pole.set(target.x, target.y + 0.05, target.z).clone(),
        pole.set(fz - fx * 0.3, -0.5, -fx - fz * 0.3),
      );
      reach(g.arms[0], target, pole.set(-fz - fx * 0.3, -0.5, fx - fz * 0.3));
      // From the hands to just behind the ball, and round them like a pendulum.
      const [c, s] = [Math.cos(phi), Math.sin(phi)];
      down.set(fx * 0.36 * c + g.dx * s - g.dx * 0.12, -0.52 * c, fz * 0.36 * c + g.dz * s - g.dz * 0.12).normalize();
      down.lerp(down2, down, g.grip).normalize();
      at.copy(hand.getPosition());
    } else down.copy(down2);
    g.club.setPosition(at);
    g.club.setRotation(clubRotation(down, face, rotation));
  }

  const side = new Vec3();
  function drawTrails() {
    trailColor.fill(0);
    let n = 0;
    for (const g of golfers.values()) {
      if (n >= MAX_GOLFERS) break;
      const t = g.trail;
      const c = cloth[g.slot % cloth.length]!;
      const fast = t.length > 1 ? Math.hypot(t[0]!.x - t[1]!.x, t[0]!.z - t[1]!.z) : 0;
      const strength = g.sunk >= 0.2 ? 0 : clamp01((fast * 60 - 1.2) / 4);
      for (let i = 0; i < TRAIL; i++) {
        const p = t[Math.min(i, t.length - 1)] ?? { x: 0, y: 0, z: 0 };
        const a = t[Math.max(0, Math.min(i, t.length - 1) - 1)] ?? p;
        const b = t[Math.min(i + 1, t.length - 1)] ?? p;
        side.set(a.z - b.z, 0, b.x - a.x);
        const l = side.length();
        const w = l > 1e-5 ? (BALL * 0.82 * (1 - i / TRAIL)) / l : 0;
        const k = (n * TRAIL + i) * 2;
        trailAt.set([p.x + side.x * w, p.y, p.z + side.z * w, p.x - side.x * w, p.y, p.z - side.z * w], k * 3);
        const alpha = i === 0 ? 0 : strength * 0.55 * (1 - i / TRAIL);
        trailColor.set([c.r, c.g, c.b, alpha, c.r, c.g, c.b, alpha], k * 4);
      }
      n++;
    }
    sendTrails();
  }

  function drawAim(show: Show) {
    const b = show.balls.find((o) => o.id === show.me);
    const can = !!b && !b.sunk && show.phase === 'play' && (show.canPutt || !!show.aim);
    ring.enabled = can;
    if (can) {
      const s = 0.82 + Math.sin(time * 5) * 0.08;
      ring.setLocalScale(s, 1, s);
      ring.setLocalPosition(b.x, heightAt(hole, b.x, b.z) + 0.03, b.z);
    }
    const aim = can ? show.aim : null;
    const material = !aim ? null : dotMaterials[aim.power > 0.8 ? 2 : aim.power > 0.45 ? 1 : 0]!;
    // Evenly spaced along the way, the first one just clear of the ball.
    let next = 0.42;
    let gone = 0;
    let k = 0;
    if (aim && material) {
      let [px, pz] = [b!.x, b!.z];
      for (const p of aim.way) {
        gone += Math.hypot(p.x - px, p.z - pz);
        [px, pz] = [p.x, p.z];
        if (gone < next || k >= DOTS) continue;
        next += 0.36;
        const dot = dots[k++]!;
        dot.enabled = true;
        const s = 0.24 * (1 - k * 0.032);
        dot.setLocalScale(s, 1, s);
        dot.setLocalPosition(p.x, heightAt(hole, p.x, p.z) + 0.04, p.z);
        dot.render!.material = material;
      }
      if (material.opacity !== (aim.live ? 0.95 : 0.35)) {
        for (const m of dotMaterials) {
          m.opacity = aim.live ? 0.95 : 0.35;
          m.update();
        }
      }
    }
    for (; k < DOTS; k++) dots[k]!.enabled = false;
  }

  function frame(show: Show | null, dt: number) {
    const { width, height } = app.graphicsDevice.canvas.getBoundingClientRect();
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    if (art) {
      camera.camera!.fov = art.fov ?? FOV;
      camera.setPosition(...art.from);
      camera.lookAt(...art.to);
      return;
    }
    const aspect = w / h;
    // Narrow phones look from further away, so that a lane is always seen from kerb to kerb.
    const back = Math.max(0.86, Math.min(1.35, 0.62 / aspect));
    const mine = show?.balls.find((b) => b.id === show.me);
    let [x, z] = mine && !mine.sunk ? [mine.x, mine.z] : show ? [cup[0], cup[1] + 1.5] : [0, -5];
    if (show?.phase === 'waiting' || !show) z = -4 + Math.sin(time * 0.12) * 3.5;
    let speed = 4.2;
    if (show?.phase === 'ready') {
      // First a look at the cup, then along the hole to the tee.
      const f = smooth(clamp01((show.readyTime - show.timer - 0.7) / Math.max(0.1, show.readyTime - 1.2)));
      const [tx, tz] = mine ? [mine.x, mine.z] : hole.tee;
      x = cup[0] + (tx - cup[0]) * f;
      z = cup[1] + (tz - cup[1]) * f;
      speed = 30;
    }
    if (!focus.set) Object.assign(focus, { x, z, set: true });
    const k = 1 - Math.exp(-speed * dt);
    focus.x += (x - focus.x) * k;
    focus.z += (z - focus.z) * k;
    // The picture's middle is not the screen's: the HUD takes some of the top.
    const lift = ((margins.top - margins.bottom) / h) * 5;
    // A little towards the cup, where it goes on.
    const px = focus.x * 0.72 + cup[0] * 0.1;
    // Our ball lies in the lower half: what matters is ahead of it.
    eye.set(px, 13.6 * back, focus.z + 12 * back - 3.2 - lift);
    aimAt.set(px, 0, focus.z - 3.3 - lift);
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
      if (show) openHole(show.key, show.hole, show.cup);
      else if (!course) openHole('lobby', 0, 0);
      const here = show && course && courseKey === show.key && hole.id === show.hole ? show : null;
      const seen = new Set<string>();
      let lift = 0;
      for (const b of here?.balls ?? []) {
        seen.add(b.id);
        let g = golfers.get(b.id);
        if (g && g.slot !== b.slot) {
          leave(g);
          g = undefined;
        }
        g ??= arrive(b);
        moveBall(g, b, dt);
        moveGolfer(g, b, show!, dt);
        if (!b.sunk) lift = Math.max(lift, clamp01(1.9 - Math.hypot(b.x - cup[0], b.z - cup[1])));
        else if (g.sunk < 1.2) lift = 1;
      }
      for (const [id, g] of golfers)
        if (!seen.has(id)) {
          leave(g);
          golfers.delete(id);
        }
      course?.update(dt, here?.step ?? time * 60, smooth(lift));
      drawTrails();
      if (here) drawAim(here);
      else {
        ring.enabled = false;
        for (const d of dots) d.enabled = false;
      }
      flecks.update(dt);
      frame(here, dt);
    },
    event(e, me) {
      const g = golfers.get(e.id);
      if (!g) return;
      const at = g.ball.getPosition();
      if (e.type === 'putt') {
        // Ours comes from where the player held it, the others' from about as far.
        if (e.id !== me) g.back = 0.25 + e.power * 0.95;
        g.swing = 0;
        g.grip = 1;
        g.cheer = 0;
        [g.dx, g.dz] = [e.dx, e.dz];
        // Whatever they were doing: they are there now.
        g.x = at.x + g.dz * BESIDE - g.dx * 0.1;
        g.z = at.z - g.dx * BESIDE - g.dz * 0.1;
        g.yaw = Math.atan2(-g.dz, g.dx) * DEG;
        play(g, SIZES[g.actor.name].idle, 0.05);
        flecks.burst({ x: at.x, y: at.y - 0.1, z: at.z }, TURF_BITS);
      } else if (e.type === 'wall' && e.hard > 3) flecks.burst(at, DUST);
      else if (e.type === 'bump') {
        flecks.burst(at, SPARKS);
        if (e.post >= 0) course?.wobble(e.post, e.hard);
      } else if (e.type === 'clack' && e.hard > 1.2) {
        flecks.burst(at, SPARKS);
        if ((e.id === me || e.other === me) && canShake) shake = Math.max(shake, Math.min(0.35, e.hard * 0.035));
      } else if (e.type === 'splash') {
        flecks.burst({ x: e.x, y: -0.1, z: e.z }, SPLASH);
        if (g.actor.clip !== 'Hit_A') cast.play(g.actor, 'Hit_A', 0.1);
      }
    },
    celebrate(slot, big) {
      flecks.burst(
        { x: cup[0], y: heightAt(hole, cup[0], cup[1]) + 0.4, z: cup[1] },
        confetti(rgb(CLOTH[slot % CLOTH.length]!)[0]!, big ? 70 : 24),
      );
    },
    shake(v) {
      if (canShake) shake = Math.max(shake, v);
    },
    shows: (id) => !!course && courseKey !== 'lobby' && hole.id === id,
    prepare,
    head(id, out) {
      const g = golfers.get(id);
      if (!g) return false;
      const p = g.actor.root.getPosition();
      camera.camera!.worldToScreen(world.set(p.x, p.y + SIZES[g.actor.name].tall + 0.22, p.z), screen);
      out.x = screen.x;
      out.y = screen.y;
      return screen.z > 0;
    },
    flag(out) {
      camera.camera!.worldToScreen(world.set(cup[0], heightAt(hole, cup[0], cup[1]) + 1.2, cup[1]), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    project(x, z, out) {
      camera.camera!.worldToScreen(world.set(x, heightAt(hole, x, z), z), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    setMargins(top, bottom) {
      margins = { top, bottom };
    },
    setQuality(q) {
      shadows = q.shadows;
      sun.light!.castShadows = q.shadows;
      course?.setQuality({ shadows });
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
      return { golfers: golfers.size, hole: course?.hole.key ?? '', calls: app.stats.drawCalls.total };
    },
  };
}
