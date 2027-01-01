/**
 * The rules of a fight, pure and seeded: fight(a, b, seed) → what happens, the same every time.
 *
 * Every part of a monster hangs on its seam. Blows wear seams out; a part whose seam goes flies off with what it could
 * do, and with everything sewn on beyond it. Where nothing hangs at that height any more, blows land on the body and the
 * stuffing comes out. Whoever has stuffing left wins. Nobody steers: the thinking is done at the bench.
 */

export type Height = 'high' | 'middle' | 'low';
export const HEIGHTS: readonly Height[] = ['high', 'middle', 'low'];
export type BodyId = 'tub' | 'chair' | 'pumpkin';
export type PartId = keyof typeof PARTS;

export interface Part {
  id: PartId;
  /** A socket of the body; `left+` is the end of the accordion sewn on `left`, `left++` the end of one on that. */
  slot: string;
  /** 2 … MOST: what makes the seam hold. */
  stitches: number;
  /** 1 … 3: two of a kind make a bigger one. */
  level: number;
  /** Whose it was before it was copied: a name to show, `YOU` for the player's own. */
  by?: string;
  /** The same as a tag that can be shared (saved.ts). */
  tag?: string;
}
export interface Build {
  owner: string;
  name: string;
  body: BodyId;
  parts: Part[];
}
/** The player, as an owner. */
export const YOU = 'You';
/** "Ann's", "your". */
export const whose = (by: string) => (by === YOU ? 'your' : `${by}’s`);

interface BodyDef {
  name: string;
  /** How much it can lose. */
  stuffing: number;
  weight: number;
  line: string;
  /** Height of each socket; the order is who gets hit first at that height. */
  at: Readonly<Record<string, Height>>;
  /** Neighbours: what is sewn on there gets to know each other. */
  near: readonly (readonly [string, string])[];
  /** Added to every seam. */
  seam?: number;
  /** Times the wait between blows. */
  quick?: number;
}
export const BODIES: Readonly<Record<BodyId, BodyDef>> = {
  tub: {
    name: 'Bathtub',
    stuffing: 118,
    weight: 16,
    line: 'Big and tough, but heavy.',
    at: { topL: 'high', topR: 'high', right: 'middle', left: 'middle', legs: 'low', tail: 'low' },
    near: [
      ['topL', 'topR'],
      ['topL', 'left'],
      ['topR', 'right'],
      ['right', 'legs'],
      ['left', 'tail'],
      ['legs', 'tail'],
    ],
  },
  chair: {
    name: 'Armchair',
    stuffing: 90,
    weight: 9,
    line: 'Well upholstered: all its seams hold better.',
    seam: 2,
    at: { top: 'high', lap: 'middle', right: 'middle', left: 'middle', legs: 'low', tail: 'low' },
    near: [
      ['top', 'left'],
      ['top', 'right'],
      ['lap', 'left'],
      ['lap', 'right'],
      ['lap', 'legs'],
      ['legs', 'tail'],
    ],
  },
  pumpkin: {
    name: 'Pumpkin',
    stuffing: 77,
    weight: 4,
    line: 'Light and quick: everything on it strikes faster.',
    quick: 0.93,
    at: { top: 'high', topL: 'high', topR: 'high', nose: 'middle', legs: 'low', tail: 'low' },
    near: [
      ['top', 'topL'],
      ['top', 'topR'],
      ['topL', 'nose'],
      ['topR', 'nose'],
      ['nose', 'legs'],
      ['legs', 'tail'],
    ],
  },
};
export const BODY_IDS = Object.keys(BODIES) as BodyId[];

