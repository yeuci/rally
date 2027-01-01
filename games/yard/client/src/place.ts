import { type Ground, ISLAND, KERB, type Snow, TURN, VERGE, groundFor, middleOf } from '@rally/game-yard-server';
import { setSeatColor } from '@rally/game-kit';
import {
  ADDRESS_CLAMP_TO_EDGE,
  type Application,
  BLEND_NORMAL,
  CULLFACE_NONE,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  Quat,
  StandardMaterial,
  Texture,
  Vec3,
} from 'playcanvas';
import { Drifts, snowMaterial } from './drifts.ts';
import { Flock } from './flock.ts';
import type { Models } from './models.ts';

/** The cul-de-sac for two to six: lawns and road, houses, fences that give way, firs, and snow that falls. */

/** Houses stand so far beyond the gardens, by their middles. */
const BACK = 3.05;
/** Posts of a fence are a metre wide. */
const POST = 1;
/** Snow falls in a box this big. */
const SNOW = { wide: 26, high: 14, deep: 34, flakes: 330 } as const;
/** Where the smoke comes from: above the middle of a house, by kind. */
const CHIMNEYS = { house: [0.72, 3.2, -0.3], cottage: [-1.08, 2.76, -0.3] } as const;

interface Post {
  x: number;
  z: number;
  /** Degrees. */
  turn: number;
  /** How far it lies, −1 … 1, and how fast it moves. */
  lean: number;
  speed: number;
}

export interface Place {
  readonly drifts: Drifts;
  /** For so many gardens, each in the colour of whoever lives there (null = nobody). */
  build(gardens: number): void;
  paint(garden: number, color: Color | null): void;
  update(dt: number, snow: Snow | null, ploughs: readonly { x: number; z: number }[], storm: boolean): void;
  /** Where there is smoke, above the ground. */
  readonly chimneys: readonly Vec3[];
  setQuality(q: { effects: boolean }): void;
  /** Keep the falling snow before the camera, which looks at this. `turn`: of the street, in degrees. */
  follow(x: number, z: number, tilt: number): void;
}

/** So that what looks to +z looks along (x, z). Degrees. */
export const yawOf = (x: number, z: number) => (Math.atan2(x, z) * 180) / Math.PI;

