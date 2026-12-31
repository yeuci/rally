import { bakedMaterial, makeSurroundings } from '@rally/game-kit';
import {
  type Application,
  BoundingBox,
  type Entity,
  MASK_AFFECT_LIGHTMAPPED,
  type RenderComponent,
  type StandardMaterial,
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

export function makeRoom(app: Application, models: Models, parent: Entity): Room {
  const env = makeSurroundings(app, models.reflections);
  const makeMaterial = (name: string) =>
    bakedMaterial(name, {
      materials: ROOM_MATERIALS,
      lightScale: LIGHT_SCALE,
      pictures: models.pictures,
      env,
      box: REFLECTION_BOX,
      twoSided: ['leaf' satisfies RoomMaterialName],
    });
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