export interface PartDef {
  name: string;
  /** In thread. */
  cost: number;
  weight: number;
  /** What the seam takes before any stitches. */
  hold: number;
  line: string;
  /** Real legs: how much they carry and how fast they walk. */
  carry?: number;
  speed?: number;
  /** How hard it strikes, and every how many seconds it does what it does. */
  hit?: number;
  every?: number;
  /** From how far. */
  reach?: number;
  /** How much a blow unsettles the other one, and how many steps it shoves them back (or pulls them, below zero). */
  push?: number;
  shove?: number;
  animal?: boolean;
  /** Strikes low, wherever it is sewn on. */
  low?: boolean;
  /** Hits everything at once. */
  splash?: boolean;
  thorns?: number;
  mend?: number;
  /** "them", not "it". */
  many?: boolean;
  /** What it did: "pecked". */
  verb?: string;
}
const defs = <T extends Record<string, PartDef>>(d: T) => d;
export const PARTS = defs({
  chicken: {
    ...{ name: 'Chicken legs', cost: 3, weight: 3, hold: 9, carry: 42, speed: 1.2, many: true, verb: 'scratched' },
    ...{ hit: 5, every: 1.7, reach: 1, push: 2, line: 'Carry 42. Quick, and they scratch.' },
  },
  donkey: {
    ...{ name: 'Donkey legs', cost: 4, weight: 9, hold: 9, carry: 58, speed: 0.75, many: true, verb: 'kicked' },
    ...{ hit: 7, every: 2.7, reach: 1, push: 9, line: 'Carry 58. Slow, with a mean kick.' },
  },
  pram: {
    ...{ name: 'Pram wheels', cost: 3, weight: 5, hold: 12, carry: 54, speed: 2.1, many: true, verb: 'ran over' },
    ...{ hit: 5, every: 1.9, reach: 1, push: 4, line: 'Carry 54. Very fast, but shoved back twice as far.' },
  },
  goose: {
    ...{ name: 'Goose', cost: 3, weight: 6, hold: 5, animal: true, verb: 'pecked' },
    ...{ hit: 4.2, every: 1.05, reach: 3, push: 1, line: 'Pecks and pecks, and never stops.' },
  },
  dog: {
    ...{ name: 'Dog', cost: 3, weight: 9, hold: 8, animal: true, verb: 'bit' },
    ...{ hit: 6.4, every: 1.6, reach: 1, push: 3, line: 'Once it bites it holds on: no more shoving you away.' },
  },
  ram: {
    ...{ name: 'Ram', cost: 3, weight: 14, hold: 8, animal: true, verb: 'butted' },
    ...{ hit: 6.2, every: 2.5, reach: 1, push: 9, shove: 0.6, line: 'Its first butt counts three times.' },
  },
  rooster: {
    ...{ name: 'Rooster', cost: 3, weight: 5, hold: 5, animal: true, verb: 'pecked' },
    ...{ hit: 3, every: 1.6, reach: 2, push: 1, line: 'Crows every 5 s. The enemy covers its ears.' },
  },
  pig: {
    ...{ name: 'Pig', cost: 3, weight: 14, hold: 9, animal: true, verb: 'bit' },
    ...{ hit: 7, every: 2.1, reach: 1, push: 3, line: 'Eats every part that falls off. Stuffing goes up.' },
  },
  bell: {
    ...{ name: 'Church bell', cost: 4, weight: 24, hold: 9, verb: 'swung at', hit: 17, every: 3.4, reach: 1 },
    ...{ push: 13, shove: 1.6, line: 'Slow and huge. Animals beside it get a fright and strike.' },
  },
  pan: {
    ...{ name: 'Frying pan', cost: 3, weight: 9, hold: 7, verb: 'whacked', hit: 7.6, every: 1.9, reach: 2, push: 4 },
    line: 'Just hits hard.',
  },
  rake: {
    ...{ name: 'Garden rake', cost: 3, weight: 6, hold: 5, verb: 'raked', hit: 5, every: 2.3, reach: 3, push: 11 },
    ...{ low: true, line: 'Sweeps the legs, wherever you sew it.' },
  },
  plunger: {
    ...{ name: 'Plunger', cost: 3, weight: 4, hold: 6, verb: 'plunged', hit: 5, every: 2.3, reach: 5, push: 2 },
    ...{ shove: -2, line: 'Long. Pulls the enemy close and holds it up.' },
  },
  teapot: {
    ...{ name: 'Teapot', cost: 3, weight: 7, hold: 5, verb: 'scalded', hit: 2.8, every: 2.7, reach: 3, push: 0 },
    ...{ splash: true, line: 'Hot tea over all of the enemy at once.' },
  },
  cactus: {
    ...{ name: 'Cactus', cost: 3, weight: 6, hold: 18, thorns: 11, verb: 'pricked' },
    line: 'Whoever hits it gets pricked.',
  },
  umbrella: {
    ...{ name: 'Umbrella', cost: 3, weight: 3, hold: 14, every: 1.6 },
    line: 'Opens again and again: stops a blow at its height.',
  },
  clock: {
    ...{ name: 'Grandfather clock', cost: 3, weight: 17, hold: 17, every: 2.5 },
    line: 'Chimes every 2.5 s: its neighbours strike at once.',
  },
  sewing: {
    ...{ name: 'Sewing machine', cost: 3, weight: 13, hold: 11, every: 2, mend: 10 },
    line: 'Mends your most worn seam.',
  },
  balloons: {
    ...{ name: 'Balloons', cost: 2, weight: -20, hold: 12, many: true },
    line: 'Lift 20 of weight, until somebody pokes them.',
  },
  accordion: {
    ...{ name: 'Accordion', cost: 3, weight: 6, hold: 13, verb: 'shoved', hit: 7, every: 2.6, reach: 2, push: 3 },
    ...{ shove: 1.4, line: 'Shoves. Sew a part on its end: that one reaches 2 further.' },
  },
});
export const PART_IDS = Object.keys(PARTS) as PartId[];
export const partDef = (id: PartId): PartDef => PARTS[id];
export const isLegs = (id: PartId) => partDef(id).carry !== undefined;

