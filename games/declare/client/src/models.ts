import {
  type BakedMaterial,
  type ClaySkin,
  type DownloadProgress,
  clipsOf,
  loadModels,
  loadPicture,
  pictureTexture,
  reflectionsTexture,
} from '@rally/game-kit';
import {
  ADDRESS_CLAMP_TO_EDGE,
  type AnimTrack,
  type Application,
  type ContainerResource,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  PIXELFORMAT_RGBA8,
  Texture,
} from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/**
 * The game's own sculpted cast, things, suitcase and customs hall (written into ./models by
 * games/declare/scripts/models.ts), and what the scanner sees of the things.
 */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type CastName = (typeof MODELS.cast)[number];
export type SheetName = (typeof MODELS.sheets)[number];
export type ClipName = keyof typeof MODELS.clips;
export type RoomMaterialName = keyof typeof MODELS.room.materials;
export const ROOM_MATERIALS: Readonly<Record<string, BakedMaterial>> = MODELS.room.materials;
export const LIGHT_SCALE = MODELS.room.lightScale;

export interface Models {
  cast: Record<CastName, ContainerResource>;
  /** What is packed, one mesh each by name, and the case: `tray`, `lid` and `shut`. */
  sheets: Record<SheetName, ContainerResource>;
  skins: Record<CastName | SheetName, ClaySkin>;
  clips: Map<string, AnimTrack>;
  room: ContainerResource;
  /** Tiling pictures and `<name>-normal` maps of the room, and `light`, by file name. */
  pictures: Map<string, Texture>;
  /** The hall all round, linear light, equirectangular. */
  reflections: Texture;
  /** How much of each stuff a ray through a thing meets (red organic, green plastic, blue metal), a tile a thing. */
  xray: Texture;
  /** The same of the case. */
  xrayCase: Texture;
}

/** Amounts, not colours: no sRGB, no tiling, soft from any size. */
function amounts(app: Application, name: string, img: HTMLImageElement): Texture {
  const t = new Texture(app.graphicsDevice, {
    name,
    width: img.naturalWidth,
    height: img.naturalHeight,
    format: PIXELFORMAT_RGBA8,
    mipmaps: true,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE,
    flipY: false,
  });
  t.setSource(img);
  return t;
}

/** Load everything in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadDeclareModels(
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
  const skinned = [...MODELS.cast, ...MODELS.sheets];
  const files = pictureNames.length + skinned.length * kinds.length + 3;
  let images = 0;
  let modelShare = 0;
  let modelBytes: DownloadProgress | undefined;
  const tell = () => progress(modelShare * 0.5 + (images / files) * 0.5, modelBytes);
  const image = async (file: string) => {
    const img = await loadPicture(IMAGE_FILES, file);
    images++;
    tell();
    return img;
  };

  const [containers, pictures, skins, reflections, xray, xrayCase] = await Promise.all([
    loadModels(app, MODEL_FILES, [...skinned, 'clips', 'room'], (f, bytes) => {
      modelShare = f;
      modelBytes = bytes;
      tell();
    }),
    Promise.all(
      pictureNames.map(async (n) => {
        const img = await image(`${n}.webp`);
        const clamp = n === 'light' || n === 'sky';
        return [n, pictureTexture(app, n, img, { data: n.endsWith('-normal'), clamp })] as const;
      }),
    ),
    Promise.all(
      skinned.map(async (n) => {
        const [color, normal, mask] = await Promise.all(
          kinds.map(async (k) =>
            pictureTexture(app, `${n}-${k}`, await image(`${n}-${k}.webp`), { data: k !== 'color', clamp: true }),
          ),
        );
        return [n, { color: color!, normal: normal!, mask: mask! }] as const;
      }),
    ),
    image('reflections.png').then((img) => reflectionsTexture(app, img, MODELS.room.reflectionScale)),
    image('xray.webp').then((img) => amounts(app, 'xray', img)),
    image('case.webp').then((img) => amounts(app, 'case', img)),
  ]);
  const pick = <N extends string>(names: readonly N[]) =>
    Object.fromEntries(names.map((n) => [n, containers[n]!])) as Record<N, ContainerResource>;
  return {
    cast: pick(MODELS.cast),
    sheets: pick(MODELS.sheets),
    skins: Object.fromEntries(skins) as Models['skins'],
    clips: clipsOf(containers.clips!),
    room: containers.room!,
    pictures: new Map(pictures),
    reflections,
    xray,
    xrayCase,
  };
}

export { MODELS };
