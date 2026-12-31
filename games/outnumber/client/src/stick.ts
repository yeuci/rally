import { INPUT_HZ, clampStick, type Command, type InputMessage, type Vec2 } from '@rally/game-outnumber-server';

const MIN_SEND_MS = 1000 / INPUT_HZ;

/**
 * What goes on the wire for the stick and the dash (pure, unit-tested): sent only when something changed, at most
 * `INPUT_HZ` times per second, with a sequence number. A dash is a counter, so one asked for inside the rate window
 * goes out with the next message instead of getting lost. `release` lets go of the stick at once, bypassing the
 * window: the server keeps applying the last stick it got, so a pause, a backgrounded tab or an exit must let go
 * explicitly (once the page is hidden there are no more frames to send it from).
 */
export class StickSender {
  private seq = 0;
  private last: Command = { x: 0, y: 0, d: 0 };
  private lastSentAt = -Infinity;
  private dashes = 0;
  private readonly send: (msg: InputMessage) => void;

  constructor(send: (msg: InputMessage) => void) {
    this.send = send;
  }

  dash(): void {
    this.dashes = (this.dashes + 1) % 256;
  }

  /** Offer the current stick (every frame). Returns the command when one was sent (feed exactly that to prediction). */
  offer(raw: Vec2, now: number): Command | null {
    const stick = clampStick(Math.round(raw.x * 100) / 100, Math.round(raw.y * 100) / 100) ?? { x: 0, y: 0 };
    const { last } = this;
    const changed =
      this.dashes !== last.d ||
      Math.abs(stick.x - last.x) > 0.02 ||
      Math.abs(stick.y - last.y) > 0.02 ||
      (stick.x === 0 && stick.y === 0) !== (last.x === 0 && last.y === 0);
    if (!changed || now - this.lastSentAt < MIN_SEND_MS) return null;
    return this.emit(stick, now);
  }

  /** Send a zero stick now if the last one sent was not zero. Returns the command when sent. */
  release(now: number): Command | null {
    if (this.last.x === 0 && this.last.y === 0) return null;
    return this.emit({ x: 0, y: 0 }, now);
  }

  /** The server forgot our stick (a reconnect): a finger held still has to be sent again. */
  resync(): void {
    this.last = { ...this.last, x: 0, y: 0 };
  }

  /** Count dashes on from `d`, the last one the server saw: a reloaded page starting at 0 would ask for one. */
  dashFrom(d: number): void {
    this.dashes = d;
    this.last = { ...this.last, d };
  }

  private emit(stick: Vec2, now: number): Command {
    this.seq++;
    this.last = { x: stick.x, y: stick.y, d: this.dashes };
    this.lastSentAt = now;
    this.send({ ...this.last, s: this.seq });
    return this.last;
  }
}
