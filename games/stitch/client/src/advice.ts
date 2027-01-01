/** What the bench says: about a part, a place for it, and the monster as a whole. Plain sentences, no pictures. */
import {
  BODIES,
  type Build,
  type Height,
  HEIGHTS,
  PARTS,
  type Part,
  LEVELS,
  heightOf,
  isLegs,
  partAt,
  partDef,
  temper,
  weigh,
  whose,
} from './rules.ts';
import { type Loose, type Run, buildOf, grows, sew } from './run.ts';

export const HEIGHT_NAME: Readonly<Record<Height, string>> = { high: 'High', middle: 'Middle', low: 'Low' };
const WHERE: Readonly<Record<Height, string>> = { high: 'high', middle: 'in the middle', low: 'low' };

/** "Ann’s goose", "Goose". */
export function fullName(p: Pick<Loose, 'id' | 'by'>): string {
  const { name } = partDef(p.id);
  if (!p.by) return name;
  const w = whose(p.by);
  return `${w[0]!.toUpperCase()}${w.slice(1)} ${name.toLowerCase()}`;
}
export interface Stat {
  value: string;
  label: string;
}
export function stats(p: Loose): Stat[] {
  const d = partDef(p.id);
  const out: Stat[] = [];
  if (d.hit) {
    const hit = d.hit * LEVELS[p.level as 1 | 2 | 3];
    out.push({ value: `${Math.round(hit)}`, label: `every ${d.every!.toFixed(1)} s` });
    out.push({ value: `${d.reach}`, label: 'reach' });
  }
  if (d.carry) out.push({ value: `${Math.round(d.carry * (1 + 0.2 * (p.level - 1)))}`, label: 'carries' });
  out.push({ value: `${d.weight}`, label: 'weight' });
  return out.slice(0, 3);
}
/** What waits at each height, the first one in the way first. */
export function lanes(b: Build): { height: Height; parts: Part[] }[] {
  const roots = Object.keys(BODIES[b.body].at);
  const order = (p: Part) => roots.indexOf(p.slot.replace(/\+/g, '')) * 10 - p.slot.length;
  return HEIGHTS.map((height) => ({
    height,
    parts: b.parts.filter((p) => heightOf(b.body, p.slot) === height).sort((x, y) => order(x) - order(y)),
  }));
}
export interface Scales {
  text: string;
  /** 0 … 1 of what the legs carry. */
  full: number;
  over: boolean;
}
export function scales(b: Pick<Build, 'body' | 'parts'>): Scales {
  const w = weigh(b);
  return {
    text: `Weight ${w.weight}${w.carry ? ` of ${w.carry}` : ''}`,
    full: w.carry ? Math.min(1, w.weight / w.carry) : 1,
    over: w.carry > 0 && w.over > 0,
  };
}
/** One thing worth knowing about the monster as it is. `turn` counts on, when there are several. */
export function remark(run: Run, turn: number): string {
  const b = buildOf(run);
  const w = weigh(b);
  if (!w.carry) return 'No legs: it cannot walk, and strikes slowly.';
  if (w.over > 0) return `${Math.round(w.over)} too heavy: it will keep falling over.`;
  const t = temper(b);
  if (t.length) return `${t[turn % t.length]!.text}.`;
  return run.round < 3 ? 'A part strikes at its own height: high, middle or low.' : 'Tap a part to sew it tighter.';
}
/** The build as it would be with `part` on `slot`. */
export function trial(run: Run, part: Loose, slot: string): Pick<Build, 'body' | 'parts'> {
  const t = { body: run.body, parts: run.parts.map((p) => ({ ...p })) };
  const i = run.parts.indexOf(part as Part);
  sew(t, i < 0 ? { ...part } : t.parts[i]!, slot);
  return t;
}
/** What would happen if one let go here. */
export function preview(run: Run, part: Loose, slot: string): string {
  const d = partDef(part.id);
  if (grows(run, part, slot)) return 'Two of a kind make a bigger one: it hits harder and holds better.';
  const t = trial(run, part, slot);
  const met = temper(t).find((x) => x.a === slot || x.b === slot);
  if (met) return `${met.text}!`;
  if (slot === 'legs' && !isLegs(part.id)) return 'Those are not legs. It will hop, and carry only 26.';
  if (!d.hit || d.splash) return d.line;
  const h = d.low ? 'low' : heightOf(run.body, slot);
  const first = lanes(run.next).find((l) => l.height === h)!.parts[0];
  return first
    ? `Strikes ${WHERE[h]}: at their ${PARTS[first.id].name.toLowerCase()} first.`
    : `Strikes ${WHERE[h]}, where nothing is in the way.`;
}
/** Nothing of theirs hangs at the height of this socket. */
export const openAt = (run: Run, slot: string) =>
  !run.next.parts.some((p) => heightOf(run.next.body, p.slot) === heightOf(run.body, slot));

export interface Lesson {
  text: string;
  /** Show a finger that drags this spare there. */
  drag?: { id: Loose['id']; to: string };
  ready?: boolean;
}
/** The first steps, one at a time. */
export function lesson(run: Run): Lesson {
  const spare = (id: Loose['id']) => run.spares.some((p) => p.id === id);
  const has = (id: Loose['id']) => run.parts.some((p) => p.id === id);
  if (!partAt(run, 'legs') && spare('chicken'))
    return { text: 'Legs first. Drag them onto your monster.', drag: { id: 'chicken', to: 'legs' } };
  if (!has('goose') && spare('goose')) {
    const to = BODIES[run.body].at.topL ? 'topL' : 'top';
    return { text: 'It stands! Where would you like the goose?', drag: { id: 'goose', to } };
  }
  if (!has('pan') && spare('pan'))
    return { text: 'Look at the card above: where is the other one open? Strike there.' };
  if (weigh(buildOf(run)).over > 0) return { text: remark(run, 0) };
  if (run.thread >= 3) return { text: 'You have thread left. Buy a part, or tap a part to sew it tighter.' };
  return { text: 'Ready? Off you go!', ready: true };
}
