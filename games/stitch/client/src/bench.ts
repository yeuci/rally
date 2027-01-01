import { Entity, Quat, Vec3 } from 'playcanvas';
import { fullName, openAt } from './advice.ts';
import type { Label, Labels } from './labels.ts';
import { LOOKS } from './looks.ts';
import { Z, clamp, ease, euler, lerp } from './maths.ts';
import { Monster } from './monster.ts';
import { PartView } from './part.ts';
import { BODY_IDS, type BodyId, MOST, PARTS, type Part, heightOf, partAt, sockets, temper, weigh } from './rules.ts';
import {
  type Loose,
  type Run,
  SPARES,
  type Trophy,
  addStitch,
  buildOf,
  buy,
  grows,
  reroll,
  sew,
  stow,
  tidy,
  worth,
} from './run.ts';
import type { Sounds } from './sound.ts';
import { BURSTS, type Point, type Shot, type Stage, shot } from './stage.ts';

/** The workbench: three bodies to choose from, then one's monster, two shelves of parts, a needle, and the wall. */

/** Where things stand: see scripts/sculpt/places.py. */
const TABLE = new Vec3(0, 0.055, -0.15);
const SHOP = { y: -1.45, z: 1.3, step: 0.98 } as const;
const SPARE = { y: -2.28, z: 2.12, step: 0.8 } as const;
/** x, y of what was won, on the three boards of the wall. */
const WALL: readonly (readonly [number, number])[] = [
  ...([
    [-1.5, 0.91],
    [1.5, 0.91],
  ] as const),
  ...([0, -0.72, 0.72, -1.44, 1.44, -2.1, 2.1].map((x) => [x, 2.28]) as [number, number][]),
];
const WALL_Z = -2.32;
/** As tall as it may get on the table before it is shown smaller. */
const TALLEST = 1.84;
const STEP = 0.034;
const HALF = new Quat().setFromAxisAngle(Z, 180);

interface Item {
  view: PartView;
  part: Loose;
  home: Vec3;
  /** Which offer, or which spare. */
  offer?: number;
  spare?: number;
  cost: number;
  label: Label;
  /** Flying back to its place. */
  back: { from: Vec3; t: number } | null;
}
interface SocketLabel extends Label {
  slot: string;
}
export interface Dragging {
  part: Loose;
  view: PartView;
  item: Item | null;
  pos: Vec3;
  to: Vec3;
  snap: string | null;
  /** Over the button that unravels it. */
  scrap: boolean;
}
export interface Sewing {
  part: Part;
  made: number;
  /** On which side of the seam the needle is. */
  side: number;
  /** It has been said that there is no thread left. */
  told: boolean;
}
export interface SeamLine {
  x: number;
  y: number;
  /** Across it, on the screen. */
  nx: number;
  ny: number;
}
/** Which side of the seam a finger is on (0: on it), and how far along. */
export function across(x: number, y: number, line: SeamLine): { side: -1 | 0 | 1; along: number } {
  const [dx, dy] = [x - line.x, y - line.y];
  const off = dx * line.nx + dy * line.ny;
  return { side: off > 9 ? 1 : off < -9 ? -1 : 0, along: Math.abs(dx * -line.ny + dy * line.nx) };
}
export interface BenchHooks {
  /** Something changed that the HUD shows, or that is worth saving. */
  changed(): void;
  chosen(body: BodyId): void;
  /** Is the finger over the button that unravels things? */
  overScrap(x: number, y: number): boolean;
  /** The needle on the screen: where it is, which way it points, and the seam its thread comes from. */
  needle(at: (Point & { angle: number }) | null, seam?: SeamLine): void;
  say(text: string): void;
  /** What a part costs, as the HUD writes it. */
  price(cost: number): string;
}

export class Bench {
  /** Everything on the bench and the wall. */
  private readonly root = new Entity('bench');
  run: Run | null = null;
  me: Monster | null = null;
  picked: Loose | null = null;
  drag: Dragging | null = null;
  sewing: Sewing | null = null;
  /** Nobody may touch anything: the demo plays. */
  locked = false;
  private readonly stage: Stage;
  private readonly labels: Labels;
  private readonly sounds: Sounds;
  private readonly hooks: BenchHooks;
  private chooser: { body: BodyId; monster: Monster }[] = [];
  private items: Item[] = [];
  private trophies: { view: PartView; label: Label }[] = [];
  private spots: SocketLabel[] = [];
  private readonly views = new Map<Loose, PartView>();
  /** What has been on a monster before: no need to sew it again by hand. */
  private readonly sewnBefore = new WeakSet<Loose>();
  private press: { x: number; y: number; what: Item | Part | null; needle: boolean } | null = null;
  /** Nothing to do any more: it stands there to be looked at. */
  private posing = false;
  private time = 0;
  private size = 0.94;

