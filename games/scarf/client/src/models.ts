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

/** The game's own sculpted people, things and market (written into ./models by games/scarf/scripts/models.ts). */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type CastName = (typeof MODELS.cast)[number];
export type ClipName = keyof typeof MODELS.clips;
export const MATERIALS: Readonly<Record<string, BakedMaterial>> = MODELS.materials;
export const LIGHT_SCALE = MODELS.lightScale;

export interface Models {
  cast: Record<CastName, ContainerResource>;
  /** Balls of wool, tassels, the star …: one mesh each, by name. */
  things: ContainerResource;
  market: ContainerResource;
  /** `wool` is what scarves are knitted of: it tiles. */
  skins: Record<CastName | 'things' | 'wool', ClaySkin>;
  clips: Map<string, AnimTrack>;
  /** Tiling pictures and `<name>-normal` maps by material, and `light`. */
  pictures: Map<string, Texture>;
  reflections: Texture;
}

/** Load everything, in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadScarfModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  // What stands on the market shares the sheet of what moves.
  const materials = Object.entries(MATERIALS).filter(([n]) => n !== 'things');
  const pictureNames = [
    'light',
    ...materials.filter(([, m]) => m.picture).map(([n]) => n),
    ...materials.filter(([, m]) => m.bumps).map(([n]) => `${n}-normal`),
  ];
  const kinds = ['color', 'normal', 'mask'] as const;
  const skinned = [...MODELS.cast, 'things' as const, 'wool' as const];
  const files = pictureNames.length + skinned.length * kinds.length + 1;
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
    loadModels(app, MODEL_FILES, [...MODELS.cast, 'things', 'market', 'clips'], (f, bytes) => {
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
      skinned.map(async (n) => {
        const [color, normal, mask] = await Promise.all(
          kinds.map(async (k) =>
            pictureTexture(app, `${n}-${k}`, await image(`${n}-${k}.webp`), {
              data: k !== 'color',
              clamp: n !== 'wool',
            }),
          ),
        );
        return [n, { color: color!, normal: normal!, mask: mask! }] as const;
      }),
    ),
    image('reflections.png').then((img) => reflectionsTexture(app, img, MODELS.reflectionScale)),
  ]);
  const skin = Object.fromEntries(skins) as Models['skins'];
  return {
    cast: Object.fromEntries(MODELS.cast.map((n) => [n, containers[n]!])) as Record<CastName, ContainerResource>,
    things: containers.things!,
    market: containers.market!,
    skins: skin,
    clips: clipsOf(containers.clips!),
    pictures: new Map<string, Texture>([
      ...pictures,
      ['things', skin.things.color],
      ['things-normal', skin.things.normal],
    ]),
    reflections,
  };
}

export { MODELS };
