import { CELL, DEEP, Field, type Floe, GX, GZ, HEAL, type Thing, WIDE, cellAt, drifted } from '@rally/game-ice-server';
import {
  type Application,
  BLEND_NORMAL,
  CULLFACE_NONE,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  StandardMaterial,
  Texture,
  Vec2,
} from 'playcanvas';
import type { Models } from './models.ts';
import { type Shape, corners, slab } from './slab.ts';

/** The ice and the sea on screen: the sheet itself, what came off it, what stands on it, the cuts, and the water. */

/** How deep the water lies below the ice. */
export const SEA = -0.34;
/** Seconds until a piece begins to sink, a moment before whoever is still on it goes under; then it is gone. */
const AFLOAT = 0.85;
const GONE = 3.6;

export interface CutPoint {
  x: number;
  z: number;
  /** The frame it was cut in. */
  at: number;
  /** The first of a cut: nothing joins it to the one before. */
  start: boolean;
  /** The frame the ice there came off in. */
  gone?: number;
}

interface Adrift {
  floe: Floe;
  entity: Entity;
  /** How it leans, degrees, and its own beat. */
  lean: [number, number];
  beat: number;
}
interface Standing {
  thing: Thing;
  entity: Entity;
  on: Adrift | null;
  /** The ice went from under it: seconds since. */
  sunk: number;
}

const LIMIT = 1200;

export class Sheet {
  private readonly app: Application;
  private readonly root = new Entity('ice');
  private readonly iceMaterial: StandardMaterial;
  private readonly shelfMaterial: StandardMaterial;
  private readonly sea: StandardMaterial;
  private readonly land: Entity;
  private readonly shelf: Entity;
  private readonly cuts: Mesh;
  private readonly cutsEntity: Entity;
  private readonly make: (name: string) => Entity;
  private adrift: Adrift[] = [];
  private things: Standing[] = [];
  private field: Field | null = null;
  private version = -1;
  private known = 0;
  private time = 0;