  constructor(stage: Stage, labels: Labels, sounds: Sounds, hooks: BenchHooks) {
    this.stage = stage;
    this.labels = labels;
    this.sounds = sounds;
    this.hooks = hooks;
    stage.root.addChild(this.root);
  }
  /** Out of sight while there is a fight. */
  get visible() {
    return this.root.enabled;
  }
  set visible(on: boolean) {
    this.root.enabled = on;
    for (const t of this.trophies) t.label.hidden = !on;
    for (const i of this.items) i.label.hidden = !on;
  }

  // --- coming and going ---
  clear() {
    this.posing = false;
    for (const c of this.chooser) c.monster.destroy();
    this.chooser = [];
    for (const i of this.items) this.forget(i);
    this.items = [];
    for (const s of this.spots) s.remove();
    this.spots = [];
    this.me?.destroy();
    this.me = null;
    this.views.clear();
    [this.picked, this.drag, this.sewing, this.press] = [null, null, null, null];
    this.hooks.needle(null);
  }
  /** What hangs on the wall, the newest first. */
  hang(wall: readonly Trophy[]) {
    for (const t of this.trophies) {
      t.view.destroy();
      t.label.remove();
    }
    this.trophies = [...wall]
      .slice(-WALL.length)
      .reverse()
      .map((t, i) => {
        const view = new PartView(this.stage.world, { id: t.id, level: 1, stitches: 2 });
        const [x, y] = WALL[i]!;
        view.show = 0.58 * (view.length > 0.85 ? 0.82 : 1);
        view.asleep = true;
        view.root.setLocalPosition(x, y + (view.upside ? view.length * view.show : 0), WALL_Z);
        this.root.addChild(view.root);
        const at = new Vec3(x, y - 0.1, WALL_Z + 0.25);
        const label = this.labels.add(() => at, 'plaque');
        label.el.textContent = `${t.by}’s`;
        return { view, label };
      });
  }
  showWall(on: boolean) {
    for (const t of this.trophies) {
      t.label.hidden = !on;
      t.view.root.enabled = on;
    }
  }
  /** Three bodies to choose from. */
  offerBodies() {
    this.clear();
    this.run = null;
    this.chooser = (['chair', 'tub', 'pumpkin'] as const).map((body, i) => {
      const monster = new Monster(this.stage.world, { owner: '', name: '', body, parts: [] }, true);
      monster.root.setLocalScale(0.58, 0.58, 0.58);
      monster.root.setLocalPosition((i - 1) * 1.02, 0.055, i === 1 ? 0.45 : -0.1);
      monster.root.setLocalEulerAngles(0, (1 - i) * 17, 0);
      this.root.addChild(monster.root);
      return { body, monster };
    });
  }
  /** Back at the bench with this run, as it is. */
  open(run: Run) {
    this.clear();
    this.run = run;
    this.me = new Monster(this.stage.world, { ...buildOf(run), parts: [] }, true);
    this.me.root.setLocalPosition(TABLE);
    this.me.root.setLocalEulerAngles(0, -12, 0);
    this.me.squash.speed = 3;
    this.root.addChild(this.me.root);
    for (const p of run.parts) this.sewnBefore.add(p);
    this.match();
    for (const v of this.me.parts.values()) v.pop = 0;
    this.shelve();
  }
  /** The monster alone, for the end of a run. */
  pose(run: Run) {
    this.open(run);
    for (const i of this.items) this.forget(i);
    this.items = [];
    this.posing = true;
  }

