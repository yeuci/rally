import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Thin Ice's synchronized state. Field-for-field the `Ice…View` interfaces in games/ice/server/src/state.ts, which is
 * what the client reads; keep them in sync. Places and speeds are float32 here because the rules round them to float32
 * in every frame: they arrive exactly as they are.
 */
export const IcePlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    fish: t.uint8().default(0),
    x: t.float32().default(0),
    z: t.float32().default(0),
    vx: t.float32().default(0),
    vz: t.float32().default(0),
    dir: t.uint8().default(0),
    go: t.boolean().default(false),
    mode: t.uint8().default(0),
    until: t.uint32().default(0),
    floe: t.int16().default(-1),
    dunks: t.uint8().default(0),
    dips: t.uint8().default(0),
    seq: t.uint16().default(0),
    place: t.uint8().default(0),
    playing: t.boolean().default(false),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'IcePlayer',
);
export type IcePlayer = SchemaType<typeof IcePlayer>;

/** A piece that came off; it never changes again. */
export const IceFloe = schema(
  {
    at: t.uint32().default(0),
    by: t.string().default(''),
    cells: t.string().default(''),
  },
  'IceFloe',
);
export type IceFloe = SchemaType<typeof IceFloe>;

export const IceState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    round: t.uint8().default(0),
    fish: t.uint8().default(3),
    seed: t.uint32().default(0),
    goAt: t.uint32().default(0),
    floes: t.array(IceFloe),
    frame: t.uint32().default(0),
    dry: t.string().default(''),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(6),
    players: t.map(IcePlayer),
  },
  'IceState',
);
export type IceState = SchemaType<typeof IceState>;
