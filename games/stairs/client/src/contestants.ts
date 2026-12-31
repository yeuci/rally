import { type Actor as AnyActor, Cast } from '@rally/game-kit';
import type { Entity, Texture } from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/** Who climbs: how big they are, and who plays which seat. */

export type Actor = AnyActor<CastName, ClipName>;

export const SIZES: Readonly<Record<CastName, { tall: number; model: number; idle: ClipName }>> = {
  bather: { tall: 1.42, model: 2.1, idle: 'Unarmed_Idle' },
  drizzle: { tall: 1.38, model: 2.32, idle: 'Unarmed_Idle' },
  snorkel: { tall: 1.44, model: 2.3, idle: 'Unarmed_Idle' },
  scrub: { tall: 1.44, model: 2.28, idle: 'Unarmed_Idle' },
};
export const LOOKS: readonly CastName[] = ['bather', 'snorkel', 'drizzle', 'scrub', 'snorkel', 'bather'];
const LOOPS: readonly ClipName[] = ['Unarmed_Idle', 'Jump_Idle', 'Cheer', 'Hit_B'];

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
