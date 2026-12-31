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
import type { AnimTrack, Application, ContainerResource, Texture } from 'playcanvas';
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

export type RoomMaterialName = keyof typeof MODELS.room.materials;
export const ROOM_MATERIALS: Readonly<Record<string, BakedMaterial>> = MODELS.room.materials;
export const LIGHT_SCALE = MODELS.room.lightScale;

export interface Models {
  cast: Record<CastName, ContainerResource>;
  skins: Record<CastName, ClaySkin>;
  clips: Map<string, AnimTrack>;
  room: ContainerResource;
  /** Tiling pictures and `<name>-normal` maps of the room, and `light`, by file name. */
  pictures: Map<string, Texture>;
  /** The room all round, linear light, equirectangular. */
  reflections: Texture;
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
    const img = await loadPicture(IMAGE_FILES, file);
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
        return [n, pictureTexture(app, n, img, { data: n.endsWith('-normal'), clamp: n === 'light' })] as const;
      }),
    ),
    Promise.all(
      MODELS.cast.map(async (n) => {
        const [color, normal, mask] = await Promise.all(
          kinds.map(async (k) =>
            pictureTexture(app, `${n}-${k}`, await image(`${n}-${k}.webp`), { data: k !== 'color', clamp: true }),
          ),
        );
        return [n, { color: color!, normal: normal!, mask: mask! }] as const;
      }),
    ),
    image('reflections.png').then((img) => reflectionsTexture(app, img, MODELS.room.reflectionScale)),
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
