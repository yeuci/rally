import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Mind the Step's synchronized state. Field-for-field the `Stairs…View` interfaces in games/stairs/server/src/state.ts,
 * which is what the client reads; keep them in sync. Heights and places are float32 here because the rules round them
 * to float32 in every frame: they arrive exactly as they are.
 */
export const StairsPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    bells: t.uint8().default(0),
    s: t.float32().default(0),
    x: t.float32().default(0),
    mode: t.uint8().default(0),
    until: t.uint32().default(0),
    to: t.uint8().default(0),
    tx: t.float32().default(0),
    n: t.uint8().default(0),
    held: t.boolean().default(false),
    cause: t.uint8().default(0),
    falls: t.uint16().default(0),
    leaps: t.uint16().default(0),
    seq: t.uint16().default(0),
    best: t.uint8().default(0),
    place: t.uint8().default(0),
    playing: t.boolean().default(false),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'StairsPlayer',
);
export type StairsPlayer = SchemaType<typeof StairsPlayer>;

export const StairsState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    round: t.uint8().default(0),
    bells: t.uint8().default(3),
    seed: t.uint32().default(0),
    goAt: t.uint32().default(0),
    washed: t.uint16().default(0),
    waveAt: t.uint32().default(0),
    frame: t.uint32().default(0),
    ringer: t.string().default(''),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(6),
    players: t.map(StairsPlayer),
  },
  'StairsState',
);
export type StairsState = SchemaType<typeof StairsState>;