/** What one stitch adds to a seam, and how many fit. */
export const STITCH = 5;
export const MOST = 5;
/** Times as strong, by level. */
export const LEVELS = [0, 1, 1.5, 2.1] as const;
/** So many steps apart they begin. */
export const START = 9;
/** After so many seconds the moths come and eat them both. */
export const MOTHS = 18;
/** A blow at the bare body counts more. */
const BARE = 1.5;
/** What a part that is not legs carries when one hops on it. */
const HOP = 26;
const DT = 0.05;

export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The socket on the body that a slot hangs from, however many accordions lie between. */
export const root = (slot: string) => slot.replace(/\+/g, '');
/** How many accordions lie between. */
export const reachOut = (slot: string) => slot.length - root(slot).length;
export const heightOf = (body: BodyId, slot: string): Height => BODIES[body].at[root(slot)]!;
export const partAt = <P extends Part>(build: { parts: P[] }, slot: string): P | undefined =>
  build.parts.find((p) => p.slot === slot);

/** Every socket there is now: those of the body, and one on the end of each accordion. */
export function sockets(build: Pick<Build, 'body' | 'parts'>): string[] {
  const out = Object.keys(BODIES[build.body].at);
  for (const p of build.parts) if (p.id === 'accordion' && p.slot !== 'legs') out.push(`${p.slot}+`);
  return out;
}
export function neighbours(body: BodyId, slot: string): string[] {
  if (slot.endsWith('+')) return [slot.slice(0, -1)];
  const out = [`${slot}+`];
  for (const [a, b] of BODIES[body].near) {
    if (a === slot) out.push(b);
    if (b === slot) out.push(a);
  }
  return out;
}
/** What its seam takes. */
export const strengthOf = (body: BodyId, p: Part) =>
  partDef(p.id).hold + (BODIES[body].seam ?? 0) + STITCH * p.stitches + 4 * (p.level - 1);

export interface Load {
  weight: number;
  /** 0 without legs of any kind. */
  carry: number;
  speed: number;
  over: number;
}
function loadOf(body: BodyId, parts: readonly Part[]): Load {
  const legs = parts.find((p) => p.slot === 'legs');
  const def = legs && partDef(legs.id);
  const weight = Math.max(
    0,
    parts.reduce((s, p) => s + partDef(p.id).weight, BODIES[body].weight),
  );
  const carry = def?.carry ? def.carry * (1 + 0.2 * (legs!.level - 1)) : legs ? HOP : 0;
  const speed = def?.carry ? (def.speed ?? 1) : legs ? 0.6 : 0.3;
  return { weight, carry, speed, over: carry ? weight - carry : 0 };
}
export function weigh(build: Pick<Build, 'body' | 'parts'>): Load {
  const l = loadOf(build.body, build.parts);
  const carry = Math.round(l.carry);
  return { ...l, carry, over: carry ? l.weight - carry : 0 };
}

