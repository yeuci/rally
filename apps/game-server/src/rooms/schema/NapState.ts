import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Do Not Disturb's synchronized state. Field-for-field the `Nap…View` interfaces in games/nap/server/src/state.ts,
 * which is what the client reads; keep them in sync. No bee is in here: every page runs the boards itself.
 */
export const NapPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    points: t.uint16().default(0),
    gained: t.uint16().default(0),
    playing: t.boolean().default(false),
    drawn: t.boolean().default(false),
    ready: t.boolean().default(false),
    line: t.string().default(''),
    woke: t.int16().default(-1),
    slept: t.uint8().default(0),
    place: t.uint8().default(0),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'NapPlayer',
);
export type NapPlayer = SchemaType<typeof NapPlayer>;

export const NapState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    round: t.uint8().default(0),
    rounds: t.uint8().default(6),
    stage: t.uint8().default(0),
    mirror: t.boolean().default(false),
    seed: t.uint32().default(0),
    // Not float32: rounded a hair down it is worth one point of the line less on the page than here.
    ink: t.float64().default(0),
    swarmAt: t.uint32().default(0),
    swarmSteps: t.uint16().default(0),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(8),
    tick: t.uint32().default(0),
    players: t.map(NapPlayer),
  },
  'NapState',
);
export type NapState = SchemaType<typeof NapState>;
