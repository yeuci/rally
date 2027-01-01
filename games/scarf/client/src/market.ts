import { bakedMaterial } from '@rally/game-kit';
import { SOLIDS } from '@rally/game-scarf-server';
import {
  ADDRESS_CLAMP_TO_EDGE,
  type Application,
  BLEND_ADDITIVE,
  BLEND_MULTIPLICATIVE,
  CULLFACE_NONE,
  Color,
  DITHER_BAYER8,
  Entity,
  MASK_AFFECT_DYNAMIC,
  MASK_AFFECT_LIGHTMAPPED,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  type RenderComponent,
  StandardMaterial,
  Texture,
} from 'playcanvas';
import { LIGHT_SCALE, MATERIALS, type Models } from './models.ts';

/** The market: baked once and for all (scripts/sculpt/market.py), with glowing lamps, falling snow, and a tree that
 * lets one see who is behind it. */

/** How high the star stands, and the lanterns hang. */
const STAR = 4.55;
const LAMP = 3.06;
/** Snow falls in a box this big round whoever is looked at. */
const SNOW = { wide: 22, high: 13, deep: 30, flakes: 260 } as const;

export interface Market {
  /** `x`, `z`: what the camera looks at. `hidden`: how much of somebody is behind the tree, 0 … 1. */
  update(dt: number, x: number, z: number, hidden: number): void;
  setQuality(q: { shadows: boolean; effects: boolean }): void;
}

function soft(app: Application, stops: readonly (readonly [number, number])[]): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, v] of stops) r.addColorStop(at, `rgba(${v * 255},${v * 255},${v * 255},1)`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new Texture(app.graphicsDevice, {
    ...{ name: 'soft', width: 128, height: 128, mipmaps: true },
    ...{ addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE },
  });
  t.setSource(canvas);
  return t;
}
const shining = (picture: Texture, color: Color) => {
  const m = new StandardMaterial();
  m.diffuse = new Color(0, 0, 0);
  m.emissive = color;
  m.emissiveMap = picture;
  m.useLighting = false;
  m.useSkybox = false;
  m.blendType = BLEND_ADDITIVE;
  m.depthWrite = false;
  m.cull = CULLFACE_NONE;
  m.update();
  return m;
};

/** Squares that face a camera looking down at `tilt` (radians), all in one mesh. */
function squares(app: Application, at: readonly { x: number; y: number; z: number; r: number }[], tilt: number): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const [uy, uz] = [Math.cos(tilt), -Math.sin(tilt)];
  for (const { x, y, z, r } of at) {
    const n = positions.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(x + a * r, y + b * r * uy, z + b * r * uz);
      uvs.push(a * 0.5 + 0.5, b * 0.5 + 0.5);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const mesh = new Mesh(app.graphicsDevice);
  mesh.setPositions(positions);
  mesh.setUvs(0, uvs);
  mesh.setIndices(index);
  mesh.update(PRIMITIVE_TRIANGLES);
  return mesh;
}

