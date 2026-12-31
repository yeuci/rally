import { type Burst, Flecks, makeBlobMaterial } from '@rally/game-kit';
import {
  type Application,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  SHADOW_PCF3_32F,
  TONEMAP_NEUTRAL,
  Vec3,
} from 'playcanvas';
import { type Actor, SIZES, makeCast } from './actors.ts';
import type { ClipName, Models } from './models.ts';
import { Pile, type PileBody } from './pile.ts';
import { AXIS_Z, CABIN, CABLE_Y, DIAL_Y, DOOR, LINTEL, REFLECTION_BOX, type Room, makeRoom } from './room.ts';
import { KINDS, LIMIT_RANGE, type LiftSim, type PassengerKind, STRANDS, type SimEvent, TIMES } from './sim.ts';

/**
 * What the match looks like: the lobby, the lift on its cable, the passengers waiting, running in and piling up. It
 * follows the rules (sim.ts) and never decides anything.
 */

export const SEAT_COLORS = ['#ff6b5b', '#4aa3ff', '#ffc23d', '#3fd08f', '#a07cf0', '#ff7fc4'] as const;
/** The same on cloth, a little deeper: the light bleaches them. */
const CLOTH = ['#e8341f', '#1f78f0', '#f7a608', '#10ab62', '#7d43e8', '#f04a9f'] as const;

export interface HudMargins {
  top: number;
  bottom: number;
}

export interface LiftScene {
  /** A new match (or the setup screen's empty lift). */
  reset(sim: LiftSim): void;
  sync(sim: LiftSim, dt: number): void;
  event(e: SimEvent, sim: LiftSim): void;
  /** The waiting passenger at a CSS point, or null. */
  pick(x: number, y: number): PassengerKind | null;
  /** CSS point just under a waiting passenger's feet; false when they are not there. */
  tag(kind: PassengerKind, out: { x: number; y: number }): boolean;
  /** CSS middle of the beam over the door, and CSS px per unit there. */
  sign(out: { x: number; y: number; scale: number }): void;
  /** Marks the passenger the player is about to send. */
  select(kind: PassengerKind | null): void;
  setMargins(m: HudMargins): void;
  setQuality(q: { shadows: boolean; effects: boolean }): void;
  /** Store art (dev only): closer (`zoom` > 1) and shifted, in world units; null = the game's own framing. */
  setArtView(view: { zoom: number; dx?: number; dy?: number } | null): void;
  trim(): void;
  readonly entityCount: number;
}

interface Waiting {
  kind: PassengerKind;
  actor: Actor;
  x: number;
  /** Seconds since they set off for their place; negative = not yet. */
  t: number;
  from: number;
}
interface Aboard {
  id: number;
  actor: Actor;
  body: PileBody;
  yaw: number;
}
interface Leaving {
  actor: Actor;
  t: number;
  from: Vec3;
  lean: number;
  side: number;
  /** Out of the cabin (a hop first) or off the queue. */
  hop: boolean;
}

const FOV = 32;
/** What has to fit on the screen: this much of the wall across, and from the dial down to the queue's feet. */
const VIEW_WIDTH = 6.5;
const DIAL_TOP = DIAL_Y + 1.62;
const QUEUE_Z = 5;
const QUEUE_SCALE = 0.86;
const WALK_IN = 0.55;
/** How they stand in line, left to right: light to heavy, and how much room each takes. */
const SPACE: Readonly<Record<PassengerKind, number>> = { ninja: 0.8, kid: 0.84, chef: 0.98, knight: 1.04, bear: 1.22 };
const ROWS = [-2.1, -1.55, -1.0] as const;
/** The poses people freeze in, squeezed: clip and where in it. */
const SQUEEZED: readonly (readonly [ClipName, number])[] = [
  ['Jump_Idle', 0.3],
  ['Hit_A', 0.35],
  ['Sit_Floor_Idle', 0.2],
  ['Block', 0.5],
  ['Cheer', 0.3],
  ['Hit_B', 0.4],
  ['Cheer', 0.6],
];

