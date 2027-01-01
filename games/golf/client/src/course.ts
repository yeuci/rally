import { bakedMaterial } from '@rally/game-kit';
import { type Hole, type Point, spinnerAngle, walkerAt, heightAt, STEP_HZ } from '@rally/game-golf-server';
import {
  ADDRESS_REPEAT,
  type Application,
  BLEND_ADDITIVEALPHA,
  BLEND_MULTIPLICATIVE,
  BLEND_NORMAL,
  CHUNKAPI_1_57,
  CULLFACE_NONE,
  Color,
  Entity,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  MASK_AFFECT_DYNAMIC,
  MASK_AFFECT_LIGHTMAPPED,
  Mesh,
  MeshInstance,
  PIXELFORMAT_RGBA8,
  type RenderComponent,
  SHADERLANGUAGE_GLSL,
  StandardMaterial,
  Texture,
  Vec2,
  calculateNormals,
} from 'playcanvas';
import { pictureTexture } from '@rally/game-kit';
import { FANS, type HoleAssets, LIGHT_SCALE, MATERIALS, type Models } from './models.ts';

/** One hole and its village on screen: the baked scenery, and what moves in it by itself. */

export interface Course {
  readonly hole: Hole;
  /** `step`: the hole's clock, with a fraction. `lift`: 0…1, somebody's ball is close to the cup. */
  update(dt: number, step: number, lift: number): void;
  /** Something hit the post: it wobbles. */
  wobble(post: number, hard: number): void;
  setQuality(q: { shadows: boolean }): void;
  destroy(): void;
}

/** The grass, with a hole where the cup is. */
const TURF = `
uniform vec3 material_diffuse;
uniform vec3 cup_hole;
void getAlbedo() {
  vec2 off = vPositionW.xz - cup_hole.xy;
  if (dot(off, off) < cup_hole.z) discard;
  dAlbedo = material_diffuse.rgb * {STD_DIFFUSE_TEXTURE_DECODE}(texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_DIFFUSE_TEXTURE_CHANNEL};
}
`;
const WATER_Y = -0.2;

/** What all holes share: made once. */
export interface Kit {
  /** A copy of one of the moving things, by name. */
  thing(name: string): Entity;
  env: Texture;
}

let ripples: Texture | null = null;
/** Small waves as a normal map: a few sines that fit the tile. */
function rippleTexture(app: Application): Texture {
  if (ripples) return ripples;
  const n = 128;
  const waves = Array.from({ length: 14 }, (_, i) => {
    const a = i * 2.4;
    const k = 1 + (i % 5);
    return [Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), i * 1.7, 1 / (k + 1)] as const;
  });
  const t = new Texture(app.graphicsDevice, {
    name: 'ripples',
    width: n,
    height: n,
    format: PIXELFORMAT_RGBA8,
    mipmaps: true,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_REPEAT,
    addressV: ADDRESS_REPEAT,
  });
  const out = t.lock() as Uint8Array;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, phase, amp] of waves) {
        const c = Math.cos(((kx * x + ky * y) / n) * 2 * Math.PI + phase) * amp;
        dx += c * kx;
        dy += c * ky;
      }
      const [a, b] = [dx * 0.09, dy * 0.09];
      const l = Math.hypot(a, b, 1);
      out.set([(a / l) * 127 + 128, (b / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * n + x) * 4);
    }
  t.unlock();
  return (ripples = t);
}

let arrows: Texture | null = null;
function arrowTexture(app: Application): Texture {
  if (arrows) return arrows;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 17;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(26, 88);
  g.lineTo(64, 46);
  g.lineTo(102, 88);
  g.stroke();
  arrows = new Texture(app.graphicsDevice, {
    name: 'arrows',
    width: 128,
    height: 128,
    mipmaps: true,
    anisotropy: 4,
    addressU: ADDRESS_REPEAT,
    addressV: ADDRESS_REPEAT,
  });
  arrows.setSource(c);
  return arrows;
}

const CLOTH_X = 9;
const CLOTH_Y = 3;
/** The flag at the cup: a pole, and a cloth that moves. */
class Flag {
  readonly root = new Entity('flag');
  private readonly mesh: Mesh;
  private readonly at = new Float32Array((CLOTH_X + 1) * (CLOTH_Y + 1) * 3);
  private readonly index: number[] = [];
  private y = 0;

