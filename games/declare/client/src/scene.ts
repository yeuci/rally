import { type Burst, Flecks, clayMaterial, makeBlobMaterial, meshesOf, setSeatColor } from '@rally/game-kit';
import {
  type Application,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  type RenderComponent,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Vec3,
} from 'playcanvas';
import { type Actor, LOOKS, SIZES, makeCast } from './actors.ts';
import { THICK, type Sight, at, heights, under } from './bag.ts';
import { type Shot, frameShot } from './framing.ts';
import type { ClipName, Models } from './models.ts';
import { BELT_Y, MACHINE, MONITOR, SIGN_TOP, TABLE_X, VIEWER, makeRoom } from './room.ts';
import { makeScanner, offScreen, onScreen } from './scanner.ts';
import { type DeclareSim, type Packed, type SimEvent, TIMES } from './sim.ts';
import { CASE } from './things.ts';

/**
 * What the match looks like: the table with the open case while somebody packs, the customs hall while the bags go
 * through. It follows the rules (sim.ts) and never decides anything.
 */

export const SEAT_COLORS = ['#ff6b5b', '#4aa3ff', '#ffc23d', '#3fd08f', '#a07cf0', '#ff7fc4'] as const;
/** The same on cloth and leather, a little deeper: the light bleaches them. */
const CLOTH = ['#e8341f', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f'] as const;

export interface HudMargins {
  top: number;
  /** Below the table (its button), and below the hall. */
  bottomTable: number;
  bottomHall: number;
}
export type View = 'table' | 'hall';

export interface DeclareScene {
  /** A new match; `attract`: nobody plays, one bag after the other lies in the scanner. */
  reset(sim: DeclareSim, attract?: boolean): void;
  sync(sim: DeclareSim, dt: number): void;
  event(e: SimEvent, sim: DeclareSim): void;
  readonly view: View;
  /** Something is being shown that the match should wait for (the case closing). */
  readonly busy: boolean;
  /** Take hold of the thing under a CSS point; its id, or null. */
  grab(x: number, y: number): number | null;
  /** Where the thing in hand goes, with the finger there, in case units. */
  drag(x: number, y: number): { x: number; y: number } | null;
  drop(): void;
  /** Where on the monitor a CSS point is, in case units; null beside it. */
  aim(x: number, y: number): { x: number; y: number } | null;
  /** CSS point of a place in the case: on the monitor in the hall, in the case itself on the table. */
  spot(x: number, y: number, out: { x: number; y: number }): void;
  setMargins(m: HudMargins): void;
  setQuality(q: { shadows: boolean; effects: boolean }): void;
  /** Store art (dev only): closer (`zoom` > 1) and shifted, in world units; null = the game's own framing. */
  setArtView(view: { zoom: number; dx?: number; dy?: number } | null): void;
  trim(): void;
  readonly entityCount: number;
}

interface Person {
  actor: Actor;
  x: number;
  z: number;
  yaw: number;
  to: { x: number; z: number; yaw: number };
  /** Seconds left of what they are doing; then they stand again. */
  busy: number;
}
interface Bag {
  entity: Entity;
  x: number;
  /** Rolling out, or gone. */
  leaving: boolean;
}

const DEG = 180 / Math.PI;
const FOV = 32;
const HALL_SHOT: Shot = {
  pitch: 4,
  fov: FOV,
  top: [[0, SIGN_TOP, 0.2]],
  bottom: [[0, -0.35, 5.6]],
  sides: [
    [-3.2, 5, 0.4],
    [3.2, 5, 0.4],
  ],
};
const TRAY_Y = 0.11;
/** The bottom of the case, inside. */
const FLOOR_Y = TRAY_Y + 0.05;
const HINGE = { y: TRAY_Y + 0.62, z: -(CASE.h / 2 + 0.19) } as const;
const LID_OPEN = 62;
const TABLE_SHOT: Shot = {
  pitch: 64,
  fov: FOV,
  // The lid may slip under the HUD: there is nothing in it.
  top: [[TABLE_X, HINGE.y + 1.5, HINGE.z - 0.8]],
  bottom: [[TABLE_X, 0, VIEWER.z + VIEWER.h / 2 + 0.5]],
  sides: [
    [TABLE_X - 2.62, 0.7, 0],
    [TABLE_X + 2.62, 0.7, 0],
  ],
};
const CLOSE_SECONDS = 0.95;
const BAG_FAR = 8.5;

const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const SWEAT: Burst = {
  count: 1,
  colors: rgb('#bfeaff', '#ffffff'),
  size: 0.12,
  spread: [0.42, 0.12, 0.3],
  speed: 0.7,
  up: 1.6,
  life: 0.8,
  fall: 5,
  drag: 0.4,
};
const CONFETTI: Burst = {
  count: 110,
  colors: rgb(...SEAT_COLORS, '#ffffff'),
  size: 0.19,
  spread: [2.6, 0.6, 1.2],
  speed: 1.5,
  up: 1.4,
  life: 3.4,
  fall: 2.6,
  drag: 0.9,
  solid: true,
};
const PUFF: Burst = {
  count: 8,
  colors: rgb('#fff6e6', '#e9dcc6'),
  size: 0.34,
  spread: [2.2, 0.05, 1.2],
  speed: 1.1,
  up: 0.6,
  life: 0.6,
  grow: 0.5,
  drag: 2.5,
};

const SKY = new Color(0.55, 0.7, 0.85);
const WOOD = new Color(0.2, 0.08, 0.04);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const near = (a: number, b: number, k: number) => a + (b - a) * k;

export function createDeclareScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): DeclareScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.45;
  scene.skyboxIntensity = 2.0;

  const root = new Entity('declare');
  app.root.addChild(root);
  const room = makeRoom(app, models, root);
  const people = new Entity('people');
  room.hall.parent!.addChild(people);
  const cast = makeCast(models, people, room.env, room.box);
  const flecks = new Flecks(app, root);
  flecks.enabled = options.effects ?? true;
  const xrayRoot = new Entity('xray');
  root.addChild(xrayRoot);
  const scanner = makeScanner(app, models, xrayRoot);
  const monitor = scanner.makeScreen(MONITOR.w, MONITOR.h);
  monitor.setLocalPosition(MONITOR.x, MONITOR.y, MONITOR.z);
  root.addChild(monitor);
  const viewer = scanner.makeScreen(VIEWER.w, VIEWER.h);
  viewer.setLocalEulerAngles(-90, 0, 0);
  viewer.setLocalPosition(TABLE_X + VIEWER.x, VIEWER.y, VIEWER.z);
  root.addChild(viewer);

  // --- light for what moves (the rooms have their own baked in) ---
  const lamp = (color: Color, intensity: number, pitch: number, yaw: number, shadows = false) => {
    const e = new Entity('light');
    e.addComponent('light', {
      type: 'directional',
      color,
      intensity,
      castShadows: shadows,
      shadowResolution: 1024,
      shadowType: SHADOW_PCF3_32F,
      shadowDistance: 45,
      normalOffsetBias: 0.05,
      shadowBias: 0.2,
      mask: MASK_AFFECT_DYNAMIC,
    });
    e.setEulerAngles(pitch, yaw, 0);
    root.addChild(e);
    return e;
  };
  const key = lamp(new Color(1, 0.94, 0.85), 1.5, 38, -30, options.shadows ?? true);
  // The morning, from the window behind them.
  const rim = lamp(new Color(1, 0.76, 0.5), 1.3, -52, 24);
  const fill = lamp(new Color(0.75, 0.86, 1), 0.7, 50, 42);

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 1, farClip: 90, clearColor: SKY });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);

  // --- the case and what is in it ---
  const thingSkin = clayMaterial('things', models.skins.things, room.env, null);
  const caseSkin = clayMaterial('cases', models.skins.cases, room.env, null);
  const dress = (e: Entity, material: StandardMaterial) => {
    for (const render of e.findComponents('render') as RenderComponent[]) {
      render.castShadows = true;
      render.receiveShadows = true;
    }
    for (const mi of meshesOf(e)) {
      mi.material = material;
      mi.mask = MASK_AFFECT_DYNAMIC;
    }
  };
  /** One mesh of a sheet, as an entity of its own. */
  const cutOut = (sheet: 'things' | 'cases') => {
    const all = models.sheets[sheet].instantiateRenderEntity({ castShadows: true });
    dress(all, sheet === 'things' ? thingSkin : caseSkin);
    return (name: string) => {
      const found = all.findByName(name) as Entity | null;
      if (!found) throw new Error(`no model of ${name}`);
      return found.clone() as Entity;
    };
  };
  const [makeThing, makeCase] = [cutOut('things'), cutOut('cases')];
  const table = new Entity('packing');
  table.setLocalPosition(TABLE_X, 0, 0);
  root.addChild(table);
  const tray = makeCase('tray');
  const lid = makeCase('lid');
  tray.setLocalPosition(0, TRAY_Y, 0);
  lid.setLocalPosition(0, HINGE.y, HINGE.z);
  table.addChild(tray);
  table.addChild(lid);
  const things = new Map<Packed['name'], Entity>();
  const thing = (name: Packed['name']) => {
    let e = things.get(name);
    if (!e) {
      e = makeThing(name);
      table.addChild(e);
      things.set(name, e);
    }
    return e;
  };
  /** What is on the table: heights and turns as shown, on their way to where they are. */
  const shown = new Map<Packed['name'], { y: number; angle: number }>();
  let laid: readonly Packed[] = [];
  let inHand: number | null = null;
  let grip = { x: 0, y: 0, height: 0 };

  const cloth = CLOTH.map((c) => {
    const s = new Color().fromString(c);
    return new Color(s.r ** 2.2, s.g ** 2.2, s.b ** 2.2);
  });

  const blobMaterial = makeBlobMaterial(app);
  const blobs: Entity[] = [];
  const blob = (i: number) => {
    let e = blobs[i];
    if (!e) {
      e = new Entity('blob');
      e.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
      e.render!.material = blobMaterial;
      root.addChild(e);
      blobs[i] = e;
    }
    return e;
  };

  // --- the warning lamps on the machine ---
  const warning = [new Color(0.1, 0.9, 0.35), new Color(1, 0.1, 0.06)].map((color, i) => {
    const m = new StandardMaterial();
    m.useLighting = false;
    m.useSkybox = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = color;
    m.update();
    const e = new Entity('warning');
    e.addComponent('render', { type: 'sphere', castShadows: false, receiveShadows: false });
    e.render!.material = m;
    e.setLocalScale(0.26, 0.32, 0.26);
    e.setLocalPosition((i ? 1 : -1) * 1.95, MACHINE.h + 0.12, MACHINE.d / 2 - 0.32);
    root.addChild(e);
    return { m, level: 1, last: -1 };
  });

  // --- the people ---
  const officer: Person = {
    actor: cast.take('officer', new Color(1, 1, 1)),
    x: 2.5,
    z: 2.1,
    yaw: -24,
    to: { x: 2.5, z: 2.1, yaw: -24 },
    busy: 0,
  };
  let players: Person[] = [];
  const does = (p: Person, clip: ClipName, seconds: number, speed = 1) => {
    cast.play(p.actor, clip, 0.12, 0, speed);
    p.busy = seconds;
  };
  const stands = (p: Person) => cast.play(p.actor, SIZES[p.actor.name].idle, 0.2, Math.random());

  /** The owner beside the machine, the rivals in front of the monitor, their backs to us. */
  function takePlaces(owner: number, atOnce: boolean) {
    const n = players.length - 1;
    const step = Math.min(1.55, 4.9 / Math.max(1, n));
    // A full table spreads out, and so do those who stand behind it.
    const side = n > 3 ? 3.05 : 2.5;
    officer.to = { x: side, z: 2.1, yaw: -24 };
    let i = 0;
    players.forEach((p, seat) => {
      if (seat === owner) p.to = { x: -side, z: 2.1, yaw: 24 };
      else {
        const x = (i - (n - 1) / 2) * step;
        p.to = { x, z: 5.1 + (n > 3 && i % 2 ? 0.75 : 0), yaw: 180 + x * 7 };
        i++;
      }
      if (atOnce) {
        ({ x: p.x, z: p.z, yaw: p.yaw } = p.to);
        stands(p);
      }
    });
  }

  function movePerson(p: Person, dt: number) {
    const dx = p.to.x - p.x;
    const dz = p.to.z - p.z;
    const left = Math.hypot(dx, dz);
    let yaw = p.to.yaw;
    if (left > 0.02) {
      const go = Math.min(left, dt * 5.2);
      p.x += (dx / left) * go;
      p.z += (dz / left) * go;
      if (left > 0.3) yaw = Math.atan2(dx, dz) * DEG;
      if (p.actor.clip !== 'Running_A') cast.play(p.actor, 'Running_A', 0.1, Math.random(), 1.25);
      if (left - go <= 0.02) stands(p);
      p.busy = 0;
    } else if (p.busy > 0 && (p.busy -= dt) <= 0) stands(p);
    p.yaw += (((yaw - p.yaw + 540) % 360) - 180) * Math.min(1, dt * 11);
    p.actor.root.setLocalPosition(p.x, 0, p.z);
    p.actor.body.setLocalEulerAngles(0, p.yaw, 0);
  }

  // --- the bags on the belt ---
  const bags: Bag[] = [0, 1].map(() => {
    const entity = makeCase('shut');
    entity.enabled = false;
    root.addChild(entity);
    return { entity, x: -BAG_FAR, leaving: true };
  });
  let current = 0;
  function rollIn(owner: number, atOnce: boolean) {
    bags[current]!.leaving = true;
    current = 1 - current;
    const b = bags[current]!;
    b.leaving = false;
    b.x = atOnce ? 0 : -BAG_FAR;
    b.entity.enabled = true;
    setSeatColor(b.entity, cloth[owner]!);
  }

  // --- what is going on ---
  let view: View = 'hall';
  let closing = 0;
  let attract = false;
  let attractAt = 0;
  let time = 0;
  let wipe = 1;
  let reveal = 0;
  let lidAngle = LID_OPEN;
  let shake = 0;
  let margins: HudMargins = { top: 100, bottomTable: 90, bottomHall: 20 };
  let art: { zoom: number; dx?: number; dy?: number } | null = null;

  function lay(bag: readonly Packed[], atOnce: boolean) {
    laid = bag;
    if (!atOnce) return;
    shown.clear();
    for (const e of things.values()) e.enabled = false;
    heights(bag).forEach((h, i) => {
      const item = bag[i]!;
      // They drop in.
      shown.set(item.name, { y: h + 1.6 + i * 0.35, angle: item.angle });
      thing(item.name).enabled = true;
    });
  }

  function setView(next: View) {
    view = next;
    const packing = next === 'table';
    room.hall.enabled = room.plane.enabled = people.enabled = monitor.enabled = !packing;
    room.table.enabled = table.enabled = viewer.enabled = packing;
    camera.camera!.clearColor = packing ? WOOD : SKY;
    if (packing) {
      room.beam.enabled = false;
      for (const b of bags) b.entity.enabled = false;
    }
    // On the table the lamp stands at the far left, and it all happens close by.
    key.setEulerAngles(packing ? -34 : 38, packing ? 38 : -30, 0);
    key.light!.shadowDistance = packing ? 24 : 45;
    rim.setEulerAngles(packing ? 40 : -52, packing ? -20 : 24, 0);
    key.light!.intensity = packing ? 1.15 : 1.5;
    rim.light!.intensity = packing ? 0.3 : 1.3;
    fill.light!.intensity = packing ? 0.4 : 0.7;
    fill.setEulerAngles(packing ? 24 : 50, packing ? 70 : 42, 0);
  }

  function event(e: SimEvent, sim: DeclareSim) {
    switch (e.type) {
      case 'pack':
        setView('table');
        closing = 0;
        lidAngle = LID_OPEN + 40;
        for (const c of [tray, lid]) setSeatColor(c, cloth[e.player]!);
        lay(sim.bags[e.player]!, true);
        break;
      case 'zipped':
        inHand = null;
        closing = CLOSE_SECONDS;
        break;
      case 'roll':
        if (closing <= 0 && view !== 'hall') setView('hall');
        wipe = 0;
        reveal = 0;
        rollIn(e.owner, false);
        bags[current]!.entity.enabled = view === 'hall';
        takePlaces(e.owner, view !== 'hall');
        break;
      case 'look': {
        const p = players[e.player]!;
        if (p.busy <= 0) does(p, 'Block', 1.2, 0.8);
        break;
      }
      case 'reveal': {
        const owner = players[e.owner]!;
        for (const h of e.hits) does(players[h]!, 'Cheer', 3);
        if (e.hits.length) {
          warning[1]!.level = 6;
          shake = 0.12;
          does(owner, 'Hit_B', 0.9);
          does(officer, 'Interact', 1.2);
        } else {
          warning[0]!.level = 6;
          does(owner, 'Cheer', 3.2);
          flecks.burst({ x: owner.x + 1.4, y: 4.2, z: 2.6 }, { ...CONFETTI, count: 60, spread: [1.4, 0.4, 0.6] });
        }
        break;
      }
      case 'win':
        takePlaces(e.player, false);
        flecks.burst({ x: 0, y: 9, z: 3 }, CONFETTI);
        break;
    }
  }

  // --- every frame ---

  function movePacking(dt: number) {
    if (closing > 0) {
      closing = Math.max(0, closing - dt);
      const k = clamp01(1 - closing / (CLOSE_SECONDS - 0.25));
      const before = lidAngle;
      lidAngle = LID_OPEN + (180 - LID_OPEN) * k * k;
      if (before < 179.9 && lidAngle >= 179.9) {
        shake = 0.1;
        flecks.burst({ x: TABLE_X, y: 0.4, z: 0.4 }, PUFF);
      }
    } else lidAngle = near(lidAngle, LID_OPEN, Math.min(1, dt * 9));
    lid.setLocalEulerAngles(lidAngle, 0, 0);

    const lying = heights(laid);
    // Everything has to fit under the lid.
    const squash = closing > 0 ? clamp01(closing / CLOSE_SECONDS) : 1;
    laid.forEach((item, i) => {
      const s = shown.get(item.name)!;
      const held = item.id === inHand;
      const y = held ? Math.max(lying[i]!, 0.35) + 0.45 : lying[i]! * squash;
      const drop = s.y > y && !held ? 15 : 22;
      s.y = near(s.y, y, Math.min(1, dt * drop));
      s.angle += Math.atan2(Math.sin(item.angle - s.angle), Math.cos(item.angle - s.angle)) * Math.min(1, dt * 16);
      const e = thing(item.name);
      e.setLocalPosition(item.x, FLOOR_Y + s.y, -item.y);
      e.setLocalEulerAngles(0, s.angle * DEG, 0);
      const flat = closing > 0 ? 0.55 + 0.45 * squash : 1;
      e.setLocalScale(1, flat, 1);
    });
  }

  function moveHall(sim: DeclareSim, dt: number) {
    for (const p of [officer, ...players]) movePerson(p, dt);
    for (const b of bags) {
      if (!b.entity.enabled) continue;
      const before = b.x;
      if (b.leaving) {
        b.x += dt * 9;
        if (b.x > BAG_FAR) b.entity.enabled = false;
      } else if (sim.phase === 'roll' && !attract) {
        const k = clamp01((1 - sim.timeLeft / TIMES.roll) / 0.72);
        b.x = -BAG_FAR * (1 - k) ** 2;
      } else b.x = 0;
      const moving = Math.abs(b.x - before) > 1e-4;
      if (moving && b === bags[current]) room.runBelt(b.x - before);
      b.entity.setLocalPosition(b.x, BELT_Y + (moving ? Math.abs(Math.sin(time * 34)) * 0.012 : 0), 0);
    }
    if (attract) {
      attractAt += dt;
      wipe = clamp01(attractAt / 0.8);
      if (attractAt > 5) {
        attractAt = 0;
        const owner = (sim.owner + 1) % sim.players.length;
        sim.owner = owner;
        scanner.show(sim.bags[owner]!);
        rollIn(owner, true);
        takePlaces(owner, false);
      }
    } else if (sim.phase === 'roll') wipe = clamp01((1 - sim.timeLeft / TIMES.roll - 0.66) / 0.34);
    else wipe = 1;
    const found = sim.phase === 'reveal' && !attract;
    reveal = found ? Math.min(1, reveal + dt * 2.4) : Math.max(0, reveal - dt * 4);
    const looking = sim.phase === 'spot' && !attract;
    room.beam.enabled = attract || looking || (sim.phase === 'roll' && wipe > 0);
    room.beam.setLocalPosition(Math.sin(time * 2.6) * 1.5, BELT_Y + 0.05, 0);
    // Whoever packed it cannot look.
    if (looking && Math.random() < dt * 3.4) {
      const p = players[sim.owner]!;
      flecks.burst({ x: p.x, y: SIZES[p.actor.name].tall * 0.86, z: p.z + 0.3 }, SWEAT);
    }
  }

  function placeBlobs() {
    let n = 0;
    const put = (x: number, y: number, z: number, w: number, d: number) => {
      const e = blob(n++);
      e.enabled = true;
      e.setLocalPosition(x, y + n * 0.001, z);
      e.setLocalScale(w, 1, d);
    };
    if (view === 'hall') {
      for (const p of [officer, ...players]) put(p.x, 0.045, p.z, 1.55, 1.25);
      for (const b of bags) if (b.entity.enabled) put(b.x, BELT_Y + 0.005, 0, 2.7, 1.2);
    }
    for (; n < blobs.length; n++) blobs[n]!.enabled = false;
  }

  const css = () => ({
    w: app.graphicsDevice.canvas.clientWidth || 1,
    h: app.graphicsDevice.canvas.clientHeight || 1,
  });
  function frame() {
    const { w, h } = css();
    const packing = view === 'table';
    const shot = packing ? TABLE_SHOT : HALL_SHOT;
    const c = frameShot(shot, {
      w,
      h,
      marginTop: art ? 0 : margins.top,
      marginBottom: art ? 0 : packing ? margins.bottomTable : margins.bottomHall,
    });
    const a = shot.pitch / DEG;
    let { x, y, z } = c;
    if (art) {
      const closer = c.distance * (1 - 1 / art.zoom);
      y -= Math.sin(a) * closer - (art.dy ?? 0) * Math.cos(a);
      z -= Math.cos(a) * closer + (art.dy ?? 0) * Math.sin(a);
      x += art.dx ?? 0;
    }
    if (shake > 0.002) {
      x += Math.sin(time * 71) * shake * 0.5;
      y += Math.cos(time * 83) * shake;
    }
    camera.setPosition(x, y, z);
    camera.setEulerAngles(-shot.pitch, 0, 0);
  }

  const world = new Vec3();
  const screen = new Vec3();
  const [from, to] = [new Vec3(), new Vec3()];
  const project = (x: number, y: number, z: number) => camera.camera!.worldToScreen(world.set(x, y, z), screen);
  /** The line of sight through a CSS point. */
  const ray = (x: number, y: number) => {
    camera.camera!.screenToWorld(x, y, 1, from);
    camera.camera!.screenToWorld(x, y, 40, to);
    return to.sub(from);
  };
  const sight = (x: number, y: number): Sight => {
    const d = ray(x, y);
    const k = (FLOOR_Y - from.y) / d.y;
    return {
      x: from.x + d.x * k - TABLE_X,
      y: -(from.z + d.z * k),
      dx: d.x / d.y,
      dy: -d.z / d.y,
    };
  };

  setView('hall');
  return {
    reset(sim, isAttract = false) {
      attract = isAttract;
      attractAt = 0;
      closing = 0;
      inHand = null;
      reveal = 0;
      shake = 0;
      flecks.clear();
      for (const p of players) cast.give(p.actor);
      players = sim.players.map((_, i) => ({
        actor: cast.take(LOOKS[i]!, cloth[i]!),
        x: 0,
        z: 5,
        yaw: 180,
        to: { x: 0, z: 5, yaw: 180 },
        busy: 0,
      }));
      stands(officer);
      for (const b of bags) b.entity.enabled = false;
      setView('hall');
      takePlaces(sim.owner, true);
      if (attract) {
        rollIn(sim.owner, true);
        scanner.show(sim.bags[sim.owner]!);
      }
    },
    sync(sim, dt) {
      time += dt;
      shake *= Math.exp(-dt * 6);
      if (view === 'table') {
        movePacking(dt);
        if (closing <= 0 && sim.phase !== 'pack' && sim.phase !== 'pass') {
          setView('hall');
          bags[current]!.entity.enabled = true;
        }
      }
      if (view === 'hall') moveHall(sim, dt);
      if (view === 'table') scanner.show(laid);
      else if (!attract && sim.bags[sim.owner]) scanner.show(sim.bags[sim.owner]!);
      scanner.set({
        colour: sim.rules.colour,
        wipe: view === 'table' ? 1 : wipe,
        reveal: view === 'table' ? 0 : smooth(reveal),
        time,
      });
      for (const l of warning) {
        l.level = near(l.level, attract ? 0.6 : 0.35, Math.min(1, dt * 1.1));
        const v = Math.round(l.level * (l.level > 1 ? 0.6 + 0.4 * Math.sin(time * 14) : 1) * 20) / 20;
        if (v !== l.last) {
          l.last = v;
          l.m.emissiveIntensity = v;
          l.m.update();
        }
      }
      placeBlobs();
      flecks.update(dt);
      frame();
    },
    event,
    get view() {
      return view;
    },
    get busy() {
      return closing > 0;
    },
    grab(x, y) {
      if (view !== 'table' || closing > 0) return null;
      const line = sight(x, y);
      const lying = heights(laid);
      const id = under(line, laid, lying);
      if (id === null) return null;
      const i = laid.findIndex((p) => p.id === id);
      const item = laid[i]!;
      const height = lying[i]! + THICK[item.name] * 0.6;
      const p = at(line, height);
      inHand = id;
      grip = { x: item.x - p.x, y: item.y - p.y, height };
      return id;
    },
    drag(x, y) {
      if (inHand === null) return null;
      const p = at(sight(x, y), grip.height);
      return { x: p.x + grip.x, y: p.y + grip.y };
    },
    drop() {
      inHand = null;
    },
    aim(x, y) {
      if (view !== 'hall') return null;
      const d = ray(x, y);
      const k = (MONITOR.z - from.z) / d.z;
      const u = (from.x + d.x * k - MONITOR.x) / MONITOR.w + 0.5;
      const v = (from.y + d.y * k - MONITOR.y) / MONITOR.h + 0.5;
      return u < 0 || u > 1 || v < 0 || v > 1 ? null : offScreen(u, v);
    },
    spot(x, y, out) {
      const { u, v } = onScreen(x, y);
      const p =
        view === 'table'
          ? project(TABLE_X + x, FLOOR_Y + 0.4, -y)
          : project(MONITOR.x + (u - 0.5) * MONITOR.w, MONITOR.y + (v - 0.5) * MONITOR.h, MONITOR.z);
      out.x = p.x;
      out.y = p.y;
    },
    setMargins(m) {
      margins = m;
    },
    setQuality(q) {
      key.light!.castShadows = q.shadows;
      flecks.enabled = q.effects;
      if (!q.effects) flecks.clear();
    },
    setArtView(v) {
      art = v;
    },
    trim() {
      cast.trim();
    },
    get entityCount() {
      return cast.count + things.size + blobs.length;
    },
  };
}