export function makePlace(
  app: Application,
  world: Entity,
  root: Entity,
  models: Models,
  env: Texture,
  thing: (name: string) => Entity,
): Place {
  const { ground: pictures } = models;
  const device = app.graphicsDevice;
  const earth = (name: string, picture: Texture, bumps: Texture, gloss: number, bumpiness: number) => {
    const m = new StandardMaterial();
    m.name = name;
    m.diffuseMap = picture;
    m.normalMap = bumps;
    m.bumpiness = bumpiness;
    m.useMetalness = true;
    m.metalness = 0;
    m.gloss = gloss;
    m.envAtlas = env;
    m.useSkybox = false;
    m.update();
    return m;
  };
  const lawns = ['#ffffff', '#f2ffd9'].map((tint) => {
    const m = earth('lawn', pictures.grass, pictures['grass-normal'], 0.25, 0.9);
    m.diffuse = new Color().fromString(tint);
    m.update();
    return m;
  });
  const road = earth('road', pictures.road, pictures['road-normal'], 0.55, 0.7);
  const stone = new StandardMaterial();
  stone.name = 'kerb';
  stone.diffuse = new Color(0.7, 0.7, 0.74);
  stone.gloss = 0.3;
  stone.useMetalness = true;
  stone.metalness = 0;
  stone.envAtlas = env;
  stone.useSkybox = false;
  stone.update();
  const white = snowMaterial(pictures['snow-normal'], env);

  /** Rings and slices: `rows` of [distance, height], from angle a to b (radians from +x towards +z). */
  const swept = (
    rows: readonly (readonly [number, number])[],
    a: number,
    b: number,
    scale: number,
    rough = 0,
  ): Mesh => {
    const steps = Math.max(6, Math.ceil(((b - a) / (Math.PI * 2)) * 96));
    const [positions, uvs, index]: [number[], number[], number[]] = [[], [], []];
    for (let i = 0; i <= steps; i++) {
      const t = a + ((b - a) * i) / steps;
      rows.forEach(([r, y], k) => {
        const [x, z] = [Math.cos(t) * r, Math.sin(t) * r];
        // Hills, out of doors.
        const lift =
          rough *
          Math.min(1, Math.max(0, k - 2) / 3) *
          (Math.sin(x * 0.7 + 1) * Math.cos(z * 0.6) + Math.sin(z * 0.31 + x * 0.2));
        positions.push(x, y + lift, z);
        uvs.push(x / scale, z / scale);
        if (i === steps || k === rows.length - 1) return;
        const n = i * rows.length + k;
        const m = n + rows.length;
        index.push(n, m, m + 1, n, m + 1, n + 1);
      });
    }
    // Every face up.
    for (let i = 0; i < index.length; i += 3) {
      const p = (k: number, c: number) => positions[index[i + k]! * 3 + c]!;
      const up = (p(1, 2) - p(0, 2)) * (p(2, 0) - p(0, 0)) - (p(1, 0) - p(0, 0)) * (p(2, 2) - p(0, 2));
      if (up < 0) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    }
    const mesh = new Mesh(device);
    mesh.setPositions(positions);
    mesh.setNormals(smoothNormals(positions, index));
    mesh.setUvs(0, uvs);
    mesh.setIndices(index);
    mesh.update(PRIMITIVE_TRIANGLES);
    return mesh;
  };
  const lay = (parent: Entity, name: string, mesh: Mesh, m: StandardMaterial) => {
    const e = new Entity(name);
    const mi = new MeshInstance(mesh, m);
    mi.mask = MASK_AFFECT_DYNAMIC;
    e.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: true });
    parent.addChild(e);
    return e;
  };

  // --- the same for any number of gardens ---
  const ALL = Math.PI * 2;
  lay(
    world,
    'road',
    swept(
      [
        [ISLAND - 0.1, 0],
        [2, 0],
        [KERB + 0.05, 0],
      ],
      0,
      ALL,
      2.4,
    ),
    road,
  );
  lay(
    world,
    'kerb',
    swept(
      [
        [KERB - 0.09, 0.002],
        [KERB - 0.07, 0.045],
        [KERB + 0.07, 0.045],
        [KERB + 0.1, 0.002],
      ],
      0,
      ALL,
      1,
    ),
    stone,
  );
  lay(
    world,
    'island edge',
    swept(
      [
        [ISLAND - 0.16, 0.1],
        [ISLAND - 0.02, 0.1],
        [ISLAND + 0.03, 0],
      ],
      0,
      ALL,
      1,
    ),
    stone,
  );
  lay(
    world,
    'island',
    swept(
      [
        [0, 0.16],
        [0.5, 0.16],
        [ISLAND - 0.1, 0.08],
      ],
      0,
      ALL,
      2.2,
    ),
    white,
  );
  const lamp = thing('lamppost');
  lamp.setLocalPosition(0, 0.1, 0);
  // The council's opinion is for everybody to read.
  root.addChild(lamp);
  const drifts = new Drifts(app, world, pictures['snow-normal'], env);
  const fence = new Flock(app, world, thing('picket'), 72);
  const firs = new Flock(app, world, thing('fir'), 60);

  // --- what is rebuilt ---
  let ground: Ground | null = null;
  let grown = new Entity('gardens');
  world.addChild(grown);
  let homes: Entity[] = [];
  let posts: Post[] = [];
  const chimneys: Vec3[] = [];

  const at = new Vec3();
  const turn = new Quat();
  const tip = new Quat();
  function build(gardens: number) {
    if (ground?.gardens === gardens) return;
    ground = groundFor(gardens);
    grown.destroy();
    grown = new Entity('gardens');
    world.addChild(grown);
    homes = [];
    posts = [];
    chimneys.length = 0;
    const { rim } = ground;
    const wide = ALL / gardens;
    const put = (name: string, angle: number, r: number, look: number, size = 1, aside = 0) => {
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const e = thing(name);
      e.setLocalPosition(dx * r - dz * aside, 0.06, dz * r + dx * aside);
      e.setLocalEulerAngles(0, yawOf(-dx, -dz) + look, 0);
      e.setLocalScale(size, size, size);
      grown.addChild(e);
      return e;
    };
    for (let g = 0; g < gardens; g++) {
      const mid = (middleOf(g, gardens) / TURN) * ALL;
      const [a, b] = [mid - wide / 2, mid + wide / 2];
      lay(
        grown,
        'lawn',
        swept(
          [
            [KERB, 0.006],
            [(KERB + rim) / 2, 0.006],
            [rim + 0.1, 0.006],
          ],
          a,
          b,
          2.3,
        ),
        lawns[g % 2]!,
      );
      const kind = g % 2 ? 'cottage' : 'house';
      const home = put(kind, mid, rim + BACK, 0);
      const [cx, cy, cz] = CHIMNEYS[kind];
      const yaw = (home.getLocalEulerAngles().y * Math.PI) / 180;
      const p = home.getLocalPosition();
      chimneys.push(
        new Vec3(p.x + cx * Math.cos(yaw) + cz * Math.sin(yaw), cy, p.z - cx * Math.sin(yaw) + cz * Math.cos(yaw)),
      );
      homes.push(home);
      // What one has before the house.
      const edge = rim + VERGE + 0.75;
      const mine = [put('mailbox', mid, edge, 0, 1, 1.25), put('gnome', mid, edge + 0.1, 15, 1.1, -1.35)];
      for (const e of mine) owned.set(e, g);
      owned.set(home, g);
      put('bin', mid, edge + 0.7, 10, 1, g % 2 ? 2.15 : -2.1);
      put('bush', mid, edge + 0.55, 0, 1, g % 2 ? -2.25 : 2.05);
      put(['flamingo', 'snowman'][g % 2]!, mid + wide / 2, edge + 0.7, 40 - g * 23, 1);
      // Along the border: first a bit of kerb, then a fence, right up to the houses.
      for (let r = KERB + 0.62; r < rim + VERGE + 0.6; r += POST * 1.02)
        posts.push({
          x: Math.cos(b) * r,
          z: Math.sin(b) * r,
          turn: yawOf(-Math.sin(b), Math.cos(b)),
          lean: 0,
          speed: 0,
        });
    }
    // The snow beyond, which is nobody's business.
    lay(
      grown,
      'beyond',
      swept(
        [
          [rim - 0.05, 0.015],
          [rim + 0.25, 0.07],
          [rim + VERGE + 0.6, 0.06],
          [rim + 3.5, 0.06],
          [rim + 7, 0.45],
          [rim + 13, 1.3],
          [rim + 24, 2.6],
          [rim + 40, 3],
        ],
        0,
        ALL,
        3.1,
        0.16,
      ),
      white,
    );
    // Firs, behind and between the houses.
    firs.begin();
    const rnd = (i: number, k: number) => {
      const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < 56; i++) {
      const g = i % gardens;
      const near = i < gardens * 3;
      const a =
        (middleOf(g, gardens) / TURN) * ALL + (near ? wide / 2 + (rnd(i, 1) - 0.5) * 0.26 * wide : rnd(i, 1) * ALL);
      const r = rim + (near ? 3.2 + Math.floor(i / gardens) * 1.7 : 6.2 + rnd(i, 2) * 13);
      turn.setFromEulerAngles(0, rnd(i, 3) * 360, 0);
      firs.add(
        at.set(Math.cos(a) * r, near ? 0.05 : 0.2 + Math.max(0, r - rim - 7) * 0.13, Math.sin(a) * r),
        turn,
        1.1 + rnd(i, 4) * 1.0,
      );
    }
    firs.end();
  }
  const owned = new Map<Entity, number>();
  const nobody = new Color(0.36, 0.38, 0.42);

  // --- snow that falls: the same flakes again above themselves, so that they never run out ---
  const falling = new Entity('falling snow');
  root.addChild(falling);
  const flakes = fallingSnow(app);
  const sheets = [0, 1].map(() => {
    const e = new Entity('flakes');
    e.addComponent('render', {
      meshInstances: [new MeshInstance(flakes.mesh, flakes.material)],
      castShadows: false,
      receiveShadows: false,
    });
    for (const mi of e.render!.meshInstances) mi.cull = false;
    falling.addChild(e);
    return e;
  });
  let time = 0;
  let wind = 0;
  let windy = 0;
  let effects = true;

  return {
    drifts,
    build,
    chimneys,
    paint(garden, color) {
      for (const [e, g] of owned) {
        if (!e.parent) owned.delete(e);
        else if (g === garden) setSeatColor(e, color ?? nobody);
      }
    },
    update(dt, snow, ploughs, storm) {
      time += dt;
      if (snow) drifts.update(snow, dt);
      fence.begin();
      for (const p of posts) {
        // Whoever drives through pushes it over, away from them; afterwards it gets up again.
        const a = (p.turn * Math.PI) / 180;
        const [nx, nz] = [Math.sin(a), Math.cos(a)];
        let want = 0;
        for (const q of ploughs) {
          const [dx, dz] = [p.x - q.x, p.z - q.z];
          const across = dx * nx + dz * nz;
          const along = Math.abs(dx * nz - dz * nx);
          const near = Math.abs(across);
          if (along > 1.25 || near > 1.3) continue;
          const press = Math.min(1, (1.3 - near) / 0.5);
          if (press > Math.abs(want)) want = press * (Math.abs(p.lean) > 0.3 ? Math.sign(p.lean) : across < 0 ? -1 : 1);
        }
        p.speed += ((want - p.lean) * 260 - p.speed * (want ? 30 : 9)) * dt;
        p.lean = Math.max(-1, Math.min(1, p.lean + p.speed * dt));
        turn.setFromEulerAngles(0, p.turn, 0);
        tip.setFromEulerAngles(p.lean * 82, 0, 0);
        fence.add(at.set(p.x, 0, p.z), turn.mul(tip));
      }
      fence.end();
      wind += ((storm ? 1 : 0) - wind) * Math.min(1, dt * 0.8);
      const fall = (time * 1.3 + windy * 0.6) % SNOW.high;
      windy += dt * wind * 3;
      sheets.forEach((e, i) => {
        e.enabled = effects && (i === 0 || wind > 0.05);
        const sway = Math.sin(time * 0.5 + i * 2) * 0.7;
        e.setLocalPosition(
          ((sway + windy * 1.4 + i * 7) % SNOW.wide) - SNOW.wide / 2,
          -((fall + i * 5) % SNOW.high),
          Math.cos(time * 0.37 + i) * 0.5 - SNOW.deep / 2,
        );
      });
    },
    setQuality(q) {
      effects = q.effects;
    },
    follow(x, z, tilt) {
      falling.setLocalPosition(x, 0, z + 2);
      flakes.face(tilt);
    },
  };
}

