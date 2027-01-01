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
import { BALLS, DIR, LONGEST, SPEED, STITCH } from '@rally/game-scarf-server';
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
import { makeMarket } from './market.ts';
import type { ClipName, Models } from './models.ts';
import { Ribbon, smooth } from './ribbon.ts';

/** What the market looks like: it is told where everybody is (forecast.ts) and never decides anything. */

/** The seats' colours on wool, a little deeper than in the HUD: the light bleaches them. */
const CLOTH = ['#ea2f33', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f'] as const;

export interface RunnerShow extends Shown {
  id: string;
  slot: number;
}
export interface Show {
  key: string;
  phase: 'waiting' | 'ready' | 'play' | 'over';
  runners: readonly RunnerShow[];
  me: string;
  /** Who has won. */
  winner: string;
  /** Wool that lies there, by number: null is nowhere at the moment. */
  ball(i: number): { taken: number; x: number; z: number } | null;
  golden: { x: number; z: number } | null;
}

export interface ScarfScene {
  update(dt: number, show: Show | null): void;
  event(e: News, me: string): void;
  celebrate(id: string, big: boolean): void;
  /** CSS point of somebody's head; false when it is behind the camera. */
  head(id: string, out: { x: number; y: number }): boolean;
  /** CSS point of a place on the square. */
  project(x: number, z: number, out: { x: number; y: number }): void;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Store art (dev only): look from here to there; null = the game's own camera. */
  setArtView(view: { from: [number, number, number]; to: [number, number, number]; fov?: number } | null): void;
  trim(): void;
  readonly drawn: { runners: number; calls: number };
}

interface Body {
  slot: number;
  actor: Actor;
  blob: Entity;
  arms: { left: Arm | null; right: Arm | null };
  yaw: number;
  at: { x: number; z: number };
  scarf: Ribbon;
  thread: Ribbon;
  strings: Entity;
  tassels: Entity;
  /** A ring round the end of it, when that can be caught. */
  ring: Entity;
  /** 0 … 1: how far the end is pulled up by a thief, and the hands by what they are winding in. */
  lift: number;
  wind: number;
  /** Degrees forward. */
  lean: number;
  end: { x: number; y: number; z: number };
  puff: number;
}
interface Ball {
  entity: Entity;
  taken: number;
  /** Seconds it has lain there. */
  age: number;
}

const FOV = 30;
/** How steep the camera looks down: scripts/sculpt/market.py has it too. */
const TILT = (54 * Math.PI) / 180;
/** The moon that the market was baked under. */
const MOON = new Vec3(-5, 9, -3);
/** A scarf is this wide, and thick. */
const WIDE = 0.5;
const THICK = 0.055;
/** Pieces of ribbon to a stitch of the rules. */
const CUTS = 2;
const ROWS = (Math.ceil(LONGEST / STITCH) + 2) * CUTS;
/** So near an end is worth a ring. */
const NEAR = 9;

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const SNOWY = rgb('#ffffff', '#eaf2ff', '#cfe0ff');
const PUFF: Burst = {
  ...{ count: 10, colors: SNOWY, size: 0.3, spread: [0.25, 0.02, 0.25], speed: 1.5, up: 1.0, life: 0.5, fall: 2 },
  ...{ drag: 2 },
};
const STEP: Burst = {
  ...{ count: 1, colors: SNOWY, size: 0.15, spread: [0.08, 0.01, 0.08], speed: 0.4, up: 0.5, life: 0.35, fall: 2 },
  ...{ drag: 2 },
};
const GLITTER: Burst = {
  ...{ count: 1, colors: rgb('#fff1b8', '#ffd24a'), size: 0.13, spread: [0.45, 0.3, 0.45], speed: 0.2, up: 0.5 },
  ...{ life: 0.7, fall: 0, drag: 1 },
};
const fluff = (color: Color, count: number): Burst => ({
  ...{ count, colors: [color, ...rgb('#ffffff')], size: 0.16, spread: [0.2, 0.15, 0.2], speed: 1.5, up: 2.1 },
  ...{ life: 0.6, fall: 5, drag: 1.5 },
});
const confetti = (color: Color, count: number): Burst => ({
  ...{ count, colors: [color, ...rgb('#ffffff', '#ffd24a', '#ff8fb8', '#7fd4ff')], size: 0.19 },
  ...{ spread: [1.1, 0.4, 1.1], speed: 2.4, up: 5, life: 2, fall: 5, drag: 0.9, solid: true },
});

export function createScarfScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): ScarfScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.25;
  scene.skyboxIntensity = 1;
  const root = new Entity('loose thread');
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
      shadowDistance: 70,
      normalOffsetBias: 0.05,
      shadowBias: 0.2,
      shadowIntensity: 0.6,
      mask: MASK_AFFECT_DYNAMIC,
    });
    root.addChild(e);
    e.setPosition(from);
    e.lookAt(Vec3.ZERO);
    // A light shines along its −y.
    e.rotateLocal(90, 0, 0);
    return e;
  };
  // The moon from behind, which draws an edge round everybody, and the warm light of the market from where we look.
  const moon = lamp(new Color(0.62, 0.75, 1), 1.5, MOON, options.shadows ?? true);
  lamp(new Color(1, 0.8, 0.58), 1.35, new Vec3(3.5, 6, 8));

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 3, farClip: 110, clearColor: new Color(0.055, 0.075, 0.17) });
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
  const market = makeMarket(app, root, models, env, thing, TILT);

  const cloth = CLOTH.map((c) => {
    const s = new Color().fromString(c);
    return new Color(s.r ** 2.2, s.g ** 2.2, s.b ** 2.2);
  });
  const people = new Entity('people');
  root.addChild(people);
  const cast = makeCast(models, people, env);
  const wool = clayMaterial('wool', models.skins.wool, env, null);
  wool.bumpiness = 1.2;
  wool.update();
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

  // --- rings: under our own feet, and round ends that can be caught ---
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 13;
  g.beginPath();
  g.arc(64, 64, 54, 0, 7);
  g.stroke();
  const picture = new Texture(app.graphicsDevice, { name: 'ring', width: 128, height: 128, mipmaps: true });
  picture.setSource(canvas);
  const ringOf = (color: Color, opacity: number) => {
    const m = makeBlobMaterial(app);
    m.opacityMap = picture;
    m.opacity = opacity;
    m.emissive = color;
    m.depthBias = -3;
    m.slopeDepthBias = -3;
    m.update();
    return m;
  };
  const mark = ringOf(cloth[0]!, 0.9);
  const marker = flat(mark, 'marker');
  const loose = ringOf(new Color(1, 0.95, 0.72), 0.95);

  const balls: Ball[] = Array.from({ length: BALLS }, (_, i) => {
    const entity = thing('wool');
    // Any colour but snow.
    setSeatColor(entity, cloth[i % cloth.length]!);
    root.addChild(entity);
    return { entity, taken: -1, age: 0 };
  });
  const prize = thing('gold');
  root.addChild(prize);

  // --- state ---
  const bodies = new Map<string, Body>();
  const line: number[] = [];
  const bends: number[] = [];
  let time = 0;
  let shake = 0;
  let canShake = true;
  let shadows = options.shadows ?? true;
  let key = '';
  let art: Parameters<ScarfScene['setArtView']>[0] = null;
  const focus = { x: 0, z: 0, far: 0, set: false };

  const yawOf = (dir: number) => (Math.atan2(DIR[dir]![0], DIR[dir]![1]) * 180) / Math.PI;
  function arrive(c: RunnerShow): Body {
    const color = cloth[c.slot % cloth.length]!;
    const actor = cast.take(LOOKS[c.slot % LOOKS.length]!, color);
    const scarf = new Ribbon(app, wool, ROWS);
    const thread = new Ribbon(app, wool, 24);
    const strings = new Entity('scarf');
    strings.addComponent('render', {
      ...{ meshInstances: [scarf.instance, thread.instance], castShadows: true, receiveShadows: false },
    });
    for (const mi of [scarf.instance, thread.instance]) mi.mask = MASK_AFFECT_DYNAMIC;
    root.addChild(strings);
    setSeatColor(strings, color);
    const tassels = thing('fringe');
    root.addChild(tassels);
    const b: Body = {
      ...{ slot: c.slot, actor, blob: flat(blobMaterial, 'blob'), yaw: yawOf(c.dir), scarf, thread, strings, tassels },
      arms: { left: armOf(actor.body, 'l'), right: armOf(actor.body, 'r') },
      ring: flat(loose, 'loose end'),
      ...{ at: { x: c.x, z: c.z }, lift: 0, wind: 0, lean: 0, end: { x: c.x, y: 0, z: c.z }, puff: 0 },
    };
    bodies.set(c.id, b);
    return b;
  }
  function leave(id: string, b: Body) {
    for (const e of [b.blob, b.ring, b.strings, b.tassels]) e.destroy();
    cast.give(b.actor);
    bodies.delete(id);
  }
  const play = (b: Body, clip: ClipName, blend = 0.14, speed = 1) => {
    if (b.actor.clip !== clip) cast.play(b.actor, clip, blend, Math.random(), speed);
    else b.actor.body.anim!.speed = speed;
  };

  function move(b: Body, c: RunnerShow, show: Show, dt: number) {
    const { root: at, body } = b.actor;
    const won = show.phase === 'over' && c.id === show.winner;
    const yaw = won || (show.phase === 'over' && !c.go) ? 0 : yawOf(c.dir);
    if (won) play(b, 'Cheer');
    else if (c.speed > 0.5) play(b, 'Running_A', 0.12, 0.35 + (c.speed / SPEED) * 0.85);
    else play(b, 'Idle', 0.2);
    let turn = (((yaw - b.yaw) % 360) + 540) % 360;
    turn -= 180;
    b.yaw += turn * Math.min(1, dt * 14);
    Object.assign(b.at, { x: c.x, z: c.z });
    at.setLocalPosition(c.x, 0, c.z);
    at.setLocalEulerAngles(0, b.yaw, 0);
    // Head first when they sprint, bent over when they have hold of something.
    const lean = Math.min(1, c.speed / SPEED) * 5 + (c.dashing ? 13 : 0) + b.wind * 6;
    b.lean += (lean - b.lean) * Math.min(1, dt * 14);
    body.setLocalEulerAngles(b.lean, 0, 0);

    // Hand over hand.
    b.wind += ((c.prey ? 1 : 0) - b.wind) * Math.min(1, dt * 9);
    const { left, right } = b.arms;
    if (b.wind > 0.05 && left && right) {
      for (const [arm, q] of [
        [left, 1],
        [right, -1],
      ] as const) {
        const t = time * 15 + (q > 0 ? Math.PI : 0);
        const to = at
          .getWorldTransform()
          .transformPoint(palm.set(q * 0.11, 0.66 + Math.sin(t) * 0.1, 0.42 + Math.cos(t) * 0.14));
        // From wherever the clip has them.
        reach(arm, to.lerp(arm.hand.getPosition().clone(), to, b.wind), side(at, q * 0.9, -0.4));
      }
    }
    b.blob.setLocalPosition(c.x, 0.016, c.z);
    b.blob.setLocalScale(shadows ? 0.95 : 1.25, 1, shadows ? 0.95 : 1.25);
    b.puff -= dt;
    if (c.speed > 2.5 && b.puff <= 0) {
      b.puff = c.dashing ? 0.03 : 0.12;
      flecks.burst({ x: c.x, y: 0.05, z: c.z }, STEP);
    }
  }
  const palm = new Vec3();
  const pole = new Vec3();
  const side = (at: Entity, x: number, y: number) => at.getWorldTransform().transformVector(pole.set(x, y, -0.2));

  /** The scarf lies as the rules drag it; here it also comes down from a neck and goes up to a thief. */
  function knit(b: Body, c: RunnerShow, show: Show, dt: number) {
    const n = smooth(c.tail, CUTS, bends);
    b.lift += ((c.thief ? 1 : 0) - b.lift) * Math.min(1, dt * 8);
    // Down from the shoulders: further when they run.
    const s = SIZES[b.actor.name];
    const top = 1.06 * (s.tall / s.model);
    const drop = 0.85 + Math.min(1, c.speed / SPEED) * 0.55;
    const back = (b.yaw * Math.PI) / 180;
    const floor = 0.022 + b.slot * 0.012;
    const piece = STITCH / CUTS;
    const moving = Math.min(1, c.speed / SPEED);
    for (let i = 0; i < n; i++) {
      const [x, z] = [bends[i * 2]!, bends[i * 2 + 1]!];
      const from = i * piece;
      const to = (n - 1 - i) * piece;
      const down = Math.max(0, 1 - from / drop) ** 2;
      const up = Math.max(0, 1 - to / 1.3) ** 2 * b.lift;
      // What was laid last lies on top, where it crosses itself.
      let y = floor + (1 - i / n) * 0.05 + down * (top - 0.08) + up * 0.42;
      y += Math.abs(Math.sin(from * 3.1 - time * 9)) * 0.035 * moving * Math.max(0, 1 - from / 5);
      // Where it is thin it trembles.
      const wave = b.lift * up * Math.sin(time * 42 + i) * 0.03;
      line[i * 3] = x + wave;
      line[i * 3 + 1] = y;
      line[i * 3 + 2] = z;
    }
    // From the knot behind the neck, not from between the feet: that leans with them.
    const knot = 0.24 - Math.sin((b.lean * Math.PI) / 180) * top;
    for (let i = 0; i < Math.min(4, n); i++) {
      const k = 1 - i / 4;
      const [nx, nz] = [c.x - Math.sin(back) * (knot + i * piece), c.z - Math.cos(back) * (knot + i * piece)];
      line[i * 3]! += (nx - line[i * 3]!) * k;
      line[i * 3 + 2]! += (nz - line[i * 3 + 2]!) * k;
    }
    b.scarf.draw(line, n, WIDE, THICK);
    const e = (n - 1) * 3;
    const p = Math.max(0, n - 4) * 3;
    Object.assign(b.end, { x: line[e]!, y: line[e + 1]!, z: line[e + 2]! });
    const yaw = (Math.atan2(line[e]! - line[p]!, line[e + 2]! - line[p + 2]!) * 180) / Math.PI;
    b.tassels.setLocalPosition(line[e]!, line[e + 1]! + 0.005, line[e + 2]!);
    b.tassels.setLocalEulerAngles(0, yaw, 0);
    b.tassels.enabled = b.lift < 0.5;

    // The loose thread itself, from there to the thief's hands.
    const thief = c.thief ? bodies.get(c.thief) : undefined;
    if (thief) {
      const a = (thief.yaw * Math.PI) / 180;
      const [hx, hy, hz] = [thief.at.x + Math.sin(a) * 0.5, 0.66, thief.at.z + Math.cos(a) * 0.5];
      const m = 24;
      const far = Math.hypot(hx - b.end.x, hz - b.end.z);
      const sag = Math.max(0, 0.34 - far * 0.07);
      for (let i = 0; i < m; i++) {
        const t = i / (m - 1);
        const w = Math.sin(t * Math.PI) * 0.07 * Math.sin(time * 38 + i * 1.3);
        line[i * 3] = b.end.x + (hx - b.end.x) * t + w;
        line[i * 3 + 1] = b.end.y + 0.03 + (hy - b.end.y) * t - Math.sin(t * Math.PI) * sag;
        line[i * 3 + 2] = b.end.z + (hz - b.end.z) * t + w * 0.6;
      }
      b.thread.draw(line, m, 0.085, 0.045);
    } else b.thread.draw(line, 0, 0, 0);

    const mine = show.runners.find((r) => r.id === show.me);
    b.ring.enabled =
      show.phase === 'play' &&
      c.loose &&
      c.id !== show.me &&
      !!mine &&
      !mine.prey &&
      !art &&
      Math.hypot(mine.x - b.end.x, mine.z - b.end.z) < NEAR;
    if (b.ring.enabled) {
      const size = 1.15 + Math.sin(time * 6 + b.slot) * 0.13;
      b.ring.setLocalPosition(b.end.x, 0.12, b.end.z);
      b.ring.setLocalScale(size, 1, size);
    }
  }

  const eye = new Vec3();
  const aimAt = new Vec3();
  function look(show: Show | null, dt: number) {
    const { width, height } = app.graphicsDevice.canvas.getBoundingClientRect();
    const aspect = Math.max(1, width) / Math.max(1, height);
    const mine = show?.runners.find((c) => c.id === show.me);
    const winner = show?.phase === 'over' ? show.runners.find((c) => c.id === show.winner) : undefined;
    const to = winner ?? mine;
    const half = Math.tan((FOV * Math.PI) / 360);
    // It leans towards the middle, so that one sees more market than houses; the winner is all there is to see.
    const x = (to?.x ?? 0) * (winner ? 1 : 0.72);
    const z = (to?.z ?? 0) * (winner ? 1 : 0.88) - (winner ? 3.4 : 0);
    const want = Math.max(4.6 / (half * aspect), 6.5 / half) * (winner ? 0.5 : 1);
    if (!focus.set) Object.assign(focus, { x, z, far: want, set: true });
    const ease = 1 - Math.exp(-(winner ? 2 : 5) * dt);
    focus.x += (x - focus.x) * ease;
    focus.z += (z - focus.z) * ease;
    focus.far += (want - focus.far) * (1 - Math.exp(-2 * dt));
    if (art) {
      camera.camera!.fov = art.fov ?? FOV;
      camera.setPosition(...art.from);
      camera.lookAt(...art.to);
      return;
    }
    const { far } = focus;
    aimAt.set(focus.x, 0, focus.z);
    eye.set(focus.x, Math.sin(TILT) * far, focus.z + Math.cos(TILT) * far);
    if (shake > 0.002) {
      eye.x += Math.sin(time * 71) * shake * 0.8;
      eye.y += Math.cos(time * 83) * shake * 0.8;
    }
    camera.camera!.fov = FOV;
    camera.setPosition(eye);
    camera.lookAt(aimAt);
  }

  function lie(show: Show | null, dt: number) {
    balls.forEach((b, i) => {
      const at = show && show.phase !== 'over' ? show.ball(i) : null;
      b.entity.enabled = !!at;
      if (!at) return;
      if (at.taken !== b.taken) {
        b.taken = at.taken;
        b.age = 0;
      }
      b.age += dt;
      // They drop in from above.
      const fall = Math.max(0, 1 - b.age / 0.45);
      const bounce =
        b.age < 0.45 ? fall * fall * 3 : Math.abs(Math.sin((b.age - 0.45) * 9)) * 0.3 * Math.max(0, 1 - b.age);
      b.entity.setLocalPosition(at.x, bounce, at.z);
      b.entity.setLocalEulerAngles(0, i * 77 + time * 30, 0);
      const size = 1.12 * Math.min(1, b.age * 5);
      b.entity.setLocalScale(size, size, size);
    });
    const at = show?.phase === 'play' ? show.golden : null;
    prize.enabled = !!at;
    if (!at) return;
    prize.setLocalPosition(at.x, 0.12 + Math.abs(Math.sin(time * 3)) * 0.28, at.z);
    prize.setLocalEulerAngles(0, time * 90, 0);
    prize.setLocalScale(1.25, 1.25, 1.25);
    if (Math.random() < dt * 22) flecks.burst({ x: at.x, y: 0.6, z: at.z }, GLITTER);
  }

  const world = new Vec3();
  const screen = new Vec3();
  return {
    update(dt, show) {
      time += dt;
      shake *= Math.exp(-dt * 6);
      if (show && show.key !== key) {
        key = show.key;
        focus.set = false;
        flecks.clear();
        for (const b of balls) b.taken = -1;
      }
      const seen = new Set<string>();
      for (const c of show?.runners ?? []) {
        seen.add(c.id);
        let b = bodies.get(c.id);
        if (b && b.slot !== c.slot) {
          leave(c.id, b);
          b = undefined;
        }
        b ??= arrive(c);
        move(b, c, show!, dt);
      }
      for (const [id, b] of bodies) if (!seen.has(id)) leave(id, b);
      // Once everybody is where they are: threads go from one to another.
      for (const c of show?.runners ?? []) knit(bodies.get(c.id)!, c, show!, dt);

      const mine = show ? bodies.get(show.me) : undefined;
      marker.enabled = !!mine && show!.phase !== 'over' && !art;
      if (marker.enabled) {
        const robbed = show!.runners.find((c) => c.id === show!.me)?.thief;
        const size = 1.25 + Math.sin(time * (robbed ? 18 : 4)) * (robbed ? 0.16 : 0.04);
        mark.emissive = robbed ? new Color(1, 0.1, 0.05) : cloth[mine!.slot % cloth.length]!;
        mark.update();
        marker.setLocalPosition(mine!.at.x, 0.03, mine!.at.z);
        marker.setLocalScale(size, 1, size);
      }
      lie(show, dt);
      flecks.update(dt);
      look(show, dt);
      // Behind the tree, as we look at it?
      const who = (show?.phase === 'over' && bodies.get(show.winner)) || mine;
      const behind = who && !art ? { x: Math.abs(who.at.x), z: -who.at.z } : { x: 9, z: 0 };
      const hidden = behind.x < 1.6 && behind.z > 0.6 && behind.z < 4.4 ? 1 : 0;
      market.update(dt, art ? art.to[0] : focus.x, art ? art.to[2] : focus.z, hidden);
    },
    event(e, me) {
      const b = bodies.get(e.id);
      if (!b) return;
      if (e.type === 'wool') {
        const color = e.gold ? rgb('#ffd24a')[0]! : cloth[b.slot % cloth.length]!;
        flecks.burst({ x: e.x, y: 0.4, z: e.z }, fluff(color, e.gold ? 30 : 12));
      } else if (e.type === 'dash') flecks.burst({ x: b.at.x, y: 0.1, z: b.at.z }, PUFF);
      else {
        const q = bodies.get(e.prey);
        if (!q) return;
        flecks.burst(
          { x: q.end.x, y: 0.3, z: q.end.z },
          fluff(cloth[q.slot % cloth.length]!, e.type === 'snap' ? 14 : 8),
        );
        if (e.type === 'catch' && e.prey === me && canShake) shake = Math.max(shake, 0.3);
      }
    },
    celebrate(id, big) {
      const b = bodies.get(id);
      if (b) flecks.burst({ x: b.at.x, y: 2, z: b.at.z }, confetti(cloth[b.slot % cloth.length]!, big ? 90 : 50));
    },
    head(id, out) {
      const b = bodies.get(id);
      if (!b) return false;
      camera.camera!.worldToScreen(world.set(b.at.x, SIZES[b.actor.name].tall + 0.25, b.at.z), screen);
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
      moon.light!.castShadows = q.shadows;
      market.setQuality(q);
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
      return { runners: bodies.size, calls: app.stats.drawCalls.total };
    },
  };
}