export interface Temper {
  a: string;
  b: string;
  kind: 'quarrel' | 'chime' | 'fright';
  text: string;
}
/** What sits beside what, and what comes of it. */
export function temper(build: Pick<Build, 'body' | 'parts'>): Temper[] {
  const out: Temper[] = [];
  for (const p of build.parts) {
    for (const n of neighbours(build.body, p.slot)) {
      const q = partAt(build, n);
      if (!q) continue;
      const [A, B] = [partDef(p.id), partDef(q.id)];
      const [a, b] = [p.slot, n];
      if (A.animal && B.animal && p.id < q.id) {
        const text = `${A.name} and ${B.name} quarrel: both faster, but they tear at each other`;
        out.push({ a, b, kind: 'quarrel', text });
      }
      if (p.id === 'clock' && q.id !== 'clock' && (B.every || B.hit))
        out.push({ a, b, kind: 'chime', text: `The clock makes the ${B.name.toLowerCase()} strike` });
      if (p.id === 'bell' && B.animal)
        out.push({ a, b, kind: 'fright', text: `The bell frightens the ${B.name.toLowerCase()} into striking` });
    }
  }
  return out;
}

export type Side = 0 | 1;
/** What happens, in order. `slot` is the part that does it, on `side`; `at` the one it is done to, across (or beside). */
export type FightEvent = { t: number } & (
  | { k: 'start' }
  | { k: 'moths' }
  | { k: 'grudge'; side: Side; slot: string }
  | {
      k: 'strike';
      side: Side;
      slot: string;
      at: string | null;
      n: number;
      /** What is left of that seam, or of the stuffing, 0 … 1. */
      left: number;
      height: Height;
      big?: boolean;
      blocked?: boolean;
    }
  | { k: 'splash'; side: Side; slot: string; n: number; all: [string, number][]; body: number }
  | { k: 'tear'; side: Side; slot: string; all: string[]; body: number }
  | { k: 'eat'; side: Side; slot: string; from: Side; part: string; body: number; n: number }
  | { k: 'topple'; side: Side; over: number }
  | { k: 'rise' | 'chime' | 'crow' | 'open' | 'fright'; side: Side; slot: string }
  | { k: 'mend'; side: Side; slot: string; at: string; left: number }
  | { k: 'prick'; side: Side; slot: string; at: string; n: number; left: number }
  | { k: 'nibble'; body: [number, number] }
  | { k: 'end'; winner: Side }
);

/** A part while it fights. */
export interface Fighting extends Part {
  def: PartDef;
  power: number;
  /** Where it strikes, and where it gets struck. */
  height: Height;
  sits: Height;
  ext: number;
  hold: number;
  full: number;
  on: boolean;
  /** When it came off. */
  off: number;
  wait: number;
  used: number;
  dealt: number;
  first: boolean;
  open: boolean;
  scared: boolean;
  extra: number;
  crow: number;
  hits: Partial<Record<PartId, number>>;
  mates: Fighting[];
  /** Animals beside it, to quarrel with. */
  rows: Fighting[];
}
interface Fighter {
  side: Side;
  build: Build;
  def: BodyDef;
  max: number;
  body: number;
  parts: Fighting[];
  order: Record<Height, Fighting[]>;
  load: Load;
  /** How much too heavy they came. */
  over0: number;
  legs: Fighting | undefined;
  walk: number;
  sway: number;
  down: number;
  deaf: number;
  lying: number;
  falls: number;
  held: boolean;
  /** The part on the other side that was this one's. */
  grudge: Fighting | null;
  byWhom: Record<string, number>;
  done: number;
  firstTorn: { p: Fighting; t: number } | null;
}
export interface Reason {
  kind: 'tear' | 'win' | 'topple' | 'idle' | 'bare' | 'best' | 'moths';
  text: string;
  /** The part it is about, and on whose side; none: the body. */
  part: PartId | null;
}
export interface Torn {
  id: PartId;
  slot: string;
  level: number;
  by?: string;
  tag?: string;
}
export interface Fight {
  events: FightEvent[];
  /** Every tenth of a second: time, distance, and how fast each walks. */
  track: [number, number, number, number][];
  winner: Side;
  time: number;
  /** Stuffing left, and what it was. */
  left: [number, number];
  max: [number, number];
  falls: [number, number];
  torn: [Torn[], Torn[]];
  /** What decided it, for either side, most telling first. */
  report: [Reason[], Reason[]];
  /** Who gets hit first, by height. */
  order: [Record<Height, string[]>, Record<Height, string[]>];
}