function smoothNormals(positions: readonly number[], index: readonly number[]): number[] {
  const out = new Array<number>(positions.length).fill(0);
  const v = (i: number) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!] as const;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
    const [p, q, r] = [v(a), v(b), v(c)];
    const [ux, uy, uz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const [wx, wy, wz] = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const k of [a, b, c]) for (let j = 0; j < 3; j++) out[k * 3 + j]! += n[j]!;
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    for (let j = 0; j < 3; j++) out[i + j]! /= l;
  }
  return out;
}

function fallingSnow(app: Application) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const g = canvas.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  const picture = new Texture(app.graphicsDevice, {
    ...{ name: 'flake', width: 32, height: 32, mipmaps: true },
    ...{ addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE },
  });
  picture.setSource(canvas);
  const m = new StandardMaterial();
  m.diffuse = new Color(0, 0, 0);
  m.emissive = new Color(1, 1, 1);
  m.opacityMap = picture;
  m.opacityMapChannel = 'a';
  m.opacity = 0.9;
  m.useLighting = false;
  m.useSkybox = false;
  m.blendType = BLEND_NORMAL;
  m.depthWrite = false;
  m.cull = CULLFACE_NONE;
  m.update();
  const spots: { x: number; y: number; z: number; r: number }[] = [];
  const v = () => Math.random();
  for (let i = 0; i < SNOW.flakes; i++) {
    const f = { x: v() * SNOW.wide, y: v() * SNOW.high, z: v() * SNOW.deep, r: 0.03 + v() * 0.035 };
    for (const dx of [0, SNOW.wide])
      spots.push({ ...f, x: f.x + dx - SNOW.wide / 2 }, { ...f, x: f.x + dx - SNOW.wide / 2, y: f.y + SNOW.high });
  }
  const mesh = new Mesh(app.graphicsDevice);
  const uvs = spots.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1]);
  const index = spots.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  let faced = -1;
  const face = (tilt: number) => {
    if (Math.abs(tilt - faced) < 0.05) return;
    faced = tilt;
    const [uy, uz] = [Math.cos(tilt), -Math.sin(tilt)];
    mesh.setPositions(
      spots.flatMap(({ x, y, z, r: s }) =>
        (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as const
        ).flatMap(([a, b]) => [x + a * s, y + b * s * uy, z + b * s * uz]),
      ),
    );
    mesh.setUvs(0, uvs);
    mesh.setIndices(index);
    mesh.update(PRIMITIVE_TRIANGLES);
  };
  face(1);
  return { mesh, material: m, face };
}
