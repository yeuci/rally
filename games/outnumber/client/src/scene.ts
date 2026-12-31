import {
  type Application,
  BLEND_NORMAL,
  Color,
  Entity,
  FOG_LINEAR,
  GAMMA_SRGB,
  type Mesh,
  MeshInstance,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Vec3,
} from 'playcanvas';
import { ARENA_HALF, BLOCKS, PALETTE, radiusOf, speedOf } from '@rally/game-outnumber-server';
import { Geo, hex, mix, shade, type RGB } from './geo.ts';

const COLORS = {
  sky: '#8fd3f0',
  flip: '#5b3fa8',
  floor: '#f6efdf',
  floorDark: '#eae0ca',
  border: '#ff8a5c',
  /** Strays by kind: small, middling, guards. */
  strays: ['#fdf6ea', '#c9b3ff', '#4a4660'],
} as const;
const BRICKS = ['#ff7a70', '#5aa9ff', '#ffc94d', '#54cf95'] as const;
const MAX_BITS = 48;
/** How far from the middle the camera goes. */
const CAM_X = 17,
  CAM_Y = 12.5;

const lin = (h: string, k = 1) => {
  const c = hex(h);
  return new Color((c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k);
};

export interface CreatureView {
  x: number;
  y: number;
  n: number;
  /** Colour: a player's slot, or 100 + a stray's kind. */
  look: number;
  /** Heading in radians, or null to face where it moves. */
  dir: number | null;
  dashing: boolean;
  /** Just back in: nobody can bite it. */
  ghost: boolean;
}

export interface ArenaScene {
  setCreature(id: string, v: CreatureView): void;
  removeCreature(id: string): void;
  /** It just ate something: a gulp. */
  gulp(id: string): void;
  /** Something was eaten here. */
  burst(x: number, y: number, look: number, big: boolean): void;
  /** 0 → 1 as everything flips. */
  setFlip(on: boolean): void;
  look(x: number, y: number, n: number, dt: number, snap?: boolean): void;
  shake(amount: number): void;
  update(dt: number): void;
  /** CSS px just above a creature. False when off screen. */
  anchor(id: string, out: { x: number; y: number }): boolean;
  setQuality(q: { shadows: boolean; effects: boolean; shake: boolean }): void;
  /** Dev only (store art): a fixed camera, or null. */
  setArtCamera(cam: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null): void;
  trim(): void;
  readonly drawn: number;
}

interface Creature {
  v: CreatureView;
  root: Entity;
  body: Entity;
  feet: [Entity, Entity];
  look: number;
  /** Radius drawn, easing to the number's. */
  r: number;
  yaw: number;
  step: number;
  speed: number;
  gulp: number;
  born: number;
}

export function createArenaScene(app: Application, opts: { shadows?: boolean; effects?: boolean } = {}): ArenaScene {
  const device = app.graphicsDevice;
  let effects = opts.effects ?? true;
  let shaking = true;
  const ambient = new Color(0.62, 0.63, 0.68);
  const ambientFlip = new Color(0.52, 0.36, 0.78);
  app.scene.ambientLight = ambient.clone();

  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: lin(COLORS.sky),
    fov: 50,
    nearClip: 1,
    farClip: 140,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  app.scene.fog.type = FOG_LINEAR;
  app.scene.fog.color = lin(COLORS.sky);
  app.scene.fog.start = 55;
  app.scene.fog.end = 110;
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
  sun.setEulerAngles(50, 32, 0);
  app.root.addChild(sun);

  const material = (color: string | null, k = 0, alpha = 1) => {
    const m = new StandardMaterial();
    if (color) {
      m.diffuse = lin(color);
      if (k) m.emissive = lin(color, k);
    }
    m.diffuseVertexColor = true;
    // Read by the shader generator, missing from the engine's typings (as in games/fold).
    (m as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
    m.useMetalness = false;
    m.specular = new Color(0.06, 0.06, 0.06);
    m.gloss = 0.3;
    if (alpha < 1) {
      m.opacity = alpha;
      m.blendType = BLEND_NORMAL;
      m.depthWrite = false;
    }
    m.update();
    return m;
  };
  const vertexMat = material(null);
  const add = (mesh: Mesh | null, parent: Entity, mat = vertexMat, shadows = true): Entity => {
    const e = new Entity('mesh');
    e.addComponent('render', {
      meshInstances: mesh ? [new MeshInstance(mesh, mat)] : [],
      castShadows: shadows,
      receiveShadows: true,
    });
    parent.addChild(e);
    return e;
  };
  const world = app.root as Entity;

  // --- the arena: a tiled floor in a frame, toy bricks with studs -------------------------------------------
  {
    const H = ARENA_HALF;
    const g = new Geo();
    g.color(hex(COLORS.sky)).rectY(-150, -150, 150, 150, -3);
    const light = hex(COLORS.floor),
      dark = hex(COLORS.floorDark);
    const tile = 4;
    for (let i = 0; i < (H * 2) / tile; i++) {
      for (let j = 0; j < (H * 2) / tile; j++) {
        g.color((i + j) % 2 ? light : dark);
        g.rectY(-H + i * tile, -H + j * tile, -H + (i + 1) * tile, -H + (j + 1) * tile, 0);
      }
    }
    const rim = hex(COLORS.border);
    g.color(rim);
    const faces = { top: shade(rim, 1.12) };
    g.box(-H - 1, -3, -H - 1, H + 1, 0.9, -H, 0, faces).box(-H - 1, -3, H, H + 1, 0.9, H + 1, 0, faces);
    g.box(-H - 1, -3, -H, -H, 0.9, H, 0, faces).box(H, -3, -H, H + 1, 0.9, H, 0, faces);
    BLOCKS.forEach((b, i) => {
      const c = hex(BRICKS[i % BRICKS.length]!);
      const z = -b.y;
      g.color(c).box(b.x - b.hw, 0, z - b.hh, b.x + b.hw, 1.25, z + b.hh, 0, { top: shade(c, 1.1) });
      const nx = Math.max(1, Math.round((b.hw * 2) / 1.5)),
        nz = Math.max(1, Math.round((b.hh * 2) / 1.5));
      for (let u = 0; u < nx; u++) {
        for (let v = 0; v < nz; v++) {
          const sx = b.x + ((u + 0.5) / nx - 0.5) * b.hw * 2,
            sz = z + ((v + 0.5) / nz - 0.5) * b.hh * 2;
          // Where two bricks meet in a corner, only the later one has studs.
          if (BLOCKS.some((o, k) => k > i && Math.abs(sx - o.x) < o.hw + 0.4 && Math.abs(-sz - o.y) < o.hh + 0.4))
            continue;
          g.color(shade(c, 1.06)).prism(sx, sz, 1.25, 1.45, 0.4, 0.4, 14, { top: true });
        }
      }
    });
    add(g.build(device), world);
  }

  // --- creatures: one body shape, a foot, faces; colours are materials ----------------------------------------
  const keep = (g: Geo): Mesh => {
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  };
  const WHITE: RGB = [255, 255, 255];
  /** A bean of radius 1, lathed with smooth normals; white, the material brings the colour. */
  const bodyMesh = (ears: boolean): Mesh => {
    const g = new Geo();
    const profile = [
      [0.18, 0.5],
      [0.26, 0.74],
      [0.46, 0.91],
      [0.75, 0.99],
      [1.08, 0.96],
      [1.38, 0.86],
      [1.62, 0.68],
      [1.8, 0.43],
      [1.89, 0.18],
      [1.91, 0.001],
    ] as const;
    const SIDES = 28;
    const rows = profile.map(([y, r], k) => {
      const a = profile[Math.max(0, k - 1)]!,
        b = profile[Math.min(profile.length - 1, k + 1)]!;
      const dy = b[0] - a[0],
        dr = b[1] - a[1];
      const l = Math.hypot(dy, dr);
      g.color(mix(shade(WHITE, 0.78), WHITE, Math.min(1, y / 0.9)));
      let first = 0;
      for (let i = 0; i <= SIDES; i++) {
        const t = (i / SIDES) * Math.PI * 2;
        const v = g.vert(Math.cos(t) * r, y, Math.sin(t) * r, (Math.cos(t) * dy) / l, -dr / l, (Math.sin(t) * dy) / l);
        if (i === 0) first = v;
      }
      return first;
    });
    for (let k = 0; k + 1 < rows.length; k++) {
      for (let i = 0; i < SIDES; i++) {
        const a = rows[k]! + i,
          b = rows[k + 1]! + i;
        g.tri3(a, b + 1, a + 1).tri3(a, b, b + 1);
      }
    }
    if (ears) {
      for (const s of [-1, 1]) {
        g.push(-0.1, 1.6, s * 0.42, s * 16, 0, 10).color(shade(WHITE, 0.95));
        g.prism(0, 0, 0, 0.75, 0.2, 0.13, 8, { smooth: true }).prism(0, 0, 0.75, 0.9, 0.13, 0.02, 8, {}).pop();
      }
    }
    return keep(g);
  };
  /** Eyes and mouth in their own colours, looking along +x: each drawn facing +z in its own frame, then turned. */
  const faceMesh = (brows: boolean): Mesh => {
    const g = new Geo();
    for (const s of [-1, 1]) {
      g.push(0.56, 1.5, s * 0.36, -40, 90 - s * 14, 0);
      g.color(WHITE).discZ(0, 0, 0.12, 0.26, 20);
      g.color([32, 30, 48]).discZ(0.03 * s, -0.02, 0.135, 0.145, 16);
      g.color(WHITE).discZ(0.06, 0.05, 0.145, 0.05, 10);
      if (brows)
        g.color([255, 92, 92])
          .push(0, 0.2, 0.15, 0, 0, s * 24)
          .box(-0.26, 0, 0, 0.26, 0.11, 0.05)
          .pop();
      g.pop();
    }
    g.push(0.88, 1.12, 0, -18, 90, 0).color([70, 30, 52]).discZ(0, 0, 0.09, 0.15, 16).pop();
    return keep(g);
  };
  const bodies = [bodyMesh(false), bodyMesh(true)];
  const faces = [faceMesh(false), faceMesh(true)];
  const footMesh = keep(
    new Geo()
      .color(shade(WHITE, 0.62))
      .prism(0, 0, 0, 0.16, 0.3, 0.32, 10, { smooth: true })
      .prism(0, 0, 0.16, 0.3, 0.32, 0.12, 10, { smooth: true, top: true }),
  );
  const disc = keep(
    (() => {
      const g = new Geo().color(WHITE);
      const mid = g.vert(0, 0, 0, 0, 1, 0);
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        g.vert(Math.cos(a), 0, Math.sin(a), 0, 1, 0);
      }
      for (let i = 0; i < 40; i++) g.tri3(mid, mid + i + 2, mid + i + 1);
      return g;
    })(),
  );
  const mats = new Map<string, StandardMaterial>();
  const colorOf = (look: number) => (look >= 100 ? COLORS.strays[(look - 100) % 3]! : PALETTE[look % PALETTE.length]!);
  const lookMat = (look: number, ghost: boolean) => {
    const key = `${look}/${ghost}`;
    let m = mats.get(key);
    if (!m) mats.set(key, (m = material(colorOf(look), 0.14, ghost ? 0.45 : 1)));
    return m;
  };
  const creatures = new Map<string, Creature>();
  const paint = (c: Creature, ghost: boolean) => {
    const m = lookMat(c.look, ghost);
    for (const e of [c.body, ...c.feet]) e.render!.meshInstances[0]!.material = m;
  };
  // The ring under your own feet.
  const halo = add(disc, world, material('#ffffff', 0.5, 0.75), false);
  halo.enabled = false;

  // --- crumbs ---------------------------------------------------------------------------------------------------
  const cube = keep(new Geo().color(WHITE).box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5));
  const bits = Array.from({ length: MAX_BITS }, () => {
    const e = add(cube, world);
    e.enabled = false;
    return { e, vx: 0, vy: 0, vz: 0, age: 9, life: 1, s: 1 };
  });
  let nextBit = 0;
  const crumb = (x: number, h: number, y: number, look: number, power: number, s: number) => {
    const b = bits[nextBit++ % MAX_BITS]!;
    const a = Math.random() * Math.PI * 2;
    b.e.enabled = true;
    b.e.setLocalPosition(x, h, -y);
    b.e.render!.meshInstances[0]!.material = lookMat(look, false);
    b.vx = Math.cos(a) * power * (0.4 + Math.random());
    b.vz = Math.sin(a) * power * (0.4 + Math.random());
    b.vy = power * (0.8 + Math.random());
    b.age = 0;
    b.life = 0.45 + Math.random() * 0.4;
    b.s = s;
  };

  // --- camera -----------------------------------------------------------------------------------------------------
  const cam = { x: 0, y: 0, zoom: 1 };
  let shakeAmp = 0;
  let time = 0;
  let flip = 0;
  let flipOn = false;
  let art: { pos: [number, number, number]; at: [number, number, number]; fov: number } | null = null;
  const from = new Vec3();
  const screen = new Vec3();
  const skyA = lin(COLORS.sky),
    skyB = lin(COLORS.flip),
    sky = new Color();

  return {
    get drawn() {
      return creatures.size;
    },
    setCreature(id, v) {
      let c = creatures.get(id);
      if (c && c.look !== v.look) {
        c.root.destroy();
        creatures.delete(id);
        c = undefined;
      }
      if (!c) {
        const root = new Entity('creature');
        // Small strays have ears, guards have eyebrows.
        const body = add(bodies[v.look === 100 ? 1 : 0]!, root);
        add(faces[v.look === 102 ? 1 : 0]!, body, vertexMat, false);
        const feet: [Entity, Entity] = [add(footMesh, root), add(footMesh, root)];
        world.addChild(root);
        c = {
          v,
          root,
          body,
          feet,
          look: v.look,
          r: radiusOf(v.n) * 0.3,
          yaw: v.dir ?? Math.random() * 6,
          step: Math.random() * 6,
          speed: 0,
          gulp: 0,
          born: time,
        };
        paint(c, v.ghost);
        creatures.set(id, c);
      } else if (c.v.ghost !== v.ghost) paint(c, v.ghost);
      c.v = { ...v };
    },
    removeCreature(id) {
      creatures.get(id)?.root.destroy();
      creatures.delete(id);
    },
    gulp(id) {
      const c = creatures.get(id);
      if (c) c.gulp = 1;
    },
    burst(x, y, look, big) {
      if (!effects) return;
      for (let i = 0; i < (big ? 18 : 6); i++) crumb(x, 0.6, y, look, big ? 4.6 : 2.8, big ? 0.34 : 0.2);
    },
    setFlip(on) {
      flipOn = on;
    },
    look(x, y, n, dt, snap = false) {
      const k = snap ? 1 : 1 - Math.exp(-dt * 9);
      // Near the frame the view stops short, so the screen is not half full of sky.
      const cx = Math.max(-CAM_X, Math.min(CAM_X, x)),
        cy = Math.max(-CAM_Y, Math.min(CAM_Y, y));
      cam.x += (cx - cam.x) * k;
      cam.y += (cy - cam.y) * k;
      cam.zoom += (0.94 + radiusOf(n) * 0.16 - cam.zoom) * (snap ? 1 : 1 - Math.exp(-dt * 2));
      halo.enabled = !art;
      halo.setLocalPosition(x, 0.02, -y);
      halo.setLocalScale(radiusOf(n) * 1.28, 1, radiusOf(n) * 1.28);
    },
    shake(amount) {
      if (shaking) shakeAmp = Math.min(0.6, Math.max(shakeAmp, amount));
    },
    update(dt) {
      time += dt;
      flip += ((flipOn ? 1 : 0) - flip) * (1 - Math.exp(-dt * 7));
      app.scene.ambientLight.lerp(ambient, ambientFlip, flip);
      sky.lerp(skyA, skyB, flip * 0.8);
      camera.camera!.clearColor = sky;
      app.scene.fog.color = sky;
      sun.light!.intensity = 1.15 - flip * 0.35;

      shakeAmp = Math.max(0, shakeAmp - dt * 1.6);
      if (art) {
        camera.camera!.fov = art.fov;
        camera.setPosition(...art.pos);
        camera.lookAt(...art.at);
      } else {
        // Enough height that about seven units show to either side, whatever the screen's shape.
        const aspect = device.width / Math.max(1, device.height);
        const d = Math.min(34, Math.max(15, 6.8 / (Math.tan((25 * Math.PI) / 180) * aspect))) * cam.zoom;
        const sx = Math.sin(time * 63) * shakeAmp * 0.5,
          sy = Math.cos(time * 57) * shakeAmp * 0.5;
        const x = cam.x + sx,
          z = -cam.y + sy;
        camera.setPosition(x, d * 0.87, z + d * 0.5);
        camera.lookAt(x, 0, z - 0.4);
      }

      for (const c of creatures.values()) {
        const { v } = c;
        const px = c.root.getLocalPosition().x,
          pz = c.root.getLocalPosition().z;
        const fresh = c.born === time - dt || c.speed < 0;
        const moved = fresh ? 0 : Math.hypot(v.x - px, -v.y - pz) / Math.max(1e-3, dt);
        // A jump (respawn, new match) is not a sprint.
        c.speed += ((moved > 30 ? 0 : moved) - c.speed) * (1 - Math.exp(-dt * 14));
        let want = v.dir;
        if (want === null && moved > 0.4 && moved < 30) want = Math.atan2(-(-v.y - pz), v.x - px);
        if (want !== null) {
          const turn = Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw));
          c.yaw += turn * (1 - Math.exp(-dt * 14));
        }
        c.r += (radiusOf(v.n) - c.r) * (1 - Math.exp(-dt * 9));
        c.gulp = Math.max(0, c.gulp - dt * 3.4);
        const pace = Math.min(1.4, c.speed / speedOf(v.n));
        c.step += dt * (3 + pace * 13);
        c.root.setLocalPosition(v.x, 0, -v.y);
        c.root.setLocalEulerAngles(0, (c.yaw * 180) / Math.PI, 0);
        c.root.setLocalScale(c.r, c.r, c.r);
        const bob = Math.abs(Math.sin(c.step)) * 0.16 * pace + Math.sin(time * 3 + c.step) * 0.015;
        const bite = Math.sin(c.gulp * Math.PI) * 0.22;
        const stretch = v.dashing ? 0.28 : 0;
        c.body.setLocalPosition(0, bob, 0);
        c.body.setLocalScale(1 + bite + stretch, 1 + bob * 0.3 + bite * 0.6 - stretch * 0.55, 1 + bite - stretch * 0.3);
        c.body.setLocalEulerAngles(Math.sin(c.step) * 5 * pace, 0, -7 * pace - stretch * 24);
        c.feet.forEach((f, i) => {
          const swing = Math.sin(c.step + i * Math.PI) * 0.36 * pace;
          f.setLocalPosition(swing, Math.max(0, Math.cos(c.step + i * Math.PI)) * 0.18 * pace, i ? 0.4 : -0.4);
        });
        if (v.dashing && effects && Math.random() < dt * 40) crumb(v.x, 0.3, v.y, c.look, 1.2, 0.16);
      }
      for (const b of bits) {
        if (!b.e.enabled) continue;
        b.age += dt;
        if (b.age >= b.life) {
          b.e.enabled = false;
          continue;
        }
        const p = b.e.getLocalPosition();
        b.vy -= 16 * dt;
        const h = p.y + b.vy * dt;
        if (h < 0.1) b.vy = Math.abs(b.vy) * 0.4;
        b.e.setLocalPosition(p.x + b.vx * dt, Math.max(0.1, h), p.z + b.vz * dt);
        const s = b.s * (1 - (b.age / b.life) ** 2);
        b.e.setLocalScale(s, s, s);
        b.e.setLocalEulerAngles(b.age * 500, b.age * 320, 0);
      }
    },
    anchor(id, out) {
      const c = creatures.get(id);
      if (!c) return false;
      from.set(c.v.x, c.r * 2.1, -c.v.y - c.r * 0.8);
      camera.camera!.worldToScreen(from, screen);
      const w = device.canvas.clientWidth,
        h = device.canvas.clientHeight;
      if (screen.z <= 0 || screen.x < -30 || screen.x > w + 30 || screen.y < 0 || screen.y > h + 30) return false;
      out.x = screen.x;
      out.y = screen.y;
      return true;
    },
    setQuality(o) {
      sun.light!.castShadows = o.shadows;
      effects = o.effects;
      shaking = o.shake;
      if (!effects) for (const b of bits) b.e.enabled = false;
    },
    setArtCamera(c) {
      art = c;
    },
    trim() {
      sun.light!.shadowResolution = 1024;
    },
  };
}
