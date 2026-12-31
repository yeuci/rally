import { MIN_POINTS, Pen, SPACING, encodeLine, type Stage, type Vec2 } from '@rally/game-nap-server';

/** Lines go out this often while the finger is down, and once more when it lifts. */
const SEND_EVERY_MS = 250;
/** … and this often in the last moments, when the next frame may be too late (within `MAX_DRAWS_PER_SECOND`). */
const SEND_LAST_MS = 50;

/**
 * Your sheet of paper: one stroke at a time, a new one rubs out the old one as soon as it is long enough to be a line.
 * The pen is the server's own, so what you see is what counts.
 */
export class Pad {
  private pen: Pen | null = null;
  private kept: Vec2[] = [];
  private round = '';
  private stage: Stage | null = null;
  private ink = 0;
  private dirty = false;
  private sentAt = -Infinity;
  /** What the server has; null: unknown. */
  private last: string | null = '';
  private readonly send: (line: string) => void;

  constructor(send: (line: string) => void) {
    this.send = send;
  }

  /** A new round (or the same one again: nothing happens). */
  begin(round: string, stage: Stage, ink: number): void {
    if (round === this.round) return;
    this.round = round;
    this.stage = stage;
    this.ink = ink;
    this.pen = null;
    this.kept = [];
    this.dirty = false;
    this.last = '';
  }
  /** What is on the paper: the stroke being drawn once it is a line, else the one before it. */
  get points(): readonly Vec2[] {
    return this.pen && this.pen.points.length >= MIN_POINTS ? this.pen.points : this.kept;
  }
  get drawing(): boolean {
    return this.pen !== null;
  }
  /** Share of the ink left, 1–0. */
  get left(): number {
    return this.ink > 0 ? Math.max(0, 1 - (Math.max(0, this.points.length - 1) * SPACING) / this.ink) : 1;
  }
  get outOfInk(): boolean {
    return this.pen?.empty ?? false;
  }
  down(p: Vec2): void {
    if (!this.stage) return;
    this.pen = new Pen(this.stage, this.ink);
    this.pen.to(p);
  }
  move(p: Vec2): void {
    if (!this.pen) return;
    this.pen.to(p);
    this.dirty = true;
  }
  up(): void {
    if (!this.pen) return;
    if (this.pen.points.length >= MIN_POINTS) this.kept = this.pen.points;
    this.pen = null;
    this.dirty = true;
    this.sentAt = -Infinity;
  }
  clear(): void {
    this.pen = null;
    this.kept = [];
    this.dirty = true;
    this.sentAt = -Infinity;
  }
  /** The connection was away: what was sent meanwhile may be lost, so send the line again. */
  resend(): void {
    if (this.last === '' && !this.dirty) return;
    this.last = null;
    this.dirty = true;
    this.sentAt = -Infinity;
  }
  /** Call every frame: sends the line when it changed, not too often. `ending`: the time is nearly up. */
  flush(t: number, ending = false): void {
    if (!this.dirty || t - this.sentAt < (ending ? SEND_LAST_MS : SEND_EVERY_MS)) return;
    this.dirty = false;
    const line = encodeLine(this.points);
    if (line === this.last) return;
    this.last = line;
    this.sentAt = t;
    this.send(line);
  }
}
