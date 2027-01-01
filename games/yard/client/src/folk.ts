import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** Who lives here: how big they are, and who has which seat. */

export type Actor = AnyActor<CastName, ClipName>;

/** `tall` and `model` count what they have on their heads. */
export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  curlers: { tall: 1.24, model: 2.34, idle: 'Sit_Chair_Idle' },
  bobble: { tall: 1.38, model: 2.64, idle: 'Sit_Chair_Idle' },
  turban: { tall: 1.38, model: 2.6, idle: 'Sit_Chair_Idle' },
  hoodie: { tall: 1.26, model: 2.34, idle: 'Sit_Chair_Idle' },
};
export const LOOKS: readonly CastName[] = ['curlers', 'bobble', 'hoodie', 'turban', 'bobble', 'curlers'];
const LOOPS: readonly ClipName[] = ['Sit_Chair_Idle', 'Cheer', 'Idle'];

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
