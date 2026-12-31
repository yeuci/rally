import { bakedMaterial, makeSurroundings } from '@rally/game-kit';
import {
  type Application,
  BLEND_ADDITIVE,
  BoundingBox,
  Color,
  type Entity,
  MASK_AFFECT_LIGHTMAPPED,
  type RenderComponent,
  StandardMaterial,
  type Texture,
  Vec2,
  Vec3,
} from 'playcanvas';
import { LIGHT_SCALE, type Models, ROOM_MATERIALS, type RoomMaterialName } from './models.ts';

/** The customs hall and the packing table: modelled and lit in Blender (scripts/sculpt/room.py), not a light in them. */

/** Sizes shared with room.py; Blender's y is -z here. */
export const BELT_Y = 1.0;
export const MACHINE = { w: 4.5, d: 2.7, h: 3.35 } as const;
/** The monitor over the machine: its middle, and how big its picture is. */
export const MONITOR = { x: 0, y: 6.35, z: 0.28, w: 5.64, h: 4.2 } as const;
/** The preview on the table, from the middle of the case. */
export const VIEWER = { x: 0, y: 0.215, z: 3.95, w: 3.36, h: 2.5 } as const;
export const SIGN_TOP = 10.6;
/** The table stands far to the side of the hall. */
export const TABLE_X = -40;

/** What the hall's reflections are projected on. */
const HALL_BOX = new BoundingBox(new Vec3(0, 6, 2), new Vec3(9, 6.5, 9));

export interface Room {
  env: Texture;
  box: BoundingBox;
  hall: Entity;
  table: Entity;
  plane: Entity;
  /** The scanner's light, to sweep along the belt. */
  beam: Entity;
  /** Run the conveyor on by `dx`. */
  runBelt(dx: number): void;
}

export function makeRoom(app: Application, models: Models, parent: Entity): Room {
  const env = makeSurroundings(app, models.reflections);
  const make = (box: BoundingBox | null) => {
    const made = new Map<string, StandardMaterial>();
    return (name: string) => {
      let m = made.get(name);
      if (!m) {
        m = bakedMaterial(name, {
          materials: ROOM_MATERIALS,
          lightScale: LIGHT_SCALE,
          pictures: models.pictures,
          env,
          box,
          twoSided: ['leaf' satisfies RoomMaterialName],
          glow: 2.2,
        });
        made.set(name, m);
      }
      return m;
    };
  };
  // The table is nowhere near the hall's walls: what it mirrors is far away.
  const [inHall, onTable] = [make(HALL_BOX), make(null)];
  const ray = new StandardMaterial();
  ray.useLighting = false;
  ray.useSkybox = false;
  ray.diffuse = new Color(0, 0, 0);
  ray.emissive = new Color(0.16, 0.6, 1);
  ray.emissiveIntensity = 0.6;
  ray.blendType = BLEND_ADDITIVE;
  ray.depthWrite = false;
  ray.update();

  const root = models.room.instantiateRenderEntity({ castShadows: false });
  parent.addChild(root);
  for (const render of root.findComponents('render') as RenderComponent[]) {
    render.receiveShadows = false;
    const { name } = render.entity;
    for (const mi of render.meshInstances) {
      const material = mi.material!.name;
      mi.material = name === 'beam' ? ray : name === 'table' ? onTable(material) : inHall(material);
      mi.mask = MASK_AFFECT_LIGHTMAPPED;
    }
  }
  const piece = (name: string) => {
    const e = root.findByName(name) as Entity | null;
    if (!e) throw new Error(`the room has no ${name}`);
    return e;
  };
  const room: Room = {
    env,
    box: HALL_BOX,
    hall: piece('hall'),
    table: piece('table'),
    plane: piece('plane'),
    beam: piece('beam'),
    runBelt(dx) {
      const m = inHall('rubber' satisfies RoomMaterialName);
      const at = (((m.diffuseMapOffset.x - dx) % 1) + 1) % 1;
      m.diffuseMapOffset = m.normalMapOffset = new Vec2(at, 0);
      m.update();
    },
  };
  room.table.setLocalPosition(TABLE_X, 0, 0);
  // Where its light was baked.
  room.plane.setLocalPosition(3.4, -0.8, -15.5);
  room.plane.setLocalEulerAngles(0, (-0.42 * 180) / Math.PI, 0);
  return room;
}
