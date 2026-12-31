import { loadModels, pinnedMesh, type DownloadProgress } from '@rally/game-kit';
import type { Application, Mesh } from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/**
 * Crowd Surge's models (CC0, Quaternius; games/surge/scripts/models.ts writes ./models with the shared pipeline): two
 * runners as flip-books of static meshes, and what stands on the islands beside the track.
 */

const FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });

export type Clip = keyof typeof MODELS.clips;
export type SceneryName = keyof typeof MODELS.scenery;

export interface Models {
  /** Every pose of every runner: `MODELS.runners[look].first + MODELS.clips[clip].at + pose`. */
  poses: Mesh[];
  scenery: Record<SceneryName, Mesh>;
}

/** Poses of one runner, all clips together. */
export const POSES = Object.values(MODELS.clips).reduce((n, c) => n + c.count, 0);

/** The pose `phase` (in loops, any number) into `clip`, counted from the runner's first. */
export function poseAt(clip: Clip, phase: number): number {
  const c = MODELS.clips[clip];
  return c.at + Math.min(c.count - 1, Math.floor((phase - Math.floor(phase)) * c.count));
}

/** Load everything (in parallel); `progress` gets 0…1 and the bytes so far. */
export async function loadSurgeModels(
  app: Application,
  progress: (f: number, bytes: DownloadProgress) => void = () => {},
): Promise<Models> {
  const res = await loadModels(app, FILES, ['runners', 'scenery'], progress);
  return {
    poses: Array.from({ length: MODELS.runners.length * POSES }, (_, i) => pinnedMesh(res.runners!, i)),
    scenery: Object.fromEntries(
      Object.entries(MODELS.scenery).map(([name, i]) => [name, pinnedMesh(res.scenery!, i)]),
    ) as Record<SceneryName, Mesh>,
  };
}

export { MODELS };
