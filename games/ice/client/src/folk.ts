import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** Who is on the ice: how big they are, and who plays which seat. */

export type Actor = AnyActor<CastName, ClipName>;

export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  timber: { tall: 1.62, model: 2.3, idle: 'Idle' },
  yeti: { tall: 1.72, model: 2.5, idle: 'Idle' },
  mitten: { tall: 1.56, model: 2.28, idle: 'Idle' },
  penguin: { tall: 1.66, model: 2.52, idle: 'Idle' },
};
export const LOOKS: readonly CastName[] = ['timber', 'mitten', 'penguin', 'yeti', 'mitten', 'penguin'];
const LOOPS: readonly ClipName[] = ['Idle', 'Running_A', 'Jump_Idle', 'Cheer'];

export const makeCast = (models: Models, parent: Entity, env: Texture) =>
  new Cast<CastName, ClipName>({
    models: models.cast,
    skins: models.skins,
    sizes: SIZES,
    clips: models.clips,
    clipNames: Object.keys(MODELS.clips) as ClipName[],
    loops: LOOPS,
    parent,
    env,
    box: null,
  });