function fighter(build: Build, side: Side, rnd: () => number): Fighter {
  const def = BODIES[build.body];
  const parts = build.parts.map((p): Fighting => {
    const d = partDef(p.id);
    const sits = heightOf(build.body, p.slot);
    const full = strengthOf(build.body, p);
    return {
      ...p,
      def: d,
      power: LEVELS[p.level as 1 | 2 | 3],
      height: d.low ? 'low' : sits,
      sits,
      ext: reachOut(p.slot),
      hold: full,
      full,
      on: true,
      off: -1,
      wait: d.hit ? d.every! * (0.35 + rnd() * 0.3) : (d.every ?? 99),
      used: 0,
      dealt: 0,
      first: true,
      open: false,
      scared: false,
      extra: 0,
      crow: 3,
      hits: {},
      mates: [],
      rows: [],
    };
  });
  const roots = Object.keys(def.at);
  const at = (h: Height) =>
    parts
      .filter((p) => p.sits === h)
      .sort((a, b) => roots.indexOf(root(a.slot)) - roots.indexOf(root(b.slot)) || b.ext - a.ext);
  for (const p of parts) {
    p.mates = neighbours(build.body, p.slot).flatMap((n) => parts.find((q) => q.slot === n) ?? []);
    p.rows = p.def.animal ? p.mates.filter((q) => q.def.animal && q.id !== p.id) : [];
  }
  const load = loadOf(build.body, parts);
  return {
    side,
    build,
    def,
    max: def.stuffing,
    body: def.stuffing,
    parts,
    order: { high: at('high'), middle: at('middle'), low: at('low') },
    load,
    over0: load.over,
    legs: parts.find((p) => p.slot === 'legs'),
    walk: 0,
    sway: 0,
    down: 0,
    deaf: 0,
    lying: 0,
    falls: 0,
    held: false,
    grudge: null,
    byWhom: {},
    done: 0,
    firstTorn: null,
  };
}

