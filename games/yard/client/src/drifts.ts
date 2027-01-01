import { CELL, type Ground, NOWHERE, type Snow } from '@rally/game-yard-server';
import {
  ADDRESS_CLAMP_TO_EDGE,
  type Application,
  BLEND_NORMAL,
  CHUNKAPI_1_57,
  Color,
  Entity,
  FILTER_LINEAR,
  FloatPacking,
  MASK_AFFECT_DYNAMIC,
  Mesh,
  MeshInstance,
  PIXELFORMAT_R16F,
  PRIMITIVE_TRIANGLES,
  SHADERLANGUAGE_GLSL,
  ShaderChunks,
  StandardMaterial,
  Texture,
} from 'playcanvas';

/**
 * The snow, soft: how deep it lies goes into a small picture, and the graphics chip lifts a fine mesh by it. What the
 * rules count in cells of a quarter of a metre is rounded off here, in space and a little in time.
 */

/** Vertices to a cell, each way. */
const FINE = 2;
/** How fast what is shown follows what is there, per second. */
const FOLLOW = 22;
/** Metres to a unit: more than it really is, or nobody would see it. */
const HIGH = 0.0105;
/** It does not get much higher than this. */
const TOP = 1.6;
/** So deep it has to be before one sees any. */
const FIRST = 2.2;

/** How high so many units of snow are drawn. */
export const heightOf = (units: number) => TOP * (1 - Math.exp((-Math.max(0, units - FIRST) * HIGH) / TOP));

function patch(chunk: string, a: string, b: string): string {
  if (!chunk.includes(a)) throw new Error(`the engine's shader has no "${a}" any more`);
  return chunk.replace(a, b);
}
const LIFT = `
uniform highp sampler2D drift_map;
uniform vec2 drift_size;
varying float vDrift;
float drift_at(vec2 p) { return textureLod(drift_map, p / drift_size.x + 0.5, 0.0).r; }
`;
const SHARED = `
#ifndef YARD_DRIFT
#define YARD_DRIFT
varying float vDrift;
#endif
`;

export function snowMaterial(grain: Texture, env: Texture): StandardMaterial {
  const m = new StandardMaterial();
  m.name = 'snow';
  m.diffuse = new Color(0.94, 0.955, 0.98);
  m.normalMap = grain;
  m.bumpiness = 0.55;
  m.useMetalness = true;
  m.metalness = 0;
  m.gloss = 0.32;
  m.envAtlas = env;
  m.useSkybox = false;
  m.update();
  return m;
}

export class Drifts {
  private readonly app: Application;
  private readonly entity = new Entity('snow');
  private readonly material: StandardMaterial;
  private readonly meshes = new Map<number, MeshInstance>();
  private readonly pictures = new Map<number, Texture>();
  private ground: Ground | null = null;
  /** As shown: by cell, in units; and smoothed over the neighbours, in metres. */
  private now = new Float32Array(0);
  private soft = new Float32Array(0);
  private fresh = true;

