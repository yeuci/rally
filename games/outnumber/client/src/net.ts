import { Client, type Room } from '@colyseus/sdk';
import {
  ClientMessage,
  ServerMessage,
  type DevCommand,
  type FxBatch,
  type ResultMessage,
  type OutnumberStateView,
  type Vec2,
  type Command,
} from '@rally/game-outnumber-server';
import { parseResultMessage } from './result.ts';
import { StickSender } from './stick.ts';

export interface Net {
  room: Room;
  readonly state: OutnumberStateView;
  readonly sessionId: string;
  /** Last WebSocket round trip (Colyseus ping), ms; null before the first. */
  readonly rttMs: number | null;
  /**
   * Offer the current stick every frame. It is sent only when it changed, at most `INPUT_HZ` times per second
   * (a change inside the window goes out when the window ends). Returns the command when one was sent, so the
   * caller can feed exactly that to the predictor.
   */
  offerStick(stick: Vec2, now: number): Command | null;
  /** Ask for a dash: it goes out with the next offered stick. */
  dash(): void;
  /** Send a zero stick right away (pause, hidden page, blur, exit). Returns it when one was sent. */
  releaseStick(now: number): Command | null;
  /** The last dash the server saw from this seat (once, from the first state). */
  dashFrom(d: number): void;
  /** Reconnected: the server let go of our stick meanwhile, so the next offer counts as new. */
  resync(): void;
  onFx(fn: (batch: FxBatch) => void): void;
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
  const sticks = new StickSender((msg) => room.send(ClientMessage.input, msg));
  const fxHandlers: ((batch: FxBatch) => void)[] = [];
  const patchHandlers: ((t: number) => void)[] = [];
  const resultHandlers: ((result: ResultMessage) => void)[] = [];

  room.onMessage(ServerMessage.fx, (batch: FxBatch) => {
    for (const fn of fxHandlers) fn(batch);
  });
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
      return room.state as OutnumberStateView;
    },
    get sessionId() {
      return room.sessionId;
    },
    get rttMs() {
      return rttMs;
    },
    offerStick(raw, now) {
      return leaving ? null : sticks.offer(raw, now);
    },
    dash() {
      sticks.dash();
    },
    releaseStick(now) {
      return leaving ? null : sticks.release(now);
    },
    dashFrom(d) {
      sticks.dashFrom(d);
    },
    resync() {
      sticks.resync();
    },
    onFx(fn) {
      fxHandlers.push(fn);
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