export function fight(a: Build, b: Build, seed = 1, { quiet = false } = {}): Fight {
  const rnd = rng(seed * 7919 + 13);
  const events: FightEvent[] = [];
  const track: Fight['track'] = [];
  const say = (e: FightEvent) => {
    if (!quiet) events.push(e);
  };
  const S: [Fighter, Fighter] = [fighter(a, 0, rnd), fighter(b, 1, rnd)];
  const across = (s: Fighter) => S[1 - s.side]!;
  for (const s of S)
    for (const p of s.parts) if (p.by && p.by === across(s).build.owner && p.by !== s.build.owner) across(s).grudge = p;

  let t = 0;
  let gap = START;
  let over = -1;
  const lose = (s: Fighter, n: number, why: PartId | 'holes' | 'moths') => {
    const was = s.body;
    s.body = Math.max(0, s.body - n);
    s.byWhom[why] = (s.byWhom[why] ?? 0) + was - s.body;
  };
  const tear = (s: Fighter, p: Fighting) => {
    if (!p.on) return;
    const gone = s.parts.filter((q) => q.on && (q === p || (root(q.slot) === root(p.slot) && q.ext > p.ext)));
    for (const q of gone) {
      q.on = false;
      q.off = t;
      q.hold = Math.min(q.hold, 0);
    }
    lose(s, 5, 'holes');
    s.firstTorn ??= { p, t };
    const left = s.parts.filter((q) => q.on);
    s.load = loadOf(s.build.body, left);
    s.legs = left.find((q) => q.slot === 'legs');
    say({ t, k: 'tear', side: s.side, slot: p.slot, all: gone.map((q) => q.slot), body: s.body });
    for (const o of S) {
      for (const q of o.parts) {
        if (!q.on || q.id !== 'pig') continue;
        const n = Math.round(6 * q.power) * gone.length;
        o.body = Math.min(o.max, o.body + n);
        q.used++;
        say({ t, k: 'eat', side: o.side, slot: q.slot, from: s.side, part: p.slot, body: o.body, n });
      }
    }
  };
  const wear = (s: Fighter, p: Fighting, n: number, by: Fighting | null) => {
    p.hold -= n;
    if (by) p.hits[by.id] = (p.hits[by.id] ?? 0) + 1;
    if (p.hold <= 0.001) tear(s, p);
  };
  const splash = (s: Fighter, p: Fighting, n: number) => {
    const foe = across(s);
    const hit = foe.parts.filter((q) => q.on);
    const all = hit.map((q): [string, number] => [q.slot, Math.max(0, q.hold - n) / q.full]);
    say({ t, k: 'splash', side: s.side, slot: p.slot, n, all, body: Math.max(0, foe.body - n) });
    for (const q of hit) if (q.on) wear(foe, q, n, p);
    lose(foe, n, p.id);
    p.dealt += n * (hit.length + 1);
    s.done += n * (hit.length + 1);
  };
  const strike = (s: Fighter, p: Fighting) => {
    const foe = across(s);
    const d = p.def;
    const big = p.first && p.id === 'ram';
    let n = d.hit! * p.power * (big ? 3 : 1);
    p.used++;
    p.first = false;
    if (d.splash) return splash(s, p, n);
    const { side } = s;
    const { slot, height } = p;
    const shade = foe.down > 0 ? null : foe.parts.find((q) => q.on && q.open && q.sits === height);
    if (shade) {
      shade.open = false;
      shade.used++;
      shade.wait = shade.def.every! / shade.power;
      say({ t, k: 'strike', side, slot, at: shade.slot, n: 0, blocked: true, left: shade.hold / shade.full, height });
      return;
    }
    const q = foe.order[height].find((o) => o.on);
    if (!q) n *= BARE;
    p.dealt += n;
    s.done += n;
    const left = q ? Math.max(0, q.hold - n) / q.full : Math.max(0, foe.body - n) / foe.max;
    say({ t, k: 'strike', side, slot, big, at: q ? q.slot : null, n, left, height });
    if (q) wear(foe, q, n, p);
    else lose(foe, n, p.id);
    // Knocked about: unsettled, and shoved off.
    if (d.push && foe.load.carry && foe.down <= 0) foe.sway += d.push * (0.8 + 0.2 * p.power);
    if (p.id === 'dog') s.held = true;
    const shove = d.shove ?? 0;
    if (shove > 0 && !foe.held && !s.held) gap = Math.min(START, gap + shove * (foe.legs?.id === 'pram' ? 2 : 1));
    if (shove < 0) {
      gap = Math.max(1, gap + shove);
      if (q?.on) q.wait += 0.7;
    }
    if (q?.id === 'cactus' && p.on) {
      const c = q.def.thorns! * q.power;
      q.used++;
      say({ t, k: 'prick', side: foe.side, slot: q.slot, at: slot, n: c, left: Math.max(0, p.hold - c) / p.full });
      wear(s, p, c, q);
    }
    if (p.on && p.id === 'bell') {
      for (const m of p.mates) {
        if (!m.on || !m.def.animal) continue;
        m.wait = 0;
        m.scared = true;
        say({ t, k: 'fright', side, slot: m.slot });
      }
    }
    // Quarrelling animals nip each other.
    for (const r of p.rows) if (p.on && r.on) wear(s, r, 0.6, p);
  };
  const act = (s: Fighter, p: Fighting) => {
    const { side } = s;
    const { slot } = p;
    const every = p.def.every!;
    if (p.id === 'clock') {
      p.used++;
      say({ t, k: 'chime', side, slot });
      for (const m of p.mates) {
        if (!m.on || m.id === 'clock' || !m.def.every) continue;
        m.wait = Math.min(m.wait, 0);
        if (p.level > 1) m.extra = p.level - 1;
      }
      p.wait = every;
    } else if (p.id === 'umbrella') {
      if (!p.open) {
        p.open = true;
        say({ t, k: 'open', side, slot });
      }
      p.wait = 0;
    } else if (p.id === 'sewing') {
      const worn = s.parts.filter((q) => q.on && q.hold < q.full - 1);
      const worst = worn.sort((x, y) => x.hold / x.full - y.hold / y.full)[0];
      if (!worst) {
        p.wait = 0.3;
        return;
      }
      const n = p.def.mend! * p.power;
      worst.hold = Math.min(worst.full, worst.hold + n);
      p.used++;
      p.dealt += n;
      say({ t, k: 'mend', side, slot, at: worst.slot, left: worst.hold / worst.full });
      p.wait = every;
    } else if (p.def.hit) {
      strike(s, p);
      p.scared = false;
      p.wait = every * (0.94 + rnd() * 0.12);
      if (p.extra) {
        p.extra--;
        p.wait = 0.25;
      }
    }
  };

  for (const s of S) if (s.grudge) say({ t: 0, k: 'grudge', side: s.side, slot: s.grudge.slot });
  say({ t: 0, k: 'start' });
  let bites = 0;
  for (let i = 0; i < 1200 && over < 0; i++) {
    t = Math.round((t + DT) * 1000) / 1000;
    // Walk up to each other.
    let pace = 0;
    for (const s of S) {
      s.walk = 0;
      if (s.down > 0) {
        s.down -= DT;
        s.lying += DT;
        if (s.down <= 0) say({ t, k: 'rise', side: s.side, slot: 'legs' });
        continue;
      }
      if (s.deaf > 0) {
        s.deaf -= DT;
        continue;
      }
      if (gap > 1) {
        s.walk = s.load.speed;
        pace += s.walk;
      }
      if (!s.load.carry) continue;
      // Too heavy on top, or pushed too often: over they go.
      s.sway = Math.max(0, s.sway + (Math.max(0, s.load.over) * 0.5 - 3.2) * DT);
      if (s.sway > Math.max(9, 24 - s.load.over * 0.5)) {
        s.down = 1.9;
        s.sway = 0;
        s.falls++;
        say({ t, k: 'topple', side: s.side, over: Math.round(s.load.over) });
      }
    }
    gap = Math.max(1, gap - pace * DT);
    if (i % 2 === 0) track.push([t, Math.round(gap * 100) / 100, S[0].walk, S[1].walk]);
    // Nobody always goes first.
    for (const s of (t * 20) % 2 < 1 ? S : [S[1], S[0]]) {
      if (s.down > 0) continue;
      const foe = across(s);
      for (const p of s.parts) {
        if (!p.on) continue;
        // The rooster crows whether or not the ears are in reach.
        if (p.id === 'rooster' && (p.crow -= DT) <= 0) {
          p.crow = 5;
          p.used++;
          foe.deaf = Math.max(foe.deaf, 0.7 + 0.35 * (p.power - 1));
          say({ t, k: 'crow', side: s.side, slot: p.slot });
        }
        if (s.deaf > 0 || !p.def.every) continue;
        let f = 1 / (s.def.quick ?? 1);
        if (p.rows.some((r) => r.on)) f *= 1.3;
        if (!s.legs && p.def.hit) f *= 0.75;
        if (s.grudge?.on) f *= 1.15;
        p.wait -= DT * f;
        if (p.wait <= 0 && gap <= (p.def.reach ?? 99) + p.ext * 2) act(s, p);
        else if (p.wait < 0) p.wait = 0;
      }
    }
    if (t >= MOTHS) {
      if (!bites) say({ t, k: 'moths' });
      if (++bites % 10 === 0) {
        const n = 0.8 + bites * 0.011;
        for (const s of S) {
          for (const p of s.parts) if (p.on) wear(s, p, n * 0.5, null);
          lose(s, n, 'moths');
        }
        say({ t, k: 'nibble', body: [S[0].body, S[1].body] });
      }
    }
    if (S[0].body <= 0 || S[1].body <= 0) {
      const level = S[0].body === S[1].body;
      over = (level ? S[0].done >= S[1].done : S[0].body > S[1].body) ? 0 : 1;
    }
  }
  const winner = (over < 0 ? (S[0].body >= S[1].body ? 0 : 1) : over) as Side;
  say({ t, k: 'end', winner });
  const torn = (s: Fighter) =>
    s.parts.filter((p) => !p.on).map(({ id, slot, level, by, tag }): Torn => ({ id, slot, level, by, tag }));
  const slots = ({ order }: Fighter) => ({
    high: order.high.map((p) => p.slot),
    middle: order.middle.map((p) => p.slot),
    low: order.low.map((p) => p.slot),
  });
  return {
    events,
    track,
    winner,
    time: t,
    left: [S[0].body, S[1].body],
    max: [S[0].max, S[1].max],
    falls: [S[0].falls, S[1].falls],
    torn: [torn(S[0]), torn(S[1])],
    report: [report(S[0], S[1], winner === 0, t), report(S[1], S[0], winner === 1, t)],
    order: [slots(S[0]), slots(S[1])],
  };
}

