import { bakedMaterial, meshesOf } from '@rally/game-kit';
import { LANE, LANES, STEP_FROM, TOP, type Stairs, laneX } from '@rally/game-stairs-server';
import {
  type Application,
  BLEND_MULTIPLICATIVE,
  BUFFER_DYNAMIC,
  Color,
  Entity,
  GraphNode,
  MASK_AFFECT_DYNAMIC,
  MASK_AFFECT_LIGHTMAPPED,
  Mat4,
  MeshInstance,
  Quat,
  type RenderComponent,
  StandardMaterial,
  type Texture,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import { LIGHT_SCALE, MATERIALS, type Models } from './models.ts';

/** The staircase on screen: the baked room, and what comes down in it (suds, the wave, the ducks, the bell). */

/** One step: up, and away (−z). scripts/sculpt/bathroom.py builds it with the same numbers. */
export const RISE = 0.42;
export const RUN = 0.66;
/** Where the bell hangs. */
export const BELL = { x: 0, y: TOP * RISE + 4.35, z: -(TOP * RUN + 0.95) };

/** Many copies of one thing in a single draw. */
class Crowd {
  private readonly buffer: VertexBuffer;
  private readonly data: Float32Array;
  private readonly instance: MeshInstance;
  private readonly own = new Mat4();
  private n = 0;
  private readonly m = new Mat4();
  private readonly at = new Vec3();
  private readonly size = new Vec3();
  private readonly turn = new Quat();

  constructor(app: Application, parent: Entity, thing: Entity, max: number) {
    const source = meshesOf(thing)[0]!;
    // Stored numbers are whole ones; the model's node says how large they are.
    this.own.copy(source.node.getWorldTransform());
    const { graphicsDevice: device } = app;
    this.data = new Float32Array(max * 16);
    this.buffer = new VertexBuffer(device, VertexFormat.getDefaultInstancingFormat(device), max, {
      usage: BUFFER_DYNAMIC,
      data: this.data.buffer as ArrayBuffer,
    });
    this.instance = new MeshInstance(source.mesh!, source.material!, new GraphNode('crowd'));
    this.instance.mask = MASK_AFFECT_DYNAMIC;
    this.instance.setInstancing(this.buffer);
    this.instance.instancingCount = 0;
    const e = new Entity('crowd');
    e.addComponent('render', { meshInstances: [this.instance], castShadows: true, receiveShadows: false });
    parent.addChild(e);
  }
  begin() {
    this.n = 0;
  }
  add(x: number, y: number, z: number, yaw: number, size: number, tall = size) {
    if ((this.n + 1) * 16 > this.data.length) return;
    this.m.setTRS(this.at.set(x, y, z), this.turn.setFromEulerAngles(0, yaw, 0), this.size.set(size, tall, size));
    this.m.mul2(this.m, this.own);
    this.data.set(this.m.data, this.n++ * 16);
  }
  end() {
    this.instance.instancingCount = this.n;
    this.instance.visible = this.n > 0;
    if (this.n) this.buffer.setData(this.data.buffer as ArrayBuffer);
  }
}

const hash = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

export interface Bathroom {
  /** `from`, `to`: the steps in sight. `swing`: how hard the bell rings, 0 … 1. */
  update(dt: number, stairs: Stairs | null, frame: number, from: number, to: number, swing: number): void;
  setQuality(q: { shadows: boolean }): void;
}

export function makeBathroom(
  app: Application,
  parent: Entity,
  models: Models,
  env: Texture,
  thing: (name: string) => Entity,
): Bathroom {
  const root = new Entity('bathroom');
  parent.addChild(root);
  const materials = new Map<string, StandardMaterial>();
  const material = (name: string) => {
    let m = materials.get(name);
    if (!m) {
      m = bakedMaterial(name, {
        materials: MATERIALS,
        lightScale: LIGHT_SCALE,
        pictures: models.pictures,
        env,
        box: null,
        twoSided: ['curtain'],
        glow: 1.6,
      });
      materials.set(name, m);
    }
    return m;
  };
  const room = models.bathroom.instantiateRenderEntity({ castShadows: false });
  root.addChild(room);
  for (const r of room.findComponents('render') as RenderComponent[]) {
    r.receiveShadows = false;
    for (const mi of r.meshInstances) {
      mi.material = material(mi.material!.name);
      mi.mask = MASK_AFFECT_LIGHTMAPPED;
    }
  }
  // Shadows of what moves, on steps whose own light is baked: the same mesh again, multiplied over it.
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
  const shade = room.findByName('steps')!.clone() as Entity;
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

  const bell = thing('bell');
  bell.setLocalPosition(BELL.x, BELL.y, BELL.z);
  root.addChild(bell);
  const boat = thing('boat');
  boat.setLocalScale(0.9, 0.9, 0.9);
  root.addChild(boat);
  const ducks = Array.from({ length: 5 }, () => {
    const e = thing('duck');
    e.setLocalScale(0.95, 0.95, 0.95);
    root.addChild(e);
    return e;
  });
  const suds = new Crowd(app, root, thing('suds'), TOP * LANES);
  const surf = new Crowd(app, root, thing('surf'), 48);

  /** The suds on each step in each lane, as shown: they swell and shrink. */
  const shown = new Float32Array((TOP + 1) * LANES);
  let time = 0;
  let last: Stairs | null = null;
  let seed = -1;

  return {
    update(dt, stairs, frame, from, to, swing) {
      time += dt;
      suds.begin();
      surf.begin();
      if (stairs && stairs.seed !== seed) {
        seed = stairs.seed;
        shown.fill(0);
      }
      if (stairs) last = stairs;
      const st = stairs ?? last;
      const grow = Math.min(1, dt * 7);
      const wave = stairs ? stairs.waveS(frame) : TOP + 99;
      const rolling = wave < TOP + STEP_FROM && wave > -3.4;
      for (let s = 1; s < TOP; s++)
        for (let l = 0; l < LANES; l++) {
          const i = s * LANES + l;
          // The wave takes the old suds along and leaves new ones behind.
          const want = st ? (Math.abs(wave - s) < 0.8 ? 0 : st.foam(s, l)) : 0;
          shown[i]! += (want - shown[i]!) * grow;
          const f = shown[i]!;
          if (f < 0.04 || s < from || s > to) continue;
          const breathe = 1 + Math.sin(time * 1.7 + i * 1.3) * 0.03;
          suds.add(
            laneX(l) + (hash(i) - 0.5) * 0.08,
            s * RISE - 0.03,
            -s * RUN + 0.02,
            hash(i + 0.5) > 0.5 ? 180 + (hash(i) - 0.5) * 16 : (hash(i) - 0.5) * 16,
            (0.72 + f * 0.36) * Math.min(1, f * 2) * breathe,
            (0.75 + f * 1.05) * Math.min(1, f * 2) * breathe,
          );
        }
      if (rolling) {
        const wide = (LANES * LANE) / 2;
        // Up on the landing it is only just gathering.
        const y = Math.min(wave, TOP) * RISE;
        for (let i = 0; i < 40; i++) {
          const x = (hash(i + 3) * 2 - 1) * (wide - 0.35);
          const back = hash(i + 60);
          const s = wave + back * 1.7 - 0.25;
          const bob = Math.sin(time * 9 + i * 2.1) * 0.05;
          surf.add(
            x,
            Math.max(-0.05, Math.min(s, TOP) * RISE) + (1 - Math.abs(back - 0.35)) * 0.12 + bob,
            -s * RUN,
            hash(i + 9) * 360 + time * 40 * (hash(i) - 0.5),
            0.62 + hash(i + 21) * 0.55,
          );
        }
        boat.enabled = true;
        boat.setLocalPosition(
          Math.sin(time * 1.7) * 1.5,
          Math.max(0.3, y + 0.62 + Math.sin(time * 7) * 0.07),
          -wave * RUN - 0.3,
        );
        boat.setLocalEulerAngles(14 + Math.sin(time * 5) * 8, Math.cos(time * 1.7) * 28, Math.sin(time * 6) * 9);
      } else boat.enabled = false;
      suds.end();
      surf.end();

      const down = stairs?.ducks(frame) ?? [];
      ducks.forEach((e, i) => {
        const d = down[i];
        e.enabled = !!d && d.s > -1.9;
        if (!d) return;
        // They bounce from step to step.
        const hop = Math.abs(Math.sin(d.s * Math.PI * 0.5));
        const s = Math.max(-2, Math.min(d.s, TOP));
        e.setLocalPosition(d.x, Math.max(0, s * RISE) + hop * 0.42, -d.s * RUN);
        const squash = 1 - (1 - hop) ** 6 * 0.24;
        e.setLocalScale(0.95 * (2 - squash), 0.95 * squash, 0.95 * (2 - squash));
        e.setLocalEulerAngles((hop - 0.5) * -22, Math.sin(d.s * 0.9 + d.k) * 20, Math.sin(d.s * Math.PI * 0.5) * 10);
      });
      bell.setLocalEulerAngles(0, 0, Math.sin(time * 9.5) * 34 * swing);
    },
    setQuality(q) {
      shade.enabled = q.shadows;
    },
  };
}
