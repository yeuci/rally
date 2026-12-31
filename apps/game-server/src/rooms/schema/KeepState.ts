import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Hold the Keep's synchronized state. Field-for-field the `Keep…View` interfaces in games/keep/server/src/state.ts,
 * which is what the client reads; keep them in sync. Positions are whole hundredths of a unit; enemies walk on rails
 * and send only how far along their lane they are.
 */
export const KeepPlayer = schema(
  {
    name: t.string().default(''),
    slot: t.uint8().default(0),
    x: t.int16().default(0),
    y: t.int16().default(0),
    vx: t.int16().default(0),
    vy: t.int16().default(0),
    dir: t.uint8().default(0),
    hp: t.uint8().default(0),
    down: t.uint8().default(0),
    kills: t.uint16().default(0),
    coins: t.uint16().default(0),
    connected: t.boolean().default(true),
    guest: t.boolean().default(true),
    ack: t.uint32().default(0),
  },
  'KeepPlayer',
);
export type KeepPlayer = SchemaType<typeof KeepPlayer>;

export const KeepEnemy = schema(
  {
    kind: t.uint8().default(0),
    lane: t.uint8().default(0),
    s: t.uint16().default(0),
    off: t.int8().default(0),
    hp: t.uint8().default(255),
    slow: t.boolean().default(false),
    hitting: t.boolean().default(false),
  },
  'KeepEnemy',
);
export type KeepEnemy = SchemaType<typeof KeepEnemy>;

export const KeepPad = schema(
  {
    level: t.uint8().default(0),
    paid: t.uint8().default(0),
    strength: t.uint8().default(0),
  },
  'KeepPad',
);
export type KeepPad = SchemaType<typeof KeepPad>;

export const KeepCoin = schema(
  {
    x: t.int16().default(0),
    y: t.int16().default(0),
    v: t.uint8().default(1),
  },
  'KeepCoin',
);
export type KeepCoin = SchemaType<typeof KeepCoin>;

export const KeepState = schema(
  {
    phase: t.string().default('waiting'),
    timer: t.float32().default(0),
    match: t.uint16().default(0),
    wave: t.uint8().default(1),
    waves: t.uint8().default(10),
    left: t.uint16().default(0),
    keep: t.uint16().default(0),
    coins: t.uint16().default(0),
    score: t.uint32().default(0),
    won: t.boolean().default(false),
    code: t.string().default(''),
    isPrivate: t.boolean().default(false),
    maxPlayers: t.uint8().default(4),
    tick: t.uint32().default(0),
    players: t.map(KeepPlayer),
    enemies: t.map(KeepEnemy),
    pads: t.map(KeepPad),
    drops: t.map(KeepCoin),
  },
  'KeepState',
);
export type KeepState = SchemaType<typeof KeepState>;
