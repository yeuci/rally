import { FRAME_HZ, GRIP, HURRY, REACH, ROOM, SCAN, SPEED, rideFrames } from './constants.ts';
import { DIR, DIRS, type Field, type Floe, cellAt, drifted } from './field.ts';

/** `ride`: on a piece that has come off, or with no ice under their feet, and not for long. `out`: in the water. */
export const Mode = { walk: 0, ride: 1, out: 2 } as const;
export type Mode = (typeof Mode)[keyof typeof Mode];

/**
 * Somebody on the ice. `x … until` is all there is to know: it travels as it is, and a page carries on from it.
 * Places and speeds are float32, and rounded to it in every frame, so both sides get the same.
 */
export interface Walker {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** The way they look, one of `DIRS`, and whether they go there. */
  dir: number;
  go: boolean;
  mode: Mode;
  /** Riding: the frame they go under in, and the piece they are on (−1 = the ice went from under them). */
  until: number;
  floe: number;
  /** Server only: whose doing it is that they are in trouble; '' = the sun's. */
  blame: string;
  /** Server only: where their saw was, and whether it was. */
  sx: number;
  sz: number;
  sawing: boolean;
}

export type SimEvent =
  | { type: 'break'; floe: Floe; riders: string[] }
  | { type: 'slip'; id: string }
  /** Back on the ice, with so many frames to spare. */
  | { type: 'saved'; id: string; left: number; floe: number }
  /** `by`: whose cut it was; '' = the sun's. */
  | { type: 'splash'; id: string; by: string; floe: number };

/** Walk that way, or stand still. */
export type Action = { kind: 'steer'; dir: number; go: boolean };

const f32 = Math.fround;

export const newWalker = (id: string, x: number, z: number, dir: number): Walker => ({
  ...{ id, x: f32(x), z: f32(z), vx: 0, vz: 0, dir, go: false, mode: Mode.walk, until: 0, floe: -1 },
  ...{ blame: '', sx: 0, sz: 0, sawing: false },
});

/** The ice of one round and everybody on it. */
export class Ice {
  readonly field: Field;
  frame = 0;
  /** Nobody moves before this frame. */
  readonly goAt: number;
  /** The round is decided: nobody saws any more. */
  closed = false;
  walkers: Walker[] = [];
  /** A page walks ahead of the server, but what comes off, thaws or goes under is the server's to say. */
  readonly page: boolean;
  events: SimEvent[] = [];

  constructor(field: Field, page = false) {
    this.field = field;
    this.goAt = field.goAt;
    this.page = page;
  }

