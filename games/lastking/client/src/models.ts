import { clipsOf, loadModels, pinnedMesh, type DownloadProgress } from '@rally/game-kit';
import type { AnimTrack, Application, ContainerResource, Mesh } from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/**
 * Last King's models (CC0, Quaternius' Ultimate Animated Character Pack and Survival Pack; games/lastking/scripts/
 * models.ts writes ./models with the shared pipeline): six rulers sharing one skeleton and one clip file, their helmet
 * and a wall torch.
 */

const FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });

export type PropName = keyof typeof MODELS.props;

export interface Models {
  /** By seat. */
  kings: ContainerResource[];
  clips: Map<string, AnimTrack>;
  props: Record<PropName, Mesh>;
}

/** Load everything (in parallel); `progress` gets 0…1 and the bytes so far. */
export async function loadKingModels(
  app: Application,
  progress: (f: number, bytes: DownloadProgress) => void = () => {},
): Promise<Models> {
  const res = await loadModels(app, FILES, [...MODELS.kings, 'clips', 'props'], progress);
  // Kings swap their character's mesh for one in their colours, which would leave the original with no reference; the
  // next match copies from it, so it holds a reference of its own (see game-kit's pinnedMesh).
  for (const k of MODELS.kings) pinnedMesh(res[k]!);
  return {
    kings: MODELS.kings.map((k) => res[k]!),
    clips: clipsOf(res.clips!),
    props: Object.fromEntries(
      Object.entries(MODELS.props).map(([name, i]) => [name, pinnedMesh(res.props!, i)]),
    ) as Record<PropName, Mesh>,
  };
}

export { MODELS };
