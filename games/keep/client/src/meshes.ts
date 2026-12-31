import type { Geo, RGB } from './geo.ts';
import { hex, mix, shade } from './geo.ts';

/** Every shape of the game, built from vertex-coloured primitives. Creatures look along +x and stand on y = 0. */

const WHITE: RGB = [255, 255, 255];
const STONE = hex('#b9b4ad'),
  STONE_DARK = hex('#8f8a88'),
  WOOD = hex('#a8713f'),
  WOOD_DARK = hex('#7d5230'),
  STEEL = hex('#cfd6e2'),
  DARK: RGB = [38, 34, 50],
  GOLD = hex('#ffcb3d');

/** A bean of radius 1 and height 1.9, lathed with smooth normals. */
export function bean(g: Geo, color: RGB, squash = 1): void {
  const profile = [
    [0.12, 0.45],
    [0.26, 0.76],
    [0.5, 0.93],
    [0.8, 0.99],
    [1.12, 0.95],
    [1.42, 0.82],
    [1.66, 0.6],
    [1.83, 0.32],
    [1.9, 0.001],
  ] as const;
  const SIDES = 16;
  const rows = profile.map(([y, r], k) => {
    const a = profile[Math.max(0, k - 1)]!,
      b = profile[Math.min(profile.length - 1, k + 1)]!;
    const dy = b[0] - a[0],
      dr = b[1] - a[1];
    const l = Math.hypot(dy, dr);
    g.color(mix(shade(color, 0.75), color, Math.min(1, y)));
    let first = 0;
    for (let i = 0; i <= SIDES; i++) {
      const t = (i / SIDES) * Math.PI * 2;
      const c = Math.cos(t),
        s = Math.sin(t);
      const v = g.vert(c * r, y * squash, s * r, (c * dy) / l, -dr / l, (s * dy) / l);
      if (i === 0) first = v;
    }
    return first;
  });
  for (let k = 0; k + 1 < rows.length; k++) {
    for (let i = 0; i < SIDES; i++) {
      const a = rows[k]! + i,
        b = rows[k + 1]! + i;
      g.tri3(a, b + 1, a + 1).tri3(a, b, b + 1);
    }
  }
}

function eyes(g: Geo, y: number, size: number, white: RGB = WHITE): void {
  for (const s of [-1, 1]) {
    g.push(0.62, y, s * 0.36, -26, 90 - s * 14, 0, size);
    g.color(white).discZ(0, 0, 0.32, 0.27, 12).color(DARK).discZ(0, -0.02, 0.34, 0.14, 10).pop();
  }
}
function feet(g: Geo, color: RGB, step: number): void {
  for (const s of [-1, 1]) {
    g.color(color).prism(s * step * 0.4, s * 0.42, 0, 0.3, 0.3, 0.26, 8, { top: true });
  }
}
const horn = (g: Geo, x: number, y: number, z: number, tilt: number, len: number) =>
  g.push(x, y, z, tilt, 0, 0).color([245, 236, 214]).prism(0, 0, 0, len, 0.16, 0.02, 6, {}).pop();

