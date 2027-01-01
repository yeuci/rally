import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** The golfers: how big they are, how they stand, and who plays which seat. */

export type Actor = AnyActor<CastName, ClipName>;

export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  major: { tall: 1.5, model: 2.3, idle: 'Idle' },
  birdie: { tall: 1.4, model: 2.2, idle: 'Unarmed_Idle' },
  viking: { tall: 1.55, model: 2.32, idle: 'Idle' },
  gopher: { tall: 1.46, model: 2.26, idle: 'Unarmed_Idle' },
};
export const LOOKS: readonly CastName[] = [
  'major',
  'birdie',
  'viking',
  'gopher',
  'birdie',
  'major',
  'gopher',
  'viking',
];
const LOOPS: readonly ClipName[] = ['Idle', 'Unarmed_Idle', 'Running_A', 'Cheer'];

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
