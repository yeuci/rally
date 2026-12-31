import { createDirectionKeys, createInput } from '@rally/game-kit';
import { clampStick, type Vec2 } from '@rally/game-surge-server';

/** Finger travel (CSS px) for a full push of the ring's stick. */
const STICK_RADIUS = 56;

export interface Controls {
  /** The finger's travel since it went down (`id` changes with every press); null when nothing is held. */
  readonly drag: { id: number; dx: number; dy: number } | null;
  /** The keys, or the drag read as a virtual stick. */
  readonly stick: Vec2;
  readonly usingKeys: boolean;
  readonly used: boolean;
  enabled: boolean;
  /** Show the drag as a stick (in the ring) or keep it invisible (steering on the track). */
  showStick: boolean;
  release(): void;
  /** Touch controls from the game menu: size scales the stick, opacity fades it. */
  configure(look: { scale: number; opacity: number }): void;
}

/** One finger anywhere on the canvas (or the mouse), and the arrow keys / WASD. */
export function createControls(canvas: HTMLCanvasElement, stickEl: HTMLElement): Controls {
  let drag: { id: number; dx: number; dy: number } | null = null;
  let at = { x: 0, y: 0 };
  let pointer: number | null = null;
  let presses = 0;
  let used = false;
  let scale = 1;
  let showStick = false;
  const knob = stickEl.firstElementChild as HTMLElement;

  const asStick = (): Vec2 =>
    drag
      ? (clampStick(drag.dx / (STICK_RADIUS * scale), drag.dy / (STICK_RADIUS * scale)) ?? { x: 0, y: 0 })
      : { x: 0, y: 0 };
  const draw = () => {
    stickEl.hidden = !drag || !showStick;
    if (!drag) return;
    stickEl.style.transform = `translate(${at.x}px, ${at.y}px) scale(${scale})`;
    const v = asStick();
    knob.style.transform = `translate(${v.x * STICK_RADIUS * 0.6}px, ${v.y * STICK_RADIUS * 0.6}px)`;
  };
  const release = () => {
    drag = null;
    pointer = null;
    draw();
  };
  const input = createInput(
    canvas,
    {
      onPress: (e) => {
        used = true;
        pointer = e.pointerId;
        drag = { id: ++presses, dx: 0, dy: 0 };
        const r = canvas.getBoundingClientRect();
        at = { x: e.x + r.left, y: e.y + r.top };
        draw();
      },
      onDrag: (e) => {
        if (!drag) return;
        drag = { id: drag.id, dx: e.x - e.startX, dy: e.y - e.startY };
        draw();
      },
      onDragEnd: release,
      onTap: release,
    },
    { keyboard: false, tapSlop: 2, tapMaxMs: 10_000 },
  );
  // A press that ends without a drag or tap (long hold, system cancel) must still let go, but only for its pointer.
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId === pointer) release();
  };
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const keys = createDirectionKeys({ onChange: () => (used = true) });

  return {
    get drag() {
      return drag;
    },
    get stick() {
      return drag ? asStick() : keys.stick;
    },
    get usingKeys() {
      return !drag && (keys.stick.x !== 0 || keys.stick.y !== 0);
    },
    get used() {
      return used;
    },
    get enabled() {
      return input.enabled;
    },
    set enabled(on) {
      input.enabled = on;
      keys.enabled = on;
      if (!on) release();
    },
    get showStick() {
      return showStick;
    },
    set showStick(on) {
      if (on === showStick) return;
      showStick = on;
      draw();
    },
    release,
    configure(look) {
      scale = look.scale;
      stickEl.style.opacity = String(look.opacity);
    },
  };
}
