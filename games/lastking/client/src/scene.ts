import {
  type Application,
  BLEND_ADDITIVE,
  BLEND_NORMAL,
  BUFFER_DYNAMIC,
  Color,
  Entity,
  GAMMA_SRGB,
  Mat4,
  type Mesh,
  MeshInstance,
  Quat,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import { MeshMerger, readMeshData } from '@rally/game-kit';
import { Geo, hex, shade, type RGB } from './geo.ts';
import { createKings, type King } from './kings.ts';
import type { Models } from './models.ts';
import { GATE_Y, GOLD, GRID_H, type KingSim, LAVA, PITCH, type Pin, ROW_H, STONE, WATER } from './sim.ts';

/** One colour per seat. */
export const SEAT_COLORS = ['#ff6b5b', '#4aa3ff', '#ffc23d', '#3fd08f', '#a07cf0', '#ff7fc4'] as const;

/** World size of a grid cell. */
const CELL = 0.1;
const FOV = 24;
/** World units per unit of the torch model. */
const TORCH = 0.3;
/** The light round a torch. */
const LIGHT: RGB = [150, 74, 26];
/** Half the contraption's depth. */
const DEPTH = 0.42;

const COLORS = {
  sky: '#2b2440',
  back: '#5a4b76',
  wall: '#c9b6a0',
  wallTop: '#e8d9c4',
  vaultBack: '#3c3156',
  pin: '#ffd257',
  iron: '#8d93a8',
  hot: '#ff4a2e',
} as const;

const color = (h: string, k = 1) => {
  const c = hex(h);
  return new Color((c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k);
};

export interface HudMargins {
  /** CSS px the HUD needs above and below the board. */
  top: number;
  bottom: number;
}

export interface KingScene {
  /** A new contraption: rebuild the walls and pins. */
  rebuild(sim: KingSim): void;
  /** Per frame. `dt` is game time (0 while paused). */
  sync(sim: KingSim, dt: number): void;
  /** Which pin a tap at CSS px (x, y) means. */
  pick(sim: KingSim, x: number, y: number): Pin | null;
  select(pin: number | null): void;
  pull(pin: Pin): void;
  /** Smoke and a shake where king `k` was. */
  burst(k: number, kind: 'lava' | 'boulder' | 'helmet'): void;
  shake(amount: number): void;
  /** CSS px of the floor under king `k`, for their name tag. */
  tag(k: number, out: { x: number; y: number }): void;
  setMargins(m: HudMargins): void;
  setQuality(q: { shadows: boolean; effects: boolean }): void;
  /** Store art (dev only): closer (`zoom` > 1) and shifted, in cells; null = the game's own framing. */
  setArtView(view: { zoom: number; dx?: number; dy?: number } | null): void;
  trim(): void;
  readonly entityCount: number;
}

interface Swarm {
  mi: MeshInstance;
  vb: VertexBuffer;
  data: Float32Array;
  count: number;
}
const MAX_DROPS = 1400;

/** Everything in the contraption, drawn from the sim's cells. */
export function createKingScene(
  app: Application,
  models: Models,
  opts: { shadows?: boolean; effects?: boolean } = {},
): KingScene {
  const device = app.graphicsDevice;
  app.scene.ambientLight = new Color(0.52, 0.48, 0.62);
  let effects = opts.effects ?? true;

  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: color(COLORS.sky),
    fov: FOV,
    nearClip: 1,
    farClip: 120,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  app.root.addChild(camera);

  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.95, 0.86),
    intensity: 1.25,
    castShadows: opts.shadows ?? true,
    shadowType: SHADOW_PCF3_32F,
    shadowBias: 0.15,
    normalOffsetBias: 0.03,
    shadowResolution: 2048,
    shadowDistance: 60,
    shadowIntensity: 0.45,
  });
  sun.setEulerAngles(38, 24, 0);
  app.root.addChild(sun);

  const world = new Entity('world');
  app.root.addChild(world);

  const materials = new Map<string, StandardMaterial>();
  function mat(c: string, o: { glow?: number; opacity?: number; gloss?: number; key?: string } = {}): StandardMaterial {
    const key = `${c}|${o.glow ?? 0}|${o.opacity ?? 1}|${o.gloss ?? 0.35}|${o.key ?? ''}`;
    let m = materials.get(key);
    if (!m) {
      m = new StandardMaterial();
      m.diffuse = color(c);
      if (o.glow) m.emissive = color(c, o.glow);
      m.useMetalness = false;
      m.specular = new Color(0.16, 0.16, 0.16);
      m.gloss = o.gloss ?? 0.35;
      if (o.opacity !== undefined) {
        m.opacity = o.opacity;
        m.blendType = BLEND_NORMAL;
        m.depthWrite = false;
      }
      m.update();
      materials.set(key, m);
    }
    return m;
  }
  const vertexMat = new StandardMaterial();
  vertexMat.diffuseVertexColor = true;
  // Read by the shader generator, missing from the engine's typings (as in games/fold).
  (vertexMat as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
  vertexMat.useMetalness = false;
  vertexMat.specular = new Color(0.05, 0.05, 0.05);
  vertexMat.gloss = 0.25;
  vertexMat.update();

  function meshEntity(mesh: Mesh | null, material: StandardMaterial, parent: Entity, shadows = true): Entity {
    const e = new Entity('mesh');
    e.addComponent('render', { castShadows: shadows, receiveShadows: true });
    if (mesh) e.render!.meshInstances = [new MeshInstance(mesh, material)];
    e.render!.castShadows = shadows;
    parent.addChild(e);
    return e;
  }
  function prim(
    parent: Entity,
    type: 'sphere' | 'cylinder' | 'box' | 'cone' | 'capsule',
    m: StandardMaterial,
    p: [number, number, number],
    s: [number, number, number],
  ): Entity {
    const e = new Entity(type);
    e.addComponent('render', { type, material: m, castShadows: true, receiveShadows: true });
    e.setLocalPosition(...p);
    e.setLocalScale(...s);
    parent.addChild(e);
    return e;
  }

  // --- the board's frame of reference ---
  let gridW = PITCH * 3 + 1;
  const wx = (cx: number) => (cx - gridW / 2) * CELL;
  const wy = (cy: number) => cy * CELL;

  // --- walls, pins, gates (rebuilt with each contraption) ---
  let walls: Entity | null = null;
  const pinRoot = new Entity('pins');
  world.addChild(pinRoot);
  let pins: { e: Entity; pin: Pin; pulled: number }[] = [];
  let gates: { e: Entity; material: StandardMaterial; open: number }[] = [];
  let selected: number | null = null;
  const glowMat = new StandardMaterial();
  glowMat.diffuse = new Color(0, 0, 0);
  glowMat.emissive = new Color(0.5, 0.4, 0.16);
  glowMat.opacity = 0.2;
  glowMat.blendType = BLEND_ADDITIVE;
  glowMat.depthWrite = false;
  glowMat.useLighting = false;
  glowMat.update();
  const halo = prim(world, 'box', glowMat, [0, 0, 0], [1, 1, 0.02]);
  halo.render!.castShadows = false;
  halo.enabled = false;

  function buildWalls(sim: KingSim) {
    walls?.destroy();
    const b = sim.board;
    const g = new Geo();
    const h = GRID_H + 1;
    // Back wall, darker inside the vaults.
    g.color(hex(COLORS.back)).box(wx(0), wy(GATE_Y), -DEPTH - 0.12, wx(b.w), wy(h), -DEPTH);
    g.color(hex(COLORS.vaultBack)).box(wx(0), wy(0), -DEPTH - 0.12, wx(b.w), wy(GATE_Y), -DEPTH);
    // Brick courses, for scale.
    g.color(shade(hex(COLORS.back), 0.86));
    for (let y = GATE_Y + 4; y < GRID_H; y += 6) {
      for (let x = (Math.floor(y / 6) % 2) * 4; x < b.w; x += 8) {
        g.box(wx(x) + 0.03, wy(y), -DEPTH, wx(Math.min(b.w, x + 6.6)), wy(y + 2.4), -DEPTH + 0.015);
      }
    }
    // Vertical walls: runs of wall cells in a column that are not floors.
    const top = hex(COLORS.wallTop);
    g.color(hex(COLORS.wall));
    const isWall = (x: number, y: number) => {
      if (y >= GRID_H || b.at(x, y) !== 1) return false;
      if (x === 0 || x === b.w - 1) return true;
      // A floor cell has wall on at least one side; a wall column does not (or it is where floors meet it).
      return !pinCell(sim, x, y) && !(y === GATE_Y && x % PITCH !== 0);
    };
    for (let x = 0; x < b.w; x++) {
      let from = -1;
      for (let y = 0; y <= GRID_H; y++) {
        const on = isWall(x, y);
        if (on && from < 0) from = y;
        if (!on && from >= 0) {
          g.box(wx(x) + 0.01, wy(from), -DEPTH, wx(x + 1) - 0.01, wy(y), DEPTH, 0, { top, front: top });
          from = -1;
        }
      }
    }
    // The floor everyone stands on, and battlements over the top corners.
    g.color(hex(COLORS.wall)).box(wx(-1.5), wy(-2.5), -DEPTH - 0.12, wx(b.w + 1.5), wy(0), DEPTH + 0.18, 0, { top });
    for (const x of [-1.2, b.w - 1.6])
      g.box(wx(x), wy(GRID_H), -DEPTH, wx(x + 2.8), wy(GRID_H + 2.6), DEPTH, 0, { top });
    // Each vault in its king's colours: a banner on the back wall.
    sim.players.forEach((_, k) => {
      const seat = hex(SEAT_COLORS[k]!);
      const x = wx(k * PITCH + 6.5),
        z = -DEPTH + 0.02;
      const top = wy(GATE_Y) - 0.1,
        low = 0.42,
        w = 0.27;
      g.color(shade(seat, 0.5)).box(x - w - 0.03, top, z, x + w + 0.03, top + 0.035, z + 0.03);
      g.color(shade(seat, 0.62)).quad(x - w, low, z, x + w, low, z, x + w, top, z, x - w, top, z);
      g.tri(x - w, low, z, x, low - 0.13, z, x, low, z).tri(x, low, z, x, low - 0.13, z, x + w, low, z);
      g.color(shade(seat, 0.8)).rectZ(x - w + 0.05, low, x - w + 0.075, top, z + 0.004);
      g.rectZ(x + w - 0.075, low, x + w - 0.05, top, z + 0.004);
    });
    walls = meshEntity(g.build(device), vertexMat, world);
    buildTorches(sim);
  }

  // --- torches: one on every pillar between the vaults, all in one draw; the flames and their light in two more ---
  const torchMat = new StandardMaterial();
  torchMat.diffuseVertexColor = true;
  torchMat.useMetalness = false;
  torchMat.gloss = 0.2;
  torchMat.specular = new Color(0.04, 0.04, 0.04);
  torchMat.update();
  const flameMat = torchMat.clone();
  flameMat.emissive = new Color(1, 0.42, 0.1);
  flameMat.emissiveVertexColor = false;
  flameMat.update();
  const glowDisc = new StandardMaterial();
  glowDisc.useLighting = false;
  glowDisc.diffuse = new Color(0, 0, 0);
  glowDisc.emissiveVertexColor = true;
  glowDisc.emissive = new Color(1, 1, 1);
  glowDisc.blendType = BLEND_ADDITIVE;
  glowDisc.depthWrite = false;
  glowDisc.update();
  const torchData = readMeshData(models.props.torch);
  const flameData = readMeshData(models.props.flame);
  let torches: Entity | null = null;
  let flames: Entity[] = [];
  function buildTorches(sim: KingSim) {
    torches?.destroy();
    torches = new Entity('torches');
    world.addChild(torches);
    flames = [];
    const wood = new MeshMerger();
    const halo = new Geo();
    const n = 20;
    for (let k = 0; k <= sim.players.length; k++) {
      const x = wx(k * PITCH + 0.5),
        y = 0.66,
        z = DEPTH + 0.02;
      m4.setTRS(pos.set(x, y, z), new Quat().setFromEulerAngles(16, 0, 0), scl.set(TORCH, TORCH, TORCH));
      wood.add(torchData, m4);
      const one = new MeshMerger();
      one.add(flameData, new Mat4().setScale(TORCH, TORCH, TORCH));
      const f = meshEntity(one.build(device), flameMat, torches, false);
      f.setLocalPosition(x, y, z);
      f.setLocalEulerAngles(16, 0, 0);
      flames.push(f);
      // Its light on the stone around it.
      const cy = y + 0.36,
        cz = z + 0.12;
      // Rings that fade out quadratically, so the edge does not show.
      const rings = 5;
      const mid = halo.color(LIGHT).vert(x, cy, cz, 0, 0, 1);
      for (let j = 1; j <= rings; j++) {
        const fade = (1 - j / rings) ** 2;
        halo.color(shade(LIGHT, fade));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2,
            r = (j / rings) * 0.55;
          halo.vert(x + Math.cos(a) * r, cy + Math.sin(a) * r, cz, 0, 0, 1);
        }
      }
      for (let i = 0; i < n; i++) {
        const next = (i + 1) % n;
        halo.tri3(mid, mid + 1 + i, mid + 1 + next);
        for (let j = 0; j < rings - 1; j++) {
          const a = mid + 1 + j * n;
          halo.tri3(a + i, a + n + i, a + n + next).tri3(a + i, a + n + next, a + next);
        }
      }
    }
    meshEntity(wood.build(device), torchMat, torches);
    meshEntity(halo.build(device), glowDisc, torches, false).render!.receiveShadows = false;
  }

  /** A pin: a golden bar across the chamber with a ring to pull on at the front. */
  function buildPins(sim: KingSim) {
    for (const p of pins) p.e.destroy();
    pins = sim.pins.map((pin) => {
      const g = new Geo();
      const half = ((pin.x1 - pin.x0 + 1) / 2) * CELL;
      const gold = hex(COLORS.pin);
      g.color(gold).box(-half, 0.012, -DEPTH, half, CELL - 0.012, DEPTH + 0.03, 0, { top: shade(gold, 1.1) });
      g.color(shade(gold, 0.82)).ringZ(0, 0.05, DEPTH + 0.03, DEPTH + 0.1, 0.055, 0.105, 18);
      const e = meshEntity(g.build(device), vertexMat, pinRoot);
      e.setLocalPosition((wx(pin.x0) + wx(pin.x1 + 1)) / 2, wy(pin.y), 0);
      e.enabled = !pin.pulled;
      return { e, pin, pulled: 0 };
    });
    for (const g of gates) g.e.destroy();
    gates = sim.players.map((_, k) => {
      const material = new StandardMaterial();
      material.useMetalness = false;
      material.diffuse = color(COLORS.iron);
      material.gloss = 0.5;
      material.specular = new Color(0.3, 0.3, 0.3);
      material.update();
      const g = new Geo();
      const half = ((PITCH - 1) / 2) * CELL;
      g.box(-half, 0.01, -DEPTH, half, 0.09, DEPTH + 0.02);
      for (const x of [-0.42, -0.14, 0.14, 0.42]) g.box(x - 0.035, -0.02, -DEPTH, x + 0.035, 0.11, DEPTH + 0.05);
      const e = meshEntity(g.build(device), material, pinRoot);
      e.setLocalPosition(wx(k * PITCH + 1) + half, wy(GATE_Y), 0);
      return { e, material, open: 0 };
    });
  }

  // --- drops: one instanced draw call per kind ---
  const format = VertexFormat.getDefaultInstancingFormat(device);
  // A light octahedral ball: a thousand of the engine's 16×16 spheres would be half a million triangles.
  const ball = (() => {
    const g = new Geo();
    const rings = 5,
      sides = 8;
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) * Math.PI;
      for (let j = 0; j <= sides; j++) {
        const b = (j / sides) * Math.PI * 2;
        const x = Math.sin(a) * Math.cos(b),
          y = Math.cos(a),
          z = Math.sin(a) * Math.sin(b);
        g.vert(x, y, z, x, y, z);
      }
    }
    const n = sides + 1;
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < sides; j++) {
        const a = i * n + j;
        g.tri3(a, a + 1, a + n).tri3(a + 1, a + n + 1, a + n);
      }
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  })();
  function swarm(material: StandardMaterial, shadows: boolean): Swarm {
    const data = new Float32Array(MAX_DROPS * 16);
    const vb = new VertexBuffer(device, format, MAX_DROPS, { usage: BUFFER_DYNAMIC, data: data.buffer });
    const mi = new MeshInstance(ball, material);
    mi.setInstancing(vb, false);
    mi.instancingCount = 0;
    const e = new Entity('drops');
    e.addComponent('render', { meshInstances: [mi], castShadows: shadows, receiveShadows: true });
    world.addChild(e);
    return { mi, vb, data, count: 0 };
  }
  const swarms: Record<number, Swarm> = {
    [LAVA]: swarm(mat('#e83a00', { glow: 0.62 }), false),
    [WATER]: swarm(mat('#3fa9ff', { glow: 0.12, gloss: 0.85 }), true),
    [GOLD]: swarm(mat('#ffc62e', { glow: 0.12, gloss: 0.8 }), true),
    [STONE]: swarm(mat('#9a90a8'), true),
  };
  const smoke = swarm(mat('#efe9f7', { opacity: 0.4 }), false);
  /** Where each drop is drawn: it eases towards its cell, so whole-cell moves look like falling. */
  const px = new Float32Array(65536);
  const py = new Float32Array(65536);
  const seen = new Uint8Array(65536);

  // --- boulders ---
  const boulderMesh = (() => {
    const g = new Geo();
    const c = hex('#8b8296');
    const n = 7;
    const pt = (i: number, j: number): [number, number, number] => {
      const a = (i / n) * Math.PI,
        b = ((j % n) / n) * Math.PI * 2;
      const r = 0.26 * (0.93 + 0.12 * Math.sin(i * 5.1 + (j % n) * 3.7));
      return [Math.sin(a) * Math.cos(b) * r, Math.cos(a) * r, Math.sin(a) * Math.sin(b) * r];
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        g.color(shade(c, 0.85 + 0.25 * Math.abs(Math.sin(i * 2.3 + j * 1.9))));
        const p = pt(i, j),
          q = pt(i, j + 1),
          r = pt(i + 1, j),
          s = pt(i + 1, j + 1);
        if (i > 0) g.tri(...p, ...q, ...r);
        if (i < n - 1) g.tri(...q, ...s, ...r);
      }
    const m = g.build(device)!;
    m.incRefCount();
    return m;
  })();
  const boulders = new Map<number, { e: Entity; x: number; y: number }>();

  // --- kings ---
  const kingsRoot = new Entity('kings');
  world.addChild(kingsRoot);
  let kings: King[] = [];
  const rig = createKings(app, models, vertexMat);

  // --- smoke puffs ---
  const puffs: { x: number; y: number; z: number; vx: number; vy: number; age: number; life: number; r: number }[] = [];
  function puff(x: number, y: number, n: number, speed: number, r: number) {
    if (!effects) return;
    for (let i = 0; i < n && puffs.length < 220; i++) {
      const a = Math.random() * Math.PI * 2;
      puffs.push({
        x: x + (Math.random() - 0.5) * 0.15,
        y,
        z: 0.1 + Math.random() * 0.35,
        vx: Math.cos(a) * speed * Math.random(),
        vy: (0.4 + Math.random()) * speed,
        age: 0,
        life: 0.5 + Math.random() * 0.6,
        r: r * (0.6 + Math.random() * 0.8),
      });
    }
  }

  // --- camera ---
  let margins: HudMargins = { top: 90, bottom: 130 };
  let art: { zoom: number; dx?: number; dy?: number } | null = null;
  let shakeAmp = 0;
  let time = 0;
  let ppu = 100;
  let camY = 0;
  let camX = 0;
  const cssSize = () => {
    const dpr = device.maxPixelRatio || 1;
    return { w: Math.max(1, device.width / dpr), h: Math.max(1, device.height / dpr) };
  };
  function frameCamera() {
    const { w, h } = cssSize();
    const worldW = (gridW + 3.4) * CELL;
    // Below the board: the floor and the name tags.
    const lo = -0.62;
    const hi = (GRID_H + 2.8) * CELL;
    ppu = Math.min(w / worldW, (h - margins.top - margins.bottom) / (hi - lo));
    const free = margins.top + (h - margins.top - margins.bottom) / 2;
    camY = (lo + hi) / 2 + (free - h / 2) / ppu;
    camX = 0;
    if (art) {
      ppu *= art.zoom;
      camY = (lo + hi) / 2 + (art.dy ?? 0) * CELL;
      camX = (art.dx ?? 0) * CELL;
    }
    const dist = h / ppu / 2 / Math.tan((FOV * Math.PI) / 360) + DEPTH;
    const sx = shakeAmp ? Math.sin(time * 61) * shakeAmp : 0;
    const sy = shakeAmp ? Math.cos(time * 53) * shakeAmp : 0;
    camera.setPosition(camX + sx, camY + sy, dist);
    camera.setEulerAngles(0, 0, 0);
  }

  const m4 = new Mat4();
  const q0 = new Quat();
  const pos = new Vec3();
  const scl = new Vec3();
  function put(s: Swarm, x: number, y: number, z: number, r: number) {
    if (s.count >= MAX_DROPS) return;
    m4.setTRS(pos.set(x, y, z), q0, scl.set(r, r, r));
    s.data.set(m4.data, s.count * 16);
    s.count++;
  }
  function flush(s: Swarm) {
    s.mi.instancingCount = s.count;
    if (s.count) s.vb.setData(s.data.buffer as ArrayBuffer);
  }

  const scene: KingScene = {
    get entityCount() {
      return pins.length + gates.length + boulders.size + kings.length * 14 + 12;
    },
    rebuild(sim) {
      gridW = sim.board.w;
      seen.fill(0);
      for (const b of boulders.values()) b.e.destroy();
      boulders.clear();
      buildWalls(sim);
      buildPins(sim);
      if (kings.length !== sim.players.length || sim.round === 1) {
        for (const k of kings) k.destroy();
        kings = sim.players.map((_, i) => rig.make(kingsRoot, i, SEAT_COLORS[i]!));
      }
      kings.forEach((k, i) => k.root.setLocalPosition(wx(i * PITCH + 6.5), 0, 0));
      selected = null;
    },
    select(pin) {
      selected = pin;
    },
    pull(pin) {
      const v = pins[pin.id];
      if (v) v.pulled = 1e-4;
      if (selected === pin.id) selected = null;
    },
    burst(k, kind) {
      const x = wx(k * PITCH + 6.5);
      puff(x, kind === 'helmet' ? 0.6 : 0.3, kind === 'helmet' ? 10 : 34, kind === 'helmet' ? 0.5 : 0.9, 0.09);
      shakeAmp = Math.max(shakeAmp, kind === 'helmet' ? 0.05 : 0.1);
      if (kind === 'helmet') kings[k]?.dent();
      else kings[k]?.fall(kind);
    },
    shake(amount) {
      shakeAmp = Math.min(0.14, Math.max(shakeAmp, amount));
    },
    setMargins(m) {
      margins = m;
    },
    setQuality(q) {
      sun.light!.castShadows = q.shadows;
      effects = q.effects;
      if (!effects) puffs.length = 0;
    },
    setArtView(view) {
      art = view;
    },
    pick(sim, x, y) {
      const { w, h } = cssSize();
      const cx = ((x - w / 2) / ppu + camX) / CELL + gridW / 2;
      const cy = (camY - (y - h / 2) / ppu) / CELL;
      return sim.pinAt(cx, cy);
    },
    tag(k, out) {
      const { w, h } = cssSize();
      out.x = w / 2 + (wx(k * PITCH + 6.5) - camX) * ppu;
      out.y = h / 2 - (wy(-2.8) - camY) * ppu;
    },
    trim() {
      sun.light!.shadowResolution = 1024;
      puffs.length = 0;
    },
    sync(sim, dt) {
      time += dt;
      shakeAmp = Math.max(0, shakeAmp - dt * 0.25);
      frameCamera();
      const b = sim.board;

      // Drops: ease to their cells; a drop seen for the first time appears in place.
      for (const s of Object.values(swarms)) s.count = 0;
      const k = dt > 0 ? 1 - Math.exp(-dt * 26) : 0;
      const jiggle = effects ? 0.012 : 0;
      for (let y = 0; y < b.h; y++) {
        for (let x = 0; x < b.w; x++) {
          const i = y * b.w + x;
          const c = b.cell[i]!;
          const s = swarms[c];
          if (!s) continue;
          const id = b.id[i]!;
          const tx = wx(x + 0.5),
            ty = wy(y + 0.5);
          if (!seen[id]) {
            seen[id] = 1;
            px[id] = tx;
            py[id] = ty;
          } else {
            px[id]! += (tx - px[id]!) * k;
            py[id]! += (ty - py[id]!) * k;
          }
          const layer = (id * 7) % 5;
          const z = (layer - 2) * 0.15;
          const liquid = c === LAVA || c === WATER;
          const r = c === LAVA ? 0.102 : c === WATER ? 0.094 : c === GOLD ? 0.066 : 0.072;
          put(s, px[id]!, py[id]! + (liquid ? Math.sin(time * 5 + id) * jiggle : 0), z, r);
        }
      }
      for (const s of Object.values(swarms)) flush(s);

      // Boulders roll with their sideways travel.
      const alive = new Set<number>();
      for (const o of b.boulders) {
        alive.add(o.id);
        let v = boulders.get(o.id);
        const tx = wx(o.x + 2.5),
          ty = wy(o.y + 2.5);
        if (!v) {
          const e = meshEntity(boulderMesh, vertexMat, world);
          v = { e, x: tx, y: ty };
          boulders.set(o.id, v);
        }
        const dx = (tx - v.x) * k;
        v.x += dx;
        v.y += (ty - v.y) * k;
        v.e.setLocalPosition(v.x, v.y, 0.02);
        v.e.rotateLocal(0, 0, (-dx / 0.25) * 57.3);
      }
      for (const [id, v] of boulders) {
        if (alive.has(id)) continue;
        puff(v.x, v.y, 16, 0.7, 0.07);
        v.e.destroy();
        boulders.delete(id);
      }

      // Pins: a pulled one slides out towards you.
      for (const v of pins) {
        if (v.pulled > 0) {
          v.pulled += dt * 4.5;
          const p = v.e.getLocalPosition();
          v.e.setLocalPosition(p.x, p.y, v.pulled * v.pulled * 2.4);
          if (v.pulled > 1) v.e.enabled = false;
        }
      }
      const sel = selected === null ? null : pins[selected];
      halo.enabled = !!sel && sel.pulled === 0;
      if (sel && halo.enabled) {
        const w = (sel.pin.x1 - sel.pin.x0 + 1) * CELL;
        halo.setLocalPosition((wx(sel.pin.x0) + wx(sel.pin.x1 + 1)) / 2, wy(sel.pin.y + 1 + ROW_H / 2), DEPTH + 0.02);
        halo.setLocalScale(w, ROW_H * CELL, 0.02);
        glowMat.opacity = 0.42 + Math.sin(time * 7) * 0.14;
        glowMat.update();
      }

      // Gates: from iron to red hot as they fill, trembling when they are about to go.
      gates.forEach((g, i) => {
        const open = b.gateOpen[i]!;
        g.open += ((open ? 1 : 0) - g.open) * (dt > 0 ? 1 - Math.exp(-dt * 16) : open ? 1 : 0);
        const strain = sim.strain(i);
        const hot = Math.max(0, (strain - 0.35) / 0.65);
        const a = hex(COLORS.iron),
          c = hex(COLORS.hot);
        g.material.diffuse.set(
          (a[0] + (c[0] - a[0]) * hot) / 255,
          (a[1] + (c[1] - a[1]) * hot) / 255,
          (a[2] + (c[2] - a[2]) * hot) / 255,
        );
        g.material.emissive.set(0.75 * hot * hot, 0.12 * hot * hot, 0.05 * hot * hot);
        g.material.update();
        const p = g.e.getLocalPosition();
        const tremble = strain > 0.72 && effects ? Math.sin(time * 70 + i) * 0.008 * (strain - 0.6) * 4 : 0;
        g.e.setLocalPosition(p.x, wy(GATE_Y) + tremble, 0);
        g.e.setLocalEulerAngles(g.open * 88, 0, 0);
        g.e.enabled = g.open < 0.97;
      });

      // Kings: whoever's turn it is points at the pins; the ones under a groaning gate run for it, on the spot.
      kings.forEach((v, i) => {
        const p = sim.players[i]!;
        // A match that is already further on (nobody told us how this one went).
        if (!p.alive && !v.fallen) v.fall('lava');
        const won = sim.phase === 'over' && sim.winner === i;
        const fear = p.alive ? Math.max(0, sim.strain(i) - 0.6) * 2 : 0;
        const turn = sim.phase === 'aim' && sim.current === i;
        v.mood(won ? 'Win' : fear > 0.15 ? 'Panic' : turn ? 'Point' : 'Idle');
        if (!v.fallen) v.body.setLocalEulerAngles(0, won ? 0 : Math.sin(time * 0.9 + i * 2) * 8, 0);
        v.helmet(p.helmet);
        v.update(dt);
      });

      // Torches flicker.
      flames.forEach((f, i) => {
        const t = time * 9 + i * 2.1;
        f.setLocalScale(1 + Math.sin(t * 1.3) * 0.06, 1 + Math.sin(t) * 0.09 + Math.sin(t * 2.3) * 0.05, 1);
      });

      // Smoke.
      smoke.count = 0;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i]!;
        p.age += dt;
        if (p.age >= p.life) {
          puffs.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const t = p.age / p.life;
        put(smoke, p.x, p.y, p.z + 0.2, p.r * (0.5 + t) * (1 - t * t));
      }
      flush(smoke);
    },
  };
  return scene;
}

function pinCell(sim: KingSim, x: number, y: number): boolean {
  return sim.pins.some((p) => p.y === y && x >= p.x0 && x <= p.x1);
}