  // --- monster and shelves as the run has them ---
  /** Make the monster on the table match the build, keeping what is there. */
  private match(popped?: Loose) {
    const { me, run, views } = this;
    if (!me || !run) return;
    for (const slot of [...me.parts.keys()].sort((a, b) => b.length - a.length)) {
      const view = me.parts.get(slot)!;
      const p = run.parts.find((q) => views.get(q) === view);
      if (p?.slot === slot) continue;
      me.take(slot);
      if (p) continue;
      for (const [k, x] of views) if (x === view) views.delete(k);
      if (view !== this.drag?.view) view.destroy();
    }
    for (const p of [...run.parts].sort((a, b) => a.slot.length - b.slot.length)) {
      let view = views.get(p);
      if (view && me.parts.get(p.slot) === view) {
        view.resize();
        continue;
      }
      if (!view) views.set(p, (view = new PartView(this.stage.world, p)));
      me.put(view, p, p !== popped);
    }
  }
  private forget(i: Item) {
    i.label.remove();
    i.view.destroy();
  }
  /** Fill both shelves; what stands there already stays, and moves up. */
  private shelve() {
    const { run } = this;
    if (!run) return;
    const old = this.items;
    this.items = [];
    const put = (part: Loose, more: Pick<Item, 'offer' | 'spare'>, cost: number, x: number, y: number, z: number) => {
      const same = old.find((i) =>
        cost ? i.cost && i.offer === more.offer && i.part.id === part.id : i.part === part,
      );
      const view = same?.view ?? new PartView(this.stage.world, part);
      const small = (view.length > 0.85 ? 0.8 : 1) * (cost ? 1 : 0.94);
      view.show = 0.66 * small;
      const up = view.upside ? view.length * view.show * view.scale * (part.id === 'pram' ? 1.04 : 1) : 0;
      const home = new Vec3(x, y + up, z);
      const at = new Vec3(x, y - 0.1, z + 0.42);
      if (same) {
        old.splice(old.indexOf(same), 1);
        if (!same.home.equals(home)) same.back = { from: view.root.getLocalPosition().clone(), t: 0 };
        same.label.at = () => at;
        this.items.push(Object.assign(same, { home, ...more }));
        return;
      }
      view.root.setLocalPosition(home);
      this.faceUs(view);
      view.pop = 0.7;
      this.root.addChild(view.root);
      const label = this.labels.add(() => at, cost ? 'price' : 'owned');
      this.items.push({ view, part, home, ...more, cost, label, back: null });
    };
    run.shop.forEach((o, offer) => {
      if (o.sold) return;
      // The same object each time, so that it can be picked and stays picked.
      const known = old.find((i) => i.cost && i.offer === offer && i.part.id === o.id);
      put(
        known?.part ?? { id: o.id, stitches: 2, level: 1 },
        { offer },
        o.cost,
        (offer - 1) * SHOP.step,
        SHOP.y,
        SHOP.z,
      );
    });
    run.spares.forEach((p, spare) => put(p, { spare }, 0, (spare - (SPARES - 1) / 2) * SPARE.step, SPARE.y, SPARE.z));
    for (const i of old) if (i.view !== this.drag?.view) this.forget(i);
    this.prices();
  }
  private faceUs(view: PartView) {
    const tilted = ['pan', 'rake', 'plunger'].includes(view.id) ? 0.06 : 0;
    view.root.setLocalRotation(euler(new Quat(), 0, 0.32, tilted));
  }
  private prices() {
    for (const i of this.items) {
      const ok = this.affordable(i);
      if (i.cost) i.label.set(this.hooks.price(i.cost));
      else i.label.el.textContent = i.part.by ? fullName(i.part).split(' ')[0]! : '';
      i.label.el.classList.toggle('no', !ok);
      i.label.el.classList.toggle('empty', !i.cost && !i.part.by);
      i.view.dim(ok ? 1 : 0.45);
    }
  }
  private affordable(i: Item) {
    return !i.cost || this.run!.thread >= i.cost;
  }
  private changed() {
    this.prices();
    this.hooks.changed();
  }
  /** Other parts in the shop, for a thread. */
  restock(): boolean {
    if (!this.run || !reroll(this.run)) return false;
    this.sounds.coin();
    this.picked = null;
    this.shelve();
    this.changed();
    return true;
  }

