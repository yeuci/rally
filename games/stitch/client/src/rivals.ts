/** The regulars of the fair: who they are, and what they sew. */
import {
  type BodyId,
  type Build,
  MOST,
  PART_IDS,
  PARTS,
  type Part,
  type PartId,
  fight,
  isLegs,
  partAt,
  partDef,
  rng,
  sockets,
  weigh,
} from './rules.ts';

interface Rival {
  monsters: readonly string[];
  bodies: readonly BodyId[];
  /** What to expect. */
  line: string;
  wants: readonly PartId[];
  legs: readonly PartId[];
}
export const RIVALS: Readonly<Record<string, Rival>> = {
  Biscuit: {
    monsters: ['Honkules', 'Farmageddon', 'Beaky Blinder'],
    bodies: ['pumpkin', 'chair'],
    line: 'Biscuit loves animals.',
    wants: ['goose', 'chicken', 'dog', 'rooster', 'pig', 'goose', 'ram'],
    legs: ['chicken', 'donkey'],
  },
  Pickle: {
    monsters: ['Big Clanger', 'Sir Clanksalot', 'Ding Dong'],
    bodies: ['tub', 'chair'],
    line: 'Pickle likes it heavy.',
    wants: ['bell', 'donkey', 'clock', 'ram', 'balloons', 'pan', 'pig'],
    legs: ['donkey', 'chicken'],
  },
  Waffles: {
    monsters: ['Mrs Crumpet', 'Brolly Molly', 'Tea Rex'],
    bodies: ['tub', 'chair'],
    line: 'Waffles is careful, and serves tea.',
    wants: ['teapot', 'umbrella', 'pan', 'chicken', 'sewing', 'cactus', 'teapot'],
    legs: ['chicken', 'pram'],
  },
  Mochi: {
    monsters: ['Long Tall Sally', 'Arms Race', 'Squeezy Pete'],
    bodies: ['pumpkin', 'chair'],
    line: 'Mochi hits you from far away.',
    wants: ['plunger', 'accordion', 'goose', 'rake', 'pram', 'pan', 'rooster'],
    legs: ['pram', 'chicken'],
  },
  Noodle: {
    monsters: ['Prickly Heat', 'The Lodger', 'Sweepy Hollow'],
    bodies: ['tub', 'pumpkin', 'chair'],
    line: 'Noodle goes for the legs.',
    wants: ['rake', 'cactus', 'donkey', 'dog', 'rake', 'sewing', 'bell'],
    legs: ['donkey', 'pram'],
  },
};
export const RIVAL_NAMES = Object.keys(RIVALS);
export const isRival = (name: string) => Object.hasOwn(RIVALS, name);

/** What a run gives to start with, on top of three free parts. */
export const FIRST_THREAD = 5;
/** Thread for the round that begins. */
export const income = (round: number) => 7 + Math.min(4, Math.floor(round / 2));
/** All the thread a run has seen by round n (1 …), its three first parts included. */
export function budget(round: number): number {
  let b = 9 + FIRST_THREAD;
  for (let r = 2; r <= round; r++) b += income(r);
  return b;
}
/** What a part is worth in thread, all told. */
export const costOf = (p: Part) => PARTS[p.id].cost * p.level + Math.max(0, p.stitches - 2);

/** Where things like to be: heads up, clubs to the side, prickles in front. */
const LIKES: Partial<Record<PartId, RegExp>> = {
  bell: /top/,
  rake: /tail|left/,
  cactus: /lap|nose|right|top/,
  accordion: /right|lap|nose/,
  umbrella: /top|right/,
  balloons: /tail|left|top/,
  sewing: /tail|left/,
  clock: /top|left/,
};

/** One monster of theirs for this round. `thrift`: how much of the thread they make something of; above 1 they have more. */
export function rivalBuild(owner: string, round: number, seed: number, thrift = 1): Build {
  const F = RIVALS[owner]!;
  const r = rng(seed * 131 + round * 17 + owner.length * 1009);
  const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
  const body = F.bodies[Math.floor(rng(seed * 31 + owner.length)() * F.bodies.length)]!;
  const name = F.monsters[Math.floor(rng(seed + owner.charCodeAt(1))() * F.monsters.length)]!;
  const build: Build = { owner, body, name, parts: [] };
  let left = Math.round(budget(round) * thrift);
  const buy = (id: PartId, slot: string) => {
    const { cost } = PARTS[id];
    if (cost > left) return false;
    left -= cost;
    build.parts.push({ id, slot, stitches: 2, level: 1 });
    return true;
  };
  buy(F.legs[0] === 'donkey' && round < 2 ? 'chicken' : pick(F.legs), 'legs');
  const want = Math.min(2 + Math.ceil(round * 0.75), 6);
  const list = [...F.wants];
  while (build.parts.length < want + 1 && left >= 3) {
    const free = sockets(build).filter((s) => s !== 'legs' && !partAt(build, s));
    if (!free.length) break;
    let id = list.splice(Math.floor(r() * Math.min(list.length, 3)), 1)[0] ?? pick(PART_IDS);
    if (isLegs(id) || (round < 2 && PARTS[id].cost > 3)) id = pick(['goose', 'pan', 'dog'] as const);
    if (weigh(build).over + PARTS[id].weight > 6) {
      const light = ['goose', 'plunger', 'umbrella', 'rake'] as const;
      id = build.parts.some((p) => p.id === 'balloons') ? pick(light) : 'balloons';
    }
    const ends = free.filter((s) => s.endsWith('+'));
    const good = ends.length && partDef(id).hit ? ends : free.filter((s) => LIKES[id]?.test(s));
    if (!buy(id, pick(good.length ? good : free))) break;
  }
  const biggest = thrift > 1.15 ? 3 : 2;
  const tightest = round > 3 ? MOST : 4;
  for (let i = 0; i < 40 && left > 0; i++) {
    const p = pick(build.parts);
    const { cost } = PARTS[p.id];
    if (r() < 0.4 && p.level < biggest && left >= cost && round > 2) {
      left -= cost;
      p.level++;
    } else if (p.stitches < tightest && p.id !== 'balloons') {
      p.stitches++;
      left--;
    }
  }
  return build;
}

/** How a build does against another, tried a few times: 0 … 1 and a bit for how clearly. */
export function chance(b: Build, foe: Build, tries = 8, seed = 50): number {
  let w = 0;
  for (let i = 0; i < tries; i++) {
    const f = fight(b, foe, seed + i, { quiet: true });
    const lead = (f.left[0] / f.max[0] - f.left[1] / f.max[1]) * 0.3;
    w += (f.winner === 0 ? 1 : 0) + Math.max(-0.3, Math.min(0.3, lead));
  }
  return w / tries;
}

/** The same, but they have watched `against` and bring what does best there, of `tries` ideas. */
export function rivalAgainst(
  owner: string,
  round: number,
  seed: number,
  thrift: number,
  against: Build | null,
  tries: number,
): Build {
  const ideas = Array.from({ length: against ? tries : 1 }, (_, i) =>
    rivalBuild(owner, round, seed + i * 7907, thrift),
  );
  if (!against || ideas.length < 2) return ideas[0]!;
  const scores = ideas.map((b) => chance(b, against, 5, seed));
  return ideas[scores.indexOf(Math.max(...scores))]!;
}
