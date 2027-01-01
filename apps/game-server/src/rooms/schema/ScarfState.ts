import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Loose Thread's synchronized state. Field-for-field the `Scarf…View` interfaces in games/scarf/server/src/state.ts,
 * which is what the client reads; keep them in sync. Places, speeds and lengths are float32 here because the rules round
 * them to float32 in every frame: they arrive exactly as they are.
 */
export const ScarfPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    x: t.float32().default(0),
    z: t.float32().default(0),
    vx: t.float32().default(0),
    vz: t.float32().default(0),
    dir: t.uint8().default(0),
    go: t.boolean().default(false),
    length: t.float32().default(0),
    dashAt: t.uint32().default(0),
    prey: t.string().default(''),
    thief: t.string().default(''),
    ex: t.float32().default(0),
    ez: t.float32().default(0),
    seq: t.uint16().default(0),
    place: t.uint8().default(0),
    playing: t.boolean().default(false),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'ScarfPlayer',
);
export type ScarfPlayer = SchemaType<typeof ScarfPlayer>;

export const ScarfState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    seed: t.uint32().default(0),
    goAt: t.uint32().default(0),
    taken: t.array('uint16'),
    gold: t.uint8().default(0),
    frame: t.uint32().default(0),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(6),
    players: t.map(ScarfPlayer),
  },
  'ScarfState',
);
export type ScarfState = SchemaType<typeof ScarfState>;
