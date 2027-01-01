import {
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

/** The game's own sculpted people and things, and what ice and water are made of (written into ./models by games/ice/scripts/models.ts). */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type CastName = (typeof MODELS.cast)[number];
export type ClipName = keyof typeof MODELS.clips;

export interface Models {
  cast: Record<CastName, ContainerResource>;
  /** The saw, the igloo, the bergs …: one mesh each, by name. */
  things: ContainerResource;
  skins: Record<CastName | 'things', ClaySkin>;
  clips: Map<string, AnimTrack>;
  ice: Texture;
  iceNormal: Texture;
  waterNormal: Texture;
  reflections: Texture;
}

/** Load everything, in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadIceModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  const pictureNames = ['ice', 'ice-normal', 'water-normal'] as const;
  const kinds = ['color', 'normal', 'mask'] as const;
  const skinned = [...MODELS.cast, 'things' as const];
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
        return pictureTexture(app, n, img, { data: n.endsWith('-normal') });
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
  const skin = Object.fromEntries(skins) as Models['skins'];
  return {
    cast: Object.fromEntries(MODELS.cast.map((n) => [n, containers[n]!])) as Record<CastName, ContainerResource>,
    things: containers.things!,
    skins: skin,
    clips: clipsOf(containers.clips!),
    ice: pictures[0]!,
    iceNormal: pictures[1]!,
    waterNormal: pictures[2]!,
    reflections,
  };
}

export { MODELS };
