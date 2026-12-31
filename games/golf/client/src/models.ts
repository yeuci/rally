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
 * The game's own sculpted golfers, balls and villages (written into ./models by games/golf/scripts/models.ts). The
 * villages are big: each is fetched when its hole comes up, or while the one before is played.
 */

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
/** Where a windmill's sails turn: x, y, z, and how far the tower is turned (radians). */
export const FANS: Readonly<Record<string, readonly [number, number, number, number]>> = MODELS.fans;

export interface HoleAssets {
  key: string;
  village: ContainerResource;
  /** The light on it: made into a texture only while the hole is on screen (it is large). */
  light: HTMLImageElement;
}
export interface Models {
  cast: Record<CastName, ContainerResource>;
  /** Balls, clubs, sheep …: one mesh each, by name. */
  moving: ContainerResource;
  skins: Record<CastName | 'moving', ClaySkin>;
  clips: Map<string, AnimTrack>;
  /** Tiling pictures and `<name>-normal` maps, by material. */
  pictures: Map<string, Texture>;
  reflections: Texture;
  hole(key: string): Promise<HoleAssets>;
  /** The hole if it is here already. */
  ready(key: string): HoleAssets | null;
}

/** Load what every hole needs, in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadGolfModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  const materials = Object.entries(MATERIALS);
  const pictureNames = [
    ...materials.filter(([, m]) => m.picture).map(([n]) => n),
    ...materials.filter(([, m]) => m.bumps).map(([n]) => `${n}-normal`),
  ];
  const kinds = ['color', 'normal', 'mask'] as const;
  const skinned = [...MODELS.cast, 'moving' as const];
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
    loadModels(app, MODEL_FILES, [...skinned, 'clips'], (f, bytes) => {
      modelShare = f;
      modelBytes = bytes;
      tell();
    }),
    Promise.all(
      pictureNames.map(async (n) => {
        const img = await image(`${n}.webp`);
        return [n, pictureTexture(app, n, img, { data: n.endsWith('-normal') })] as const;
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
    image('reflections.png').then((img) => reflectionsTexture(app, img, MODELS.reflectionScale)),
  ]);

  const coming = new Map<string, Promise<HoleAssets>>();
  const here = new Map<string, HoleAssets>();
  const hole = (key: string) => {
    let p = coming.get(key);
    if (!p) {
      p = Promise.all([
        loadModels(app, MODEL_FILES, [`hole-${key}`]),
        loadPicture(IMAGE_FILES, `light-${key}.webp`),
      ]).then(([c, light]) => {
        const assets = { key, village: c[`hole-${key}`]!, light };
        here.set(key, assets);
        return assets;
      });
      // A failed download may be tried again.
      p.catch(() => coming.delete(key));
      coming.set(key, p);
    }
    return p;
  };
  return {
    cast: Object.fromEntries(MODELS.cast.map((n) => [n, containers[n]!])) as Record<CastName, ContainerResource>,
    moving: containers.moving!,
    skins: Object.fromEntries(skins) as Models['skins'],
    clips: clipsOf(containers.clips!),
    pictures: new Map(pictures),
    reflections,
    hole,
    ready: (key) => here.get(key) ?? null,
  };
}

export { MODELS };
