import {
  type Application,
  BLEND_NORMAL,
  CULLFACE_NONE,
  Color,
  Entity,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  StandardMaterial,
  Texture,
  type Vec3,
} from 'playcanvas';

/** Dust, sparks and confetti: one mesh of soft or square flecks facing the camera, one draw. Colours are linear light. */

/** At most so many at once, unless the game asks for more. */
const MAX = 220;

interface Fleck {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  fall: number;
  drag: number;
  life: number;
  age: number;
  color: Color;
  /** Square flecks (confetti, sparks) turn; soft ones do not. */
  solid: boolean;
  spin: number;
}

export interface Burst {
  count: number;
  colors: readonly Color[];
  size: number;
  /** How far apart they start. */
  spread: readonly [number, number, number];
  speed: number;
  up: number;
  life: number;
  fall?: number;
  grow?: number;
  drag?: number;
  solid?: boolean;
  /** All of them this way, on top of everything else: a spray. */
  toward?: readonly [number, number, number];
}

export class Flecks {
  enabled = true;
  private readonly list: Fleck[] = [];
  private readonly mesh: Mesh;
  private readonly entity: Entity;
  private readonly max: number;
  private readonly position: Float32Array;
  private readonly color: Float32Array;
  private shown = -1;

  constructor(app: Application, parent: Entity, max = MAX) {
    const device = app.graphicsDevice;
    this.max = max;
    this.position = new Float32Array(max * 12);
    this.color = new Float32Array(max * 16);
    this.mesh = new Mesh(device);
    this.mesh.clear(true, false, max * 4, max * 6);
    const uv = new Float32Array(max * 8);
    const index = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++)
      index.set(
        [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k),
        i * 6,
      );
    this.uv = uv;
    this.index = index;
    const material = new StandardMaterial();
    material.useLighting = false;
    material.useSkybox = false;
    material.useTonemap = false;
    material.diffuse = new Color(0, 0, 0);
    material.emissive = new Color(1, 1, 1);
    material.emissiveVertexColor = true;
    material.opacityMap = fleckTexture(app);
    material.opacityMapChannel = 'a';
    material.opacityVertexColor = true;
    material.opacityVertexColorChannel = 'a';
    material.blendType = BLEND_NORMAL;
    material.depthWrite = false;
    material.cull = CULLFACE_NONE;
    material.update();
    // The mesh instance reads which streams the mesh has when it is made: fill them once first.
    this.upload(1);
    this.entity = new Entity('flecks');
    const mi = new MeshInstance(this.mesh, material);
    mi.cull = false;
    this.entity.addComponent('render', { meshInstances: [mi], castShadows: false, receiveShadows: false });
    this.entity.enabled = false;
    parent.addChild(this.entity);
  }

  private readonly uv: Float32Array;
  private readonly index: Uint16Array;

  burst(at: Readonly<Vec3> | { x: number; y: number; z: number }, b: Burst) {
    if (!this.enabled) return;
    const r = () => Math.random() * 2 - 1;
    const [tx, ty, tz] = b.toward ?? [0, 0, 0];
    for (let i = 0; i < b.count && this.list.length < this.max; i++) {
      this.list.push({
        x: at.x + r() * b.spread[0],
        y: at.y + r() * b.spread[1],
        z: at.z + r() * b.spread[2],
        vx: r() * b.speed + tx,
        vy: b.up * (0.5 + Math.random() * 0.8) + ty,
        vz: r() * b.speed * 0.6 + tz,
        size: b.size * (0.6 + Math.random() * 0.8),
        grow: b.grow ?? 0,
        fall: b.fall ?? 0,
        drag: b.drag ?? 1,
        life: b.life * (0.6 + Math.random() * 0.6),
        age: 0,
        color: b.colors[Math.floor(Math.random() * b.colors.length)]!,
        solid: b.solid ?? false,
        spin: r() * 9,
      });
    }
  }

  clear() {
    this.list.length = 0;
  }

  update(dt: number) {
    const { list, position, color, uv } = this;
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i]!;
      f.age += dt;
      if (f.age >= f.life) {
        list[i] = list[list.length - 1]!;
        list.pop();
        continue;
      }
      const k = Math.exp(-f.drag * dt);
      f.vx *= k;
      f.vz *= k;
      f.vy = f.vy * k - f.fall * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.size += f.grow * dt;
    }
    const n = list.length;
    if (n === 0) {
      if (this.shown !== 0) this.entity.enabled = false;
      this.shown = 0;
      return;
    }
    list.forEach((f, i) => {
      const a = f.solid ? f.spin * f.age : 0;
      const flat = f.solid ? Math.abs(Math.cos(f.spin * f.age * 1.7)) * 0.8 + 0.2 : 1;
      const c = Math.cos(a) * f.size * 0.5;
      const s = Math.sin(a) * f.size * 0.5;
      const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
      const left = 1 - f.age / f.life;
      const alpha = f.solid ? Math.min(1, left * 4) : Math.min(1, f.age * 8) * left * 0.6;
      for (let k = 0; k < 4; k++) {
        const u = corners[k * 2]!;
        const v = corners[k * 2 + 1]! * flat;
        position.set([f.x + c * u - s * v, f.y + s * u + c * v, f.z], (i * 4 + k) * 3);
        color.set([f.color.r, f.color.g, f.color.b, alpha], (i * 4 + k) * 4);
        // The picture has a soft disc on the left and a solid square on the right.
        uv[(i * 4 + k) * 2] = (u * 0.5 + 0.5) * 0.44 + (f.solid ? 0.53 : 0.03);
        uv[(i * 4 + k) * 2 + 1] = corners[k * 2 + 1]! * 0.44 + 0.5;
      }
    });
    this.upload(n);
    if (this.shown <= 0) this.entity.enabled = true;
    this.shown = n;
  }

  /** Send the first `n` flecks to the mesh. */
  private upload(n: number) {
    this.mesh.setPositions(this.position, 3, n * 4);
    this.mesh.setColors(this.color, 4, n * 4);
    this.mesh.setUvs(0, this.uv, 2, n * 4);
    this.mesh.setIndices(this.index, n * 6);
    this.mesh.update(PRIMITIVE_TRIANGLES, false);
  }
}

function fleckTexture(app: Application): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const soft = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  soft.addColorStop(0, 'rgba(255,255,255,1)');
  soft.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  soft.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = soft;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#fff';
  g.fillRect(68, 4, 56, 56);
  const t = new Texture(app.graphicsDevice, { name: 'flecks', width: 128, height: 64, mipmaps: true });
  t.setSource(canvas);
  return t;
}

/** A soft round shadow for under somebody's feet: one shared material for a plane. */
export function makeBlobMaterial(app: Application): StandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  r.addColorStop(0, 'rgba(0,0,0,0.72)');
  r.addColorStop(0.5, 'rgba(0,0,0,0.38)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new Texture(app.graphicsDevice, { name: 'blob', width: 64, height: 64, mipmaps: true });
  t.setSource(canvas);
  const m = new StandardMaterial();
  m.diffuse = new Color(0, 0, 0);
  m.opacityMap = t;
  m.opacityMapChannel = 'a';
  m.blendType = BLEND_NORMAL;
  m.depthWrite = false;
  m.useLighting = false;
  m.useSkybox = false;
  m.update();
  return m;
}