  add(w: Walker) {
    this.walkers.push(w);
    // The same order everywhere, whoever came first.
    this.walkers.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  walker(id: string): Walker | undefined {
    return this.walkers.find((w) => w.id === id);
  }
  get dry(): Walker[] {
    return this.walkers.filter((w) => w.mode !== Mode.out);
  }

  act(w: Walker, a: Action): boolean {
    if (w.mode === Mode.out) return false;
    w.dir = ((Math.round(a.dir) % DIRS) + DIRS) % DIRS;
    w.go = a.go;
    return true;
  }

  /** One frame on. */
  advance() {
    this.frame++;
    for (const w of this.walkers) if (w.mode !== Mode.out) this.walk(w);
    this.shove();
    if (this.page) return;
    const thawed = this.field.thaw(this.frame);
    let cut = false;
    if (!this.closed && this.frame >= this.goAt) for (const w of this.walkers) cut = this.saw(w) || cut;
    if (thawed || this.frame % SCAN === 0) this.breaks();
    for (const w of this.walkers) this.footing(w);
  }

  private walk(w: Walker) {
    const ride = w.mode === Mode.ride;
    const fast = w.go && this.frame >= this.goAt ? (ride ? HURRY : SPEED) : 0;
    const d = DIR[w.dir]!;
    w.vx = f32(w.vx + (d[0] * fast - w.vx) * GRIP);
    w.vz = f32(w.vz + (d[1] * fast - w.vz) * GRIP);
    // Standing still is standing still: nothing to send.
    if (!fast && w.vx * w.vx + w.vz * w.vz < 4e-4) w.vx = w.vz = 0;
    let x = w.x + w.vx / FRAME_HZ;
    let z = w.z + w.vz / FRAME_HZ;
    const { field } = this;
    if (ride) {
      const f = field.floes[w.floe];
      if (f) {
        const by = drifted(this.frame - f.at) - drifted(this.frame - 1 - f.at);
        x += f.dx * by;
        z += f.dz * by;
      }
    } else {
      [x, z] = field.around(x, z);
      if (!field.on(x, z) && field.on(w.x, w.z)) {
        // Along the shore, not over it.
        if (field.on(x, w.z)) {
          z = w.z;
          w.vz = 0;
        } else if (field.on(w.x, z)) {
          x = w.x;
          w.vx = 0;
        } else {
          [x, z] = [w.x, w.z];
          w.vx = w.vz = 0;
        }
      }
    }
    w.x = f32(x);
    w.z = f32(z);
  }
  /** Not two on one spot: they push each other about, over the edge if need be. */
  private shove() {
    const list = this.walkers;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        if (a.mode !== Mode.walk || b.mode !== Mode.walk) continue;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const d2 = dx * dx + dz * dz;
        if (d2 >= ROOM * ROOM) continue;
        const d = Math.sqrt(d2);
        const [ux, uz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
        const by = (ROOM - d) / 2;
        this.push(a, -ux * by, -uz * by, b.id);
        this.push(b, ux * by, uz * by, a.id);
      }
  }
  private push(w: Walker, dx: number, dz: number, by: string) {
    const [x, z] = this.field.around(w.x + dx, w.z + dz);
    w.blame = this.field.on(x, z) ? '' : by;
    w.x = f32(x);
    w.z = f32(z);
  }

  /** The saw runs whenever they walk, and cuts where its tip goes. */
  private saw(w: Walker): boolean {
    const moving = w.vx * w.vx + w.vz * w.vz > 0.25;
    if (w.mode !== Mode.walk || !w.go || !moving) {
      w.sawing = false;
      return false;
    }
    const d = DIR[w.dir]!;
    const [x, z] = [w.x + d[0] * REACH, w.z + d[1] * REACH];
    if (w.sawing) this.field.saw(w.sx, w.sz, x, z, this.frame, w.id);
    Object.assign(w, { sx: x, sz: z, sawing: true });
    return true;
  }
  private breaks() {
    for (const floe of this.field.split(this.frame)) {
      const cells = new Set(floe.cells);
      const riders: string[] = [];
      for (const w of this.walkers) {
        if (w.mode === Mode.out || !cells.has(cellAt(w.x, w.z)) || w.mode === Mode.ride) continue;
        w.blame = floe.by;
        this.cast(w, floe.id);
        riders.push(w.id);
      }
      this.events.push({ type: 'break', floe, riders });
    }
  }
  private cast(w: Walker, floe: number) {
    w.mode = Mode.ride;
    w.until = this.frame + rideFrames(this.frame - this.goAt, this.field.mass);
    w.floe = floe;
    w.sawing = false;
  }
  /** Who has ice under their feet, and who goes under. */
  private footing(w: Walker) {
    if (w.mode === Mode.out) return;
    const on = this.field.on(w.x, w.z);
    if (w.mode === Mode.walk) {
      if (on) return;
      // The sun took it, or somebody pushed.
      this.cast(w, -1);
      this.events.push({ type: 'slip', id: w.id });
    } else if (on) {
      const left = w.until - this.frame;
      w.mode = Mode.walk;
      w.blame = '';
      this.events.push({ type: 'saved', id: w.id, left, floe: w.floe });
    } else if (this.frame >= w.until) {
      w.mode = Mode.out;
      w.vx = w.vz = 0;
      w.go = false;
      this.events.push({ type: 'splash', id: w.id, by: w.blame, floe: w.floe });
    }
  }
}
