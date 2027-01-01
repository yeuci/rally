import {
  type BakedMaterial,
  type ClaySkin,
  type DownloadProgress,
  loadModels,
  loadPicture,
  pictureTexture,
  reflectionsTexture,
} from '@rally/game-kit';
import type { Application, ContainerResource, Texture } from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/** The game's own sculptures and places (written into ./models by games/stitch/scripts/models.ts). */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type SheetName = 'bodies' | 'parts';
export type ThingName = (typeof MODELS.bodies)[number] | (typeof MODELS.parts)[number];
export type PlaceName = 'bench' | 'ring';
export const SHEET_NAMES = ['bodies', 'parts'] as const;
export const PLACE_NAMES = ['bench', 'ring'] as const;
export const LIGHT_SCALE = MODELS.lightScale;
export const placeMaterials = (name: PlaceName): Readonly<Record<string, BakedMaterial>> => MODELS[name];

export interface Models {
  sheets: Record<SheetName, ContainerResource>;
  skins: Record<SheetName, ClaySkin>;
  places: Record<PlaceName, ContainerResource>;
  /** By file name: tiling pictures, `<name>-normal`, `<place>-light`, and the sheet that also lies about there. */
  pictures: Map<string, Texture>;
  reflections: Texture;
}

/** Load everything, in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadStitchModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  const pictureNames = PLACE_NAMES.flatMap((place) => {
    const own = Object.entries(placeMaterials(place)).filter(([n]) => n !== 'bodies');
    return [
      `${place}-light`,
      ...own.filter(([, m]) => m.picture).map(([n]) => n),
      ...own.filter(([, m]) => m.bumps).map(([n]) => `${n}-normal`),
    ];
  });
  const kinds = ['color', 'normal', 'mask'] as const;
  const files = pictureNames.length + SHEET_NAMES.length * kinds.length + 1;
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
    loadModels(app, MODEL_FILES, [...SHEET_NAMES, ...PLACE_NAMES], (f, bytes) => {
      modelShare = f;
      modelBytes = bytes;
      tell();
    }),
    Promise.all(
      pictureNames.map(async (n) => {
        const img = await image(`${n}.webp`);
        return [n, pictureTexture(app, n, img, { data: n.endsWith('-normal'), clamp: n.endsWith('-light') })] as const;
      }),
    ),
    Promise.all(
      SHEET_NAMES.map(async (n) => {
        const [color, normal, mask] = await Promise.all(
          kinds.map(async (k) =>
            pictureTexture(app, `${n}-${k}`, await image(`${n}-${k}.webp`), { data: k !== 'color', clamp: true }),
          ),
        );
        return [n, { color: color!, normal: normal!, mask: mask! }] as const;
      }),
    ),
    image('reflections.png').then((img) => reflectionsTexture(app, img, MODELS.reflectionScale)),
  ]);
  const skin = Object.fromEntries(skins) as Models['skins'];
  return {
    sheets: { bodies: containers.bodies!, parts: containers.parts! },
    skins: skin,
    places: { bench: containers.bench!, ring: containers.ring! },
    pictures: new Map<string, Texture>([
      ...pictures,
      ['bodies', skin.bodies.color],
      ['bodies-normal', skin.bodies.normal],
    ]),
    reflections,
  };
}
