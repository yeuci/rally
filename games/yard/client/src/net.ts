import { Client, type Room } from '@colyseus/sdk';
import {
  ClientMessage,
  ServerMessage,
  type DevCommand,
  type ActionMessage,
  type ResultMessage,
  type YardStateView,
} from '@rally/game-yard-server';
import { parseResultMessage } from './result.ts';

export interface Net {
  room: Room;
  readonly state: YardStateView;
  readonly sessionId: string;
  /** Last WebSocket round trip (Colyseus ping), ms; null before the first. */
  readonly rttMs: number | null;
  act(message: ActionMessage): void;
  /** This player's `result` after each match (malformed messages are dropped). */
  onResult(fn: (result: ResultMessage) => void): void;
  /** The snow, in pieces (relay.ts); each comes just before the patch it belongs to. */
  onSnow(fn: (bytes: Uint8Array) => void): void;
  /** All of it, please. */
  askSnow(): void;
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
  const snowHandlers: ((bytes: Uint8Array) => void)[] = [];
  room.onMessage(ServerMessage.snow, (raw: unknown) => {
    // The bytes are only good until the next message: keep a copy.
    if (raw instanceof Uint8Array) for (const fn of snowHandlers) fn(raw.slice());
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
      return room.state as YardStateView;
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
    onSnow(fn) {
      snowHandlers.push(fn);
    },
    askSnow() {
      if (!leaving) room.send(ClientMessage.snow);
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
