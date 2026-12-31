import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { BoundingBox, Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** The passengers and the bellhop: how big they are and how they stand. */

export type Actor = AnyActor<CastName, ClipName>;

/** Height on screen (a grown-up is about 1.9), how wide they are in the pile, and how they stand waiting. */
export const SIZES: Readonly<Record<CastName, { tall: number; model: number; radius: number; idle: ClipName }>> = {
  ninja: { tall: 1.28, model: 2.16, radius: 0.3, idle: 'Unarmed_Idle' },
  kid: { tall: 1.46, model: 2.33, radius: 0.33, idle: 'Idle' },
  chef: { tall: 1.86, model: 2.48, radius: 0.42, idle: 'Idle' },
  knight: { tall: 1.94, model: 2.36, radius: 0.46, idle: 'Unarmed_Idle' },
  bear: { tall: 2.32, model: 2.26, radius: 0.6, idle: 'Idle' },
  bellhop: { tall: 1.75, model: 2.35, radius: 0.4, idle: 'Idle' },
};

const LOOPS: readonly ClipName[] = [
  'Idle',
  'Unarmed_Idle',
  'Walking_A',
  'Running_A',
  'Cheer',
  'Jump_Idle',
  'Block',
  'Sit_Floor_Idle',
];

export const makeCast = (models: Models, parent: Entity, env: Texture, box: BoundingBox) =>
  new Cast<CastName, ClipName>({
    models: models.cast,
    skins: models.skins,
    sizes: SIZES,
    clips: models.clips,
    clipNames: Object.keys(MODELS.clips) as ClipName[],
    loops: LOOPS,
    parent,
    env,
    box,
  });