const seconds = (x: number) => `${Math.max(1, Math.round(x))}\u00a0s`;
const DOWN: Record<Height, string> = { high: 'up high', middle: 'in the middle', low: 'down low' };
/** What decided it, most telling first. */
function report(s: Fighter, foe: Fighter, won: boolean, time: number): Reason[] {
  const out: (Reason & { w: number })[] = [];
  const add = (w: number, kind: Reason['kind'], part: PartId | null, text: string) => out.push({ w, kind, part, text });
  const low = (p: Fighting) => p.def.name.toLowerCase();
  /** "their goose pecked it 3 times" */
  const who = (p: Fighting, their: string) => {
    const e = (Object.entries(p.hits) as [PartId, number][]).sort((a, b) => b[1] - a[1])[0];
    if (!e) return 'the moths did it';
    const d = partDef(e[0]);
    const times = e[1] === 1 ? 'once' : `${e[1]} times`;
    return `${their} ${d.name.toLowerCase()} ${d.verb ?? 'hit'} ${p.def.many ? 'them' : 'it'} ${times}`;
  };
  const [F, G] = [s.firstTorn, foe.firstTorn];
  if (F) {
    const idle = !F.p.used && F.p.def.every ? ', before it did anything' : '';
    const sewn = `${F.p.stitches} ${F.p.stitches === 1 ? 'stitch' : 'stitches'}`;
    const text = `Your ${low(F.p)} came off first, after ${seconds(F.t)}${idle}. ${sewn}, and ${who(F.p, 'their')}.`;
    add(won ? 50 : 100, 'tear', F.p.id, text);
  }
  if (G) {
    const text = `Their ${low(G.p)} came off first, after ${seconds(G.t)}: ${who(G.p, 'your')}.`;
    add(won ? 100 : 45, 'win', G.p.id, text);
  }
  if (s.lying > 1) {
    const why = s.over0 > 0 ? `${Math.round(s.over0)} too heavy for your legs.` : 'They knocked you over.';
    add(60 + s.lying * 9, 'topple', s.legs?.id ?? null, `You lay on the floor for ${seconds(s.lying)}. ${why}`);
  }
  if (foe.lying > 1 && won)
    add(52 + foe.lying * 7, 'topple', foe.legs?.id ?? null, `They lay on the floor for ${seconds(foe.lying)}.`);
  for (const p of s.parts) {
    if (p.used || p === F?.p || !(p.def.every || p.def.thorns)) continue;
    const text = !p.on
      ? `Your ${low(p)} was off before it could do anything.`
      : p.def.thorns
        ? 'Nobody ever touched your cactus.'
        : `Your ${low(p)} never got its turn.`;
    add(won ? 30 : 82, 'idle', p.id, text);
  }
  const spilt = Object.entries(s.byWhom)
    .filter(([k]) => k !== 'holes' && k !== 'moths')
    .sort((a, b) => b[1] - a[1])[0];
  const culprit = spilt && foe.parts.find((q) => q.id === spilt[0]);
  if (culprit && !won && spilt[1] > s.max * 0.3) {
    const text = culprit.def.splash
      ? `Their ${low(culprit)} soaked your stuffing.`
      : `Nothing was left ${DOWN[culprit.height]}, so their ${low(culprit)} got your stuffing.`;
    add(88, 'bare', culprit.id, text);
  }
  const best = [...s.parts].sort((a, b) => b.dealt - a.dealt)[0];
  if (best?.dealt) {
    const mine = best.by && best.by !== s.build.owner ? whose(best.by) : 'your';
    const text = `${mine[0]!.toUpperCase()}${mine.slice(1)} ${low(best)} did the most: ${best.used} ${best.def.mend ? 'repairs' : 'hits'}.`;
    add(won ? 80 : 20, 'best', best.id, text);
  }
  if (time > MOTHS + 4) add(25, 'moths', null, 'It went on so long that the moths came.');
  return out
    .sort((a, b) => b.w - a.w)
    .slice(0, 3)
    .map(({ kind, text, part }) => ({ kind, text, part }));
}