  constructor(app: Application, parent: Entity, models: Models, env: Texture, make: (name: string) => Entity) {
    this.app = app;
    this.make = make;
    parent.addChild(this.root);

    const ice = (this.iceMaterial = new StandardMaterial());
    ice.name = 'ice';
    ice.diffuseMap = models.ice;
    ice.diffuseMapTiling = new Vec2(0.097, 0.097);
    ice.diffuseVertexColor = true;
    ice.diffuse = new Color(0.93, 0.95, 0.98);
    ice.normalMap = models.iceNormal;
    ice.normalMapTiling = new Vec2(0.19, 0.19);
    ice.bumpiness = 0.55;
    ice.useMetalness = true;
    ice.metalness = 0;
    ice.gloss = 0.62;
    ice.envAtlas = env;
    ice.useSkybox = false;
    ice.update();

    const shelf = (this.shelfMaterial = new StandardMaterial());
    shelf.name = 'shelf';
    shelf.useLighting = false;
    shelf.useSkybox = false;
    shelf.diffuse = new Color(0, 0, 0);
    shelf.specular = new Color(0, 0, 0);
    shelf.emissive = new Color(0.36, 0.83, 0.88);
    shelf.opacityVertexColor = true;
    shelf.opacityVertexColorChannel = 'a';
    shelf.blendType = BLEND_NORMAL;
    shelf.depthWrite = false;
    shelf.update();

    const sea = (this.sea = new StandardMaterial());
    sea.name = 'sea';
    sea.diffuse = new Color(0.05, 0.38, 0.5);
    sea.useMetalness = true;
    sea.metalness = 0;
    sea.gloss = 0.9;
    sea.normalMap = models.waterNormal;
    sea.normalMapTiling = new Vec2(11, 11);
    sea.bumpiness = 0.95;
    sea.envAtlas = env;
    sea.useSkybox = false;
    sea.update();
    const water = new Entity('sea');
    water.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: true });
    water.render!.material = sea;
    water.render!.meshInstances[0]!.mask = MASK_AFFECT_DYNAMIC;
    water.setLocalPosition(0, SEA, 0);
    water.setLocalScale(90, 1, 90);
    this.root.addChild(water);

    this.land = new Entity('land');
    this.shelf = new Entity('shelf');
    this.shelf.setLocalPosition(0, SEA + 0.012, 0);
    this.root.addChild(this.land);
    this.root.addChild(this.shelf);

    // --- the cuts: one ribbon a cut, dark in the middle ---
    const c = document.createElement('canvas');
    [c.width, c.height] = [64, 4];
    const g = c.getContext('2d')!;
    const across = g.createLinearGradient(0, 0, 64, 0);
    for (const [at, color] of [
      [0, 'rgba(255,255,255,0)'],
      [0.16, 'rgba(255,255,255,0.95)'],
      [0.3, 'rgba(120,205,232,1)'],
      [0.38, 'rgba(6,62,92,1)'],
      [0.62, 'rgba(6,62,92,1)'],
      [0.7, 'rgba(120,205,232,1)'],
      [0.84, 'rgba(255,255,255,0.95)'],
      [1, 'rgba(255,255,255,0)'],
    ] as const)
      across.addColorStop(at, color);
    g.fillStyle = across;
    g.fillRect(0, 0, 64, 4);
    const picture = new Texture(app.graphicsDevice, { name: 'cut', width: 64, height: 4, mipmaps: true });
    picture.setSource(c);
    const cut = new StandardMaterial();
    cut.useLighting = false;
    cut.useSkybox = false;
    cut.diffuse = new Color(0, 0, 0);
    cut.specular = new Color(0, 0, 0);
    cut.emissive = new Color(1, 1, 1);
    cut.emissiveMap = picture;
    cut.opacityMap = picture;
    cut.opacityMapChannel = 'a';
    cut.opacityVertexColor = true;
    cut.opacityVertexColorChannel = 'a';
    cut.blendType = BLEND_NORMAL;
    cut.cull = CULLFACE_NONE;
    cut.depthWrite = false;
    cut.depthBias = -2;
    cut.slopeDepthBias = -2;
    cut.update();
    this.cuts = new Mesh(app.graphicsDevice);
    this.cuts.clear(true, false, LIMIT * 2, LIMIT * 6);
    this.cutsEntity = new Entity('cuts');
    this.cutsEntity.addComponent('render', { castShadows: false, receiveShadows: false });
    const mi = new MeshInstance(this.cuts, cut);
    mi.cull = false;
    this.cutsEntity.render!.meshInstances = [mi];
    this.cutsEntity.enabled = false;
    this.root.addChild(this.cutsEntity);
  }

  private show(entity: Entity, shape: Shape, material: StandardMaterial, shadows: boolean) {
    if (!shape.indices.length) {
      entity.enabled = false;
      return;
    }
    entity.enabled = true;
    const mesh = new Mesh(this.app.graphicsDevice);
    mesh.setPositions(shape.positions);
    if (shape.normals.length) mesh.setNormals(shape.normals);
    if (shape.uvs.length) mesh.setUvs(0, shape.uvs);
    mesh.setColors32(shape.colors);
    mesh.setIndices(shape.indices);
    mesh.update(PRIMITIVE_TRIANGLES);
    const mi = new MeshInstance(mesh, material);
    mi.mask = MASK_AFFECT_DYNAMIC;
    // Taking the old one off destroys its mesh with it.
    if (entity.render) entity.removeComponent('render');
    entity.addComponent('render', { meshInstances: [mi], castShadows: shadows, receiveShadows: shadows });
  }

  /** The shallow rim round it, pale under the water. */
  private rim(field: Field): Shape {
    const v = corners((n) => field.ice[n] === 1, 9);
    const out: Shape = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
    const nx = GX + 1;
    v.forEach((a, n) => {
      const k = Math.min(1, Math.max(0, (a - 0.015) / 0.5));
      out.positions.push((n % nx) * CELL - WIDE / 2, 0, Math.floor(n / nx) * CELL - DEEP / 2);
      out.colors.push(255, 255, 255, Math.round(k * k * (3 - 2 * k) * 215));
    });
    for (let j = 0; j < GZ; j++)
      for (let i = 0; i < GX; i++) {
        const n = j * nx + i;
        if (v[n]! + v[n + 1]! + v[n + nx]! + v[n + nx + 1]! < 0.03) continue;
        out.indices.push(n, n + nx, n + 1, n + 1, n + nx, n + nx + 1);
      }
    return out;
  }

  private clear() {
    for (const a of this.adrift) a.entity.destroy();
    for (const s of this.things) s.entity.destroy();
    this.adrift = [];
    this.things = [];
    this.known = 0;
    this.version = -1;
  }

  /** `frame`: the clock of the ice, with a fraction. */
  update(dt: number, field: Field | null, frame: number) {
    this.time += dt;
    const { time } = this;
    this.sea.normalMapOffset.set(time * 0.006, time * 0.011);
    this.sea.update();
    if (!field) return;
    if (field !== this.field) {
      this.clear();
      this.field = field;
      for (const thing of field.things) {
        const entity = this.make(thing.kind);
        entity.setLocalPosition(thing.x, 0, thing.z);
        entity.setLocalEulerAngles(0, thing.turn * 360, 0);
        this.root.addChild(entity);
        this.things.push({ thing, entity, on: null, sunk: 0 });
      }
    }
    if (field.version !== this.version) {
      this.version = field.version;
      this.show(
        this.land,
        slab((n) => field.ice[n] === 1),
        this.iceMaterial,
        true,
      );
      this.show(this.shelf, this.rim(field), this.shelfMaterial, false);
    }
    for (; this.known < field.floes.length; this.known++) this.launch(field.floes[this.known]!, frame);
    for (const a of this.adrift) {
      const t = (frame - a.floe.at) / 60;
      const far = drifted(frame - a.floe.at);
      const k = Math.min(1, t / 0.8);
      const down = Math.max(0, t - AFLOAT);
      a.entity.setLocalPosition(
        a.floe.x + a.floe.dx * far,
        Math.sin(time * 2 + a.beat) * 0.035 * k - 0.05 * k - down * down * 0.3,
        a.floe.z + a.floe.dz * far,
      );
      const sway = Math.sin(time * 1.7 + a.beat) * 1.1 * k;
      a.entity.setLocalEulerAngles(a.lean[0] * k + sway, 0, a.lean[1] * k + sway * 0.7);
    }
    const old = this.adrift.filter((a) => (frame - a.floe.at) / 60 > GONE);
    for (const a of old) {
      this.things = this.things.filter((s) => s.on !== a);
      a.entity.destroy();
    }
    if (old.length) this.adrift = this.adrift.filter((a) => !old.includes(a));
    for (const s of this.things) {
      if (s.on || field.stands(s.thing)) continue;
      // The sun took the ground from under it.
      s.sunk += dt;
      s.entity.setLocalPosition(s.thing.x, -s.sunk * s.sunk * 0.8, s.thing.z);
      s.entity.setLocalEulerAngles(s.sunk * 14, s.thing.turn * 360, s.sunk * 9);
      s.entity.enabled = s.sunk < 2.2;
    }
  }

  private launch(floe: Floe, frame: number) {
    // Long under by now (a page that has just come), or only slush.
    if ((frame - floe.at) / 60 > GONE || Field.crumbles(floe)) return;
    const cells = new Set(floe.cells);
    const entity = new Entity('floe');
    this.root.addChild(entity);
    this.show(
      entity,
      slab((n) => cells.has(n), floe.x, floe.z),
      this.iceMaterial,
      true,
    );
    // It tips outwards, small ones more than big ones.
    const tip = 2 + 5 * Math.min(1, 160 / cells.size);
    const a: Adrift = { floe, entity, lean: [floe.dz * tip, -floe.dx * tip], beat: floe.id * 1.7 };
    this.adrift.push(a);
    for (const s of this.things) {
      if (s.on || s.sunk || !cells.has(cellAt(s.thing.x, s.thing.z))) continue;
      s.on = a;
      entity.addChild(s.entity);
      s.entity.setLocalPosition(s.thing.x - floe.x, 0, s.thing.z - floe.z);
    }
  }

  /** The height of the ground at (x, z) for somebody on piece `floe`, or null if there is only water. */
  ground(x: number, z: number, floe: number, frame: number): number | null {
    const { field } = this;
    if (!field || field.on(x, z)) return 0;
    const a = this.adrift.find((q) => q.floe.id === floe);
    if (!a) return null;
    const far = drifted(frame - a.floe.at);
    const n = cellAt(x - a.floe.dx * far, z - a.floe.dz * far);
    return a.floe.cells.includes(n) ? a.entity.getLocalPosition().y : null;
  }

  /** Every cut there is, by who made it: they close up as they freeze over. */
  draw(lines: Iterable<readonly CutPoint[]>, frame: number) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (const line of lines)
      for (let i = 0; i < line.length && positions.length / 6 < LIMIT; i++) {
        const p = line[i]!;
        const before = p.start ? null : line[i - 1];
        const after = line[i + 1]?.start ? null : line[i + 1];
        const [a, b] = [before ?? p, after ?? p];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const age = Math.min(1, Math.max(0, (frame - p.at) / HEAL));
        const wide = 0.15 * (1 - age * 0.72);
        const [nx, nz] = [(-(b.z - a.z) / l) * wide, ((b.x - a.x) / l) * wide];
        const n = positions.length / 3;
        positions.push(p.x - nx, 0.012, p.z - nz, p.x + nx, 0.012, p.z + nz);
        uvs.push(0, 0.5, 1, 0.5);
        const alpha = Math.round(255 * Math.min(1, (1 - age) * 2.2));
        colors.push(255, 255, 255, alpha, 255, 255, 255, alpha);
        if (before) indices.push(n - 2, n - 1, n, n - 1, n + 1, n);
      }
    this.cutsEntity.enabled = indices.length > 0;
    if (!indices.length) return;
    this.cuts.setPositions(positions);
    this.cuts.setUvs(0, uvs);
    this.cuts.setColors32(colors);
    this.cuts.setIndices(indices);
    this.cuts.update(PRIMITIVE_TRIANGLES, false);
  }
}
