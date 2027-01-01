import { type ClaySkin, clayMaterial, fromLinear } from '@rally/game-kit';
import {
  type Application,
  BUFFER_DYNAMIC,
  CHUNKAPI_1_57,
  Entity,
  GraphNode,
  MASK_AFFECT_DYNAMIC,
  Mat4,
  type Mesh,
  MeshInstance,
  type Quat,
  SEMANTIC_ATTR11,
  SEMANTIC_ATTR12,
  SEMANTIC_ATTR14,
  SEMANTIC_ATTR15,
  SHADERLANGUAGE_GLSL,
  ShaderChunks,
  type StandardMaterial,
  type Texture,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import { clamp, lerp } from './maths.ts';

/**
 * Two ways of showing sculptures: bent like rubber hose, a mesh each, or a great many of one thing in a single draw,
 * each in a colour of its own.
 */

/**
 * bend: x, z (radians, towards there), stretch, length (below zero: it hangs). flex: how much of it is neck (the rest
 * keeps its shape), flash 0 … 1, brightness.
 */
const BEND = `
uniform vec4 bend;
uniform vec4 flex;
void rubber(inout vec3 p, inout vec3 n) {
  float sg = bend.w < 0.0 ? -1.0 : 1.0;
  float len = abs(bend.w);
  float L = len * bend.z;
  p.y *= sg;
  n.y *= sg;
  float a = flex.x * len;
  float ex = (bend.z - 1.0) * len;
  if (p.y > 0.0) {
    float thin = inversesqrt(max(0.3, 1.0 + ex / a));
    p.xz *= mix(thin, 1.0, flex.x < 0.99 ? smoothstep(a * 0.7, a * 1.15, p.y) : 0.0);
    p.y = p.y < a ? p.y * max(0.2, 1.0 + ex / a) : p.y + max(ex, -a * 0.8);
  }
  float th = length(bend.xy);
  if (th > 0.001) {
    vec2 d = bend.xy / th;
    float t = clamp(p.y / L, 0.0, 1.0);
    float ph = th * t;
    float R = L / th;
    float o = dot(p.xz, d);
    float e = p.y - t * L;
    float c = cos(ph);
    float s = sin(ph);
    vec2 q = p.xz - o * d;
    p.xz = q + (R * (1.0 - c) + o * c + e * s) * d;
    p.y = R * s - o * s + e * c;
    float no = dot(n.xz, d);
    vec2 nq = n.xz - no * d;
    float ny = n.y;
    n.y = -no * s + ny * c;
    n.xz = nq + (no * c + ny * s) * d;
  }
  p.y *= sg;
  n.y *= sg;
}
`;
export type Bend = Float32Array;
/** The same for a point that sits on it: eyes, and what is sewn on its end. */
export function bendPoint(p: Vec3, u: Bend, neck: number): Vec3 {
  const sg = u[3]! < 0 ? -1 : 1;
  const len = Math.abs(u[3]!);
  const L = len * u[2]!;
  const a = neck * len;
  const ex = (u[2]! - 1) * len;
  let [x, y, z] = [p.x, p.y * sg, p.z];
  if (y > 0) {
    const t = clamp((y - a * 0.7) / (a * 0.45));
    const k = lerp(1 / Math.sqrt(Math.max(0.3, 1 + ex / a)), 1, neck < 0.99 ? t * t * (3 - 2 * t) : 0);
    x *= k;
    z *= k;
    y = y < a ? y * Math.max(0.2, 1 + ex / a) : y + Math.max(ex, -a * 0.8);
  }
  const th = Math.hypot(u[0]!, u[1]!);
  if (th > 0.001) {
    const [dx, dz] = [u[0]! / th, u[1]! / th];
    const t = clamp(y / L);
    const R = L / th;
    const o = x * dx + z * dz;
    const e = y - t * L;
    const [c, s] = [Math.cos(th * t), Math.sin(th * t)];
    const along = R * (1 - c) + o * c + e * s - o;
    x += along * dx;
    z += along * dz;
    y = R * s - o * s + e * c;
  }
  return p.set(x, y * sg, z);
}

/** Put `b` for `a` in a piece of the engine's shader, or say so loudly when an update has changed it. */
function patch(chunk: string, a: string, b: string): string {
  if (!chunk.includes(a)) throw new Error(`the engine's shader has no "${a}" any more`);
  return chunk.replace(a, b);
}

export function rubberMaterial(app: Application, name: string, skin: ClaySkin, env: Texture): StandardMaterial {
  const m = clayMaterial(name, skin, env, null);
  const engine = ShaderChunks.get(app.graphicsDevice, SHADERLANGUAGE_GLSL);
  const own = m.getShaderChunks(SHADERLANGUAGE_GLSL);
  const core = engine.get('transformCoreVS')!;
  own.set(
    'transformCoreVS',
    BEND +
      patch(
        core,
        'vec3 localPos = vertexPosition;',
        'vec3 localPos = vertexPosition; vec3 unused = vec3(0.0, 1.0, 0.0); rubber(localPos, unused);',
      ),
  );
  own.set(
    'normalCoreVS',
    patch(
      engine.get('normalCoreVS')!,
      'vec3 localNormal = vertex_normal;',
      'vec3 localNormal = vertex_normal; vec3 unusedAt = vertex_position.xyz; rubber(unusedAt, localNormal);',
    ),
  );
  own.set(
    'diffusePS',
    `uniform vec4 flex;\n${patch(own.get('diffusePS')!, 'dAlbedo = material_diffuse.rgb', 'dAlbedo = flex.z * material_diffuse.rgb')}`,
  );
  own.set('emissivePS', 'void getEmission() { dEmission = vec3(0.85, 0.80, 0.72) * flex.y; }');
  m.setParameter('bend', [0, 0, 1, 1]);
  m.setParameter('flex', [1, 0, 1, 0]);
  m.update();
  return m;
}

// --- many at once ---
const TINTED_VS = `
attribute vec4 instance_line1;
attribute vec4 instance_line2;
attribute vec4 instance_line3;
attribute vec4 instance_line4;
varying vec3 vTint;
mat4 getModelMatrix() {
  // The colour travels where a matrix only has noughts.
  vTint = vec3(instance_line1.w, instance_line2.w, instance_line3.w);
  return matrix_model * mat4(vec4(instance_line1.xyz, 0.0), vec4(instance_line2.xyz, 0.0), vec4(instance_line3.xyz, 0.0), vec4(instance_line4.xyz, 1.0));
}
`;
/** For a Swarm: every copy brings its colour, which is all of it, or where the skin's mask says so, or none. */
export function tinted(m: StandardMaterial, where: 'all' | 'mask' | 'none'): StandardMaterial {
  const own = m.getShaderChunks(SHADERLANGUAGE_GLSL);
  m.shaderChunksVersion = CHUNKAPI_1_57;
  own.set('transformInstancingVS', TINTED_VS);
  if (where === 'mask') {
    const painted = patch(own.get('diffusePS')!, 'mix(vec3(1.0), seat_color, seat)', 'mix(vec3(1.0), vTint, seat)');
    own.set('diffusePS', `varying vec3 vTint;\n${painted}`);
  }
  if (where === 'all')
    own.set(
      'diffusePS',
      'uniform vec3 material_diffuse; varying vec3 vTint; void getAlbedo() { dAlbedo = material_diffuse * vTint; }',
    );
  m.setAttribute('instance_line1', SEMANTIC_ATTR11);
  m.setAttribute('instance_line2', SEMANTIC_ATTR12);
  m.setAttribute('instance_line3', SEMANTIC_ATTR14);
  m.setAttribute('instance_line4', SEMANTIC_ATTR15);
  m.update();
  return m;
}

export type Tint = readonly [number, number, number];
/** Linear light from a colour as one writes it. */
export function tintOf(hex: string): Tint {
  const v = (i: number) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2;
  return [v(1), v(3), v(5)];
}
export const colorOf = (hex: string) => fromLinear(...(tintOf(hex) as [number, number, number]));

export class Swarm {
  private readonly buffer: VertexBuffer;
  private readonly data: Float32Array;
  private readonly instance: MeshInstance;
  private readonly m = new Mat4();
  private readonly s = new Vec3();
  private n = 0;

  constructor(
    app: Application,
    parent: Entity,
    mesh: Mesh,
    material: StandardMaterial,
    max: number,
    { cast = true, receive = true } = {},
  ) {
    const { graphicsDevice: device } = app;
    this.data = new Float32Array(max * 16);
    this.buffer = new VertexBuffer(device, VertexFormat.getDefaultInstancingFormat(device), max, {
      usage: BUFFER_DYNAMIC,
      data: this.data.buffer as ArrayBuffer,
    });
    this.instance = new MeshInstance(mesh, material, new GraphNode('swarm'));
    this.instance.mask = MASK_AFFECT_DYNAMIC;
    this.instance.cull = false;
    this.instance.setInstancing(this.buffer);
    this.instance.instancingCount = 0;
    const e = new Entity('swarm');
    e.addComponent('render', { meshInstances: [this.instance], castShadows: cast, receiveShadows: receive });
    parent.addChild(e);
  }
  begin() {
    this.n = 0;
  }
  /** `size`: one number, or one for each of its own axes. */
  add(at: Vec3, turn: Quat, size: number | Vec3, tint: Tint) {
    const o = this.n * 16;
    if (o >= this.data.length) return;
    this.m.setTRS(at, turn, typeof size === 'number' ? this.s.set(size, size, size) : size);
    this.data.set(this.m.data, o);
    this.data[o + 3] = tint[0];
    this.data[o + 7] = tint[1];
    this.data[o + 11] = tint[2];
    this.n++;
  }
  end() {
    this.instance.instancingCount = this.n;
    this.instance.visible = this.n > 0;
    if (this.n) this.buffer.setData(this.data.buffer as ArrayBuffer);
  }
  get count() {
    return this.n;
  }
}
