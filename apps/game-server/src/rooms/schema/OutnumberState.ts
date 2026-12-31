import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Outnumber's synchronized state. Field-for-field the `OutnumberStateView`, `OutnumberPlayerView` and
 * `OutnumberStrayView` interfaces in games/outnumber/server/src/state.ts, which is what the client reads; keep them in
 * sync. Positions and velocities are whole hundredths of a unit.
 */
export const OutnumberPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    x: t.int16().default(0),
    y: t.int16().default(0),
    vx: t.int16().default(0),
    vy: t.int16().default(0),
    n: t.uint8().default(0),
    status: t.uint8().default(0),
    respawn: t.uint8().default(0),
    protect: t.boolean().default(false),
    dash: t.uint8().default(0),
    cd: t.uint8().default(0),
    d: t.uint8().default(0),
    dir: t.uint8().default(0),
    bites: t.uint8().default(0),
    place: t.uint8().default(0),
    connected: t.boolean().default(true),
    guest: t.boolean().default(true),
    bot: t.boolean().default(false),
    ack: t.uint32().default(0),
  },
  'OutnumberPlayer',
);
export type OutnumberPlayer = SchemaType<typeof OutnumberPlayer>;

export const OutnumberStray = schema(
  {
    x: t.int16().default(0),
    y: t.int16().default(0),
    n: t.uint8().default(0),
    kind: t.uint8().default(0),
  },
  'OutnumberStray',
);
export type OutnumberStray = SchemaType<typeof OutnumberStray>;

export const OutnumberState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    winner: t.string().default(''),
    flipIn: t.uint8().default(0),
    flip: t.uint8().default(0),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(8),
    tick: t.uint32().default(0),
    players: t.map(OutnumberPlayer),
    strays: t.map(OutnumberStray),
  },
  'OutnumberState',
);
export type OutnumberState = SchemaType<typeof OutnumberState>;