  constructor(app: Application, parent: Entity, grain: Texture, env: Texture) {
    this.app = app;
    parent.addChild(this.entity);
    const m = (this.material = snowMaterial(grain, env));
    const engine = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL);
    const own = m.getShaderChunks(SHADERLANGUAGE_GLSL);
    m.shaderChunksVersion = CHUNKAPI_1_57;
    own.set(
      'transformCoreVS',
      LIFT +
        patch(
          engine.get('transformCoreVS')!,
          'vec3 localPos = vertexPosition;',
          'vec3 localPos = vertexPosition; vDrift = drift_at(localPos.xz); localPos.y += vDrift - 0.012;',
        ),
    );
    own.set(
      'normalCoreVS',
      patch(
        engine.get('normalCoreVS')!,
        'vec3 localNormal = vertex_normal;',
        `float e = drift_size.y;
         vec2 at = vertex_position.xz;
         vec3 localNormal = normalize(vec3(drift_at(at - vec2(e, 0.0)) - drift_at(at + vec2(e, 0.0)), 2.0 * e,
           drift_at(at - vec2(0.0, e)) - drift_at(at + vec2(0.0, e))));`,
      ),
    );
    // Where it is thin one sees what is under it, and it is blue from the sky.
    own.set('opacityPS', `${SHARED} void getOpacity() { dAlpha = smoothstep(0.004, 0.050, vDrift); }`);
    own.set(
      'diffusePS',
      `${SHARED} uniform vec3 material_diffuse;
       void getAlbedo() { dAlbedo = material_diffuse * mix(vec3(0.72, 0.83, 1.0), vec3(1.0), smoothstep(0.0, 0.10, vDrift)); }`,
    );
    m.blendType = BLEND_NORMAL;
    m.depthWrite = true;
    m.update();
  }

  /** For this ground; the first snow lies there at once. */
  lay(ground: Ground) {
    this.fresh = true;
    if (this.ground === ground) return;
    this.ground = ground;
    const { side } = ground;
    this.now = new Float32Array(side * side);
    this.soft = new Float32Array(side * side);
    let mi = this.meshes.get(ground.gardens);
    if (!mi) {
      mi = new MeshInstance(this.build(ground), this.material);
      mi.mask = MASK_AFFECT_DYNAMIC;
      mi.cull = false;
      this.meshes.set(ground.gardens, mi);
    }
    const picture = this.picture(side);
    mi.setParameter('drift_map', picture);
    mi.setParameter('drift_size', [side * CELL, CELL * 0.75]);
    if (this.entity.render) this.entity.render.meshInstances = [mi];
    else this.entity.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: true });
  }

  private picture(side: number): Texture {
    let t = this.pictures.get(side);
    if (!t) {
      t = new Texture(this.app.graphicsDevice, {
        ...{ name: 'drifts', width: side, height: side, format: PIXELFORMAT_R16F, mipmaps: false },
        ...{ minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR },
        ...{ addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE },
      });
      this.pictures.set(side, t);
    }
    return t;
  }

  /** A flat net over every cell with snow, and one further, so that it ends out of sight. */
  private build(ground: Ground): Mesh {
    const { side, owner } = ground;
    const n = side * FINE;
    const at = new Int32Array((n + 1) * (n + 1)).fill(-1);
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    const half = (side * CELL) / 2;
    const corner = (i: number, j: number) => {
      const k = j * (n + 1) + i;
      if (at[k]! < 0) {
        at[k] = positions.length / 3;
        const [x, z] = [(i * CELL) / FINE - half, (j * CELL) / FINE - half];
        positions.push(x, 0, z);
        uvs.push(x / 2.2, z / 2.2);
      }
      return at[k]!;
    };
    const snowy = (i: number, j: number) => i >= 0 && j >= 0 && i < side && j < side && owner[j * side + i] !== NOWHERE;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const [ci, cj] = [Math.floor(i / FINE), Math.floor(j / FINE)];
        let on = false;
        for (let dj = -1; dj <= 1 && !on; dj++) for (let di = -1; di <= 1 && !on; di++) on = snowy(ci + di, cj + dj);
        if (!on) continue;
        const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
        index.push(a, d, c, a, c, b);
      }
    const mesh = new Mesh(this.app.graphicsDevice);
    mesh.setPositions(positions);
    mesh.setNormals(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)));
    mesh.setUvs(0, uvs);
    mesh.setIndices(index);
    mesh.update(PRIMITIVE_TRIANGLES);
    return mesh;
  }

  update(snow: Snow, dt: number) {
    const { ground, now, soft } = this;
    if (!ground || snow.ground !== ground) return;
    const k = this.fresh ? 1 : 1 - Math.exp(-FOLLOW * dt);
    this.fresh = false;
    const { h } = snow;
    const { side, cells } = ground;
    for (const n of cells) now[n]! += (h[n]! - now[n]!) * k;
    const data = this.picture(side).lock() as Uint16Array;
    for (const n of cells) {
      // Neighbours that are nowhere have none: the edge slopes down by itself.
      const round = now[n - 1]! + now[n + 1]! + (now[n - side] ?? 0) + (now[n + side] ?? 0);
      const far =
        (now[n - side - 1] ?? 0) + (now[n - side + 1] ?? 0) + (now[n + side - 1] ?? 0) + (now[n + side + 1] ?? 0);
      const v = heightOf(now[n]! * 0.36 + round * 0.11 + far * 0.05);
      soft[n] = v;
      data[n] = FloatPacking.float2Half(v);
    }
    this.picture(side).unlock();
  }

  /** How high it lies at a place, as shown. */
  at(x: number, z: number): number {
    const n = this.ground?.cell(x, z) ?? -1;
    return n < 0 ? 0 : this.soft[n]!;
  }
}