/** Enemies by kind (constants.ts), at their real size, in two steps of a walk. */
export function enemy(g: Geo, kind: number, step: number): void {
  if (kind === 0) {
    // Grunt: green, iron pot on its head, a club.
    g.push(0, 0, 0, 0, 0, 0, 0.42);
    bean(g, hex('#7fc25a'));
    eyes(g, 1.18, 1);
    feet(g, hex('#4d7d36'), step);
    g.color(shade(STEEL, 0.72))
      .prism(0, 0, 1.5, 1.72, 0.92, 0.8, 12, {})
      .prism(0, 0, 1.72, 2.05, 0.8, 0.3, 12, { top: true });
    g.push(0.35, 0.8, 1.05, 0, 0, -30 + step * 10)
      .color(WOOD)
      .prism(0, 0, 0, 1.3, 0.1, 0.24, 7, { top: true })
      .pop();
    g.pop();
  } else if (kind === 1) {
    // Imp: small, red, horned, always leaning into the run.
    g.push(0, 0.05, 0, 0, 0, -10, 0.32);
    bean(g, hex('#ff6a5e'));
    eyes(g, 1.25, 1.15, [255, 236, 130]);
    feet(g, hex('#a83a3a'), step * 1.4);
    horn(g, 0, 1.6, 0.5, 28, 0.7);
    horn(g, 0, 1.6, -0.5, -28, 0.7);
    g.pop();
  } else if (kind === 2) {
    // Brute: broad, violet, spiked shoulders.
    g.push(0, 0, 0, 0, 0, 0, 0.62);
    bean(g, hex('#9a76d9'), 1.12);
    eyes(g, 1.5, 0.8);
    feet(g, hex('#5f4596'), step);
    for (const s of [-1, 1]) {
      g.color(shade(STEEL, 0.62)).prism(0, s * 0.92, 1.15, 1.55, 0.36, 0.12, 8, { top: true });
      horn(g, 0, 1.45, s * 0.95, s * 20, 0.45);
      g.color(hex('#8562c4')).prism(0.3 + s * step * 0.25, s * 1.08, 0.45, 1.05, 0.26, 0.24, 8, {
        top: true,
        bottom: true,
      });
    }
    g.pop();
  } else if (kind === 3) {
    // Ram: a log on wheels under a hide roof.
    g.color(WOOD).box(-0.75, 0.32, -0.45, 0.6, 0.46, 0.45);
    for (const x of [-0.45, 0.4]) {
      for (const z of [-0.52, 0.52]) {
        g.push(x, 0.27, z).color(WOOD_DARK).ringZ(0, 0, -0.06, 0.06, 0.05, 0.27, 12).discZ(0, 0, 0.065, 0.27, 12);
        g.push(0, 0, 0, 0, 180, 0).discZ(0, 0, 0.065, 0.27, 12).pop().pop();
      }
    }
    g.push(0.1 + step * 0.16, 0.78, 0, 0, 0, -90)
      .color(WOOD_DARK)
      .prism(0, 0, -0.85, 0.75, 0.2, 0.2, 9, { bottom: true });
    g.color(shade(STEEL, 0.6)).prism(0, 0, 0.75, 1.1, 0.27, 0.2, 9, { top: true }).pop();
    const hide = hex('#c4553f');
    g.color(hide);
    g.quad(-0.8, 1.02, 0.62, 0.5, 1.02, 0.62, 0.5, 1.6, 0, -0.8, 1.6, 0);
    g.color(shade(hide, 0.85)).quad(0.5, 1.02, -0.62, -0.8, 1.02, -0.62, -0.8, 1.6, 0, 0.5, 1.6, 0);
    g.color(shade(hide, 0.7))
      .tri(0.5, 1.02, 0.62, 0.5, 1.02, -0.62, 0.5, 1.6, 0)
      .tri(-0.8, 1.02, -0.62, -0.8, 1.02, 0.62, -0.8, 1.6, 0);
    for (const x of [-0.7, 0.42])
      for (const z of [-0.5, 0.5]) g.color(WOOD_DARK).prism(x, z, 0.4, 1.12, 0.05, 0.05, 5, {});
  } else {
    // Ogre: huge, one eye, a crown of its own.
    g.push(0, 0, 0, 0, 0, 0, 1.12);
    bean(g, hex('#e0a24a'), 1.15);
    g.push(0.62, 1.52, 0, -26, 90, 0)
      .color(WHITE)
      .discZ(0, 0, 0.36, 0.36, 18)
      .color(DARK)
      .discZ(0, -0.03, 0.38, 0.19, 14)
      .pop();
    g.push(0.9, 0.95, 0, -8, 90, 0).color([92, 30, 34]).box(-0.34, -0.1, 0.05, 0.34, 0.1, 0.13).color(WHITE);
    g.box(-0.24, -0.02, 0.1, -0.1, 0.16, 0.15).box(0.1, -0.02, 0.1, 0.24, 0.16, 0.15).pop();
    feet(g, hex('#96622a'), step);
    g.color(GOLD).prism(0, 0, 1.92, 2.12, 0.55, 0.6, 10, {});
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.prism(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 2.08, 2.42, 0.13, 0.02, 5, {});
    }
    g.push(0.4, 0.95, 1.12, 0, 0, -34 + step * 9)
      .color(WOOD_DARK)
      .prism(0, 0, -0.2, 1.7, 0.12, 0.34, 8, { top: true, bottom: true });
    for (let i = 0; i < 4; i++)
      g.push(0, 1.1 + i * 0.16, 0, 0, i * 90, 90)
        .color(STEEL)
        .prism(0, 0, 0.24, 0.48, 0.07, 0.01, 5, {})
        .pop();
    g.pop().pop();
  }
}

