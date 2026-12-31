import { INPUT_DEADZONE } from './constants.ts';

export interface Vec2 {
  x: number;
  y: number;
}
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Small fast seeded PRNG in [0, 1): a match with the same seed and inputs replays exactly. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A 32-bit seed from a string (FNV-1a), e.g. the room id. */
export function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** What a player holds: a stick (|v| ≤ 1, screen axes: x right, y down) and how many dashes they asked for (mod 256). */
export interface Command extends Vec2 {
  d: number;
}
/** What a client sends: a `Command` and a sequence number. */
export interface InputMessage extends Command {
  /** Monotonic per client; stale or repeated sequence numbers are dropped by the server. */
  s: number;
}
const MAX_SEQ = 2 ** 31 - 1;

/** Validate and clamp a stick from an untrusted source; the dead zone becomes exactly zero. Null for garbage. */
export function clampStick(x: unknown, y: unknown): Vec2 | null {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const len = Math.hypot(x, y);
  if (len < INPUT_DEADZONE) return { x: 0, y: 0 };
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

/** Parse an `input` message: a clamped stick, a dash count 0–255 and an integer sequence in [0, 2^31). */
export function parseInput(raw: unknown): { cmd: Command; seq: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<Record<keyof InputMessage, unknown>>;
  const stick = clampStick(m.x, m.y);
  const seq = m.s;
  if (!stick || typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0 || seq > MAX_SEQ) return null;
  const d = m.d;
  if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 255) return null;
  return { cmd: { ...stick, d }, seq };
}

/** Sliding one-second window: `allow(now)` is false once `limit` messages arrived within the last second. */
export class RateWindow {
  private readonly times: number[] = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  allow(nowMs: number): boolean {
    while (this.times.length > 0 && nowMs - this.times[0]! >= 1000) this.times.shift();
    if (this.times.length >= this.limit) return false;
    this.times.push(nowMs);
    return true;
  }
}
