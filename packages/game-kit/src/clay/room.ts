import {
  type Application,
  type BoundingBox,
  CUBEPROJ_BOX,
  CULLFACE_NONE,
  Color,
  EnvLighting,
  StandardMaterial,
  type Texture,
} from 'playcanvas';

/**
 * Rooms modelled and lit in Blender (tooling/clay/bake.py), shown without a single light: matte surfaces read the baked
 * light map; metal and polish mirror the room itself through an environment atlas.
 */

export interface BakedMaterial {
  rough: number;
  metal: number;
  glow: number;
  color: readonly [number, number, number];
  picture: boolean;
  bumps: boolean;
}

/** Linear light as the engine wants a material's colour: it takes sRGB and makes it linear again. */
export const fromLinear = (r: number, g: number, b: number) =>
  new Color(r ** (1 / 2.2), g ** (1 / 2.2), b ** (1 / 2.2));

/** What everything in the room mirrors, made of a picture of it (see `reflectionsTexture`). */
export function makeSurroundings(app: Application, reflections: Texture): Texture {
  const lighting = () => EnvLighting.generateLightingSource(reflections, { size: 256 });
  const source = lighting();
  const env = EnvLighting.generateAtlas(source, { size: 512 });
  source.destroy();
  // Rendered on the GPU, so a lost context (iOS, in the background) loses it.
  app.graphicsDevice.on('devicerestored', () => {
    const again = lighting();
    EnvLighting.generateAtlas(again, { target: env, size: 512 });
    again.destroy();
  });
  return env;
}

export interface BakedRoomOptions {
  materials: Readonly<Record<string, BakedMaterial>>;
  /** The light map holds light / lightScale. */
  lightScale: number;
  /** Tiling pictures and `<name>-normal` maps by file name, and `light`. */
  pictures: ReadonlyMap<string, Texture>;
  env: Texture;
  /** What the reflections are projected on: the walls. Null: as if they were far away. */
  box: BoundingBox | null;
  /** Materials seen from both sides (leaves). */
  twoSided?: readonly string[];
  /** How bright lamps look. */
  glow?: number;
}

/** One of the room's materials, made anew each time: keep it. */
export function bakedMaterial(name: string, options: BakedRoomOptions): StandardMaterial {
  const { materials, lightScale, pictures, env, box, twoSided = [], glow = 3 } = options;
  const d = materials[name];
  if (!d) throw new Error(`the room has no material ${name}`);
  const m = new StandardMaterial();
  m.name = name;
  m.useMetalness = true;
  m.metalness = d.metal;
  m.gloss = 1 - d.rough;
  m.envAtlas = env;
  m.useSkybox = false;
  if (box) {
    m.cubeMapProjection = CUBEPROJ_BOX;
    m.cubeMapProjectionBox = box;
  }
  // Metal takes its light from the reflections instead of the light map.
  const k = d.metal ? 1 : lightScale;
  if (d.picture) {
    m.diffuseMap = pictures.get(name)!;
    m.diffuse = fromLinear(k, k, k);
  } else {
    m.diffuse = fromLinear(d.color[0] * k, d.color[1] * k, d.color[2] * k);
  }
  if (d.bumps) {
    m.normalMap = pictures.get(`${name}-normal`)!;
    m.bumpiness = 0.8;
  }
  if (d.glow) {
    m.emissive = d.picture ? new Color(1, 1, 1) : fromLinear(...d.color);
    if (d.picture) {
      m.emissiveMap = pictures.get(name)!;
      m.diffuse = new Color(0, 0, 0);
    }
    m.emissiveIntensity = d.picture ? 1 : glow;
  } else {
    m.lightMap = pictures.get('light')!;
    m.lightMapUv = 1;
    m.lightMapChannel = 'rgb';
  }
  if (twoSided.includes(name)) {
    m.cull = CULLFACE_NONE;
    m.twoSidedLighting = true;
  }
  m.update();
  return m;
}