/** A hero in their colour: helmet, plume, cape and a bow at the ready. */
export function hero(g: Geo, color: string): void {
  const c = hex(color);
  g.push(0, 0, 0, 0, 0, 0, 0.45);
  bean(g, hex('#ffd9b8'));
  g.color(c)
    .prism(0, 0, 0.2, 0.62, 0.86, 1.04, 16, { smooth: true })
    .prism(0, 0, 0.62, 0.95, 1.04, 1.0, 16, { smooth: true });
  eyes(g, 1.2, 0.95);
  g.color(STEEL)
    .prism(0, 0, 1.45, 1.66, 0.96, 0.9, 14, { smooth: true })
    .prism(0, 0, 1.66, 2.1, 0.9, 0.34, 14, { smooth: true, top: true });
  g.color(c).push(-0.15, 2.05, 0, 0, 0, 18).prism(0, 0, 0, 0.62, 0.13, 0.28, 7, { top: true }).pop();
  // Cape, hanging behind.
  const cape = shade(c, 0.82);
  g.color(cape).quad(-0.86, 1.3, -0.6, -0.86, 1.3, 0.6, -1.35, 0.15, 0.85, -1.35, 0.15, -0.85);
  g.color(shade(c, 0.7)).quad(-0.86, 1.3, 0.6, -0.86, 1.3, -0.6, -1.35, 0.15, -0.85, -1.35, 0.15, 0.85);
  // The bow: an arc of short pieces in front of the right hand, and its string.
  g.push(0.85, 0.85, 0.75).color(WOOD_DARK);
  for (let i = -3; i < 3; i++) {
    const a0 = (i / 3) * 1.15,
      a1 = ((i + 1) / 3) * 1.15;
    const x0 = Math.cos(a0) * 0.8 - 0.5,
      y0 = Math.sin(a0) * 0.95,
      x1 = Math.cos(a1) * 0.8 - 0.5,
      y1 = Math.sin(a1) * 0.95;
    g.quad(x0, y0, 0.07, x0 + 0.13, y0, 0.07, x1 + 0.13, y1, 0.07, x1, y1, 0.07);
    g.quad(x0 + 0.13, y0, -0.07, x0, y0, -0.07, x1, y1, -0.07, x1 + 0.13, y1, -0.07);
    g.quad(x0 + 0.13, y0, 0.07, x0 + 0.13, y0, -0.07, x1 + 0.13, y1, -0.07, x1 + 0.13, y1, 0.07);
  }
  g.pop().pop();
}

function battlements(g: Geo, r: number, y: number, color: RGB, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * 360;
    g.push(0, y, 0, 0, a, 0)
      .color(color)
      .box(r - 0.16, 0, -0.13, r + 0.04, 0.24, 0.13)
      .pop();
  }
}
/** A cone roof with a small flag. */
function roof(g: Geo, y: number, r: number, color: RGB, flag = true): void {
  g.color(color).prism(0, 0, y, y + r * 1.25, r, 0.02, 12, { bottom: true });
  if (!flag) return;
  g.color(WOOD_DARK).prism(0, 0, y + r * 1.1, y + r * 1.25 + 0.55, 0.03, 0.03, 5, {});
  const t = y + r * 1.25 + 0.55;
  g.color(GOLD)
    .tri(0, t, 0.01, 0, t - 0.3, 0.01, 0.5, t - 0.15, 0.01)
    .tri(0, t - 0.3, 0, 0, t, 0, 0.5, t - 0.15, 0);
}