/** Vertex colours are linear light. */
const rgb = (...hex: string[]) => hex.map((h) => new Color().linear(new Color().fromString(h)));
const DUST: Burst = {
  count: 7,
  colors: rgb('#e9dcc6', '#fff6e6'),
  size: 0.5,
  spread: [0.4, 0.1, 0.2],
  speed: 1.4,
  up: 0.7,
  life: 0.7,
  grow: 0.6,
  drag: 2.5,
};
const CRASH: Burst = {
  count: 34,
  colors: rgb('#d9cbb6', '#fff1dc', '#b9aa98'),
  size: 1.0,
  spread: [1.7, 0.2, 0.7],
  speed: 1.9,
  up: 3.6,
  life: 1.7,
  grow: 0.9,
  drag: 1.4,
};
const SPARKS: Burst = {
  count: 20,
  colors: rgb('#ffe9a8', '#ffb53d', '#ffffff'),
  size: 0.09,
  spread: [0.12, 0.3, 0.1],
  speed: 3.4,
  up: 2.4,
  life: 0.7,
  fall: 9,
  drag: 0.6,
  solid: true,
};
const CONFETTI: Burst = {
  count: 130,
  colors: rgb(...SEAT_COLORS, '#ffffff'),
  size: 0.2,
  spread: [2.8, 0.6, 1.2],
  speed: 1.5,
  up: 1.2,
  life: 3.6,
  fall: 2.4,
  drag: 0.9,
  solid: true,
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const DEG = 180 / Math.PI;

export function createLiftScene(
  app: Application,
  models: Models,
  options: { shadows?: boolean; effects?: boolean } = {},
): LiftScene {
  const { scene } = app;
  scene.ambientLight = new Color(0, 0, 0);
  scene.exposure = 1.45;
  scene.skyboxIntensity = 2.4;

  const root = new Entity('lift');
  app.root.addChild(root);
  const room: Room = makeRoom(app, models, root);
  const people = new Entity('people');
  root.addChild(people);
  const cast = makeCast(models, people, room.env, REFLECTION_BOX);
  const flecks = new Flecks(app, root);
  flecks.enabled = options.effects ?? true;

  // --- light for the people (the room has its own baked in) ---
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
  const key = lamp(new Color(1, 0.9, 0.76), 1.75, 38, -30, options.shadows ?? true);
  lamp(new Color(0.62, 0.78, 1), 0.8, 35, 160);
  lamp(new Color(1, 0.84, 0.72), 0.8, 58, 42);

  const camera = new Entity('camera');
  camera.addComponent('camera', { fov: FOV, nearClip: 1, farClip: 90, clearColor: new Color(0.05, 0.03, 0.03) });
  camera.camera!.toneMapping = TONEMAP_NEUTRAL;
  root.addChild(camera);

  // --- the cable: five strands round the axis, each whole or parted ---
  const strands = STRANDS.map((_, i) => {
    const whole = i === 0 ? room.strand : (room.strand.clone() as Entity);
    const parted = i === 0 ? room.fray : (room.fray.clone() as Entity);
    for (const e of [whole, parted]) {
      room.car.addChild(e);
      e.setLocalPosition(0, CABLE_Y, AXIS_Z);
      e.setLocalEulerAngles(0, i * 72, 0);
    }
    parted.enabled = false;
    return { whole, parted };
  });
  room.needle.setLocalPosition(0, DIAL_Y, 0.44);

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

  const cloth = CLOTH.map((c) => {
    const s = new Color().fromString(c);
    return new Color(s.r ** 2.2, s.g ** 2.2, s.b ** 2.2);
  });
  const bellhop = cast.take('bellhop', new Color(1, 1, 1));
  bellhop.root.setLocalPosition(-2.5, 0, 0.95);
  bellhop.body.setLocalEulerAngles(0, 24, 0);
  let bellhopBusy = 0;
  const bellhopDoes = (clip: ClipName, seconds: number, speed = 1) => {
    cast.play(bellhop, clip, 0.12, 0, speed);
    bellhopBusy = seconds;
  };

  // --- what is going on ---
  const pile = new Pile({ half: DOOR / 2 - 0.15, height: CABIN - 0.08 }, Math.random);
  const aboard: Aboard[] = [];
  const leaving: Leaving[] = [];
  let waiting: Waiting[] = [];
  let boarding: { actor: Actor; kind: PassengerKind; from: Vec3; x: number; y: number } | null = null;
  let chosen: PassengerKind | null = null;
  let time = 0;
  let bounce = 0;
  let sway = 0;
  let sink = 0;
  let shake = 0;
  let crashed = false;
  let flicker = 0;
  let needle = Math.PI;
  let needleSpeed = 0;

  let margins: HudMargins = { top: 60, bottom: 120 };
  let art: { zoom: number; dx?: number; dy?: number } | null = null;

  const clear = () => {
    for (const a of aboard) cast.give(a.actor);
    aboard.length = 0;
    pile.clear();
    pile.weightless = false;
  };

  function newQueue(player: number, hand: readonly PassengerKind[]) {
    for (const w of waiting) leave(w.actor, false);
    const order = KINDS.filter((k) => hand.includes(k));
    const total = order.reduce((n, k) => n + SPACE[k], 0);
    let at = -total / 2;
    waiting = order.map((kind, i) => {
      const x = at + SPACE[kind] / 2;
      at += SPACE[kind];
      const actor = cast.take(kind, cloth[player]!);
      const s = cast.scaleOf(kind) * QUEUE_SCALE;
      actor.body.setLocalScale(s, s, s);
      cast.play(actor, 'Running_A', 0, Math.random(), 1.2);
      // From the nearer side.
      const from = x + (x < 0 ? -4.2 : 4.2);
      actor.root.setLocalPosition(from, 0, QUEUE_Z);
      return { kind, actor, x, from, t: -0.05 * (x < 0 ? order.length - 1 - i : i) };
    });
  }

  function leave(actor: Actor, hop: boolean) {
    const from = actor.root.getPosition().clone();
    const lean = Math.atan2(actor.root.up.x * -1, actor.root.up.y);
    if (actor.root.parent !== people) actor.root.reparent(people);
    leaving.push({ actor, t: 0, from, lean, side: from.x < 0 ? -1 : 1, hop });
    cast.play(actor, hop ? 'Jump_Idle' : 'Running_A', 0.1, 0, 1.3);
  }

  /** Someone is inside: they join the pile. */
  function settle(id: number, kind: PassengerKind, actor: Actor, x: number) {
    const { radius, tall } = SIZES[kind];
    const body = pile.add(id, radius, tall, x);
    actor.root.reparent(room.car);
    const s = cast.scaleOf(kind);
    actor.body.setLocalScale(s, s, s);
    const [clip, at] = SQUEEZED[Math.floor(Math.random() * SQUEEZED.length)]!;
    cast.play(actor, clip, 0.2, at, 0.22);
    aboard.push({ id, actor, body, yaw: (Math.random() - 0.5) * 64 });
  }

  function event(e: SimEvent, sim: LiftSim) {
    switch (e.type) {
      case 'arrive':
        clear();
        crashed = false;
        break;
      case 'turn':
        chosen = null;
        newQueue(e.player, sim.players[e.player]!.hand);
        break;
      case 'board': {
        const { kind } = e.rider;
        const w = waiting.find((q) => q.kind === kind);
        waiting = waiting.filter((q) => q !== w);
        chosen = null;
        const actor = w?.actor ?? cast.take(kind, cloth[e.player]!);
        const spot = pile.gap(SIZES[kind].radius);
        const y = Math.min(CABIN - 0.6 - SIZES[kind].tall / 2, spot.top + 0.15);
        boarding = { actor, kind, from: actor.root.getLocalPosition().clone(), x: spot.x, y: Math.max(0, y) };
        cast.play(actor, 'Running_A', 0.1, 0, 1.35);
        bellhopDoes('Interact', 1.2);
        break;
      }
      case 'inside': {
        const { kind, id } = e.rider;
        const b = boarding;
        boarding = null;
        const actor = b?.actor ?? cast.take(kind, cloth[e.player]!);
        settle(id, kind, actor, b?.x ?? pile.gap(SIZES[kind].radius).x);
        const heavy = SIZES[kind].tall / 2.3;
        bounce = 0.05 + 0.2 * heavy;
        sway += (Math.random() - 0.5) * 0.3 * heavy;
        shake = Math.max(shake, 0.05 * heavy);
        flecks.burst({ x: b?.x ?? 0, y: (b?.y ?? 0) + 0.2, z: -0.4 }, DUST);
        break;
      }
      case 'strand':
        bounce += 0.12;
        shake = Math.max(shake, 0.16);
        flicker = 0.5;
        pile.jolt(1.6);
        flecks.burst({ x: 0, y: CABLE_Y + 0.5, z: AXIS_Z + 0.3 }, SPARKS);
        bellhopDoes('Hit_A', 0.65);
        break;
      case 'floor':
        for (const r of e.riders) {
          const i = aboard.findIndex((a) => a.id === r.id);
          if (i < 0) continue;
          const [gone] = aboard.splice(i, 1);
          pile.remove(r.id);
          leave(gone!.actor, true);
        }
        bounce = 0.08;
        bellhopDoes('Cheer', 1.6);
        break;
      case 'snap':
        // Everybody inside floats: the floor falls as fast as they do.
        pile.weightless = true;
        pile.jolt(2.6);
        bellhopDoes('Hit_B', 0.9);
        break;
      case 'win':
        newQueue(e.player, KINDS);
        flecks.burst({ x: 0, y: 8.5, z: 2 }, CONFETTI);
        bellhopDoes('Cheer', 30);
        break;
    }
  }

  // --- every frame ---

  function moveCar(sim: LiftSim, dt: number) {
    bounce *= Math.exp(-dt * 2.6);
    sway *= Math.exp(-dt * 1.1);
    const strain = sim.parted >= STRANDS.length ? 1 : sim.parted / STRANDS.length;
    sink += (Math.min(1, sim.dial) * 0.32 - sink) * Math.min(1, dt * 6);
    let y = -sink + Math.sin(time * 15) * bounce;
    if (sim.phase === 'arrive') {
      const k = clamp01(1 - sim.phaseLeft / TIMES.arrive);
      y = 9 * (1 - k) ** 3 + Math.sin(k * Math.PI * 3) * 0.16 * (1 - k);
    } else if (sim.phase === 'fall') {
      const t = TIMES.fall - sim.phaseLeft;
      y = Math.max(-16, -sink - 8 * t * t);
      if (t > 1.25 && !crashed) {
        crashed = true;
        shake = 0.55;
        flecks.burst({ x: 0, y: 0.2, z: -0.6 }, CRASH);
        app.fire('lift:crash');
      }
    } else if (sim.finished) y = -16;
    const lean = Math.sin(time * 2.4) * (0.004 + sway * 0.12 + strain * 0.012);
    // It hangs from the cable: leaning turns it about where the cable holds it.
    room.car.setLocalEulerAngles(0, 0, lean * DEG);
    room.car.setLocalPosition(Math.sin(lean) * CABLE_Y, y + (1 - Math.cos(lean)) * CABLE_Y, 0);
    strands.forEach((s, i) => {
      // One goes on either side of the last.
      const gone = PARTING[i]! < sim.parted;
      if (s.parted.enabled !== gone) {
        s.whole.enabled = !gone;
        s.parted.enabled = gone;
      }
    });
    flicker = Math.max(0, flicker - dt);
    const dim = flicker > 0 || (sim.parted >= 3 && Math.sin(time * 3.1) > 0.93);
    room.setLamps(sim.phase === 'fall' ? 0 : dim && Math.sin(time * 47) > 0 ? 0.25 : 1);
  }

  function moveNeedle(sim: LiftSim, dt: number) {
    let want: number;
    if (sim.rules.dial) {
      // The lift is gone: nothing left to weigh.
      const share = sim.phase === 'fall' || sim.finished ? 0 : clamp01(sim.dial / LIMIT_RANGE[1]);
      want = Math.PI - 0.06 - share * (Math.PI - 0.12);
      if (share > 0.45) want += Math.sin(time * 23) * 0.025 * share;
    } else {
      // Broken: it hangs, and twitches now and then.
      want = Math.PI * 1.22 + (Math.sin(time * 1.3) > 0.97 ? Math.sin(time * 60) * 0.12 : 0);
    }
    needleSpeed += ((want - needle) * 90 - needleSpeed * 11) * Math.min(dt, 1 / 30);
    needle += needleSpeed * Math.min(dt, 1 / 30);
    room.needle.setLocalEulerAngles(0, 0, needle * DEG);
  }

  function moveQueue(sim: LiftSim, dt: number) {
    const mine = sim.humanChoosing;
    for (const w of waiting) {
      const before = w.t;
      w.t += dt;
      const k = clamp01(w.t / WALK_IN);
      const x = w.from + (w.x - w.from) * smooth(k);
      if (before < WALK_IN && w.t >= WALK_IN) {
        cast.play(w.actor, sim.finished ? 'Cheer' : SIZES[w.kind].idle, 0.15, Math.random());
      }
      const up = mine && k === 1 ? Math.abs(Math.sin(time * 3.2 + w.x * 1.4)) * 0.07 : 0;
      const forward = w.kind === chosen ? 0.55 : 0;
      const z = QUEUE_Z + forward;
      const p = w.actor.root.getLocalPosition();
      w.actor.root.setLocalPosition(x, k === 1 ? p.y + (up + forward * 0.2 - p.y) * Math.min(1, dt * 18) : 0, z);
      const facing = k < 1 ? (w.x < w.from ? -90 : 90) * (1 - smooth(clamp01(k * 5 - 4))) : -w.x * 5;
      w.actor.body.setLocalEulerAngles(0, facing, 0);
    }
  }

  function moveBoarding(sim: LiftSim) {
    if (!boarding) return;
    const { actor, from, x, y, kind } = boarding;
    const k = clamp01(1 - sim.phaseLeft / TIMES.board);
    const door = { x: x * 0.7, z: 1.1 };
    const run = 0.55;
    const s = cast.scaleOf(kind);
    if (k < run) {
      const f = k / run;
      actor.root.setLocalPosition(from.x + (door.x - from.x) * f, 0, from.z + (door.z - from.z) * f);
      actor.body.setLocalEulerAngles(0, Math.atan2(door.x - from.x, door.z - from.z) * DEG * smooth(clamp01(f * 4)), 0);
      const g = s * (QUEUE_SCALE + (1 - QUEUE_SCALE) * f);
      actor.body.setLocalScale(g, g, g);
    } else {
      if (actor.clip !== 'Jump_Idle') cast.play(actor, 'Jump_Idle', 0.1, 0.2);
      const f = (k - run) / (1 - run);
      const car = room.car.getLocalPosition().y;
      actor.root.setLocalPosition(
        door.x + (x - door.x) * f,
        (y + car) * smooth(f) + Math.sin(f * Math.PI) * 0.7,
        door.z + (ROWS[1] - door.z) * f,
      );
      // Turning round in the air to end up facing out.
      actor.body.setLocalEulerAngles(0, 180 + 180 * smooth(f), 0);
      actor.body.setLocalScale(s, s, s);
    }
  }

  function moveAboard(sim: LiftSim, dt: number) {
    pile.advance(dt);
    for (const a of aboard) {
      const { body, actor } = a;
      const half = body.tall / 2;
      actor.root.setLocalPosition(
        body.x + Math.sin(body.angle) * half,
        body.y - Math.cos(body.angle) * half,
        ROWS[body.row]!,
      );
      actor.root.setLocalEulerAngles(0, 0, body.angle * DEG);
      actor.body.setLocalEulerAngles(0, a.yaw, 0);
      // Squeezed: thinner across, longer.
      const s = cast.scaleOf(actor.name);
      const q = Math.min(0.16, body.press * 0.3);
      actor.body.setLocalScale(s * (1 - q), s * (1 + q * 0.7), s * (1 - q * 0.4));
      actor.body.anim!.speed = sim.phase === 'fall' ? 2.4 : 0.22;
    }
  }

  function moveLeaving(dt: number) {
    for (let i = leaving.length - 1; i >= 0; i--) {
      const l = leaving[i]!;
      l.t += dt;
      const { root: r, body } = l.actor;
      const hop = l.hop ? 0.55 : 0;
      if (l.t < hop) {
        const f = l.t / hop;
        r.setLocalPosition(
          l.from.x,
          l.from.y * (1 - f * f) + Math.sin(f * Math.PI) * 0.5,
          l.from.z + (1.6 - l.from.z) * f,
        );
        r.setLocalEulerAngles(0, 0, l.lean * DEG * (1 - smooth(f)));
        body.setLocalEulerAngles(0, 0, 0);
      } else {
        if (l.actor.clip !== 'Running_A') cast.play(l.actor, 'Running_A', 0.1, 0, 1.3);
        const t = l.t - hop;
        r.setLocalPosition(l.from.x + l.side * t * (l.hop ? 4.2 : 9), 0, (l.hop ? 1.6 : l.from.z) + t * 0.8);
        r.setLocalEulerAngles(0, 0, 0);
        body.setLocalEulerAngles(0, l.side * 82, 0);
      }
      if (l.t > hop + (l.hop ? 1.5 : 0.7)) {
        cast.give(l.actor);
        leaving.splice(i, 1);
      }
    }
  }

  function placeBlobs() {
    let n = 0;
    const under = (a: Actor, size: number) => {
      const p = a.root.getPosition();
      const high = clamp01(1 - p.y / 1.6);
      if (high <= 0 || p.z < 0.3) return;
      const e = blob(n++);
      e.enabled = true;
      e.setLocalPosition(p.x, 0.05 + n * 0.001, p.z);
      const s = size * (0.55 + 0.45 * high);
      e.setLocalScale(s * 1.35, 1, s * 1.1);
    };
    under(bellhop, 1);
    for (const w of waiting) under(w.actor, SIZES[w.kind].tall * 0.52);
    for (const l of leaving) under(l.actor, SIZES[l.actor.name].tall * 0.55);
    if (boarding) under(boarding.actor, SIZES[boarding.kind].tall * 0.55);
    for (; n < blobs.length; n++) blobs[n]!.enabled = false;
  }

  // --- framing: the width of the doorway and the height from the dial to the queue both fit ---
  const eye = new Vec3();
  const css = () => ({
    w: app.graphicsDevice.canvas.clientWidth || 1,
    h: app.graphicsDevice.canvas.clientHeight || 1,
  });
  const PITCH = 4.5 / DEG;
  function frame() {
    const { w, h } = css();
    const tan = Math.tan(FOV / 2 / DEG);
    let ppu = Math.min(w / VIEW_WIDTH, (h - margins.top - margins.bottom) / (DIAL_TOP + 1.1));
    if (art) ppu = (h / 11) * art.zoom;
    const d = h / ppu / 2 / tan;
    // The height the middle of the screen looks at, on the wall: the dial's top sits just under the HUD.
    let middle = DIAL_TOP + margins.top / ppu - h / ppu / 2;
    // Room to spare (a tall phone): half of it goes above.
    const spare = h - margins.top - margins.bottom - (DIAL_TOP + 1.1) * ppu;
    if (spare > 0) middle += Math.min(spare / 2, 40) / ppu;
    let x = 0;
    if (art) {
      middle = 4.6 + (art.dy ?? 0);
      x = art.dx ?? 0;
    }
    const jx = shake > 0.002 ? Math.sin(time * 71) * shake * 0.5 : 0;
    const jy = shake > 0.002 ? Math.cos(time * 83) * shake : 0;
    eye.set(x + jx, middle + Math.sin(PITCH) * d + jy, Math.cos(PITCH) * d);
    camera.setPosition(eye);
    camera.lookAt(x + jx, middle + jy, 0);
  }

  const world = new Vec3();
  const screen = new Vec3();
  const project = (x: number, y: number, z: number) => camera.camera!.worldToScreen(world.set(x, y, z), screen);

  const api: LiftScene = {
    reset(sim) {
      clear();
      if (boarding) cast.give(boarding.actor);
      boarding = null;
      for (const w of waiting) cast.give(w.actor);
      for (const l of leaving) cast.give(l.actor);
      waiting = [];
      leaving.length = 0;
      flecks.clear();
      bounce = sway = sink = shake = 0;
      crashed = false;
      chosen = null;
      bellhopDoes('Idle', 0);
      for (const r of sim.inside)
        settle(r.id, r.kind, cast.take(r.kind, cloth[r.seat]!), pile.gap(SIZES[r.kind].radius).x);
    },
    sync(sim, dt) {
      time += dt;
      shake *= Math.exp(-dt * 5);
      if (bellhopBusy > 0 && (bellhopBusy -= dt) <= 0) cast.play(bellhop, 'Idle', 0.2);
      moveCar(sim, dt);
      moveNeedle(sim, dt);
      moveQueue(sim, dt);
      moveBoarding(sim);
      moveAboard(sim, dt);
      moveLeaving(dt);
      placeBlobs();
      flecks.update(dt);
      frame();
    },
    event,
    pick(x, y) {
      let best: PassengerKind | null = null;
      let nearest = 0.62;
      for (const w of waiting) {
        const tall = SIZES[w.kind].tall * QUEUE_SCALE;
        const feet = project(w.x, 0, QUEUE_Z).clone();
        const head = project(w.x, tall, QUEUE_Z);
        const unit = Math.abs(feet.y - head.y) / tall;
        // The name tag under the feet counts too.
        if (y < head.y - 14 || y > feet.y + 52) continue;
        const off = Math.abs(x - feet.x) / unit / SPACE[w.kind];
        if (off < nearest) {
          nearest = off;
          best = w.kind;
        }
      }
      return best;
    },
    tag(kind, out) {
      const w = waiting.find((q) => q.kind === kind);
      if (!w) return false;
      const p = project(w.x, 0, QUEUE_Z);
      out.x = p.x;
      out.y = p.y + 8;
      return true;
    },
    sign(out) {
      const right = project(1, LINTEL + 0.375, 0.36).x;
      const p = project(0, LINTEL + 0.375, 0.36);
      out.x = p.x;
      out.y = p.y;
      out.scale = right - p.x;
    },
    select(kind) {
      chosen = kind;
    },
    setMargins(m) {
      margins = m;
    },
    setQuality(q) {
      key.light!.castShadows = q.shadows;
      flecks.enabled = q.effects;
      if (!q.effects) flecks.clear();
    },
    setArtView(view) {
      art = view;
    },
    trim() {
      cast.trim();
    },
    get entityCount() {
      return cast.count + blobs.length;
    },
  };
  return api;
}

/** The order the strands part in, by strand: neighbours do not go one after the other. */
const PARTING: readonly number[] = [1, 3, 0, 4, 2];
