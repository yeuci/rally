import { clipsOf, loadModels, pinnedMesh, type DownloadProgress } from '@rally/game-kit';
import type { AnimTrack, Application, ContainerResource, Mesh } from 'playcanvas';
import { MODELS } from './models/meta.gen.ts';

/**
 * Hold the Keep's models (CC0, Quaternius; games/keep/scripts/models.ts writes ./models with the shared pipeline): the
 * knight every hero is, the enemies as flip-books of static meshes, the towers' crews and the props.
 */

const FILES = import.meta.glob<string>('./models/*.gz', { query: '?url', import: 'default', eager: true });

export type Clip = keyof typeof MODELS.clips;
export type CrewName = keyof typeof MODELS.crew;
export type PropName = keyof typeof MODELS.props;

export interface Models {
  hero: ContainerResource;
  heroMesh: Mesh;
  clips: Map<string, AnimTrack>;
  /** Every pose of every enemy: `MODELS.horde[i].first + MODELS.clips[clip].at + pose`. */
  horde: Mesh[];
  crew: Record<CrewName, Mesh>;
  props: Record<PropName, Mesh>;
}

/** Poses of one enemy, all clips together. */
export const POSES = Object.values(MODELS.clips).reduce((n, c) => n + c.count, 0);

/** The pose `phase` (in loops, any number) into `clip`, counted from the enemy's first. */
export function poseAt(clip: Clip, phase: number): number {
  const c = MODELS.clips[clip];
  return c.at + Math.min(c.count - 1, Math.floor((phase - Math.floor(phase)) * c.count));
}

/** Load everything (in parallel); `progress` gets 0…1 and the bytes so far. */
export async function loadKeepModels(
  app: Application,
  progress: (f: number, bytes: DownloadProgress) => void = () => {},
): Promise<Models> {
  const res = await loadModels(app, FILES, ['hero', 'clips', 'horde', 'crew', 'props'], progress);
  const pack = <K extends string>(file: ContainerResource, index: Readonly<Record<K, number>>) =>
    Object.fromEntries(Object.entries<number>(index).map(([name, i]) => [name, pinnedMesh(file, i)])) as Record<
      K,
      Mesh
    >;
  const crewIndex = Object.fromEntries(Object.entries(MODELS.crew).map(([k, c]) => [k, c.index])) as Record<
    CrewName,
    number
  >;
  return {
    hero: res.hero!,
    // Heroes swap this mesh for one in their colours; it keeps a reference of its own for the next one.
    heroMesh: pinnedMesh(res.hero!),
    clips: clipsOf(res.clips!),
    horde: Array.from({ length: MODELS.horde.length * POSES }, (_, i) => pinnedMesh(res.horde!, i)),
    crew: pack(res.crew!, crewIndex),
    props: pack(res.props!, MODELS.props),
  };
}

export { MODELS };