export type Built = 'archer' | 'cannon' | 'frost' | 'wall' | 'mine' | 'armoury';

/** What a pad has put up at a level (1–3), around its own origin; level 0 is the bare plot. */
export function structure(g: Geo, kind: Built, level: number): void {
  if (level === 0) {
    if (kind === 'wall') {
      for (const x of [-1.6, 1.6]) g.color(WOOD_DARK).prism(x, 0, 0, 0.5, 0.12, 0.1, 6, { top: true });
      return;
    }
    const square = kind === 'mine' || kind === 'armoury';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const k = square ? 1.2 : 0.72;
      g.color(i % 2 ? STONE : STONE_DARK).prism(
        Math.cos(a) * k,
        Math.sin(a) * k * (square ? 0.8 : 1),
        0,
        0.16,
        0.16,
        0.12,
        6,
        { top: true },
      );
    }
    return;
  }
  const h = level;
  if (kind === 'archer') {
    const top = 1.25 + h * 0.4;
    if (h < 3) {
      for (const [x, z] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        g.push(x * 0.52, 0, z * 0.52, z * -5, 0, x * 5)
          .color(WOOD_DARK)
          .prism(0, 0, 0, top, 0.1, 0.08, 6, {})
          .pop();
      }
      g.color(WOOD).box(-0.5, top * 0.45, -0.5, 0.5, top * 0.45 + 0.09, 0.5);
    } else g.color(STONE).prism(0, 0, 0, top, 0.72, 0.58, 12, {});
    g.color(WOOD).prism(0, 0, top, top + 0.14, 0.78, 0.78, h < 3 ? 8 : 12, { top: true, bottom: true });
    g.color(shade(WOOD, 0.9)).prism(0, 0, top + 0.14, top + 0.5, 0.76, 0.78, h < 3 ? 8 : 12, {});
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78;
      g.color(WOOD_DARK).prism(Math.cos(a) * 0.66, Math.sin(a) * 0.66, top + 0.4, top + 1, 0.05, 0.05, 5, {});
    }
    g.push(0, 0, 0);
    roof(g, top + 0.95, 0.95, hex('#e8604c'), h > 1);
    g.pop();
  } else if (kind === 'cannon') {
    const top = 0.7 + h * 0.28;
    g.color(STONE_DARK).prism(0, 0, 0, 0.2, 0.86, 0.82, 12, {});
    g.color(STONE).prism(0, 0, 0.2, top, 0.76, 0.7, 12, { top: true });
    battlements(g, 0.72, top, shade(STONE, 1.08), 8);
    for (let i = 0; i < h; i++) {
      const z = (i - (h - 1) / 2) * 0.42;
      g.push(0, top + 0.28, z, 0, 90, -74)
        .color(hex('#3b3f52'))
        .prism(0, 0, -0.3, 0.75, 0.2, 0.16, 10, { bottom: true });
      g.color(GOLD)
        .prism(0, 0, 0.68, 0.78, 0.2, 0.2, 10, { top: true })
        .color([20, 20, 28])
        .prism(0, 0, 0.775, 0.79, 0.12, 0.12, 8, { top: true })
        .pop();
    }
  } else if (kind === 'frost') {
    const top = 0.55 + h * 0.18;
    g.color(STONE_DARK).prism(0, 0, 0, 0.2, 0.8, 0.74, 8, { top: true });
    g.color(hex('#8fa5c9')).prism(0, 0, 0.2, top, 0.5, 0.42, 8, { top: true });
    const crystal = (x: number, z: number, y: number, r: number, len: number) => {
      g.color(hex('#7fe3ff')).prism(x, z, y, y + len * 0.35, 0.05, r, 6, {});
      g.color(hex('#c9f6ff')).prism(x, z, y + len * 0.35, y + len, r, 0.01, 6, {});
    };
    crystal(0, 0, top + 0.1, 0.3 + h * 0.05, 1 + h * 0.3);
    for (let i = 0; i < (h - 1) * 3; i++) {
      const a = (i / ((h - 1) * 3)) * Math.PI * 2;
      crystal(Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.2, 0.13, 0.6);
    }
  } else if (kind === 'wall') {
    if (h < 3) {
      const color = h === 1 ? WOOD : shade(WOOD, 1.12);
      for (let i = 0; i < 9; i++) {
        const x = -1.7 + i * 0.425;
        const y = 0.95 + h * 0.15 + (i % 2) * 0.1;
        g.color(shade(color, i % 2 ? 0.92 : 1))
          .prism(x, 0, 0, y, 0.21, 0.2, 7, {})
          .prism(x, 0, y, y + 0.32, 0.2, 0.01, 7, {});
      }
      g.color(h === 1 ? WOOD_DARK : shade(STEEL, 0.65))
        .box(-1.85, 0.42, 0.16, 1.85, 0.58, 0.26)
        .box(-1.85, 0.42, -0.26, 1.85, 0.58, -0.16);
      if (h === 2) g.box(-1.85, 0.8, 0.16, 1.85, 0.94, 0.26).box(-1.85, 0.8, -0.26, 1.85, 0.94, -0.16);
    } else {
      g.color(STONE).box(-1.85, 0, -0.32, 1.85, 1.15, 0.32, 0, { top: shade(STONE, 1.08) });
      for (let i = 0; i < 6; i++)
        g.color(shade(STONE, 1.05)).box(-1.85 + i * 0.67, 1.15, -0.32, -1.5 + i * 0.67, 1.45, 0.32);
      for (let i = 0; i < 7; i++)
        g.color(STONE_DARK).box(
          -1.7 + (i % 4) * 0.95,
          0.25 + (i % 2) * 0.42,
          0.32,
          -1.3 + (i % 4) * 0.95,
          0.42 + (i % 2) * 0.42,
          0.34,
        );
    }
    for (const x of [-1.95, 1.95]) g.color(STONE_DARK).prism(x, 0, 0, 1.2 + h * 0.15, 0.3, 0.26, 8, { top: true });
  } else if (kind === 'mine') {
    g.color(hex('#8b7f86'))
      .prism(-0.1, 0, 0, 1.1, 1.25, 0.75, 9, {})
      .prism(-0.1, 0, 1.1, 1.55, 0.75, 0.2, 9, { top: true });
    g.push(0, 0, 0.98).color([30, 26, 36]).box(-0.38, 0, -0.1, 0.38, 0.8, 0.04).color(WOOD);
    g.box(-0.5, 0, -0.05, -0.36, 0.92, 0.12)
      .box(0.36, 0, -0.05, 0.5, 0.92, 0.12)
      .box(-0.56, 0.84, -0.05, 0.56, 1, 0.12)
      .pop();
    for (let i = 0; i < h * 4; i++) {
      const a = i * 2.4;
      const r = 0.12 + 0.13 * Math.sqrt(i);
      g.push(1.05 + Math.cos(a) * r, 0.1 + (i % 3) * 0.1, 0.72 + Math.sin(a) * r * 0.6, 20 * i, 40 * i, 0)
        .color(GOLD)
        .box(-0.13, -0.09, -0.13, 0.13, 0.09, 0.13)
        .pop();
    }
  } else {
    const wall = hex('#e9d9bd');
    g.color(wall).box(-1.15, 0, -0.8, 1.15, 0.95, 0.8);
    g.color(WOOD_DARK).box(-0.3, 0, 0.78, 0.3, 0.72, 0.84);
    const y = 0.95,
      r = hex('#4f86c6');
    g.color(r).quad(-1.3, y, 0.95, 1.3, y, 0.95, 1.3, y + 0.8, 0, -1.3, y + 0.8, 0);
    g.color(shade(r, 0.8)).quad(1.3, y, -0.95, -1.3, y, -0.95, -1.3, y + 0.8, 0, 1.3, y + 0.8, 0);
    g.color(wall)
      .tri(1.15, y, 0.8, 1.15, y, -0.8, 1.15, y + 0.72, 0)
      .tri(-1.15, y, -0.8, -1.15, y, 0.8, -1.15, y + 0.72, 0);
    // Shields by the door, one for each level.
    for (let i = 0; i < h; i++) {
      const x = [-0.7, 0.7, 0][i]!;
      g.push(x, i === 2 ? 1.0 : 0.52, i === 2 ? 0.98 : 0.84)
        .color(STEEL)
        .discZ(0, 0, 0, 0.27, 14);
      g.color(
        [
          [255, 90, 77],
          [255, 203, 61],
          [44, 194, 117],
        ][i] as unknown as RGB,
      )
        .discZ(0, 0, 0.02, 0.19, 14)
        .pop();
    }
  }
}

