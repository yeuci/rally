import { clipsOf, loadModels, modelUrl, type DownloadProgress } from '@rally/game-kit';
import {
  ADDRESS_CLAMP_TO_EDGE,
  ADDRESS_REPEAT,
  type AnimTrack,
  type Application,
  type ContainerResource,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  FloatPacking,
  PIXELFORMAT_RGBA16F,
  PIXELFORMAT_RGBA8,
  PIXELFORMAT_SRGBA8,
  TEXTUREPROJECTION_EQUIRECT,
  Texture,
} from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/**
 * The game's own sculpted cast and lobby (written into ./models by games/lift/scripts/models.ts): skinned characters on
 * one skeleton with one clip file, the room in pieces, their textures, and the room's baked light and reflections.
 */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type CastName = (typeof MODELS.cast)[number];
export type ClipName = keyof typeof MODELS.clips;

export interface RoomMaterial {
  rough: number;
  metal: number;
  glow: number;
  color: readonly [number, number, number];
  picture: boolean;
  bumps: boolean;
}
export type RoomMaterialName = keyof typeof MODELS.room.materials;
export const ROOM_MATERIALS: Readonly<Record<string, RoomMaterial>> = MODELS.room.materials;
export const LIGHT_SCALE = MODELS.room.lightScale;

export interface CastTextures {
  color: Texture;
  normal: Texture;
  /** R = where the player's colour goes, G = roughness, B = metal. */
  mask: Texture;
}

export interface Models {
  cast: Record<CastName, ContainerResource>;
  skins: Record<CastName, CastTextures>;
  clips: Map<string, AnimTrack>;
  room: ContainerResource;
  /** Tiling pictures and `<name>-normal` maps of the room, and `light`, by file name. */
  pictures: Map<string, Texture>;
  /** The room all round, linear light, equirectangular. */
  reflections: Texture;
}

async function loadImage(file: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = modelUrl(IMAGE_FILES, file);
  await img.decode().catch(() => {
    throw new Error(`${file} did not load`);
  });
  return img;
}

function makeTexture(app: Application, name: string, img: HTMLImageElement, data: boolean, clamp: boolean): Texture {
  const address = clamp ? ADDRESS_CLAMP_TO_EDGE : ADDRESS_REPEAT;
  const texture = new Texture(app.graphicsDevice, {
    name,
    width: img.naturalWidth,
    height: img.naturalHeight,
    format: data ? PIXELFORMAT_RGBA8 : PIXELFORMAT_SRGBA8,
    mipmaps: true,
    anisotropy: 4,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: address,
    addressV: address,
    flipY: false,
  });
  texture.setSource(img);
  return texture;
}

/** The reflections picture holds sqrt(light / scale): back to light, as half floats. */
function makeReflections(app: Application, img: HTMLImageElement): Texture {
  const { naturalWidth: width, naturalHeight: height } = img;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const bytes = ctx.getImageData(0, 0, width, height).data;
  const half = Uint16Array.from({ length: 256 }, (_, v) =>
    FloatPacking.float2Half((v / 255) ** 2 * MODELS.room.reflectionScale),
  );
  const one = FloatPacking.float2Half(1);
  const texture = new Texture(app.graphicsDevice, {
    name: 'reflections',
    width,
    height,
    format: PIXELFORMAT_RGBA16F,
    projection: TEXTUREPROJECTION_EQUIRECT,
    mipmaps: false,
    minFilter: FILTER_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE,
  });
  const out = texture.lock() as Uint16Array;
  for (let i = 0; i < bytes.length; i++) out[i] = i % 4 === 3 ? one : half[bytes[i]!]!;
  texture.unlock();
  return texture;
}

/** Load everything in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadLiftModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  const materials = Object.entries(ROOM_MATERIALS);
  const pictureNames = [
    ...materials.filter(([, m]) => m.picture).map(([n]) => n),
    ...materials.filter(([, m]) => m.bumps).map(([n]) => `${n}-normal`),
    'light',
  ];
  const kinds = ['color', 'normal', 'mask'] as const;
  const files = pictureNames.length + MODELS.cast.length * kinds.length + 1;
  let images = 0;
  let modelShare = 0;
  let modelBytes: DownloadProgress | undefined;
  const tell = () => progress(modelShare * 0.5 + (images / files) * 0.5, modelBytes);
  const image = async (file: string) => {
    const img = await loadImage(file);
    images++;
    tell();
    return img;
  };

  const [containers, pictures, skins, reflections] = await Promise.all([
    loadModels(app, MODEL_FILES, [...MODELS.cast, 'clips', 'room'], (f, bytes) => {
      modelShare = f;
      modelBytes = bytes;
      tell();
    }),
    Promise.all(
      pictureNames.map(async (n) => {
        const img = await image(`${n}.webp`);
        return [n, makeTexture(app, n, img, n.endsWith('-normal'), n === 'light')] as const;
      }),
    ),
    Promise.all(
      MODELS.cast.map(async (n) => {
        const [color, normal, mask] = await Promise.all(
          kinds.map(async (k) => makeTexture(app, `${n}-${k}`, await image(`${n}-${k}.webp`), k !== 'color', true)),
        );
        return [n, { color: color!, normal: normal!, mask: mask! }] as const;
      }),
    ),
    image('reflections.png').then((img) => makeReflections(app, img)),
  ]);
  return {
    cast: Object.fromEntries(MODELS.cast.map((n) => [n, containers[n]!])) as Models['cast'],
    skins: Object.fromEntries(skins) as Models['skins'],
    clips: clipsOf(containers.clips!),
    room: containers.room!,
    pictures: new Map(pictures),
    reflections,
  };
}

export { MODELS };