  // --- sewing ---
  startSewing(part: Part, made: number) {
    this.sewing = { part, made, side: 0, told: false };
    this.views.get(part)!.sewn = made;
    this.picked = null;
    this.hooks.changed();
  }
  /** Done, or sewn by itself as far as it must. */
  doneSewing() {
    const s = this.sewing;
    if (!s) return;
    while (s.made < 2) this.stitch();
    this.views.get(s.part)!.sewn = null;
    this.sewing = null;
    this.hooks.needle(null);
    this.hooks.changed();
  }
  /** The first two are part of the part; each one more costs a thread. */
  stitch() {
    const s = this.sewing!;
    const { part } = s;
    const view = this.views.get(part)!;
    if (s.made >= part.stitches && !addStitch(this.run!, part)) {
      if (!s.told) this.sounds.no();
      s.told = true;
      return;
    }
    s.made++;
    view.sewn = s.made;
    view.fresh = s.made - 1;
    view.pop = 1;
    view.kick((Math.random() - 0.5) * 5, 3, 1.4);
    this.me!.squash.speed -= 0.9;
    this.sounds.stitch(s.made);
    this.stage.burst(this.me!.seamAt(part.slot), BURSTS.spark(5, '#fff7e6', '#ffffff'));
    if (s.made === 2 && !this.sewnBefore.has(part)) this.wake(part);
    if (s.made === MOST) {
      this.labels.say(view.point(0.5), 'Solid!', '#ffe27a');
      this.sounds.solid();
      this.stage.burst(view.point(0.5), BURSTS.spark(14));
    }
    this.changed();
  }
  unstitch(take: (run: Run, part: Loose) => boolean) {
    const s = this.sewing;
    if (!s || !take(this.run!, s.part)) return;
    s.made--;
    this.views.get(s.part)!.sewn = s.made;
    this.sounds.grab();
    this.changed();
  }
  /** It opens its eyes, and says so; what it was sewn on beside hears it. */
  private wake(part: Part) {
    this.sewnBefore.add(part);
    const view = this.views.get(part)!;
    view.pop = 1;
    view.kick(0, 8, 3);
    view.jitter = 0.35;
    this.sounds.voice(part.id);
    this.labels.say(view.point(0.9), LOOKS[part.id].say);
    const me = this.me!;
    me.squash.speed += 2.2;
    if (part.slot === 'legs') me.jump(3.2);
    const t = temper(buildOf(this.run!)).find((x) => x.a === part.slot || x.b === part.slot);
    if (!t) return;
    me.parts.get(t.a)?.kick(9, 0, 1);
    me.parts.get(t.b)?.kick(-9, 0, 1);
  }
  seamLine(part: Part): SeamLine {
    const dir = new Vec3();
    const at = this.me!.seamAt(part.slot, new Vec3(), dir);
    const a = this.stage.project(at);
    const b = this.stage.project(at.clone().add(dir.mulScalar(0.5)));
    const [x, y] = [b.x - a.x, b.y - a.y];
    const l = Math.hypot(x, y);
    // It points at us: then up is as good as anything.
    return { x: a.x, y: a.y, ...(l < 14 ? { nx: 0, ny: -1 } : { nx: x / l, ny: y / l }) };
  }