/** The keep: a gatehouse between two round towers, facing up the field (−z). */
export function keep(g: Geo): void {
  g.color(STONE).box(-2, 0, -1.2, 2, 2.1, 1.3, 0, { top: shade(STONE, 1.05) });
  for (let i = 0; i < 6; i++) {
    g.color(shade(STONE, 1.08))
      .box(-1.9 + i * 0.68, 2.1, -1.2, -1.5 + i * 0.68, 2.45, -0.95)
      .box(-1.9 + i * 0.68, 2.1, 1.05, -1.5 + i * 0.68, 2.45, 1.3);
  }
  // The gate faces the enemy, a second door faces the camera.
  g.color(WOOD_DARK).box(-0.62, 0, -1.28, 0.62, 1.35, -1.18).box(-0.5, 0, 1.28, 0.5, 1.15, 1.36);
  g.color(GOLD).box(-0.06, 0.5, 1.36, 0.06, 0.62, 1.4);
  for (const x of [-1.25, 1.25]) g.color(hex('#ffe08a')).box(x - 0.16, 1.1, 1.29, x + 0.16, 1.55, 1.33);
  for (const [x, z] of [
    [-2.1, -1],
    [2.1, -1],
    [-2.1, 1.1],
    [2.1, 1.1],
  ] as const) {
    g.push(x, 0, z).color(shade(STONE, 0.94)).prism(0, 0, 0, 2.7, 0.72, 0.66, 14, { smooth: true });
    g.color(STONE_DARK).prism(0, 0, 2.7, 2.95, 0.66, 0.84, 14, { smooth: true });
    roof(g, 2.95, 0.92, hex('#5a78d6'));
    g.pop();
  }
  g.push(0, 0, 0).color(shade(STONE, 1.02)).prism(0, 0, 2.1, 3.7, 0.95, 0.88, 14, { smooth: true });
  g.color(STONE_DARK).prism(0, 0, 3.7, 3.95, 0.88, 1.08, 14, { smooth: true });
  roof(g, 3.95, 1.18, hex('#4866c4'));
  g.pop();
}

/** Trees, rocks and tufts round the edge of the field. */
export function pine(g: Geo, x: number, z: number, s: number, tone: number): void {
  const leaf = shade(hex('#4f9b63'), tone);
  g.push(x, 0, z, 0, x * 40, 0, s)
    .color(WOOD_DARK)
    .prism(0, 0, 0, 0.5, 0.16, 0.14, 6, {});
  g.color(shade(leaf, 0.85)).prism(0, 0, 0.4, 1.5, 0.95, 0.35, 8, { bottom: true });
  g.color(leaf).prism(0, 0, 1.1, 2.1, 0.72, 0.2, 8, { bottom: true });
  g.color(shade(leaf, 1.12)).prism(0, 0, 1.75, 2.7, 0.48, 0.01, 8, { bottom: true }).pop();
}
