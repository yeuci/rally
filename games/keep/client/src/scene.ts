import {
  type Application,
  BUFFER_DYNAMIC,
  Color,
  Entity,
  FOG_LINEAR,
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
  ENEMIES,
  FIELD_X,
  FIELD_Y,
  KEEP,
  LANES,
  LANE_LENGTH,
  PADS,
  PAD_RADIUS,
  PALETTE,
  laneAt,
} from '@rally/game-keep-server';
import { Geo, hex, shade } from './geo.ts';
import { enemy, hero, keep, pine, structure, type Built } from './meshes.ts';

const MAX_ENEMIES = 80;
const MAX_BITS = 90;
const MAX_SHOTS = 60;

/** Dusk, deep night, dawn: sky, ambient light, sun colour, sun strength. */
const SKY: readonly [string, string, string, number][] = [
  ['#e9b48a', '#9a93a6', '#ffe3c4', 1.0],
  ['#31437f', '#6f7eb0', '#b7c8ff', 0.85],
  ['#2b3a78', '#6c7bb2', '#b9caff', 0.85],
  ['#ffcfae', '#a59dab', '#ffe9cc', 1.1],
];

const lin = (h: string, k = 1) => {
  const c = hex(h);
  return new Color((c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k);
};

export interface HeroView {
  x: number;
  y: number;
  dir: number;
  slot: number;
  moving: boolean;
}
export interface EnemyView {
  id: number;
  kind: number;
  x: number;
  y: number;
  dir: number;
  /** 0–1. */
  hp: number;
  slow: boolean;
  hitting: boolean;
}

export interface KeepScene {
  setHero(id: string, v: HeroView | null): void;
  setEnemies(list: readonly EnemyView[]): void;
  setCoins(list: readonly { x: number; y: number; v: number }[]): void;
  /** What stands on a pad, whether it sells something, and how much of that is paid (0–1). */
  setPad(id: number, level: number, offered: boolean, paid: number, strength: number): void;
  /** An arrow, a ball or a splinter of ice on its way. `to` is asked for every frame. */
  shoot(
    kind: 'arrow' | 'ball' | 'ice',
    from: [number, number, number],
    to: () => [number, number] | null,
    secs: number,
  ): void;
  /** Bits fly: an enemy's colour, stone, or gold. */
  burst(x: number, y: number, what: number | 'stone' | 'gold' | 'ice', count: number, height?: number): void;
  muzzle(pad: number): [number, number, number];
  /** 0 = dusk … 1 = dawn. */
  setNight(t: number): void;
  look(x: number, y: number, dt: number, snap?: boolean): void;
  shake(amount: number): void;
  update(dt: number): void;
  /** CSS px of a place in the world. False when off screen. */
  project(x: number, h: number, y: number, out: { x: number; y: number }): boolean;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Dev only (store art): a fixed camera, or null. */
  setArtCamera(cam: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null): void;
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

export function createKeepScene(app: Application, opts: { shadows?: boolean; effects?: boolean } = {}): KeepScene {
  const device = app.graphicsDevice;
  const world = app.root as Entity;
  let effects = opts.effects ?? true;
  let shaking = true;

  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: lin(SKY[0]![0]),
    fov: 46,
    nearClip: 1,
    farClip: 130,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  app.scene.fog.type = FOG_LINEAR;
  app.scene.fog.start = 42;
  app.scene.fog.end = 85;
  world.addChild(camera);
  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    castShadows: opts.shadows ?? true,
    shadowType: SHADOW_PCF3_32F,
    shadowBias: 0.2,
    normalOffsetBias: 0.04,
    shadowResolution: 2048,
    shadowDistance: 60,
    shadowIntensity: 0.42,
  });
  sun.setEulerAngles(47, 38, 0);
  world.addChild(sun);

  const material = (tune?: (m: StandardMaterial) => void) => {
    const m = new StandardMaterial();
    m.diffuseVertexColor = true;
    // Read by the shader generator, missing from the engine's typings (as in games/fold).
    (m as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
    m.useMetalness = false;
    m.specular = new Color(0.05, 0.05, 0.05);
    m.gloss = 0.25;
    tune?.(m);
    m.update();
    return m;
  };
  const plain = material();
  const flat = (color: string, glow: number) =>
    material((m) => {
      m.diffuse = lin(color);
      m.emissive = lin(color, glow);
    });
  const add = (mesh: Mesh | null, parent: Entity = world, mat = plain, shadows = true): Entity => {
    const e = new Entity('mesh');
    e.addComponent('render', {
      meshInstances: mesh ? [new MeshInstance(mesh, mat)] : [],
      castShadows: shadows,
      receiveShadows: true,
    });
    parent.addChild(e);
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

  // --- the field ---------------------------------------------------------------------------------------------
  {
    const g = new Geo();
    const grass = hex('#86bd62'),
      grassDark = hex('#7bb159');
    g.color(shade(grassDark, 0.92)).rectY(-90, -90, 90, 70, -0.04);
    for (let i = 0; i < 6; i++) {
      for (let j = -4; j < 10; j++) {
        const x = -FIELD_X - 1 + i * 4,
          z = -FIELD_Y - 1 + j * 4;
        g.color((i + j) % 2 ? grass : grassDark).rectY(x, z, x + 4, z + 4, 0);
      }
    }
    // The lanes, trodden into the grass.
    const p = { x: 0, y: 0, dir: 0 };
    LANES.forEach((_, lane) => {
      for (const [w, h, c] of [
        [1.95, 0.01, '#c9a56c'],
        [1.6, 0.02, '#dcbb82'],
      ] as const) {
        g.color(hex(c));
        const len = LANE_LENGTH[lane]!;
        let ax = 0,
          ay = 0,
          bx = 0,
          by = 0;
        for (let s = -14; s <= len; s += 0.5) {
          laneAt(lane, Math.max(0, s), 0, p);
          const y = p.y + (s < 0 ? -s : 0);
          const wide = w * (0.96 + 0.05 * Math.sin(s * 2.1 + lane));
          const nx = -Math.sin(p.dir) * wide,
            ny = Math.cos(p.dir) * wide;
          const lx = p.x + nx,
            ly = y + ny,
            rx = p.x - nx,
            ry = y - ny;
          if (s > -14) g.quad(bx, h, -by, rx, h, -ry, lx, h, -ly, ax, h, -ay);
          ax = lx;
          ay = ly;
          bx = rx;
          by = ry;
        }
      }
    });
    // Woods down both sides, never in front of the camera.
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1;
      const k = Math.floor(i / 2);
      const y = 34 - k * 2.4;
      const x = side * (FIELD_X + 1.8 + ((k * 37) % 10) * 0.42);
      pine(g, x, -y, 0.95 + ((k * 53) % 7) * 0.09, 0.9 + ((k * 29) % 5) * 0.05);
      if (k % 3 === 0) pine(g, x + side * 2.6, -y - 1, 1.3, 0.82);
    }
    for (let i = 0; i < 26; i++) {
      const x = ((i * 73) % 21) - 10,
        y = ((i * 47) % 33) - 15;
      if (LANES.some((_, l) => Math.abs(laneAt(l, Math.max(0, Math.min(LANE_LENGTH[l]!, 19 - y)), 0, p).x - x) < 2.4))
        continue;
      if (Math.hypot(x - KEEP.x, y - KEEP.y) < 4.5) continue;
      g.color(shade(grassDark, 0.85 + (i % 3) * 0.12));
      for (const [dx, dz] of [
        [0, 0],
        [0.18, 0.1],
        [-0.14, 0.14],
      ] as const)
        g.prism(x + dx, -y + dz, 0, 0.3, 0.07, 0.005, 5, {});
    }
    add(g.build(device), world, plain, false);
    add(made(keep)).setLocalPosition(KEEP.x, 0, -KEEP.y);
  }

  // --- pads ----------------------------------------------------------------------------------------------------
  const discMesh = made((g) => {
    g.color([255, 255, 255]);
    const mid = g.vert(0, 0, 0, 0, 1, 0);
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      g.vert(Math.cos(a), 0, Math.sin(a), 0, 1, 0);
    }
    for (let i = 0; i < 36; i++) g.tri3(mid, mid + i + 2, mid + i + 1);
  });
  const rimMat = flat('#ffffff', 0.35),
    padMat = flat('#6d7f94', 0.15),
    paidMat = flat('#ffcb3d', 0.35);
  const shapes = new Map<string, Mesh>();
  const shapeOf = (kind: Built, level: number) => {
    const key = `${kind}${level}`;
    let m = shapes.get(key);
    if (!m) shapes.set(key, (m = made((g) => structure(g, kind, level))));
    return m;
  };
  const pads = PADS.map((p) => {
    const spot = new Entity('pad');
    const rim = add(discMesh, spot, rimMat, false),
      floor = add(discMesh, spot, padMat, false),
      paid = add(discMesh, spot, paidMat, false);
    rim.setLocalPosition(0, 0.03, 0);
    floor.setLocalPosition(0, 0.045, 0);
    paid.setLocalPosition(0, 0.06, 0);
    spot.setLocalPosition(p.x, 0, -p.y);
    world.addChild(spot);
    const built = p.kind === 'keep' ? null : add(shapeOf(p.kind, 0));
    built?.setLocalPosition(p.sx, 0, -p.sy);
    return { p, spot, rim, floor, paid, built, level: 0, pop: 0, share: 0, strength: 1 };
  });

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
  const cold = material((m) => {
    m.diffuse = new Color(0.5, 0.78, 1);
    m.emissive = new Color(0.04, 0.12, 0.26);
  });
  const horde = ENEMIES.map((_, kind) =>
    [1, -1].map((step) => {
      const mesh = made((g) => enemy(g, kind, step));
      return [batch(mesh, plain, MAX_ENEMIES), batch(mesh, cold, MAX_ENEMIES)] as const;
    }),
  );
  const cube = made((g) => g.color([255, 255, 255]).box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5));
  const barBack = batch(cube, flat('#2a2438', 0.4), MAX_ENEMIES + 8, false),
    barFill = batch(cube, flat('#ff5f57', 0.6), MAX_ENEMIES + 8, false),
    wallFill = batch(cube, flat('#7fd36b', 0.6), 8, false);
  const coinBatch = batch(
    made((g) => {
      const gold = hex('#ffcb3d');
      g.color(shade(gold, 0.8)).prism(0, 0, -0.05, 0.05, 0.26, 0.26, 14, {});
      g.color(gold)
        .prism(0, 0, 0.05, 0.051, 0.26, 0.26, 14, { top: true })
        .prism(0, 0, -0.051, -0.05, 0.26, 0.26, 14, { bottom: true });
      g.color(shade(gold, 1.15))
        .prism(0, 0, 0.05, 0.07, 0.15, 0.15, 10, { top: true })
        .prism(0, 0, -0.07, -0.05, 0.15, 0.15, 10, { bottom: true });
    }),
    material((m) => {
      m.emissive = new Color(0.22, 0.15, 0.02);
    }),
    140,
  );
  const shotBatches = {
    arrow: batch(
      made((g) =>
        g
          .color([90, 62, 40])
          .box(-0.42, -0.03, -0.03, 0.3, 0.03, 0.03)
          .color([235, 240, 250])
          .box(0.3, -0.06, -0.06, 0.45, 0.06, 0.06),
      ),
      flat('#ffffff', 0.12),
      MAX_SHOTS,
      false,
    ),
    ball: batch(
      made((g) =>
        g
          .color([52, 54, 70])
          .prism(0, 0, -0.2, 0, 0.1, 0.22, 10, { bottom: true, smooth: true })
          .prism(0, 0, 0, 0.2, 0.22, 0.1, 10, { top: true, smooth: true }),
      ),
      plain,
      24,
    ),
    ice: batch(
      made((g) => g.color([190, 244, 255]).box(-0.3, -0.07, -0.07, 0.3, 0.07, 0.07)),
      flat('#c9f6ff', 0.5),
      24,
      false,
    ),
  };
  const BIT_COLORS = ['#7fc25a', '#ff6a5e', '#9a76d9', '#c4553f', '#e0a24a', '#c9c4bb', '#ffcb3d', '#c9f6ff'];
  const bitBatches = BIT_COLORS.map((c) => batch(cube, flat(c, 0.12), MAX_BITS, false));
  const bitIndex = { stone: 5, gold: 6, ice: 7 };

  const m4 = new Mat4();
  const q = new Quat();
  const q2 = new Quat();
  const UP = new Vec3(0, 1, 0),
    AHEAD = new Vec3(0, 0, 1);
  const pos = new Vec3();
  const scl = new Vec3();
  /** Place one copy: turned to `yaw` (radians), then nose up by `pitch` degrees. */
  function put(b: Batch, x: number, h: number, y: number, yaw: number, pitch: number, sx: number, sy = sx, sz = sx) {
    if (b.count >= b.cap) return;
    q.setFromAxisAngle(UP, (yaw * 180) / Math.PI);
    if (pitch !== 0) q.mul(q2.setFromAxisAngle(AHEAD, pitch));
    m4.setTRS(pos.set(x, h, -y), q, scl.set(sx, sy, sz));
    b.data.set(m4.data, b.count * 16);
    b.count++;
  }

  // --- what moves ----------------------------------------------------------------------------------------------
  const heroMeshes = PALETTE.map((c) => made((g) => hero(g, c)));
  const heroes = new Map<
    string,
    { root: Entity; body: Entity; ring: Entity; v: HeroView; yaw: number; step: number; run: number }
  >();
  let enemies: readonly EnemyView[] = [];
  let coins: readonly { x: number; y: number; v: number }[] = [];
  const shots: {
    kind: 'arrow' | 'ball' | 'ice';
    from: [number, number, number];
    to: () => [number, number] | null;
    at: [number, number];
    age: number;
    life: number;
  }[] = [];
  const bits: {
    c: number;
    x: number;
    h: number;
    y: number;
    vx: number;
    vy: number;
    vh: number;
    age: number;
    life: number;
    s: number;
  }[] = [];

  // --- camera and light ------------------------------------------------------------------------------------------
  const cam = { x: 0, y: -8 };
  let shakeAmp = 0;
  let time = 0;
  let night = 0;
  let nightShown = -1;
  let art: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null = null;
  const point = new Vec3();
  const screen = new Vec3();
  const sky = new Color(),
    ambient = new Color(),
    light = new Color();
  function setSky(t: number) {
    const k = Math.min(0.9999, Math.max(0, t)) * (SKY.length - 1);
    const a = SKY[Math.floor(k)]!,
      b = SKY[Math.floor(k) + 1]!;
    const u = k - Math.floor(k);
    sky.lerp(lin(a[0]), lin(b[0]), u);
    ambient.lerp(lin(a[1]), lin(b[1]), u);
    light.lerp(lin(a[2]), lin(b[2]), u);
    camera.camera!.clearColor = sky;
    app.scene.fog.color = sky;
    app.scene.ambientLight = ambient;
    sun.light!.color = light;
    sun.light!.intensity = a[3] + (b[3] - a[3]) * u;
  }

  return {
    get drawn() {
      return enemies.length;
    },
    setHero(id, v) {
      let h = heroes.get(id);
      if (!v) {
        h?.root.destroy();
        heroes.delete(id);
        return;
      }
      if (!h) {
        const root = new Entity('hero');
        const body = add(heroMeshes[v.slot % heroMeshes.length]!, root);
        const ring = add(discMesh, root, flat(PALETTE[v.slot % PALETTE.length]!, 0.3), false);
        ring.setLocalPosition(0, 0.035, 0);
        ring.setLocalScale(0.62, 1, 0.62);
        world.addChild(root);
        heroes.set(id, (h = { root, body, ring, v, yaw: v.dir, step: 0, run: 0 }));
      }
      h.v = { ...v };
    },
    setEnemies(list) {
      enemies = list;
    },
    setCoins(list) {
      coins = list;
    },
    setPad(id, level, offered, paid, strength) {
      const p = pads[id]!;
      p.spot.enabled = offered;
      p.share = paid;
      p.strength = strength;
      if (level === p.level) return;
      p.level = level;
      p.pop = 1;
      if (p.built && p.p.kind !== 'keep')
        p.built.render!.meshInstances = [new MeshInstance(shapeOf(p.p.kind, level), plain)];
    },
    shoot(kind, from, to, secs) {
      if (shots.length >= MAX_SHOTS) shots.shift();
      shots.push({ kind, from, to, at: to() ?? [from[0], from[2]], age: 0, life: Math.max(0.05, secs) });
    },
    burst(x, y, what, count, height = 0.5) {
      if (!effects) return;
      const c = typeof what === 'number' ? what : bitIndex[what];
      for (let i = 0; i < count && bits.length < MAX_BITS; i++) {
        const a = Math.random() * Math.PI * 2,
          p = 1 + Math.random() * 2.4;
        bits.push({
          c,
          x,
          h: height,
          y,
          vx: Math.cos(a) * p,
          vy: Math.sin(a) * p,
          vh: 2.5 + Math.random() * 3.5,
          age: 0,
          life: 0.4 + Math.random() * 0.35,
          s: 0.12 + Math.random() * 0.14,
        });
      }
    },
    muzzle(id) {
      const p = pads[id]!;
      const h =
        p.p.kind === 'archer'
          ? 1.6 + p.level * 0.4
          : p.p.kind === 'cannon'
            ? 1.1 + p.level * 0.28
            : 1.6 + p.level * 0.3;
      return [p.p.sx, h, p.p.sy];
    },
    setNight(t) {
      night = t;
    },
    look(x, y, dt, snap = false) {
      const k = snap ? 1 : 1 - Math.exp(-dt * 6);
      // Leaning towards the middle, and up the field: that is where they come from.
      cam.x += (Math.max(-4.6, Math.min(4.6, x * 0.72)) - cam.x) * k;
      cam.y += (Math.max(-9.5, Math.min(9, y + 1.6)) - cam.y) * k;
    },
    shake(amount) {
      if (shaking) shakeAmp = Math.min(0.6, Math.max(shakeAmp, amount));
    },
    update(dt) {
      time += dt;
      if (nightShown < 0) nightShown = night;
      nightShown += (night - nightShown) * (1 - Math.exp(-dt * 0.8));
      setSky(nightShown);
      shakeAmp = Math.max(0, shakeAmp - dt * 1.6);
      if (art) {
        camera.camera!.fov = art.fov;
        camera.setPosition(...art.pos);
        camera.lookAt(...art.at);
      } else {
        // About 7.4 units to either side on a phone, whatever its shape; wide windows stop at a sensible height.
        const aspect = device.width / Math.max(1, device.height);
        const d = Math.min(42, Math.max(21, 7.4 / (Math.tan((23 * Math.PI) / 180) * aspect)));
        const sx = Math.sin(time * 63) * shakeAmp * 0.5,
          sy = Math.cos(time * 57) * shakeAmp * 0.5;
        const x = cam.x + sx,
          z = -cam.y + sy;
        camera.setPosition(x, d * 0.82, z + d * 0.57);
        camera.lookAt(x, 0, z);
      }

      for (const h of heroes.values()) {
        const { v } = h;
        const turn = Math.atan2(Math.sin(v.dir - h.yaw), Math.cos(v.dir - h.yaw));
        h.yaw += turn * (1 - Math.exp(-dt * 16));
        h.run += ((v.moving ? 1 : 0) - h.run) * (1 - Math.exp(-dt * 12));
        h.step += dt * (3 + h.run * 13);
        h.root.setLocalPosition(v.x, 0, -v.y);
        const hop = Math.abs(Math.sin(h.step)) * 0.13 * h.run;
        h.body.setLocalPosition(0, hop + 0.02, 0);
        h.body.setLocalEulerAngles(Math.sin(h.step) * 6 * h.run, (h.yaw * 180) / Math.PI, 0);
        h.body.setLocalScale(1, 1 + Math.sin(time * 3) * 0.015, 1);
      }

      for (const b of batches) b.count = 0;
      // Bars lie back towards the camera.
      const TILT = 55;
      const bar = (fill: Batch, x: number, h: number, y: number, w: number, share: number) => {
        q.setFromEulerAngles(-TILT, 0, 0);
        for (const [b, ww, dx, dh, t] of [
          [barBack, w + 0.08, 0, 0, 0.17],
          [fill, w * share, (-w * (1 - share)) / 2, 0.03, 0.1],
        ] as const) {
          if (b.count >= b.cap || ww <= 0) continue;
          m4.setTRS(pos.set(x + dx, h + dh, -y + dh * 0.7), q, scl.set(ww, t, 0.02));
          b.data.set(m4.data, b.count * 16);
          b.count++;
        }
      };
      for (const e of enemies) {
        const k = ENEMIES[e.kind]!;
        const rate = (e.slow ? 0.5 : 1) * k.speed;
        const beat = time * (3 + rate * 3.4) + e.id * 1.7;
        const pose = Math.sin(beat) > 0 ? 0 : 1;
        const hop = e.kind === 3 ? 0 : Math.abs(Math.sin(beat)) * 0.1 * (1 + k.radius);
        // Fighting: they lunge.
        const lunge = e.hitting ? Math.max(0, Math.sin(time * 7 + e.id)) : 0;
        const x = e.x + Math.cos(e.dir) * lunge * 0.22,
          y = e.y + Math.sin(e.dir) * lunge * 0.22;
        put(horde[e.kind]![pose]![e.slow ? 1 : 0], x, hop, y, e.dir, -lunge * 16, 1);
        if (e.hp < 0.995)
          bar(barFill, e.x, k.radius * 2.3 + 0.5, e.y, Math.max(0.7, k.radius * 1.7), Math.max(0.02, e.hp));
      }
      for (const p of pads) {
        if (p.spot.enabled) {
          const near = 1 + Math.sin(time * 4 + p.p.id) * 0.015;
          p.rim.setLocalScale(PAD_RADIUS * near, 1, PAD_RADIUS * near);
          p.floor.setLocalScale(PAD_RADIUS * 0.88, 1, PAD_RADIUS * 0.88);
          const s = Math.sqrt(p.share) * PAD_RADIUS * 0.88;
          p.paid.enabled = s > 0.01;
          p.paid.setLocalScale(Math.max(0.01, s), 1, Math.max(0.01, s));
        }
        p.pop = Math.max(0, p.pop - dt * 3);
        const grow = Math.sin(p.pop * Math.PI) * 0.22;
        p.built?.setLocalScale(1 + grow * 0.6, 1 + grow, 1 + grow * 0.6);
        if (p.p.lane >= 0 && p.level > 0 && p.strength < 0.995) bar(wallFill, p.p.sx, 2.1, p.p.sy, 2.4, p.strength);
      }
      coins.forEach((c, i) => {
        const s = 0.9 + Math.min(0.5, c.v * 0.04);
        put(coinBatch, c.x, 0.42 + Math.sin(time * 4 + i) * 0.07, c.y, time * 2.6 + i, 90, s);
      });
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i]!;
        s.age += dt;
        s.at = s.to() ?? s.at;
        const t = s.age / s.life;
        if (t >= 1) {
          shots.splice(i, 1);
          if (s.kind === 'ball') this.burst(s.at[0], s.at[1], 'stone', 9, 0.2);
          else if (s.kind === 'ice') this.burst(s.at[0], s.at[1], 'ice', 5, 0.4);
          continue;
        }
        const [fx, fh, fy] = s.from;
        const dx = s.at[0] - fx,
          dy = s.at[1] - fy;
        const arc = s.kind === 'ball' ? 1.8 : 0.35;
        const h = fh + (0.5 - fh) * t + Math.sin(t * Math.PI) * arc;
        const slope = 0.5 - fh + Math.cos(t * Math.PI) * Math.PI * arc;
        const pitch = (Math.atan2(slope, Math.max(0.5, Math.hypot(dx, dy))) * 180) / Math.PI;
        put(shotBatches[s.kind], fx + dx * t, h, fy + dy * t, Math.atan2(dy, dx), pitch, 1);
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]!;
        b.age += dt;
        if (b.age >= b.life) {
          bits.splice(i, 1);
          continue;
        }
        b.vh -= 15 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.h = Math.max(0.06, b.h + b.vh * dt);
        put(bitBatches[b.c]!, b.x, b.h, b.y, b.age * 9, b.age * 300, b.s * (1 - (b.age / b.life) ** 2));
      }
      for (const b of batches) {
        b.mi.instancingCount = b.count;
        if (b.count) b.vb.setData(b.data.buffer as ArrayBuffer);
      }
    },
    project(x, h, y, out) {
      camera.camera!.worldToScreen(point.set(x, h, -y), screen);
      out.x = screen.x;
      out.y = screen.y;
      const w = device.canvas.clientWidth,
        ch = device.canvas.clientHeight;
      return screen.z > 0 && screen.x > -40 && screen.x < w + 40 && screen.y > -20 && screen.y < ch + 20;
    },
    setQuality(o) {
      sun.light!.castShadows = o.shadows;
      effects = o.effects;
      shaking = o.shake;
      if (!effects) bits.length = 0;
    },
    setArtCamera(c) {
      art = c;
    },
    trim() {
      sun.light!.shadowResolution = 1024;
      bits.length = 0;
    },
  };
}
