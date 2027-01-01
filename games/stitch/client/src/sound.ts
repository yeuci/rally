import type { AudioHandle } from '@rally/game-kit';
import type { PartId } from './rules.ts';

/** Noises, made of short tones: every part has a voice. */

type Tones = readonly [notes: readonly number[], type?: OscillatorType, ms?: number, gain?: number];
const VOICES: Partial<Record<PartId, Tones>> = {
  goose: [[300, 250], 'sawtooth'],
  chicken: [[620, 780], 'square', 80, 0.07],
  dog: [[240, 180], 'sawtooth'],
  ram: [[280, 270, 260], 'sawtooth', 110],
  pig: [[200, 290], 'sawtooth'],
  rooster: [[520, 660, 780, 600], 'square', 100, 0.07],
  donkey: [[420, 210], 'sawtooth', 160],
  bell: [[392], 'sine', 900, 0.4],
  clock: [[196], 'sine', 900, 0.4],
  pan: [[700], 'triangle', 220, 0.2],
  accordion: [[330, 415, 330], 'sawtooth'],
  teapot: [[1300], 'sine', 260, 0.1],
  sewing: [[500, 480, 500, 480], 'square', 50, 0.06],
  umbrella: [[180, 360], 'triangle', 70, 0.2],
  plunger: [[150, 420], 'sine', 90, 0.3],
  balloons: [[900, 1100], 'sine'],
  pram: [[1200, 1000], 'sine', 90],
  rake: [[420, 240], 'triangle', 90, 0.2],
  cactus: [[1000], 'triangle', 50, 0.2],
};

export function createSounds(audio: AudioHandle) {
  const run = (notes: readonly number[], ms = 90, type: OscillatorType = 'triangle', gain = 0.2, gap = ms * 0.9) =>
    notes.forEach((f, i) => audio.blip(f, ms, { type, gain, delayMs: i * gap }));
  return {
    voice(id: PartId, soft = 1) {
      const [notes, type = 'sine', ms = 120, gain = type === 'sawtooth' ? 0.09 : 0.14] = VOICES[id] ?? [[400]];
      run(notes, ms, type, gain * soft);
    },
    stitch: (n: number) => run([520 + n * 90], 70, 'square', 0.08),
    snap: () => run([330, 500], 60, 'triangle', 0.18),
    grab: () => run([260], 50, 'triangle', 0.18),
    no: () => run([190, 150], 90, 'sawtooth', 0.08),
    coin: () => run([880, 1170], 60, 'triangle', 0.15),
    tap: () => run([520], 40, 'sine', 0.2),
    solid: () => run([660, 880, 1100], 80),
    grown: () => run([392, 494, 587, 784], 80),
    take: () => run([523, 659, 880], 90),
    start: () => run([392, 523, 659], 90),
    /** Here comes the other one. */
    enter: () => run([196, 196, 294], 140, 'sawtooth', 0.1),
    go: () => run([523, 784], 120),
    hit: (k: number) => run([140 + Math.random() * 60], 50, 'triangle', 0.12 + k * 0.12),
    block: () => run([220, 180], 80, 'triangle', 0.18),
    tear: () => run([700, 420, 260], 70, 'sawtooth', 0.12),
    pop: () => audio.blip(1200, 90, { type: 'square', slideTo: 200, gain: 0.14 }),
    thud: () => audio.blip(110, 180, { type: 'sine', slideTo: 55, gain: 0.5 }),
    moths: () => run([900, 800, 900], 60, 'sine', 0.1),
    win: () => run([523, 659, 784, 1046], 130, 'triangle', 0.24),
    lose: () => run([392, 330, 262], 150, 'triangle', 0.22),
  };
}
export type Sounds = ReturnType<typeof createSounds>;