  constructor(app: Application, color: Color) {
    const paint = (c: Color, gloss: number) => {
      const m = new StandardMaterial();
      m.diffuse = c;
      m.gloss = gloss;
      m.useSkybox = false;
      m.ambient = new Color(0.4, 0.4, 0.4);
      m.update();
      return m;
    };
    const pole = new Entity('pole');
    pole.addComponent('render', { type: 'cylinder', castShadows: true, receiveShadows: false });
    pole.render!.material = paint(new Color(0.95, 0.95, 0.92), 0.6);
    pole.render!.meshInstances[0]!.mask = MASK_AFFECT_DYNAMIC;
    pole.setLocalScale(0.055, 2.3, 0.055);
    pole.setLocalPosition(0, 1.15, 0);
    this.root.addChild(pole);
    this.mesh = new Mesh(app.graphicsDevice);
    this.mesh.clear(true, false);
    for (let j = 0; j < CLOTH_Y; j++)
      for (let i = 0; i < CLOTH_X; i++) {
        const a = j * (CLOTH_X + 1) + i;
        const b = a + CLOTH_X + 1;
        this.index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    this.wave(0);
    const m = paint(color, 0.3);
    m.cull = CULLFACE_NONE;
    m.twoSidedLighting = true;
    m.emissive = color;
    m.emissiveIntensity = 0.25;
    m.update();
    const cloth = new Entity('cloth');
    const mi = new MeshInstance(this.mesh, m);
    mi.mask = MASK_AFFECT_DYNAMIC;
    mi.cull = false;
    cloth.addComponent('render', { meshInstances: [mi], castShadows: true, receiveShadows: false });
    this.root.addChild(cloth);
  }
  private wave(time: number) {
    const { at } = this;
    let k = 0;
    for (let j = 0; j <= CLOTH_Y; j++)
      for (let i = 0; i <= CLOTH_X; i++) {
        const u = i / CLOTH_X;
        const v = j / CLOTH_Y;
        // A pennant: it gets narrower towards the end.
        const half = 0.29 * (1 - 0.85 * u);
        at[k++] = 0.03 + u * 0.98;
        at[k++] = 1.96 + half * (1 - 2 * v) - u * 0.06;
        at[k++] = Math.sin(time * 6.5 - u * 6.2 + v * 0.5) * 0.13 * u;
      }
    this.mesh.setPositions(at);
    this.mesh.setNormals(calculateNormals(at as unknown as number[], this.index));
    this.mesh.setIndices(this.index);
    this.mesh.update();
  }
  update(dt: number, time: number, lift: number) {
    this.y += (lift * 1.1 - this.y) * Math.min(1, dt * 7);
    this.root.children[0]!.setLocalPosition(0, 1.15 - 0.3 + this.y, 0);
    this.root.children[1]!.setLocalPosition(0, -0.3 + this.y, 0);
    this.wave(time);
  }
}

export function makeCourse(
  app: Application,
  parent: Entity,
  models: Models,
  assets: HoleAssets,
  hole: Hole,
  cup: Point,
  kit: Kit,
): Course {
  const root = new Entity(`hole-${hole.key}`);
  parent.addChild(root);
  const light = pictureTexture(app, `light-${hole.key}`, assets.light, { clamp: true });
  const pictures = new Map([...models.pictures, ['light', light]]);
  const materials = new Map<string, StandardMaterial>();
  const own: StandardMaterial[] = [];
  const material = (name: string) => {
    let m = materials.get(name);
    if (!m) {
      m = bakedMaterial(name, {
        materials: MATERIALS,
        lightScale: LIGHT_SCALE,
        pictures,
        env: kit.env,
        box: null,
        glow: 2,
      });
      if (name === 'turf') {
        m.shaderChunksVersion = CHUNKAPI_1_57;
        m.getShaderChunks(SHADERLANGUAGE_GLSL).set('diffusePS', TURF);
        m.setParameter('cup_hole', [cup[0], cup[1], 0.31 * 0.31]);
        m.update();
      }
      materials.set(name, m);
    }
    return m;
  };

  const village = assets.village.instantiateRenderEntity({ castShadows: false });
  root.addChild(village);
  const find = (name: string) => village.findByName(name) as Entity | null;
  for (const r of village.findComponents('render') as RenderComponent[]) {
    r.receiveShadows = false;
    for (const mi of r.meshInstances) {
      mi.material = material(mi.material!.name);
      mi.mask = MASK_AFFECT_LIGHTMAPPED;
    }
  }

  // Shadows of what moves, on the grass whose own light is baked: the same mesh again, multiplied over it.
  const catcher = new StandardMaterial();
  catcher.shadowCatcher = true;
  catcher.blendType = BLEND_MULTIPLICATIVE;
  catcher.useSkybox = false;
  catcher.depthWrite = false;
  catcher.diffuse = new Color(0, 0, 0);
  catcher.specular = new Color(0, 0, 0);
  catcher.depthBias = -1;
  catcher.slopeDepthBias = -1;
  catcher.update();
  own.push(catcher);
  const shade = find('green')!.clone() as Entity;
  shade.name = 'shade';
  for (const r of shade.findComponents('render') as RenderComponent[]) {
    r.receiveShadows = true;
    r.castShadows = false;
    for (const mi of r.meshInstances) {
      mi.material = catcher;
      mi.mask = MASK_AFFECT_DYNAMIC;
    }
  }
  root.addChild(shade);

  const put = (e: Entity, x: number, y: number, z: number) => {
    e.setLocalPosition(x, y, z);
    root.addChild(e);
    return e;
  };
  const cupY = heightAt(hole, cup[0], cup[1]);
  const liner = put(kit.thing('cup'), cup[0], cupY, cup[1]);
  for (const r of liner.findComponents('render') as RenderComponent[]) r.castShadows = false;
  const flag = new Flag(app, new Color().fromString('#e8261c'));
  put(flag.root, cup[0], cupY, cup[1]);

  const posts = hole.posts.map(([x, z], i) => {
    const e = find(`post${i}`)!;
    e.setPosition(x, heightAt(hole, x, z), z);
    return { e, t: 0, hard: 0 };
  });

  // The mill's arms on the grass, and its sails.
  const s = hole.spinner;
  const mill = s ? put(new Entity('mill'), s.x, 0.01, s.z) : null;
  if (s && mill) {
    mill.addChild(kit.thing('hub'));
    for (let i = 0; i < s.arms; i++) {
      const arm = kit.thing('arm');
      arm.setLocalEulerAngles(0, (i * 360) / s.arms, 0);
      mill.addChild(arm);
    }
  }
  const fan = find('fan');
  const axle = FANS[hole.key];
  if (fan && axle) fan.setPosition(axle[0], axle[1], axle[2]);

  const sheep = hole.walkers.map((w) => {
    const e = put(kit.thing('sheep'), w.a[0], 0, w.a[1]);
    e.setLocalScale(1.05, 1.05, 1.05);
    return { w, e, yaw: w.b[0] > w.a[0] ? 90 : -90 };
  });

  // Water, and ducks on it.
  const waters: StandardMaterial[] = [];
  const ducks: { e: Entity; x: number; z: number; rx: number; rz: number; phase: number }[] = [];
  const plane = (x: number, y: number, z: number, w: number, d: number, m: StandardMaterial) => {
    const e = new Entity('plane');
    e.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
    e.render!.material = m;
    e.render!.meshInstances[0]!.mask = MASK_AFFECT_DYNAMIC;
    e.setLocalScale(w, 1, d);
    return put(e, x, y, z);
  };
  for (const [x, z, w, d] of hole.water) {
    const m = new StandardMaterial();
    m.diffuse = new Color(0.1, 0.42, 0.5);
    m.useMetalness = true;
    m.metalness = 0;
    m.gloss = 0.93;
    m.normalMap = rippleTexture(app);
    m.normalMapTiling = new Vec2(w / 3.4, d / 3.4);
    m.bumpiness = 0.5;
    m.envAtlas = kit.env;
    m.useSkybox = false;
    m.opacity = 0.62;
    m.blendType = BLEND_NORMAL;
    m.depthWrite = false;
    m.update();
    waters.push(m);
    plane(x, WATER_Y, z, w, d, m);
    for (const side of [-1, 1]) {
      const wide = (w - (hole.bridges[0]?.[2] ?? 0)) / 4;
      ducks.push({
        e: put(kit.thing('duck'), x, WATER_Y, z),
        x: x + side * (w / 2 - wide),
        z: z + side * 0.6,
        rx: wide * 0.42,
        rz: d * 0.27,
        phase: side,
      });
    }
  }

  const belts = hole.belts.map(({ area: [x, z, w, d], push }) => {
    const m = new StandardMaterial();
    m.useLighting = false;
    m.useSkybox = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(1, 0.93, 0.55);
    m.opacityMap = arrowTexture(app);
    m.opacityMapChannel = 'a';
    m.opacityMapTiling = new Vec2(1, Math.round(d / w));
    m.opacity = 0.75;
    m.blendType = BLEND_ADDITIVEALPHA;
    m.depthWrite = false;
    m.update();
    own.push(m);
    plane(x, 0.02, z, w, d, m);
    return { m, speed: Math.hypot(...push) * 0.16 };
  });

  let time = 0;
  return {
    hole,
    update(dt, step, lift) {
      time += dt;
      flag.update(dt, time, lift);
      if (mill && s) mill.setLocalEulerAngles(0, (spinnerAngle(s, step, STEP_HZ) * 180) / Math.PI, 0);
      if (fan && axle) {
        fan.setEulerAngles(0, 0, 0);
        fan.rotate(0, 0, time * -26);
        fan.rotate(0, (axle[3] * 180) / Math.PI, 0);
      }
      for (const a of sheep) {
        const p = walkerAt(a.w, step, STEP_HZ);
        const speed = Math.abs(p.vx) + Math.abs(p.vz);
        if (speed > 0) {
          const want = (Math.atan2(p.vx, p.vz) * 180) / Math.PI;
          let d = (((want - a.yaw) % 360) + 540) % 360;
          d -= 180;
          a.yaw += d * Math.min(1, dt * 9);
        }
        const hop = speed > 0 ? Math.abs(Math.sin(time * 9)) * 0.09 : 0;
        a.e.setLocalPosition(p.x, hop, p.z);
        a.e.setLocalEulerAngles(speed > 0 ? Math.sin(time * 18) * 3 : 0, a.yaw, speed > 0 ? Math.sin(time * 9) * 5 : 0);
      }
      for (const m of waters) {
        m.normalMapOffset = new Vec2((time * 0.022) % 1, (time * 0.035) % 1);
        m.update();
      }
      for (const d of ducks) {
        const a = time * 0.35 * d.phase + d.phase;
        d.e.setLocalPosition(
          d.x + Math.cos(a) * d.rx,
          WATER_Y - 0.02 + Math.sin(time * 2.2 + d.phase) * 0.018,
          d.z + Math.sin(a) * d.rz,
        );
        const [vx, vz] = [-Math.sin(a) * d.rx * d.phase, Math.cos(a) * d.rz * d.phase];
        d.e.setLocalEulerAngles(0, (Math.atan2(vx, vz) * 180) / Math.PI, Math.sin(time * 1.7) * 3);
      }
      for (const b of belts) {
        b.m.opacityMapOffset = new Vec2(0, (((-time * b.speed) % 1) + 1) % 1);
        b.m.update();
      }
      for (const p of posts) {
        if (p.t <= 0) continue;
        p.t = Math.max(0, p.t - dt * 2.4);
        const k = Math.sin(p.t * 22) * 0.14 * p.t * p.hard;
        p.e.setLocalScale(1 - k * 0.6, 1 + k, 1 - k * 0.6);
      }
    },
    wobble(post, hard) {
      const p = posts[post];
      if (!p) return;
      p.t = 1;
      p.hard = Math.min(1.3, 0.35 + hard * 0.12);
    },
    setQuality(q) {
      shade.enabled = q.shadows;
    },
    destroy() {
      root.destroy();
      for (const m of [...materials.values(), ...own, ...waters]) m.destroy();
      light.destroy();
    },
  };
}
