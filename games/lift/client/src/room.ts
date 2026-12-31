import {
  type Application,
  BoundingBox,
  CUBEPROJ_BOX,
  CULLFACE_NONE,
  Color,
  type Entity,
  EnvLighting,
  MASK_AFFECT_LIGHTMAPPED,
  type RenderComponent,
  StandardMaterial,
  type Texture,
  Vec3,
} from 'playcanvas';
import { LIGHT_SCALE, type Models, ROOM_MATERIALS, type RoomMaterialName } from './models.ts';

/**
 * The lift lobby: modelled and lit in Blender (scripts/sculpt/room.py), shown here without a single light. Matte
 * surfaces read the baked light map; metal and polish mirror the room itself through an environment atlas.
 */

/** Sizes shared with room.py. */
export const DOOR = 4.2;
export const CABIN = 4.4;
export const LINTEL = 6.4;
export const DIAL_Y = LINTEL + 0.95;
/** Depth of the middle of the cabin, where the cable holds it (Blender's y, here -z). */
export const AXIS_Z = -1.4;
/** Where the cable leaves the car. */
export const CABLE_Y = CABIN + 0.8;

/** What the reflections are projected on: the walls of the lobby. */
export const REFLECTION_BOX = new BoundingBox(new Vec3(0, 6, 7), new Vec3(8.5, 6.2, 7.2));

export interface Room {
  env: Texture;
  /** The pieces that move: their origins are where room.py says. */
  car: Entity;
  strand: Entity;
  fray: Entity;
  needle: Entity;
  /** The cabin's lamps: 1 = on. */
  setLamps(level: number): void;
}

/** The engine takes sRGB colours for a material and makes them linear. */
const fromLinear = (r: number, g: number, b: number) => new Color(r ** (1 / 2.2), g ** (1 / 2.2), b ** (1 / 2.2));

export function makeRoom(app: Application, models: Models, parent: Entity): Room {
  const device = app.graphicsDevice;
  const lighting = () => EnvLighting.generateLightingSource(models.reflections, { size: 256 });
  const source = lighting();
  const env = EnvLighting.generateAtlas(source, { size: 512 });
  source.destroy();
  // Rendered on the GPU, so a lost context (iOS, in the background) loses it.
  device.on('devicerestored', () => {
    const again = lighting();
    EnvLighting.generateAtlas(again, { target: env, size: 512 });
    again.destroy();
  });

  const light = models.pictures.get('light')!;
  const makeMaterial = (name: string): StandardMaterial => {
    const d = ROOM_MATERIALS[name];
    if (!d) throw new Error(`the room has no material ${name}`);
    const m = new StandardMaterial();
    m.name = name;
    m.useMetalness = true;
    m.metalness = d.metal;
    m.gloss = 1 - d.rough;
    m.envAtlas = env;
    m.useSkybox = false;
    m.cubeMapProjection = CUBEPROJ_BOX;
    m.cubeMapProjectionBox = REFLECTION_BOX;
    // The light map holds light / LIGHT_SCALE. Metal takes its light from the reflections instead.
    const k = d.metal ? 1 : LIGHT_SCALE;
    if (d.picture) {
      m.diffuseMap = models.pictures.get(name)!;
      m.diffuse = fromLinear(k, k, k);
    } else {
      m.diffuse = fromLinear(d.color[0] * k, d.color[1] * k, d.color[2] * k);
    }
    if (d.bumps) {
      m.normalMap = models.pictures.get(`${name}-normal`)!;
      m.bumpiness = 0.8;
    }
    if (d.glow) {
      m.emissive = fromLinear(...d.color);
      m.emissiveIntensity = 3;
    } else {
      m.lightMap = light;
      m.lightMapUv = 1;
      m.lightMapChannel = 'rgb';
    }
    if (name === ('leaf' satisfies RoomMaterialName)) {
      m.cull = CULLFACE_NONE;
      m.twoSidedLighting = true;
    }
    m.update();
    return m;
  };
  const materials = new Map<string, StandardMaterial>();
  const lamps = makeMaterial('glow');

  const root = models.room.instantiateRenderEntity({ castShadows: false });
  parent.addChild(root);
  for (const render of root.findComponents('render') as RenderComponent[]) {
    render.receiveShadows = false;
    for (const mi of render.meshInstances) {
      const name = mi.material!.name;
      if (render.entity.name === 'car' && name === 'glow') mi.material = lamps;
      else {
        let m = materials.get(name);
        if (!m) materials.set(name, (m = makeMaterial(name)));
        mi.material = m;
      }
      mi.mask = MASK_AFFECT_LIGHTMAPPED;
    }
  }
  const piece = (name: string) => {
    const e = root.findByName(name) as Entity | null;
    if (!e) throw new Error(`the room has no ${name}`);
    return e;
  };
  let level = 1;
  return {
    env,
    car: piece('car'),
    strand: piece('strand'),
    fray: piece('fray'),
    needle: piece('needle'),
    setLamps(v) {
      if (v === level) return;
      level = v;
      lamps.emissiveIntensity = 0.4 + 2.6 * v;
      lamps.update();
    },
  };
}
