import { createDirectionKeys, createInput } from '@rally/game-kit';
import { clampStick, type Vec2 } from '@rally/game-outnumber-server';

/** Finger travel (CSS px) for a full push. */
const STICK_RADIUS = 52;

export interface Controls {
  /** The finger's virtual stick, or the keys. */
  readonly stick: Vec2;
  readonly used: boolean;
  enabled: boolean;
  release(): void;
  /** Touch controls from the game menu: size scales the stick and the button, opacity fades them. */
  configure(look: { scale: number; opacity: number }): void;
}

/** One finger anywhere on the canvas (or the mouse) steers; the button, a second finger or Space dashes. */
export function createControls(
  canvas: HTMLCanvasElement,
  stickEl: HTMLElement,
  dashEl: HTMLElement,
  onDash: () => void,
): Controls {
  let drag: { dx: number; dy: number } | null = null;
  let at = { x: 0, y: 0 };
  let pointer: number | null = null;
  let used = false;
  let scale = 1;
  const knob = stickEl.firstElementChild as HTMLElement;

  const asStick = (): Vec2 =>
    drag
      ? (clampStick(drag.dx / (STICK_RADIUS * scale), drag.dy / (STICK_RADIUS * scale)) ?? { x: 0, y: 0 })
      : { x: 0, y: 0 };
  const draw = () => {
    stickEl.hidden = !drag;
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
  const dash = () => {
    if (!input.enabled) return;
    used = true;
    onDash();
  };
  const input = createInput(
    canvas,
    {
      onPress: (e) => {
        used = true;
        pointer = e.pointerId;
        drag = { dx: 0, dy: 0 };
        const r = canvas.getBoundingClientRect();
        at = { x: e.x + r.left, y: e.y + r.top };
        draw();
      },
      onDrag: (e) => {
        if (!drag) return;
        drag = { dx: e.x - e.startX, dy: e.y - e.startY };
        draw();
      },
      onDragEnd: release,
      onTap: release,
    },
    { keyboard: false, tapSlop: 2, tapMaxMs: 10_000 },
  );
  // A second finger anywhere on the canvas dashes too.
  canvas.addEventListener('pointerdown', (ev) => {
    if (pointer !== null && ev.pointerId !== pointer && ev.pointerType === 'touch') dash();
  });
  // A press that ends without a drag or tap (long hold, system cancel) must still let go, but only for its pointer.
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId === pointer) release();
  };
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  dashEl.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    dash();
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.code !== 'Space' || ev.repeat) return;
    ev.preventDefault();
    dash();
  });
  const keys = createDirectionKeys({ onChange: () => (used = true) });

  return {
    get stick() {
      return drag ? asStick() : keys.stick;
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
    release,
    configure(look) {
      scale = look.scale;
      stickEl.style.opacity = String(look.opacity);
      dashEl.style.setProperty('--scale', String(look.scale));
      dashEl.style.setProperty('--alpha', String(look.opacity));
    },
  };
}
