import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Crowd Surge's synchronized state. Field-for-field the `SurgeStateView` / `SurgePlayerView` interfaces in
 * games/surge/server/src/state.ts, which is what the client reads; keep the two in sync. The track itself is never
 * sent: `seed` and `panels` rebuild it.
 */
export const SurgePlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    x: t.float32().default(0),
    y: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    n: t.uint16().default(0),
    status: t.uint8().default(0),
    entered: t.uint16().default(0),
    place: t.uint8().default(0),
    connected: t.boolean().default(true),
    guest: t.boolean().default(true),
    bot: t.boolean().default(false),
    ack: t.uint32().default(0),
  },
  'SurgePlayer',
);
export type SurgePlayer = SchemaType<typeof SurgePlayer>;

export const SurgeState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    seed: t.uint32().default(0),
    panels: t.uint8().default(3),
    taken: t.string().default(''),
    orbs: t.uint32().default(0),
    clock: t.uint16().default(0),
    ring: t.float32().default(0),
    winner: t.string().default(''),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(8),
    tick: t.uint32().default(0),
    players: t.map(SurgePlayer),
  },
  'SurgeState',
);
export type SurgeState = SchemaType<typeof SurgeState>;
