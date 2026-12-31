import {
  type Application,
  BLEND_NORMAL,
  BUFFER_DYNAMIC,
  Color,
  Entity,
  FOG_LINEAR,
  GAMMA_SRGB,
  Mat4,
  type Mesh,
  MeshInstance,
  PIXELFORMAT_SRGBA8,
  Quat,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Texture,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import {
  PALETTE,
  RING_RADIUS,
  RING_Y,
  TRACK_HALF,
  TRACK_LENGTH,
  crowdRadius,
  gateLabel,
  isGood,
  sawX,
  type Orb,
  type Track,
} from '@rally/game-surge-server';
import { MeshMerger, hexRgb, readMeshData, recolored, toLinear, type Rgb } from '@rally/game-kit';
import { Geo, hex, shade, type RGB } from './geo.ts';
import { MODELS, POSES, poseAt, type Models, type SceneryName } from './models.ts';

/** Runners drawn per crowd at most (the number over it tells the rest). */
const MAX_DRAWN = 110;
const MAX_FLUNG = 70;
/** Who runs: the model, their skin, and how dark each part is of the crowd's colour. */
const LOOKS: readonly { runner: number; skin: string; parts: Readonly<Record<string, number>> }[] = [
  { runner: 0, skin: '#f3c9a4', parts: { Helmet: 1, Main: 0.86, Black: 0.55, Grey: 0.7 } },
  { runner: 0, skin: '#a56f4a', parts: { Helmet: 1, Main: 0.86, Black: 0.55, Grey: 0.7 } },
  // The one in front. Armor_Dark is the dome of the helmet, most of what one sees from above.
  { runner: 1, skin: '#f3c9a4', parts: { Armor: 0.8, Armor_Dark: 1.1, Detail: 0.5, Red: 1.4 } },
];
const LEADER = 2;
const COLORS = {
  sky: '#9adcf7',
  floor: '#f3efe6',
  floorDark: '#e2dbcb',
  edge: '#ff9f43',
  water: '#58c4ec',
  ring: '#ffe9bd',
  ringOut: '#d99a6c',
  add: '#2e9bff',
  mul: '#22b573',
  bad: '#ff4c4c',
} as const;

const lin = (h: string, k = 1) => {
  const c = hex(h);
  return new Color((c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k);
};

export interface CrowdView {
  x: number;
  y: number;
  vx: number;
  vy: number;
  n: number;
  slot: number;
  /** Touching another crowd in the fight. */
  clashing: boolean;
  /** Won: everyone jumps for joy. */
  cheering: boolean;
}

export interface SurgeScene {
  setTrack(track: Track): void;
  /** Who took each gate ('.' = nobody yet). */
  setTaken(taken: string): void;
  setOrbs(orbs: Orb[], mask: number): void;
  setCrowd(id: string, v: CrowdView): void;
  removeCrowd(id: string): void;
  /** Throw `count` runners of crowd `id` into the air (saws, red gates). */
  fling(id: string, count: number): void;
  setRing(radius: number): void;
  /** What the camera follows: a crowd on the track or in the ring. */
  look(x: number, y: number, n: number, dt: number, snap?: boolean): void;
  shake(amount: number): void;
  /** Animate; `clock` = seconds since the start gun. */
  update(dt: number, clock: number): void;
  /** CSS px above crowd `id`. False when off screen. */
  anchor(id: string, out: { x: number; y: number }): boolean;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Dev only (store art): a fixed camera, or null. */
  setArtCamera(cam: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null): void;
  trim(): void;
  readonly drawn: number;
}

interface Swarm {
  mi: MeshInstance;
  vb: VertexBuffer;
  data: Float32Array;
  count: number;
  cap: number;
}
interface Runner {
  x: number;
  y: number;
  /** 0 → 1 as it pops in. */
  s: number;
}
interface Pack {
  v: CrowdView;
  runners: Runner[];
  facing: number;
  seen: boolean;
}
interface Flung {
  slot: number;
  x: number;
  y: number;
  h: number;
  vx: number;
  vy: number;
  vh: number;
  spin: number;
  age: number;
}

export function createSurgeScene(
  app: Application,
  models: Models,
  opts: { shadows?: boolean; effects?: boolean } = {},
): SurgeScene {
  const device = app.graphicsDevice;
  let effects = opts.effects ?? true;
  let shaking = true;
  app.scene.ambientLight = new Color(0.62, 0.64, 0.7);

  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: lin(COLORS.sky),
    fov: 58,
    nearClip: 1,
    farClip: 170,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  app.scene.fog.type = FOG_LINEAR;
  app.scene.fog.color = lin(COLORS.sky);
  app.scene.fog.start = 60;
  app.scene.fog.end = 125;
  app.root.addChild(camera);

  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.96, 0.88),
    intensity: 1.15,
    castShadows: opts.shadows ?? true,
    shadowType: SHADOW_PCF3_32F,
    shadowBias: 0.2,
    normalOffsetBias: 0.04,
    shadowResolution: 2048,
    shadowDistance: 60,
    shadowIntensity: 0.4,
  });
  sun.setEulerAngles(48, 28, 0);
  app.root.addChild(sun);

  const vertexMat = new StandardMaterial();
  vertexMat.diffuseVertexColor = true;
  // Read by the shader generator, missing from the engine's typings (as in games/fold).
  (vertexMat as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
  vertexMat.useMetalness = false;
  vertexMat.specular = new Color(0.04, 0.04, 0.04);
  vertexMat.gloss = 0.2;
  vertexMat.update();

  const add = (
    mesh: Mesh | null,
    parent: Entity = app.root as Entity,
    shadows = true,
    material = vertexMat,
  ): Entity => {
    const e = new Entity('mesh');
    e.addComponent('render', {
      meshInstances: mesh ? [new MeshInstance(mesh, material)] : [],
      castShadows: shadows,
      receiveShadows: true,
    });
    parent.addChild(e);
    return e;
  };

  /** The packs' vertex colours are linear, unlike Geo's. */
  const modelMat = new StandardMaterial();
  modelMat.diffuseVertexColor = true;
  modelMat.useMetalness = false;
  modelMat.specular = new Color(0.04, 0.04, 0.04);
  modelMat.gloss = 0.2;
  modelMat.update();

  /** Rocks out of the water on both sides, with trees and the odd camp on them. */
  function islands(g: Geo) {
    const data = Object.fromEntries(
      Object.entries(models.scenery).map(([name, mesh]) => [name, readMeshData(mesh)]),
    ) as Record<SceneryName, ReturnType<typeof readMeshData>>;
    const all = new MeshMerger();
    const at = new Mat4();
    const put = (name: SceneryName, x: number, h: number, y: number, turn: number, size: number) => {
      at.setTRS(new Vec3(x, h, -y), new Quat().setFromEulerAngles(0, turn, 0), new Vec3(size, size, size));
      all.add(data[name], at);
    };
    // The same islands every time: a small repeatable shuffle.
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const trees = ['Tree_1', 'Tree_2', 'Tree_3', 'Tree_4'] as const;
    for (let i = 0; i * 15 < TRACK_LENGTH + 60; i++) {
      for (const side of [-1, 1]) {
        const y = -8 + i * 15 + side * 3.5 + rnd() * 4;
        const past = y > TRACK_LENGTH - 6;
        const r = 3 + rnd() * 1.6;
        const x = side * ((past ? RING_RADIUS + 7 : TRACK_HALF + 5) + r + rnd() * 4);
        const top = -3.4 + rnd() * 1.4;
        g.color(hex('#b98f6a')).prism(x, -y, -7.2, top - 0.5, r * 0.78, r, 9, { phase: rnd() * 3 });
        g.color(hex('#f1dcae')).prism(x, -y, -7.2, -6.75, r * 1.35, r * 1.2, 14, { top: true });
        g.color(hex('#8fce5e')).prism(x, -y, top - 0.5, top, r * 1.05, r * 0.98, 12, { top: true });
        const camp = i % 4 === (side > 0 ? 1 : 3);
        if (camp) {
          put('Tent', x + side * 0.4, top, y + 0.8, 180 + side * 30, 0.19);
          put('Bonfire_Fire', x - side * 1.1, top, y - 1.2, 40, 0.38);
        }
        const count = camp ? 1 : 2 + Math.floor(rnd() * 2);
        for (let k = 0; k < count; k++) {
          const a = (k / count) * 6.28 + rnd() * 1.4 + (camp ? 1.2 : 0);
          const d = r * (0.42 + rnd() * 0.3);
          put(
            trees[Math.floor(rnd() * 4)]!,
            x + Math.cos(a) * d,
            top - 0.1,
            y + Math.sin(a) * d,
            rnd() * 360,
            0.5 + rnd() * 0.28,
          );
        }
      }
    }
    add(all.build(device), undefined, false, modelMat);
  }

  // --- the static world: water, track, ring ---------------------------------------------------------------
  {
    const g = new Geo();
    g.color(hex(COLORS.water)).rectY(-160, -RING_Y - 140, 160, 60, -7);
    const floor = hex(COLORS.floor),
      dark = hex(COLORS.floorDark),
      edge = hex(COLORS.edge);
    const z = (y: number) => -y;
    g.color(shade(dark, 0.8)).box(-TRACK_HALF, -1.2, z(TRACK_LENGTH + 2), TRACK_HALF, -0.05, z(-14), 0);
    for (let y = -14; y < TRACK_LENGTH; y += 4) {
      g.color(Math.round(y / 4) % 2 ? floor : dark).rectY(-TRACK_HALF, z(y + 4), TRACK_HALF, z(y), 0);
    }
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -TRACK_HALF - 0.5 : TRACK_HALF;
      g.color(edge).box(x0, -1.3, z(TRACK_LENGTH), x0 + 0.5, 0.35, z(-14), 0);
      for (let y = 6; y < TRACK_LENGTH - 24; y += 24) {
        // Piers in the water, and flags along the rail.
        g.color(shade(dark, 0.7)).prism(s * (TRACK_HALF - 1), z(y), -7, -1.2, 0.7, 0.6, 8, {});
        g.color([250, 250, 250]).prism(s * (TRACK_HALF + 0.25), z(y + 12), 0.3, 3.4, 0.07, 0.06, 6, {});
        const c = hex(PALETTE[((y / 6 + (s > 0 ? 3 : 0)) % PALETTE.length) | 0]!);
        const x = s * (TRACK_HALF + 0.25);
        g.color(c).tri(x, 3.3, z(y + 12) + 0.02, x, 2.3, z(y + 12) + 0.02, x + 1.3 * s, 2.8, z(y + 12) + 0.02);
        g.tri(x, 2.3, z(y + 12), x, 3.3, z(y + 12), x + 1.3 * s, 2.8, z(y + 12));
      }
    }
    // The start line and the chequered finish.
    g.color([255, 255, 255]).rectY(-TRACK_HALF, z(1.6), TRACK_HALF, z(1.2), 0.02);
    for (let i = 0; i < 14; i++) {
      for (let j = 0; j < 2; j++) {
        g.color((i + j) % 2 ? [40, 40, 48] : [255, 255, 255]);
        g.rectY(-TRACK_HALF + i, z(TRACK_LENGTH - 5 + j), -TRACK_HALF + i + 1, z(TRACK_LENGTH - 6 + j), 0.02);
      }
    }
    // The ring's base: a drum with pillars round the far side.
    g.color(hex(COLORS.ringOut)).prism(0, z(RING_Y), -7, -0.06, RING_RADIUS * 0.8, RING_RADIUS + 1.2, 40, {});
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const px = Math.cos(a) * (RING_RADIUS + 0.8),
        py = Math.sin(a) * (RING_RADIUS + 0.8);
      if (py < -9) continue;
      g.color(floor).prism(px, z(RING_Y + py), -0.1, 1.5, 0.42, 0.36, 8, {});
      g.color(hex(PALETTE[i % PALETTE.length]!)).prism(px, z(RING_Y + py), 1.5, 2, 0.5, 0.2, 8, {});
    }
    islands(g);
    add(g.build(device), undefined, false);
  }
  const plain = (c: string, k = 0) => {
    const m = new StandardMaterial();
    m.diffuse = lin(c);
    if (k) m.emissive = lin(c, k);
    m.useMetalness = false;
    m.specular = new Color(0.05, 0.05, 0.05);
    m.update();
    return m;
  };
  const disc = (() => {
    const g = new Geo().color([255, 255, 255]);
    const sides = 64;
    const mid = g.vert(0, 0, 0, 0, 1, 0);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      g.vert(Math.cos(a), 0, Math.sin(a), 0, 1, 0);
    }
    for (let i = 0; i < sides; i++) g.tri3(mid, mid + i + 2, mid + i + 1);
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  })();
  const ringBase = add(disc, undefined, false, plain(COLORS.ringOut));
  ringBase.setLocalPosition(0, 0.02, -RING_Y);
  ringBase.setLocalScale(RING_RADIUS + 1.2, 1, RING_RADIUS + 1.2);
  const ringRim = add(disc, undefined, false, plain('#ff5a4d', 0.35));
  const ringFloor = add(disc, undefined, false, plain(COLORS.ring));

  // --- gates ----------------------------------------------------------------------------------------------
  const textures = new Map<string, StandardMaterial>();
  /** A panel's material: its label on a see-through sheet of its colour. */
  function labelMat(text: string, color: string, round = false): StandardMaterial {
    const key = `${text}|${color}|${round}`;
    let m = textures.get(key);
    if (m) return m;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = round ? 256 : 192;
    const g = c.getContext('2d')!;
    g.globalAlpha = round ? 1 : 0.72;
    g.fillStyle = color;
    if (round) {
      g.beginPath();
      g.arc(128, 128, 126, 0, 7);
      g.fill();
    } else g.fillRect(0, 0, 256, 192);
    g.globalAlpha = 1;
    g.font = `900 ${text.length > 3 ? 92 : 112}px ui-rounded, 'SF Pro Rounded', system-ui, 'DejaVu Sans', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(20, 30, 60, 0.35)';
    g.strokeText(text, 128, c.height / 2 + 6);
    g.fillStyle = '#ffffff';
    g.fillText(text, 128, c.height / 2 + 2);
    const tex = new Texture(device, { width: c.width, height: c.height, format: PIXELFORMAT_SRGBA8, mipmaps: true });
    tex.setSource(c);
    m = new StandardMaterial();
    m.useLighting = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(1, 1, 1);
    m.emissiveMap = tex;
    m.opacityMap = tex;
    m.opacityMapChannel = 'a';
    m.blendType = BLEND_NORMAL;
    m.depthWrite = false;
    m.update();
    textures.set(key, m);
    return m;
  }
  const sheet = (() => {
    const g = new Geo().color([255, 255, 255]).rectZ(-0.5, 0, 0.5, 1, 0, 0, 1, 1, 0);
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  })();
  const flat = (() => {
    const g = new Geo().color([255, 255, 255]).rectY(-0.5, -0.5, 0.5, 0.5, 0, false, 0, 1, 1, 0);
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  })();
  const PANEL_H = 2.7;
  const trackRoot = new Entity('track');
  app.root.addChild(trackRoot);
  let gates: { root: Entity; panel: Entity; y: number; w: number; gone: number; taken: boolean }[] = [];
  let saws: { e: Entity; y: number }[] = [];
  let track: Track | null = null;
  const sawMesh = (() => {
    const g = new Geo();
    const steel: RGB = [196, 204, 220];
    g.color(steel).ringZ(0, 0, -0.07, 0.07, 0.25, 0.95, 24).discZ(0, 0, 0.075, 0.95, 24);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const p = (r: number, t: number): [number, number] => [Math.cos(a + t) * r, Math.sin(a + t) * r];
      const [ax, ay] = p(0.93, 0),
        [bx, by] = p(0.93, 0.4),
        [cx, cy] = p(1.22, 0.42);
      g.color(shade(steel, 0.8))
        .tri(ax, ay, 0.06, bx, by, 0.06, cx, cy, 0)
        .tri(bx, by, -0.06, ax, ay, -0.06, cx, cy, 0);
    }
    g.color([255, 76, 76]).discZ(0, 0, 0.09, 0.32, 16);
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  })();

  // --- pads -------------------------------------------------------------------------------------------------
  let padKey = '';
  let pads: { e: Entity; id: number; s: number; on: boolean }[] = [];

  // --- runners: flip-books; one instanced draw per colour, look and pose that is on screen ----------------------
  const format = VertexFormat.getDefaultInstancingFormat(device);
  const runnerMat = modelMat.clone();
  // A little light of their own, so a crowd keeps its colour in its own shade.
  runnerMat.emissive = new Color(0.14, 0.14, 0.14);
  runnerMat.emissiveVertexColor = true;
  runnerMat.update();
  /** By slot, then look and pose; made when a runner first needs it. */
  const swarms: (Swarm | undefined)[][] = PALETTE.map(() => []);
  function swarmOf(slot: number, look: number, pose: number): Swarm {
    const row = swarms[slot]!;
    const key = look * POSES + pose;
    let w = row[key];
    if (w) return w;
    const { runner, skin, parts } = LOOKS[look]!;
    const { colors, first } = MODELS.runners[runner]!;
    const crowd = hexRgb(PALETTE[slot]!);
    const dress: Record<string, Rgb> = { Skin: toLinear(hexRgb(skin)) };
    for (const [part, k] of Object.entries(parts)) dress[part] = toLinear(shade(crowd, k) as Rgb);
    const mesh = recolored(app, models.poses[first + pose]!, colors, dress);
    mesh.incRefCount();
    const cap = MAX_DRAWN;
    const data = new Float32Array(cap * 16);
    const vb = new VertexBuffer(device, format, cap, { usage: BUFFER_DYNAMIC, data: data.buffer });
    const mi = new MeshInstance(mesh, runnerMat);
    mi.setInstancing(vb, false);
    mi.instancingCount = 0;
    // The mesh's own bounds say nothing about where its instances are.
    mi.cull = false;
    const e = new Entity('runners');
    e.addComponent('render', { meshInstances: [mi], castShadows: true, receiveShadows: true });
    app.root.addChild(e);
    return (row[key] = w = { mi, vb, data, count: 0, cap });
  }
  const packs = new Map<string, Pack>();
  const flung: Flung[] = [];
  let drawn = 0;

  const m4 = new Mat4();
  const q = new Quat();
  const pos = new Vec3();
  const scl = new Vec3();
  function put(
    slot: number,
    look: number,
    pose: number,
    x: number,
    h: number,
    y: number,
    ex: number,
    ey: number,
    ez: number,
    s: number,
  ) {
    const w = swarmOf(slot % swarms.length, look, pose);
    if (w.count >= w.cap) return;
    q.setFromEulerAngles(ex, ey, ez);
    m4.setTRS(pos.set(x, h, -y), q, scl.set(s, s, s));
    w.data.set(m4.data, w.count * 16);
    w.count++;
    drawn++;
  }

  // --- camera ---------------------------------------------------------------------------------------------------
  const cam = { x: 0, y: 0, dist: 0, h: 14, back: 12.5, ahead: 8 };
  let shakeAmp = 0;
  let time = 0;
  let art: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null = null;
  const world = new Vec3();
  const screen = new Vec3();
  const aspect = () => device.width / Math.max(1, device.height);

  return {
    get drawn() {
      return drawn;
    },
    setTrack(t) {
      track = t;
      for (const g of gates) g.root.destroy();
      for (const s of saws) s.e.destroy();
      gates = t.gates.map((g) => {
        const root = new Entity('gate');
        root.setLocalPosition((g.x0 + g.x1) / 2, 0, -g.y);
        const w = g.x1 - g.x0;
        const color = isGood(g) ? (g.op === 'mul' ? COLORS.mul : COLORS.add) : COLORS.bad;
        const f = new Geo().color(shade(hex(color), 0.92));
        f.prism(-w / 2 + 0.1, 0, 0, PANEL_H + 0.15, 0.1, 0.1, 6, {}).prism(
          w / 2 - 0.1,
          0,
          0,
          PANEL_H + 0.15,
          0.1,
          0.1,
          6,
          {},
        );
        f.box(-w / 2 + 0.1, PANEL_H, -0.09, w / 2 - 0.1, PANEL_H + 0.18, 0.09, 0);
        add(f.build(device), root);
        const panel = add(sheet, root, false, labelMat(gateLabel(g), color));
        panel.setLocalScale(w - 0.25, PANEL_H, 1);
        trackRoot.addChild(root);
        return { root, panel, y: g.y, w, gone: 0, taken: false };
      });
      saws = t.saws.map((s) => {
        const slot = new Geo()
          .color([70, 74, 90])
          .rectY(s.x - s.amp - 1, -s.y - 0.16, s.x + s.amp + 1, -s.y + 0.16, 0.025);
        const groove = add(slot.build(device), trackRoot, false);
        const e = add(sawMesh, trackRoot);
        e.on('destroy', () => groove.destroy());
        return { e, y: s.y };
      });
    },
    setTaken(taken) {
      gates.forEach((g, i) => {
        const was = g.taken;
        g.taken = taken[i] !== undefined && taken[i] !== '.';
        if (!g.taken && was) g.gone = 0;
      });
    },
    setOrbs(orbs, mask) {
      const key = orbs.map((o) => `${o.x.toFixed(2)}`).join();
      if (key !== padKey) {
        padKey = key;
        for (const p of pads) p.e.destroy();
        pads = orbs.map((o) => {
          const e = add(flat, undefined, false, labelMat(`+${o.v}`, COLORS.add, true));
          e.setLocalPosition(o.x, 0.1, -o.y);
          e.enabled = false;
          return { e, id: o.id, s: 0, on: false };
        });
      }
      for (const p of pads) p.on = (mask & (1 << p.id)) !== 0;
    },
    setCrowd(id, v) {
      let p = packs.get(id);
      if (!p) {
        packs.set(id, (p = { v, runners: [], facing: 0, seen: false }));
        // Their colours for the race are mixed now, on the start line, not in the first steps of the run.
        for (let look = 0; look < LOOKS.length; look++)
          for (let i = 0; i < MODELS.clips.Run.count; i++) swarmOf(v.slot % swarms.length, look, i);
      }
      // A new match puts everyone back on the line: the runners go along instead of streaming across the map.
      if (p.seen && Math.hypot(v.x - p.v.x, v.y - p.v.y) > 12) {
        for (const r of p.runners) {
          r.x += v.x - p.v.x;
          r.y += v.y - p.v.y;
        }
      }
      p.v = v;
      p.seen = true;
    },
    removeCrowd(id) {
      packs.delete(id);
    },
    fling(id, count) {
      const p = packs.get(id);
      if (!p || !effects) return;
      for (let i = 0; i < Math.min(count, 14) && flung.length < MAX_FLUNG; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = p.runners[Math.floor(Math.random() * p.runners.length)];
        flung.push({
          slot: p.v.slot,
          x: r?.x ?? p.v.x,
          y: r?.y ?? p.v.y,
          h: 0.3,
          vx: Math.cos(a) * (2 + Math.random() * 3),
          vy: Math.sin(a) * 2 + p.v.vy * 0.5,
          vh: 5 + Math.random() * 4,
          spin: (Math.random() - 0.5) * 900,
          age: 0,
        });
      }
    },
    setRing(r) {
      ringRim.setLocalPosition(0, 0.035, -RING_Y);
      ringRim.setLocalScale(r + 0.3, 1, r + 0.3);
      ringFloor.setLocalPosition(0, 0.05, -RING_Y);
      ringFloor.setLocalScale(r, 1, r);
    },
    look(x, y, n, dt, snap = false) {
      // On the track: behind and above, looking down the lane. In the ring: higher, drawn towards the middle.
      const t = Math.min(1, Math.max(0, (y - (TRACK_LENGTH - 10)) / 14));
      const s = t * t * (3 - 2 * t);
      const portrait = Math.min(1.35, Math.max(0.8, 0.5 / aspect()));
      const big = Math.min(3.5, crowdRadius(n) * 0.9);
      const want = {
        x: x * (0.72 * (1 - s) + 0.75 * s),
        y: y * (1 - s) + (y * 0.6 + RING_Y * 0.4) * s,
        h: (13 + big) * portrait * (1 - s) + 27 * portrait * s,
        back: (11 + big) * portrait * (1 - s) + 15 * portrait * s,
        ahead: 8 * (1 - s) + 0.5 * s,
      };
      const k = snap ? 1 : 1 - Math.exp(-dt * 7);
      cam.x += (want.x - cam.x) * k;
      cam.y += (want.y - cam.y) * (snap ? 1 : 1 - Math.exp(-dt * 14));
      cam.h += (want.h - cam.h) * k;
      cam.back += (want.back - cam.back) * k;
      cam.ahead += (want.ahead - cam.ahead) * k;
    },
    shake(amount) {
      if (shaking) shakeAmp = Math.min(0.6, Math.max(shakeAmp, amount));
    },
    update(dt, clock) {
      time += dt;
      shakeAmp = Math.max(0, shakeAmp - dt * 1.6);
      if (art) {
        camera.camera!.fov = art.fov;
        camera.setPosition(...art.pos);
        camera.lookAt(...art.at);
      } else {
        const sx = Math.sin(time * 63) * shakeAmp * 0.4,
          sy = Math.cos(time * 57) * shakeAmp * 0.4;
        camera.setPosition(cam.x + sx, cam.h + sy, -(cam.y - cam.back));
        camera.lookAt(cam.x + sx, 0, -(cam.y + cam.ahead));
      }
      // Shadows and gates only matter near what the camera sees.
      const near = cam.y;
      for (const g of gates) {
        if (g.taken) g.gone = Math.min(1, g.gone + dt * 4.5);
        g.root.enabled = art !== null || (g.y > near - 4 && g.y < near + 120);
        g.panel.enabled = g.gone < 1;
        if (g.gone > 0 && g.gone < 1) {
          g.panel.setLocalScale((g.w - 0.25) * (1 + g.gone * 0.15), PANEL_H * (1 - g.gone), 1);
        } else if (g.gone === 0) g.panel.setLocalScale(g.w - 0.25, PANEL_H, 1);
      }
      saws.forEach((s, i) => {
        s.e.setLocalPosition(sawX(track!.saws[i]!, clock), 0.35, -s.y);
        s.e.setLocalEulerAngles(0, 0, -time * 720);
      });
      for (const p of pads) {
        p.s += ((p.on ? 1 : 0) - p.s) * (1 - Math.exp(-dt * 12));
        p.e.enabled = p.s > 0.02;
        const k = p.s * (2.1 + Math.sin(time * 6 + p.id) * 0.12);
        p.e.setLocalScale(k, 1, k);
      }

      // Runners: each heads for its place in a sunflower pattern round the crowd's middle, a little late.
      drawn = 0;
      for (const w of swarms) for (const s of w) if (s) s.count = 0;
      for (const p of packs.values()) {
        const { v, runners } = p;
        const want = Math.min(MAX_DRAWN, v.n);
        const radius = crowdRadius(v.n);
        const speed = Math.hypot(v.vx, v.vy);
        while (runners.length < want) {
          const a = Math.random() * 6.28;
          const from = runners.length === 0 ? 0 : radius * 0.6;
          runners.push({ x: v.x + Math.cos(a) * from, y: v.y + Math.sin(a) * from, s: 0 });
        }
        if (runners.length > want) runners.length = want;
        const face = speed > 0.6 ? Math.atan2(-v.vx, v.vy) : p.facing;
        let turn = face - p.facing;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        p.facing += turn * (1 - Math.exp(-dt * 10));
        const deg = (p.facing * 180) / Math.PI + 180;
        const step = (radius - 0.12) / Math.sqrt(Math.max(1, want));
        const wobble = v.clashing && effects ? 0.35 : 0.05;
        for (let i = 0; i < runners.length; i++) {
          const r = runners[i]!;
          const a = i * 2.39996;
          const d = i === 0 ? 0 : step * Math.sqrt(i + 0.4);
          const tx = v.x + Math.cos(a) * d + Math.sin(time * 9 + i * 1.7) * wobble,
            ty = v.y + Math.sin(a) * d + Math.cos(time * 8 + i * 2.3) * wobble;
          const k = 1 - Math.exp(-dt * (13 - Math.min(6, d * 1.6)));
          // Carried along at the crowd's speed, so nobody trails behind on the straight.
          r.x += v.vx * dt;
          r.y += v.vy * dt;
          r.x += (tx - r.x) * k;
          r.y += (ty - r.y) * k;
          r.s = Math.min(1, r.s + dt * 5);
          // Nobody in step: a crowd, not a parade.
          const phase = i * 0.377;
          const clip = v.cheering ? 'Victory' : v.clashing ? 'Punch' : speed > 0.6 ? 'Run' : 'Idle';
          const pose = poseAt(clip, phase + time * (clip === 'Run' ? 1.5 : clip === 'Punch' ? 1.9 : 0.75));
          const bob = clip === 'Idle' ? Math.abs(Math.sin(time * 3 + i)) * 0.03 : 0;
          const size = (i === 0 ? 1.25 : 0.94) * (r.s < 1 ? 0.3 + r.s * 0.9 - Math.max(0, r.s - 0.8) : 1);
          put(
            v.slot,
            i === 0 ? LEADER : i % LEADER,
            pose,
            r.x,
            bob,
            r.y,
            0,
            deg + (clip === 'Run' ? 0 : Math.sin(i * 12.9) * 50),
            0,
            size,
          );
        }
      }
      for (let i = flung.length - 1; i >= 0; i--) {
        const f = flung[i]!;
        f.age += dt;
        f.vh -= 20 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.h += f.vh * dt;
        if (f.age > 0.95) flung.splice(i, 1);
        else
          put(
            f.slot,
            i % LEADER,
            poseAt('Run', i * 0.3),
            f.x,
            f.h,
            f.y,
            f.age * f.spin,
            f.age * 200,
            0,
            1 - f.age * 0.7,
          );
      }
      for (const w of swarms) {
        for (const s of w) {
          if (!s) continue;
          s.mi.visible = s.count > 0;
          s.mi.instancingCount = s.count;
          if (s.count) s.vb.setData(s.data.buffer as ArrayBuffer);
        }
      }
    },
    anchor(id, out) {
      const p = packs.get(id);
      if (!p || p.v.n <= 0) return false;
      world.set(p.v.x, 1.5, -(p.v.y + crowdRadius(p.v.n) * 0.75));
      camera.camera!.worldToScreen(world, screen);
      const w = device.canvas.clientWidth,
        h = device.canvas.clientHeight;
      if (screen.z <= 0 || screen.x < -40 || screen.x > w + 40 || screen.y < 0 || screen.y > h) return false;
      out.x = screen.x;
      out.y = screen.y;
      return true;
    },
    setQuality(o) {
      sun.light!.castShadows = o.shadows;
      effects = o.effects;
      shaking = o.shake;
      if (!effects) flung.length = 0;
    },
    setArtCamera(c) {
      art = c;
    },
    trim() {
      sun.light!.shadowResolution = 1024;
      flung.length = 0;
    },
  };
}
