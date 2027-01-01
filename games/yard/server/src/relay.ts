import { Snow, applyChanges, packChanges } from './snow.ts';
import { groundFor } from './street.ts';
import { weather } from './sim.ts';

/**
 * The snow, from the room to the pages. Both keep a copy of it as it was last told. When there is news, both first let
 * it snow and slide there by themselves, which is the same everywhere; only what differs from that is sent, which is
 * little more than the tracks of the ploughs.
 */
export interface Sky {
  seed: number;
  gardens: number;
  goAt: number;
  stormAt: number;
}
/** What is sent: 1 = all of it, 2 = what has changed since `from`. */
const HEAD = 9;

/** Let the weather do its work from one frame to the next, as nobody was there. */
function pass(snow: Snow, sky: Sky, from: number, to: number) {
  for (let f = from + 1; f <= to; f++) {
    weather(snow, sky.seed, f, sky.goAt, sky.stormAt);
    snow.slide(f);
  }
}
function letter(kind: 1 | 2, frame: number, from: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEAD + body.length);
  const v = new DataView(out.buffer);
  v.setUint8(0, kind);
  v.setUint32(1, frame);
  v.setUint32(5, from);
  out.set(body, HEAD);
  return out;
}

export class SnowTeller {
  private told: Snow;
  private readonly sky: Sky;
  frame: number;

  constructor(snow: Snow, sky: Sky, frame: number) {
    this.told = new Snow(snow.ground, snow.h.slice());
    this.sky = sky;
    this.frame = frame;
  }
  /** All of it, as last told: for whoever has just come. What is told next follows from it. */
  all(): Uint8Array {
    return letter(1, this.frame, 0, packChanges(new Uint8Array(this.told.h.length), this.told.h));
  }
  /** What is new, for everybody who has the last. */
  news(snow: Snow, frame: number): Uint8Array {
    const from = this.frame;
    pass(this.told, this.sky, from, frame);
    const body = packChanges(this.told.h, snow.h);
    this.told.copyFrom(snow);
    this.frame = frame;
    return letter(2, frame, from, body);
  }
}

export class SnowReader {
  readonly snow: Snow;
  private readonly sky: Sky;
  /** What frame it is of, −1 = not known yet. */
  frame = -1;

  constructor(sky: Sky) {
    this.sky = sky;
    this.snow = new Snow(groundFor(sky.gardens));
  }
  /** False if something in between is missing: ask for all of it. */
  read(bytes: Uint8Array): boolean {
    if (bytes.length < HEAD) return false;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const [kind, frame, from] = [v.getUint8(0), v.getUint32(1), v.getUint32(5)];
    const body = bytes.subarray(HEAD);
    if (kind === 1) this.snow.h.fill(0);
    else if (kind !== 2 || from !== this.frame || frame < from || frame - from > 600) return false;
    else pass(this.snow, this.sky, from, frame);
    if (!applyChanges(this.snow.h, body)) {
      this.frame = -1;
      return false;
    }
    this.frame = frame;
    return true;
  }
}
