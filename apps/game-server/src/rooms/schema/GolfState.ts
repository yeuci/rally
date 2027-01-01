import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Everybody Tees Off's synchronized state. Field-for-field the `Golf…View` interfaces in games/golf/server/src/state.ts,
 * which is what the client reads; keep them in sync. The balls' numbers are float32 here because the physics rounds
 * them to float32 in every step: they arrive exactly as they are.
 */
export const GolfPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    points: t.uint16().default(0),
    gained: t.uint8().default(0),
    x: t.float32().default(0),
    z: t.float32().default(0),
    vx: t.float32().default(0),
    vz: t.float32().default(0),
    safeX: t.float32().default(0),
    safeZ: t.float32().default(0),
    frozen: t.uint32().default(0),
    sunk: t.boolean().default(false),
    strokes: t.uint16().default(0),
    order: t.uint8().default(0),
    seq: t.uint16().default(0),
    place: t.uint8().default(0),
    playing: t.boolean().default(false),
    connected: t.boolean().default(true),
    bot: t.boolean().default(false),
    guest: t.boolean().default(true),
  },
  'GolfPlayer',
);
export type GolfPlayer = SchemaType<typeof GolfPlayer>;

export const GolfState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    round: t.uint8().default(0),
    rounds: t.uint8().default(6),
    hole: t.uint8().default(0),
    cup: t.uint8().default(0),
    next: t.int8().default(-1),
    step: t.uint32().default(0),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(8),
    players: t.map(GolfPlayer),
  },
  'GolfState',
);
export type GolfState = SchemaType<typeof GolfState>;