  // --- dragging ---
  private nearest(x: number, y: number): Item | Part | null {
    let best: Item | Part | null = null;
    let far = 46;
    const p: Point = { x: 0, y: 0 };
    for (const i of this.items) {
      this.stage.project(i.view.point(0.5), p);
      const d = Math.hypot(p.x - x, (p.y - y) * 0.8);
      if (d < far) [far, best] = [d, i];
    }
    for (const part of this.run!.parts) {
      for (const f of [0.15, 0.55, 0.9]) {
        this.stage.project(this.views.get(part)!.point(f), p);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < far - 6) [far, best] = [d, part];
      }
    }
    return best;
  }
  private showSpots(part: Loose) {
    this.hideSpots();
    const run = this.run!;
    for (const slot of sockets(run)) {
      // Not on its own end, and not further than anybody can reach.
      if ((part.slot && slot.startsWith(`${part.slot}+`)) || slot.length > 8) continue;
      const q = partAt(run, slot);
      const h = heightOf(run.body, slot);
      const text = grows(run, part, slot)
        ? 'Make it bigger'
        : slot.endsWith('+')
          ? 'On its end'
          : slot === 'legs'
            ? 'Legs'
            : { high: 'High', middle: 'Middle', low: 'Low' }[h];
      const bare = !q && !!PARTS[part.id] && 'hit' in PARTS[part.id] && slot !== 'legs' && openAt(run, slot);
      const at = new Vec3();
      const html = `<i></i><b>${text}</b>${bare ? '<em>open there!</em>' : ''}`;
      const label = this.labels.add(() => this.me!.socket(slot, at), `spot ${h}`, html);
      this.spots.push(Object.assign(label, { slot }));
    }
  }
  private hideSpots() {
    for (const s of this.spots) s.remove();
    this.spots = [];
  }
  /** Take hold of something; false when it cannot be had. */
  lift(what: Item | Part): boolean {
    const item = 'view' in what ? what : null;
    const part: Loose = item ? item.part : (what as Part);
    if (item && !this.affordable(item)) {
      this.sounds.no();
      this.labels.say(item.view.point(0.8), `${item.cost} thread`, '#ffb0a0');
      this.picked = part;
      this.hooks.changed();
      return false;
    }
    let view: PartView;
    if (item) {
      view = item.view;
      item.label.hidden = true;
      item.back = null;
    } else {
      view = this.me!.take((part as Part).slot)!;
      this.root.addChild(view.root);
    }
    view.root.setLocalRotation(euler(new Quat(), 0, 0.1, 0));
    view.asleep = false;
    view.kick(4, 2, 1.5);
    const pos = view.root.getLocalPosition().clone();
    this.drag = { part, view, item, pos, to: pos.clone(), snap: null, scrap: false };
    this.picked = part;
    this.sounds.voice(part.id, 0.7);
    this.sounds.grab();
    this.showSpots(part);
    if (!item) this.me!.shake(0.5);
    this.hooks.changed();
    return true;
  }
  private readonly front = new Vec3(0, 0, 1.7);
  carry(x: number, y: number) {
    const d = this.drag!;
    this.stage.under(x, y - 34, this.front, d.to);
    d.to.y += d.view.upside ? 0.45 : -0.15;
    let best: SocketLabel | null = null;
    let far = 62;
    const at = new Vec3();
    const p: Point = { x: 0, y: 0 };
    for (const s of this.spots) {
      if (!this.me!.socket(s.slot, at)) continue;
      this.stage.project(at, p);
      // Under the finger, or under what it holds.
      const off = Math.min(Math.hypot(p.x - x, p.y - y + 30), Math.hypot(p.x - x, p.y - y));
      if (off < far) [far, best] = [off, s];
    }
    const snap = best?.slot ?? null;
    if (snap !== d.snap) {
      if (snap) {
        this.sounds.snap();
        this.me!.squash.speed -= 0.6;
      }
      d.snap = snap;
      for (const s of this.spots) s.el.classList.toggle('on', s.slot === snap);
      this.hooks.changed();
    }
    const scrap = !d.item?.cost && !snap && this.hooks.overScrap(x, y);
    if (scrap !== d.scrap) {
      d.scrap = scrap;
      this.hooks.changed();
    }
  }
  /** Let go. */
  release() {
    const d = this.drag;
    if (!d) return;
    const run = this.run!;
    this.hideSpots();
    if (d.item) d.item.label.hidden = false;
    if (d.scrap) {
      const n = worth(d.part);
      run.thread += n;
      if (d.item) run.spares.splice(d.item.spare!, 1);
      else {
        run.parts = run.parts.filter((p) => p !== d.part);
        this.comeLoose(tidy(run));
      }
      const at = d.view.root.getPosition();
      this.stage.burst(at, BURSTS.fluff(12));
      this.labels.say(at, `+${n} thread`, '#ffe27a');
      this.sounds.coin();
      if (d.item) this.items = this.items.filter((i) => i !== d.item);
      d.item?.label.remove();
      this.views.delete(d.part);
      this.drag = null;
      d.view.destroy();
      this.picked = null;
    } else if (d.snap) this.attach(d, d.snap);
    else {
      this.drag = null;
      if (d.item) {
        this.faceUs(d.view);
        d.item.back = { from: d.view.root.getLocalPosition().clone(), t: 0 };
      }
    }
    this.match();
    this.shelve();
    this.changed();
  }
  private comeLoose(parts: readonly Loose[]) {
    for (const p of parts) if (stow(this.run!, p) === 'unravelled') this.hooks.say('No room: unravelled');
  }
  private attach(d: Dragging, slot: string) {
    const run = this.run!;
    const { view, item } = d;
    let { part } = d;
    this.drag = null;
    if (item) {
      if (item.cost) {
        const bought = buy(run, item.offer!);
        if (!bought) return;
        part = bought;
        this.sounds.coin();
      } else run.spares.splice(item.spare!, 1);
      this.items = this.items.filter((i) => i !== item);
      item.label.remove();
    }
    const { grown, off } = sew(run, part, slot);
    this.picked = null;
    if (grown) {
      this.views.delete(part);
      view.destroy();
      this.comeLoose(off);
      this.match();
      const w = this.views.get(grown)!;
      w.pop = 1;
      w.kick(0, 9, 4);
      this.labels.say(w.point(0.9), 'BIGGER!', '#ffe27a');
      this.sounds.grown();
      this.stage.burst(w.point(0.5), BURSTS.spark(22));
      this.me!.squash.speed -= 2;
      this.picked = grown;
      return;
    }
    this.views.set(part, view);
    this.comeLoose(off);
    this.match(part);
    this.sounds.snap();
    if (!this.sewnBefore.has(part)) this.startSewing(part as Part, 0);
    else {
      this.sounds.voice(part.id, 0.7);
      this.picked = part;
    }
  }

  // --- fingers ---
  down(x: number, y: number) {
    if (this.chooser.length) {
      const p: Point = { x: 0, y: 0 };
      const off = this.chooser.map((c) => {
        this.stage.project(c.monster.center(), p);
        return Math.hypot(p.x - x, p.y - y);
      });
      const i = off.indexOf(Math.min(...off));
      if (off[i]! < 80) this.choose(this.chooser[i]!.body);
      return;
    }
    if (!this.run || !this.me || this.locked) return;
    const s = this.sewing;
    if (s) {
      const line = this.seamLine(s.part);
      if (Math.hypot(x - line.x, y - line.y) <= 170 || s.made < 2) {
        // From where the finger lands: a quick one may be across before it is heard of again.
        s.side = across(x, y, line).side;
        this.press = { x, y, what: null, needle: true };
        this.hooks.needle({ x, y, angle: 0 }, line);
        return;
      }
      this.doneSewing();
    }
    this.press = { x, y, what: this.nearest(x, y), needle: false };
    if (this.press.what) return;
    this.picked = null;
    const c = this.stage.project(this.me.center());
    if (Math.hypot(c.x - x, c.y - y) < 90) {
      // It is ticklish.
      this.me.squash.speed -= 2.5;
      this.me.squint(0.5);
      this.me.shake(1);
      this.sounds.tap();
    }
    this.hooks.changed();
  }
  private angle = 0;
  move(x: number, y: number) {
    if (this.drag) return this.carry(x, y);
    const p = this.press;
    if (!p) return;
    const s = this.sewing;
    if (p.needle && s) {
      const line = this.seamLine(s.part);
      const { side, along } = across(x, y, line);
      if (Math.hypot(x - p.x, y - p.y) > 1.5) this.angle = Math.atan2(y - p.y, x - p.x);
      this.hooks.needle({ x, y, angle: this.angle }, line);
      [p.x, p.y] = [x, y];
      if (side && along < 95) {
        // Through the cloth, from one side to the other.
        if (s.side && side !== s.side) this.stitch();
        s.side = side;
      }
      return;
    }
    if (!p.what || Math.hypot(x - p.x, y - p.y) < 9) return;
    this.press = null;
    if (this.lift(p.what)) this.carry(x, y);
  }
  up() {
    if (this.drag) return this.release();
    const p = this.press;
    this.press = null;
    this.hooks.needle(null);
    if (!p) return;
    if (p.needle) {
      if (this.sewing && this.sewing.made >= MOST) this.doneSewing();
      return;
    }
    const w = p.what;
    if (!w) return;
    if ('view' in w) {
      this.picked = this.picked === w.part ? null : w.part;
      w.view.pop = 1;
      w.view.kick(3, 3, 2);
      this.sounds.voice(w.part.id, 0.7);
      this.hooks.changed();
      return;
    }
    const view = this.views.get(w)!;
    view.pop = 1;
    view.kick(4, 4, 2);
    this.sounds.voice(w.id, 0.8);
    this.labels.say(view.point(0.9), LOOKS[w.id].say);
    this.startSewing(w, w.stitches);
  }
  /** The finger has left without letting go: put everything back. */
  cancel() {
    if (this.drag) {
      this.drag.snap = null;
      this.drag.scrap = false;
      this.release();
    }
    this.press = null;
    this.hooks.needle(null);
  }
  choose(body: BodyId) {
    if (!this.chooser.length || !BODY_IDS.includes(body)) return;
    for (const c of this.chooser) if (c.body !== body) this.stage.burst(c.monster.center(), BURSTS.fluff(10));
    this.sounds.start();
    this.hooks.chosen(body);
  }
  /** CSS points for a finger that shows how to drag `id` to `slot`. */
  path(id: Loose['id'], slot: string): [Point, Point] | null {
    const i = this.items.find((x) => x.part.id === id && x.spare !== undefined);
    const to = this.me?.socket(slot);
    return i && to ? [this.stage.project(i.view.point(0.5)), this.stage.project(to)] : null;
  }
  /** For tests and the demo: where something can be touched. */
  touch(what: { offer: number } | { spare: number } | { slot: string }): Point | null {
    if ('slot' in what) {
      const at = this.me?.socket(what.slot);
      return at ? this.stage.project(at) : null;
    }
    const i = this.items.find((x) => ('offer' in what ? x.offer === what.offer : x.spare === what.spare));
    return i ? this.stage.project(i.view.point(0.5)) : null;
  }

  // --- every frame ---
  update(dt: number) {
    if (!this.visible) return;
    this.time += dt;
    const t = this.time;
    for (let left = dt; left > 1e-4; left -= STEP) this.step(Math.min(left, STEP), t);
    for (const c of this.chooser) c.monster.draw();
    this.me?.draw();
    if (!this.sewing) for (const i of this.items) i.view.drawEyes(null);
    if (this.drag && !this.drag.item) this.drag.view.drawEyes(null);
    for (const w of this.trophies) if (w.view.root.enabled) w.view.drawEyes(null);
    const busy = !!this.sewing;
    for (const i of this.items) {
      i.label.hidden = busy || i.view === this.drag?.view;
      i.view.root.enabled = !busy;
    }
  }
  private step(dt: number, t: number) {
    for (const c of this.chooser) c.monster.update(dt);
    const { me, drag: d } = this;
    if (me) {
      if (this.run) me.over = weigh(this.run).over;
      me.rising = !!d?.view.legs;
      me.gaze = d ? d.view.point(0.5) : null;
      // It shrinks as it grows taller, to fit under the card.
      let high = me.shape.tall + 0.62;
      const s = me.root.getLocalScale().x;
      for (const [slot, v] of me.parts) {
        if (slot === 'legs') continue;
        const at = me.socket(slot);
        const up = heightOf(me.body, slot) === 'high' ? 0.92 : 0.5;
        if (at) high = Math.max(high, at.y / s + v.length * v.scale * up);
      }
      this.size = lerp(this.size, clamp(TALLEST / high, 0.55, 0.94), Math.min(1, dt * 4));
      me.root.setLocalScale(this.size, this.size, this.size);
      me.update(dt);
    }
    for (const i of this.items) {
      if (i.view === d?.view) continue;
      if (i.back) {
        i.back.t += dt * 4;
        i.view.root.setLocalPosition(new Vec3().lerp(i.back.from, i.home, ease(clamp(i.back.t))));
        if (i.back.t >= 1) i.back = null;
      }
      i.view.update(dt, t);
    }
    for (const w of this.trophies) w.view.update(dt * 0.4, t);
    if (!d || !me) return;
    const { view } = d;
    const aim = d.to.clone();
    const turn = euler(new Quat(), 0, 0.1, clamp((d.to.x - d.pos.x) * -1.6, -0.5, 0.5));
    if (d.snap && me.socket(d.snap, aim)) {
      turn.copy(me.anchor(d.snap)!.getRotation());
      if ((d.snap === 'legs') !== view.upside) turn.mul(HALF);
    }
    const k = Math.min(1, dt * (d.snap ? 24 : 20));
    view.kick((d.pos.x - aim.x) * 5, 0);
    d.pos.lerp(d.pos, aim, k);
    view.root.setLocalPosition(d.pos);
    view.root.setLocalRotation(new Quat().slerp(view.root.getLocalRotation(), turn, k));
    view.show = lerp(view.show, this.size, k);
    view.update(dt, t);
  }
  shot(): Shot & { rate: number } {
    const { wide } = this.stage;
    if (this.sewing && this.me) {
      const a = this.me.seamAt(this.sewing.part.slot);
      return { ...shot(a.x * 1.2, a.y + 1, a.z + 6.6 * wide, a.x * 0.8, a.y - 0.42, a.z), rate: 5 };
    }
    if (this.posing) return { ...shot(0, 1.2, 14.5 * wide, 0, -0.95, 0), rate: 4 };
    if (this.chooser.length) return { ...shot(0, 2.5, 11.6 * wide, 0, 0, 0), rate: 4 };
    return { ...shot(0, 2.7, 13.2 * wide, 0, -0.3, 0), rate: 4.5 };
  }
}
