import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Not in My Yard's synchronized state. Field-for-field the `Yard…View` interfaces in games/yard/server/src/state.ts,
 * which is what the client reads; keep them in sync. Places and speeds are float32 here because the rules round them to
 * float32 in every frame: they arrive exactly as they are.
 */
export const YardPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    playing: t.boolean().default(false),
    garden: t.uint8().default(0),
    x: t.float32().default(0),
    z: t.float32().default(0),
    v: t.float32().default(0),
    head: t.uint16().default(0),
    want: t.uint16().default(0),
    go: t.boolean().default(false),
    heaveAt: t.uint32().default(0),
    hx: t.float32().default(0),
    hz: t.float32().default(0),
    flying: t.uint16().default(0),
    stuckAt: t.uint32().default(0),
    salt: t.uint16().default(0),
    seq: t.uint16().default(0),
    place: t.uint8().default(0),
    depth: t.float32().default(0),
    sent: t.uint16().default(0),
    giver: t.string().default(''),
    given: t.uint16().default(0),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'YardPlayer',
);
export type YardPlayer = SchemaType<typeof YardPlayer>;

export const YardState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    gardens: t.uint8().default(0),
    seed: t.uint32().default(0),
    goAt: t.uint32().default(0),
    stormAt: t.uint32().default(0),
    frame: t.uint32().default(0),
    sackAt: t.uint32().default(0),
    sackX: t.float32().default(0),
    sackZ: t.float32().default(0),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(6),
    players: t.map(YardPlayer),
  },
  'YardState',
);
export type YardState = SchemaType<typeof YardState>;
