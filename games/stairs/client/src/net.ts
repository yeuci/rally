import { Client, type Room } from '@colyseus/sdk';
import {
  ClientMessage,
  ServerMessage,
  type DevCommand,
  type ActionMessage,
  type ResultMessage,
  type StairsStateView,
} from '@rally/game-stairs-server';
import { parseResultMessage } from './result.ts';

export interface Net {
  room: Room;
  readonly state: StairsStateView;
  readonly sessionId: string;
  /** Last WebSocket round trip (Colyseus ping), ms; null before the first. */
  readonly rttMs: number | null;
  act(message: ActionMessage): void;
  /** This player's `result` after each match (malformed messages are dropped). */
  onResult(fn: (result: ResultMessage) => void): void;
  /** Called with the receive time after every state patch. */
  onPatch(fn: (t: number) => void): void;
  /** Private rooms: start the match. */
  start(): void;
  /** Dev and test servers only (ignored elsewhere). */
  dev(cmd: DevCommand): void;
  /** Consented leave (exit button / host exitRequested). Idempotent. */
  leave(): Promise<void>;
}

const PING_MS = 2000;

/**
 * Join the room directly from the WebView (architecture §2): with the seat reservation the host matchmade for us,
 * or, standalone (`?nohost`), with a direct joinOrCreate.
 */
export async function connect(
  endpoint: string,
  join: { seatReservation: Record<string, unknown> } | { roomName: string; options: Record<string, unknown> },
): Promise<Net> {
  const client = new Client(endpoint);
  const room: Room =
    'seatReservation' in join
      ? await client.consumeSeatReservation(join.seatReservation as never)
      : await client.joinOrCreate(join.roomName, join.options);

  let rttMs: number | null = null;
  let leaving: Promise<void> | null = null;
  const patchHandlers: ((t: number) => void)[] = [];
  const resultHandlers: ((result: ResultMessage) => void)[] = [];

  room.onMessage(ServerMessage.result, (raw: unknown) => {
    const result = parseResultMessage(raw);
    if (result) for (const fn of resultHandlers) fn(result);
  });
  room.onStateChange(() => {
    const t = performance.now();
    for (const fn of patchHandlers) fn(t);
  });
  const ping = () => room.ping((ms) => (rttMs = Math.round(ms)));
  ping();
  const pingTimer = setInterval(ping, PING_MS);
  room.onLeave(() => clearInterval(pingTimer));

  return {
    room,
    get state() {
      return room.state as StairsStateView;
    },
    get sessionId() {
      return room.sessionId;
    },
    get rttMs() {
      return rttMs;
    },
    act(message) {
      if (!leaving) room.send(ClientMessage.act, message);
    },
    onPatch(fn) {
      patchHandlers.push(fn);
    },
    onResult(fn) {
      resultHandlers.push(fn);
    },
    start() {
      if (!leaving) room.send(ClientMessage.start);
    },
    dev(cmd) {
      if (!leaving) room.send(ClientMessage.dev, cmd);
    },
    leave() {
      clearInterval(pingTimer);
      return (leaving ??= room.leave(true).then(() => undefined));
    },
  };
}
