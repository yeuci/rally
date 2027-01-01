import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** Who is at the market: how big they are, and who plays which seat. */

export type Actor = AnyActor<CastName, ClipName>;

/** `tall` and `model` count the hat; `neck` is where the scarf leaves it, in the model's own measure. */
export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  ginger: { tall: 1.5, model: 2.28, idle: 'Idle' },
  ewe: { tall: 1.56, model: 2.4, idle: 'Idle' },
  soldier: { tall: 1.82, model: 2.86, idle: 'Idle' },
  elf: { tall: 1.74, model: 2.72, idle: 'Idle' },
};
export const LOOKS: readonly CastName[] = ['ginger', 'ewe', 'soldier', 'elf', 'ginger', 'ewe'];
const LOOPS: readonly ClipName[] = ['Idle', 'Running_A', 'Cheer'];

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
