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

/** The game's own sculpted people and things, and what the ground is made of (written into ./models by
 * games/yard/scripts/models.ts). */

const MODEL_FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });
const IMAGE_FILES = import.meta.glob<string>('./models/*.{webp,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

export type CastName = (typeof MODELS.cast)[number];
export type ClipName = keyof typeof MODELS.clips;

const GROUND = ['grass', 'grass-normal', 'road', 'road-normal', 'snow-normal'] as const;
export type GroundName = (typeof GROUND)[number];

export interface Models {
  cast: Record<CastName, ContainerResource>;
  /** Tractors, houses, the salt …: one mesh each, by name. */
  things: ContainerResource;
  skins: Record<CastName | 'things', ClaySkin>;
  clips: Map<string, AnimTrack>;
  /** What the ground is made of; they tile. */
  ground: Record<GroundName, Texture>;
  reflections: Texture;
}

/** Load everything, in parallel; `progress` gets 0…1 and the bytes of the models. */
export async function loadYardModels(
  app: Application,
  progress: (f: number, bytes?: DownloadProgress) => void = () => {},
): Promise<Models> {
  const kinds = ['color', 'normal', 'mask'] as const;
  const skinned = [...MODELS.cast, 'things' as const];
  const files = GROUND.length + skinned.length * kinds.length + 1;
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
      GROUND.map(async (n) => {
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
  const skin = Object.fromEntries(skins) as Models['skins'];
  return {
    cast: Object.fromEntries(MODELS.cast.map((n) => [n, containers[n]!])) as Record<CastName, ContainerResource>,
    things: containers.things!,
    skins: skin,
    clips: clipsOf(containers.clips!),
    ground: Object.fromEntries(pictures) as Models['ground'],
    reflections,
  };
}

export { MODELS };
