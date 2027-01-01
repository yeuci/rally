/**
 * Every game's Room class, keyed by the `server.room` name from its game.json.
 *
 * Hand-maintained for now (generating it from games/*\/game.json is on the M3 list). Definition options override
 * what a client sends to `onCreate`, so `gameId` and `maxClients` here are authoritative.
 */
import { defineRoom } from 'colyseus';
import { GolfRoom } from './rooms/GolfRoom.js';
import { GunRunRoom } from './rooms/GunRunRoom.js';
import { HelloRoom } from './rooms/HelloRoom.js';
import { KeepRoom } from './rooms/KeepRoom.js';
import { NapRoom } from './rooms/NapRoom.js';
import { NorthdaleRoom } from './rooms/NorthdaleRoom.js';
import { OutnumberRoom } from './rooms/OutnumberRoom.js';
import { OverrunRoom } from './rooms/OverrunRoom.js';
import { IceRoom } from './rooms/IceRoom.js';
import { ScarfRoom } from './rooms/ScarfRoom.js';
import { StairsRoom } from './rooms/StairsRoom.js';
import { SumoRoom } from './rooms/SumoRoom.js';
import { SurgeRoom } from './rooms/SurgeRoom.js';
import { SushiRoom } from './rooms/SushiRoom.js';
import { YardRoom } from './rooms/YardRoom.js';

export const rooms = {
  hello: defineRoom(HelloRoom),
  sumo: defineRoom(SumoRoom, { gameId: 'sumo', maxClients: 8 }),
  overrun: defineRoom(OverrunRoom, { gameId: 'overrun', maxClients: 4 }),
  gunrun: defineRoom(GunRunRoom, { gameId: 'gunrun', maxClients: 8 }),
  northdale: defineRoom(NorthdaleRoom, { gameId: 'northdale', maxClients: 4 }),
  sushi: defineRoom(SushiRoom, { gameId: 'sushi', maxClients: 4 }),
  surge: defineRoom(SurgeRoom, { gameId: 'surge', maxClients: 8 }),
  outnumber: defineRoom(OutnumberRoom, { gameId: 'outnumber', maxClients: 8 }),
  keep: defineRoom(KeepRoom, { gameId: 'keep', maxClients: 4 }),
  nap: defineRoom(NapRoom, { gameId: 'nap', maxClients: 8 }),
  golf: defineRoom(GolfRoom, { gameId: 'golf', maxClients: 8 }),
  stairs: defineRoom(StairsRoom, { gameId: 'stairs', maxClients: 6 }),
  ice: defineRoom(IceRoom, { gameId: 'ice', maxClients: 6 }),
  scarf: defineRoom(ScarfRoom, { gameId: 'scarf', maxClients: 6 }),
  yard: defineRoom(YardRoom, { gameId: 'yard', maxClients: 6 }),
};

export type RoomRegistry = typeof rooms;