export function makeMarket(
  app: Application,
  parent: Entity,
  models: Models,
  env: Texture,
  thing: (name: string) => Entity,
  tilt: number,
): Market {
  const root = new Entity('market');
  parent.addChild(root);
  const materials = new Map<string, StandardMaterial>();
  const make = (name: string) =>
    bakedMaterial(name, {
      ...{ materials: MATERIALS, lightScale: LIGHT_SCALE, pictures: models.pictures, env, box: null, glow: 1.7 },
      twoSided: ['cream', 'red', 'green', 'blue', 'plum'],
    });
  const material = (name: string, own = '') => {
    let m = materials.get(name + own);
    if (!m) materials.set(name + own, (m = make(name)));
    return m;
  };
  const room = models.market.instantiateRenderEntity({ castShadows: false });
  root.addChild(room);
  const tree = room.findByName('firtree') as Entity;
  const ofTree = new Set(tree.findComponents('render').flatMap((r) => (r as RenderComponent).meshInstances));
  for (const r of room.findComponents('render') as RenderComponent[]) {
    r.receiveShadows = false;
    for (const mi of r.meshInstances) {
      mi.material = material(mi.material!.name, ofTree.has(mi) ? ' of the tree' : '');
      mi.mask = MASK_AFFECT_LIGHTMAPPED;
    }
  }
  const fading = [...materials].filter(([n]) => n.endsWith('tree')).map(([, m]) => m);

  // Shadows of what moves, on ground whose own light is baked: the same mesh again, multiplied over it.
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
  const shade = room.findByName('ground')!.clone() as Entity;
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

  const star = thing('star');
  star.setLocalPosition(0, STAR, 0);
  star.setLocalScale(1.25, 1.25, 1.25);
  // Its shadow would fall far away from it, and nobody would know whose it is.
  for (const r of star.findComponents('render') as RenderComponent[]) r.castShadows = false;
  root.addChild(star);

  // Light that hangs in the cold air, round the lanterns and the star.
  const show = (mesh: Mesh, m: StandardMaterial) => {
    const e = new Entity('light in the air');
    e.addComponent('render', { meshInstances: [new MeshInstance(mesh, m)], castShadows: false, receiveShadows: false });
    root.addChild(e);
    return e;
  };
  const lamps = SOLIDS.filter((s) => s.kind === 'lamp').map(({ x, z }) => ({ x, y: LAMP, z, r: 1.9 }));
  const halo = soft(app, [
    [0, 0.85],
    [0.08, 0.46],
    [0.25, 0.17],
    [0.55, 0.045],
    [1, 0],
  ]);
  const warm = shining(halo, new Color(1, 0.72, 0.4));
  const halos = show(squares(app, [...lamps, { x: 0, y: STAR, z: 0, r: 1.7 }], tilt), warm);

  // Snow: the same flakes again above themselves, so that they never run out.
  const flakes = [];
  for (let i = 0; i < SNOW.flakes; i++) {
    const r = () => Math.random();
    const f = { x: r() * SNOW.wide, y: r() * SNOW.high, z: r() * SNOW.deep, r: 0.035 + r() * 0.035 };
    flakes.push(f, { ...f, y: f.y + SNOW.high });
  }
  const flake = shining(
    soft(app, [
      [0, 1],
      [0.4, 0.8],
      [1, 0],
    ]),
    new Color(0.8, 0.86, 1),
  );
  const snow = show(squares(app, flakes, tilt), flake);
  // Four of them side by side cover wherever the camera looks; they wander along in whole steps.
  const copies = [snow, ...[1, 2, 3].map(() => snow.clone() as Entity)];
  for (const c of copies.slice(1)) root.addChild(c);

  let time = 0;
  let clear = 1;
  return {
    update(dt, x, z, hidden) {
      time += dt;
      star.setLocalEulerAngles(0, time * 40, 0);
      const glow = 1 + Math.sin(time * 7.3) * 0.02 + Math.sin(time * 11.9) * 0.02;
      warm.emissiveIntensity = glow;
      warm.update();
      const want = 1 - hidden * 0.72;
      if (Math.abs(want - clear) > 0.004) {
        clear += (want - clear) * Math.min(1, dt * 7);
        if (Math.abs(want - clear) <= 0.004) clear = want;
        for (const m of fading) {
          m.opacity = clear;
          m.opacityDither = clear < 0.995 ? DITHER_BAYER8 : 'none';
          m.update();
        }
      }
      const fall = (time * 1.15) % SNOW.high;
      const [sx, sz] = [Math.sin(time * 0.4) * 0.8, Math.cos(time * 0.3) * 0.5];
      const [gx, gz] = [Math.floor(x / SNOW.wide - 0.5), Math.floor(z / SNOW.deep - 0.5)];
      copies.forEach((c, i) =>
        c.setLocalPosition((gx + (i & 1)) * SNOW.wide + sx, -fall, (gz + (i >> 1)) * SNOW.deep + sz),
      );
    },
    setQuality(q) {
      shade.enabled = q.shadows;
      for (const c of copies) c.enabled = q.effects;
      halos.enabled = true;
    },
  };
}
