import {
  type Application,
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
import {
  HEIGHT,
  HALF_WIDTH,
  LINE_RADIUS,
  PALETTE,
  STEP_HZ,
  type Board,
  type Stage,
  type Vec2,
} from '@rally/game-nap-server';
import { Geo, hex } from './geo.ts';
import { acorn, backdrop, bee, block, cub, hive, zed } from './meshes.ts';

const SKY = '#bfe7f2';
const MAX_BITS = 60;

const lin = (h: string, k = 1) => {
  const c = hex(h);
  return new Color((c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k);
};

export interface NapScene {
  setStage(key: string, stage: Stage): void;
  /** Your line while you draw it, and where the pen is (null: lifted). */
  setLine(points: readonly Vec2[], slot: number, pen: Vec2 | null): void;
  /** The swarm: this board as it is; `frac` of a step ahead. Null while drawing. */
  setBoard(board: Board | null, slot: number, frac: number): void;
  /** Bits fly where a line was hit, or stars around a sleeper who woke up. */
  burst(x: number, y: number, color: string, count: number): void;
  shake(amount: number): void;
  /** CSS px kept free above and below the paper. */
  setInsets(top: number, bottom: number): void;
  /** The place on the paper under a CSS px. */
  pick(px: number, py: number): Vec2;
  project(x: number, y: number, out: { x: number; y: number }): void;
  update(dt: number): void;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Dev only (store art): the middle of the picture, its height in units, and how far the camera is turned. */
  setArtView(v: { x: number; y: number; height: number; turn?: number; tilt?: number } | null): void;
  trim(): void;
  readonly drawn: number;
}

/** Many copies of one mesh in one draw call. */
interface Batch {
  mi: MeshInstance;
  vb: VertexBuffer;
  data: Float32Array;
  count: number;
  cap: number;
}

export function createNapScene(app: Application, opts: { shadows?: boolean; effects?: boolean } = {}): NapScene {
  const device = app.graphicsDevice;
  const world = app.root as Entity;
  let effects = opts.effects ?? true;
  let shaking = true;

  const FOV = 22;
  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: lin(SKY),
    fov: FOV,
    nearClip: 4,
    farClip: 160,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  world.addChild(camera);
  app.scene.ambientLight = lin('#b9bccb');
  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    color: lin('#fff2dc'),
    intensity: 1.05,
    castShadows: opts.shadows ?? true,
    shadowType: SHADOW_PCF3_32F,
    shadowBias: 0.15,
    normalOffsetBias: 0.04,
    shadowResolution: 2048,
    shadowDistance: 120,
    shadowIntensity: 0.35,
  });
  sun.setEulerAngles(42, 24, 0);
  world.addChild(sun);

  const material = (tune?: (m: StandardMaterial) => void) => {
    const m = new StandardMaterial();
    m.diffuseVertexColor = true;
    // Read by the shader generator, missing from the engine's typings (as in games/fold).
    (m as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
    m.useMetalness = false;
    m.specular = new Color(0.06, 0.06, 0.06);
    m.gloss = 0.35;
    tune?.(m);
    m.update();
    return m;
  };
  const plain = material();
  /** Lit by nothing: the backdrop, the snores. */
  const flat = material((m) => {
    m.useLighting = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(1, 1, 1);
    m.emissiveVertexColor = true;
  });
  const tinted = (color: string, glow = 0.12) =>
    material((m) => {
      m.diffuse = lin(color);
      m.emissive = lin(color, glow);
      m.specular = new Color(0.25, 0.25, 0.25);
      m.gloss = 0.7;
    });
  const add = (mesh: Mesh | null, mat = plain, shadows = true): Entity => {
    const e = new Entity('mesh');
    e.addComponent('render', {
      meshInstances: mesh ? [new MeshInstance(mesh, mat)] : [],
      castShadows: shadows,
      receiveShadows: shadows,
    });
    world.addChild(e);
    return e;
  };
  /** Build once, keep for the page's life. */
  const made = (draw: (g: Geo) => void): Mesh => {
    const g = new Geo();
    draw(g);
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  };
  add(made(backdrop), flat, false);

  const cubMeshes = [made((g) => cub(g, false)), made((g) => cub(g, true))];
  const sleeper = add(cubMeshes[0]!);
  let awakeShown = false;
  const hiveMesh = made(hive);
  let scenery: { parts: Entity[]; mesh: Mesh | null } = { parts: [], mesh: null };
  let stage: Stage | null = null;
  let stageKey = '';

  // --- batches -------------------------------------------------------------------------------------------------
  const format = VertexFormat.getDefaultInstancingFormat(device);
  const batches: Batch[] = [];
  const batch = (mesh: Mesh, mat: StandardMaterial, cap: number, shadows = true): Batch => {
    const data = new Float32Array(cap * 16);
    const vb = new VertexBuffer(device, format, cap, { usage: BUFFER_DYNAMIC, data: data.buffer });
    const mi = new MeshInstance(mesh, mat);
    mi.setInstancing(vb, false);
    mi.instancingCount = 0;
    // The mesh's own bounds say nothing about where its instances are.
    mi.cull = false;
    const e = new Entity('batch');
    e.addComponent('render', { meshInstances: [mi], castShadows: shadows, receiveShadows: shadows });
    world.addChild(e);
    const b = { mi, vb, data, count: 0, cap };
    batches.push(b);
    return b;
  };
  const bees = [
    batch(
      made((g) => bee(g, 0)),
      plain,
      40,
    ),
    batch(
      made((g) => bee(g, 1)),
      plain,
      40,
    ),
  ];
  const nuts = batch(made(acorn), plain, 8);
  const zeds = batch(made(zed), flat, 6, false);
  const white: readonly [number, number, number] = [255, 255, 255];
  // A line: a rod per step and a ball at every joint.
  const rod = made((g) => g.color(white).prism(0, 0, -0.5, 0.5, 1, 1, 12, { smooth: true }));
  const joint = made((g) => {
    const ROWS = 8,
      SIDES = 12;
    g.color(white);
    const at = (j: number, i: number) => {
      const a = (j / ROWS) * Math.PI,
        b = (i / SIDES) * Math.PI * 2;
      const x = Math.sin(a) * Math.cos(b),
        y = Math.cos(a),
        z = Math.sin(a) * Math.sin(b);
      return g.vert(x, y, z, x, y, z);
    };
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= SIDES; i++) at(j, i);
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < SIDES; i++) {
        const a = j * (SIDES + 1) + i,
          b = a + SIDES + 1;
        g.tri3(a, a + 1, b + 1).tri3(a, b + 1, b);
      }
    }
  });
  const inks = PALETTE.map((c) => {
    const m = tinted(c);
    return { rods: batch(rod, m, 130), joints: batch(joint, m, 131) };
  });
  const nib = batch(joint, tinted('#ffffff', 0.4), 2, false);
  const cube = made((g) => g.color(white).box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5));
  const bitBatches = new Map<string, Batch>();
  const bits: { b: Batch; x: number; y: number; vx: number; vy: number; age: number; life: number; s: number }[] = [];

  const m4 = new Mat4();
  const q = new Quat();
  const pos = new Vec3();
  const scl = new Vec3();
  function put(
    b: Batch,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy = sx,
    sz = sx,
  ) {
    if (b.count >= b.cap) return;
    q.setFromEulerAngles(rx, ry, rz);
    m4.setTRS(pos.set(x, y, z), q, scl.set(sx, sy, sz));
    b.data.set(m4.data, b.count * 16);
    b.count++;
  }

  let line: readonly Vec2[] = [];
  let lineSlot = 0;
  let pen: Vec2 | null = null;
  let board: Board | null = null;
  let frac = 0;
  let time = 0;
  let jump = 0;
  let shakeAmp = 0;
  let insetTop = 130,
    insetBottom = 110;
  let art: { x: number; y: number; height: number; turn?: number; tilt?: number } | null = null;
  /** The view: CSS px per unit, and where the paper's origin is on the page. */
  const view = { k: 38, x0: 195, y0: 650, h: 844 };
  const point = new Vec3();
  const screen = new Vec3();

  function layout() {
    const w = device.canvas.clientWidth || 1,
      h = device.canvas.clientHeight || 1;
    const room = Math.max(120, h - insetTop - insetBottom);
    view.k = Math.min(w / (HALF_WIDTH * 2 + 0.3), room / (HEIGHT + 0.2));
    view.x0 = w / 2;
    // The paper stands at the bottom of its space: the ground belongs down there.
    view.y0 = insetTop + room - Math.max(0, (room - HEIGHT * view.k) * 0.5);
    view.h = h;
  }
  layout();

  return {
    get drawn() {
      return board ? board.bees.length : line.length;
    },
    setStage(key, s) {
      if (key === stageKey) return;
      stageKey = key;
      stage = s;
      for (const e of scenery.parts) e.destroy();
      const g = new Geo();
      for (const b of s.boxes) block(g, b.y0 < 0 && b.x1 - b.x0 > 11 ? { ...b, x0: -22, x1: 22, y0: -14 } : widen(b));
      const mesh = g.build(device);
      const parts = [add(mesh)];
      for (const h of s.hives) {
        const e = add(hiveMesh);
        e.setLocalPosition(h.x, h.y, -0.25);
        parts.push(e);
      }
      scenery = { parts, mesh };
      sleeper.setLocalPosition(s.sleeper.x, s.sleeper.y, 0);
      jump = 0;
    },
    setLine(points, slot, at) {
      line = points;
      lineSlot = slot;
      pen = at;
    },
    setBoard(b, slot, f) {
      board = b;
      if (b) lineSlot = slot;
      frac = f;
      const awake = b !== null && !b.asleep;
      if (awake !== awakeShown) {
        awakeShown = awake;
        if (awake) jump = 1;
        sleeper.render!.meshInstances = [new MeshInstance(cubMeshes[awake ? 1 : 0]!, plain)];
      }
    },
    burst(x, y, color, count) {
      if (!effects) return;
      let b = bitBatches.get(color);
      if (!b) bitBatches.set(color, (b = batch(cube, tinted(color, 0.3), MAX_BITS, false)));
      for (let i = 0; i < count && bits.length < MAX_BITS; i++) {
        const a = Math.random() * Math.PI * 2,
          p = 1.5 + Math.random() * 3;
        const life = 0.35 + Math.random() * 0.35;
        bits.push({
          b,
          x,
          y,
          vx: Math.cos(a) * p,
          vy: Math.sin(a) * p + 1.5,
          age: 0,
          life,
          s: 0.09 + Math.random() * 0.12,
        });
      }
    },
    shake(amount) {
      if (shaking) shakeAmp = Math.min(0.5, Math.max(shakeAmp, amount));
    },
    setInsets(top, bottom) {
      insetTop = top;
      insetBottom = bottom;
    },
    pick(px, py) {
      return { x: (px - view.x0) / view.k, y: (view.y0 - py) / view.k };
    },
    project(x, y, out) {
      camera.camera!.worldToScreen(point.set(x, y, 0), screen);
      out.x = screen.x;
      out.y = screen.y;
    },
    update(dt) {
      time += dt;
      layout();
      shakeAmp = Math.max(0, shakeAmp - dt * 1.6);
      // Straight on, so the plane z = 0 is the page scaled by `view.k` (what `pick` relies on).
      const half = Math.tan((FOV * Math.PI) / 360);
      if (art) {
        const d = art.height / 2 / half;
        const turn = ((art.turn ?? 0) * Math.PI) / 180,
          tilt = ((art.tilt ?? 0) * Math.PI) / 180;
        camera.setPosition(
          art.x + Math.sin(turn) * Math.cos(tilt) * d,
          art.y + Math.sin(tilt) * d,
          Math.cos(turn) * Math.cos(tilt) * d,
        );
        camera.lookAt(art.x, art.y, 0);
      } else {
        const d = view.h / view.k / 2 / half;
        const x = Math.sin(time * 63) * shakeAmp * 0.4,
          y = (view.y0 - view.h / 2) / view.k + Math.cos(time * 57) * shakeAmp * 0.4;
        camera.setPosition(x, y, d);
        camera.setEulerAngles(0, 0, 0);
      }

      jump = Math.max(0, jump - dt * 1.4);
      if (stage) {
        const awake = awakeShown;
        const breath = Math.sin(time * 2.2) * 0.022;
        const hop = awake ? Math.abs(Math.sin((1 - jump) * Math.PI * 2)) * jump * 0.9 : 0;
        const wobble = awake ? Math.sin(time * 22) * 5 * (0.35 + jump) : 0;
        sleeper.setLocalPosition(stage.sleeper.x, stage.sleeper.y + hop, 0);
        sleeper.setLocalScale(1 - breath * 0.5, 1 + (awake ? 0 : breath), 1);
        sleeper.setLocalEulerAngles(0, 0, wobble);
      }

      for (const b of batches) b.count = 0;
      if (stage && !awakeShown) {
        for (let i = 0; i < 3; i++) {
          const t = (time * 0.42 + i / 3) % 1;
          const s = Math.sin(t * Math.PI) * (0.45 + t * 0.75);
          put(
            zeds,
            stage.sleeper.x + 0.6 + t * 0.7,
            stage.sleeper.y + 0.55 + t * 1.5,
            0.9,
            0,
            0,
            Math.sin(time * 2 + i) * 12,
            s,
          );
        }
      }
      const ink = inks[lineSlot % inks.length]!;
      const H = frac / STEP_HZ;
      const shape = board ? board.world : line;
      // Between two steps things go on as they were going.
      const w = board ? board.w * H : 0;
      const ox = board ? board.vx * H : 0,
        oy = board ? board.vy * H : 0;
      let px = 0,
        py = 0;
      shape.forEach((p, i) => {
        const rx = board ? p.x - board.x : 0,
          ry = board ? p.y - board.y : 0;
        const x = p.x + ox - ry * w,
          y = p.y + oy + rx * w;
        put(ink.joints, x, y, 0, 0, 0, 0, LINE_RADIUS);
        if (i > 0) {
          const dx = x - px,
            dy = y - py;
          const l = Math.hypot(dx, dy);
          put(
            ink.rods,
            (x + px) / 2,
            (y + py) / 2,
            0,
            0,
            0,
            (Math.atan2(dy, dx) * 180) / Math.PI - 90,
            LINE_RADIUS,
            l,
            LINE_RADIUS,
          );
        }
        px = x;
        py = y;
      });
      if (pen && !board) put(nib, pen.x, pen.y, 0.05, 0, 0, 0, 0.17 + Math.sin(time * 9) * 0.02);
      if (board) {
        board.bees.forEach((b, i) => {
          if (board!.steps < b.from) return;
          const flap = Math.floor(time * 24 + i * 0.7) % 2;
          const left = b.vx < 0;
          const tilt = Math.max(-35, Math.min(35, (Math.atan2(b.vy, Math.abs(b.vx) + 0.6) * 180) / Math.PI));
          // Turned a little towards the camera, so both eyes show.
          put(bees[flap]!, b.x + b.vx * H, b.y + b.vy * H, 0.02, 0, left ? 205 : -25, tilt, 1);
        });
        for (const n of board.nuts) {
          if (board.steps < n.from || n.y < -3) continue;
          put(nuts, n.x + n.vx * H, n.y + n.vy * H, 0, 0, 0, -n.x * 130, 1.06);
        }
      } else if (stage) {
        for (const n of stage.acorns) put(nuts, n.x, n.y, 0, 0, 0, Math.sin(time * 5 + n.x * 9) * 8, 1.06);
        // A scout or two, to show where they will come from.
        stage.hives.forEach((h, i) => {
          for (let k = 0; k < 2; k++) {
            const a = time * (1.7 + k * 0.5) + i * 2 + k * 3;
            const x = h.x + Math.cos(a) * 0.95,
              y = h.y - 0.05 + Math.sin(a * 2) * 0.3;
            put(bees[Math.floor(time * 24 + k) % 2]!, x, y, 0.3, 0, -Math.sin(a) < 0 ? 205 : -25, 0, 1);
          }
        });
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]!;
        b.age += dt;
        if (b.age >= b.life) {
          bits.splice(i, 1);
          continue;
        }
        b.vy -= 9 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        put(b.b, b.x, b.y, 0.4, b.age * 300, 0, b.age * 400, b.s * (1 - (b.age / b.life) ** 2));
      }
      for (const b of batches) {
        b.mi.instancingCount = b.count;
        if (b.count) b.vb.setData(b.data.buffer as ArrayBuffer);
      }
    },
    setQuality(o) {
      sun.light!.castShadows = o.shadows;
      effects = o.effects;
      shaking = o.shake;
      if (!effects) bits.length = 0;
    },
    setArtView(v) {
      art = v;
    },
    trim() {
      sun.light!.shadowResolution = 1024;
      bits.length = 0;
    },
  };
}

/** Blocks that reach the paper's edge go on past it, for wide windows. */
function widen(b: { x0: number; y0: number; x1: number; y1: number }) {
  return { x0: b.x0 <= -5.9 ? -22 : b.x0, x1: b.x1 >= 5.9 ? 22 : b.x1, y0: b.y0 < 0 ? -14 : b.y0, y1: b.y1 };
}
