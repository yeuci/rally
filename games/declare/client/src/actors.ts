import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { BoundingBox, Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** The travellers and the customs officer: how big they are and how they stand. */

export type Actor = AnyActor<CastName, ClipName>;

export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  officer: { tall: 2.1, model: 2.31, idle: 'Unarmed_Idle' },
  tourist: { tall: 1.95, model: 2.35, idle: 'Idle' },
  granny: { tall: 1.85, model: 2.47, idle: 'Idle' },
  agent: { tall: 2.0, model: 2.42, idle: 'Unarmed_Idle' },
};

/** Who plays whom, by seat. */
export const LOOKS: readonly CastName[] = ['tourist', 'agent', 'granny', 'tourist', 'agent', 'granny'];

const LOOPS: readonly ClipName[] = ['Idle', 'Unarmed_Idle', 'Walking_A', 'Running_A', 'Cheer', 'Block'];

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
