import { Vec3 } from 'playcanvas';
import { clamp } from './maths.ts';
import type { Point, Stage } from './stage.ts';

/** Words on the screen that belong to a place in the world: prices, sockets, and what somebody shouts. */

export interface Label {
  readonly el: HTMLElement;
  /** Where it sticks; asked every frame. */
  at: () => Vec3 | null;
  hidden: boolean;
  set(html: string): void;
  remove(): void;
}
interface Word {
  el: HTMLElement;
  at: Vec3;
  t: number;
  half: number;
}
const WORD_SECONDS = 1.15;

export class Labels {
  private readonly root: HTMLElement;
  private readonly stage: Stage;
  private readonly labels = new Set<Label>();
  private readonly words: Word[] = [];
  private readonly spare: HTMLElement[] = [];
  private readonly p: Point = { x: 0, y: 0 };
  private time = 0;
  private last = -9;
  private row = 0;
  /** Nothing is shouted above this line (CSS px): the cards are there. */
  top = 150;

  constructor(root: HTMLElement, stage: Stage) {
    this.root = root;
    this.stage = stage;
  }
  add(at: Label['at'], className: string, html = ''): Label {
    const el = document.createElement('div');
    el.className = `label ${className}`;
    el.innerHTML = html;
    this.root.append(el);
    let now = html;
    const label: Label = {
      el,
      at,
      hidden: false,
      set(next) {
        if (next !== now) el.innerHTML = now = next;
      },
      remove: () => {
        el.remove();
        this.labels.delete(label);
      },
    };
    this.labels.add(label);
    return label;
  }
  /** Somebody says something. `weak`: only if nobody else just did. */
  say(at: Vec3, text: string, color = '#ffffff', weak = false) {
    if (weak && this.time - this.last < 0.9) return;
    this.row = this.time - this.last < 0.4 ? (this.row + 1) % 3 : 0;
    this.last = this.time;
    const el = this.spare.pop() ?? document.createElement('div');
    el.className = 'word';
    el.textContent = text;
    el.style.color = color;
    this.root.append(el);
    const p = new Vec3(at.x, at.y + this.row * 0.36, at.z);
    this.words.push({ el, at: p, t: 0, half: el.offsetWidth / 2 + 6 });
    if (this.words.length > 9) this.drop(0);
  }
  private drop(i: number) {
    const [w] = this.words.splice(i, 1);
    w!.el.remove();
    this.spare.push(w!.el);
  }
  clearWords() {
    while (this.words.length) this.drop(0);
  }
  update(dt: number) {
    this.time += dt;
    const { p, stage } = this;
    for (const l of this.labels) {
      const at = l.hidden ? null : l.at();
      l.el.hidden = !at;
      if (!at) continue;
      stage.project(at, p);
      l.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
    const wide = this.root.clientWidth;
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i]!;
      w.t += dt / WORD_SECONDS;
      if (w.t >= 1) {
        this.drop(i);
        continue;
      }
      stage.project(w.at, p);
      const x = clamp(p.x, w.half, Math.max(w.half, wide - w.half));
      const y = Math.max(p.y, this.top) - w.t * 46;
      const size = w.t < 0.12 ? 0.5 + (w.t / 0.12) * 0.65 : w.t < 0.22 ? 1.15 - (w.t - 0.12) * 1.5 : 1;
      w.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${size.toFixed(2)})`;
      w.el.style.opacity = String(clamp((1 - w.t) * 3));
    }
  }
}
