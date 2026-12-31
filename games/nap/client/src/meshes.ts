import type { Box } from '@rally/game-nap-server';
import { hex, mix, shade, type Geo, type RGB } from './geo.ts';

/** Every shape of the game, built from vertex-coloured primitives. The paper is the plane z = 0, y up. */

const DARK: RGB = [52, 40, 48];

/** An ellipsoid with smooth normals. */
export function ball(
  g: Geo,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  color: RGB,
  stripe?: RGB,
) {
  const ROWS = 12,
    SIDES = 18;
  const first: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const a = (j / ROWS) * Math.PI;
    // The poles are left and right: stripes run round the body.
    const cx = -Math.cos(a),
      r = Math.sin(a);
    const c = stripe && j % 4 >= 2 && j < ROWS - 1 ? stripe : color;
    for (let i = 0; i <= SIDES; i++) {
      const b = (i / SIDES) * Math.PI * 2;
      const cy = Math.cos(b) * r,
        cz = Math.sin(b) * r;
      g.color(mix(shade(c, 0.82), c, Math.min(1, 0.6 + cy)));
      const l = Math.hypot(cx / rx, cy / ry, cz / rz);
      const v = g.vert(x + cx * rx, y + cy * ry, z + cz * rz, cx / rx / l, cy / ry / l, cz / rz / l);
      if (i === 0) first.push(v);
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < SIDES; i++) {
      const a = first[j]! + i,
        b = first[j + 1]! + i;
      g.tri3(a, a + 1, b + 1).tri3(a, b + 1, b);
    }
  }
}

/** A thick arc in the plane, facing the camera (closed eyes, a smile). */
function arc(g: Geo, x: number, y: number, z: number, r: number, a0: number, a1: number, w: number) {
  const N = 8;
  for (let i = 0; i < N; i++) {
    const p = a0 + ((a1 - a0) * i) / N,
      q = a0 + ((a1 - a0) * (i + 1)) / N;
    const [c0, s0, c1, s1] = [Math.cos(p), Math.sin(p), Math.cos(q), Math.sin(q)];
    g.quad(
      x + c0 * (r - w),
      y + s0 * (r - w),
      z,
      x + c0 * (r + w),
      y + s0 * (r + w),
      z,
      x + c1 * (r + w),
      y + s1 * (r + w),
      z,
      x + c1 * (r - w),
      y + s1 * (r - w),
      z,
    );
  }
}

const FUR = hex('#b9774a'),
  FUR_LIGHT = hex('#eac59c'),
  CAP = hex('#5a7be0');

/** The sleeper: a bear cub curled into a ball of radius 0.75, in a nightcap. */
export function cub(g: Geo, awake: boolean): void {
  ball(g, 0, -0.03, -0.1, 0.72, 0.7, 0.6, FUR);
  ball(g, 0.1, -0.3, 0.2, 0.46, 0.36, 0.4, FUR_LIGHT);
  for (const s of [-1, 1]) {
    ball(g, s * 0.46, 0.44, 0.02, 0.17, 0.17, 0.12, FUR);
    ball(g, s * 0.46, 0.44, 0.08, 0.1, 0.1, 0.09, FUR_LIGHT);
    ball(g, s * 0.42, -0.56, 0.36, 0.2, 0.14, 0.17, shade(FUR, 0.92));
  }
  ball(g, 0, 0.0, 0.5, 0.24, 0.17, 0.14, FUR_LIGHT);
  g.color(DARK);
  ball(g, 0, 0.07, 0.62, 0.075, 0.055, 0.05, DARK);
  for (const s of [-1, 1]) {
    if (awake) {
      ball(g, s * 0.25, 0.22, 0.45, 0.145, 0.16, 0.07, [255, 255, 255]);
      ball(g, s * 0.25, 0.22, 0.51, 0.06, 0.07, 0.03, DARK);
    } else {
      g.color(DARK);
      arc(g, s * 0.25, 0.24, 0.53, 0.1, Math.PI * 1.08, Math.PI * 1.92, 0.024);
    }
    g.color([238, 140, 120]).discZ(s * 0.4, 0.03, 0.5, 0.075, 12);
  }
  if (awake) ball(g, 0, -0.12, 0.6, 0.1, 0.1, 0.05, [120, 40, 48]);
  else {
    g.color(DARK);
    arc(g, 0, -0.02, 0.645, 0.07, Math.PI * 1.15, Math.PI * 1.85, 0.018);
  }
  // The nightcap: a band, and a cone that flops over.
  g.push(-0.06, 0.52, 0.02, 0, 0, 10);
  g.color([245, 245, 255]).prism(0, 0, 0, 0.13, 0.4, 0.38, 16, { smooth: true, top: true });
  g.color(CAP).prism(0, 0, 0.12, 0.42, 0.36, 0.2, 14, { smooth: true });
  g.push(-0.02, 0.4, 0, 0, 0, 58)
    .color(shade(CAP, 0.9))
    .prism(0, 0, -0.04, 0.42, 0.2, 0.06, 12, { smooth: true })
    .pop();
  g.pop();
  ball(g, -0.5, 1.02, 0.04, 0.1, 0.1, 0.1, [245, 245, 255]);
}

/** Looks along +x. */
export function bee(g: Geo, wing: number): void {
  ball(g, 0, 0, 0, 0.21, 0.155, 0.15, hex('#ffc62e'), DARK);
  g.color(DARK);
  g.push(-0.2, 0, 0, 0, 0, 90).prism(0, 0, 0, 0.1, 0.035, 0.002, 6, {}).pop();
  for (const s of [-1, 1]) ball(g, 0.14, 0.05, s * 0.09, 0.045, 0.055, 0.04, [255, 255, 255]);
  for (const s of [-1, 1]) ball(g, 0.165, 0.05, s * 0.115, 0.022, 0.028, 0.02, DARK);
  for (const s of [-1, 1]) {
    g.push(-0.02, 0.12, s * 0.04, s * (wing ? 62 : 18), 0, 12);
    ball(g, -0.03, 0.13, 0, 0.075, 0.14, 0.012, [236, 248, 255]);
    g.pop();
  }
}
export function acorn(g: Geo): void {
  ball(g, 0, -0.06, 0, 0.22, 0.27, 0.22, hex('#c98a3c'));
  ball(g, 0, 0.12, 0, 0.27, 0.15, 0.27, hex('#7f5836'));
  g.color(hex('#6b4a2e')).prism(0, 0, 0.24, 0.38, 0.035, 0.03, 6, { top: true });
}
export function hive(g: Geo): void {
  const c = hex('#eab04a');
  [
    [-0.42, 0.34],
    [-0.2, 0.52],
    [0.04, 0.6],
    [0.28, 0.5],
    [0.48, 0.32],
  ].forEach(([y, r], i) => ball(g, 0, y!, -0.2, r!, 0.17, r!, shade(c, i % 2 ? 0.93 : 1.02)));
  g.color([60, 38, 30]).discZ(0, -0.08, 0.42, 0.17, 18);
  g.color(hex('#8a6a44')).prism(0, -0.2, 0.55, 14, 0.035, 0.035, 6, {});
}

/** A block of earth with grass on it, or a plank when it is thin. */
export function block(g: Geo, b: Box): void {
  const Z0 = -1.5,
    Z1 = 0.55;
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0;
  const thin = h < 0.9 || w < 0.9;
  const earth = thin ? hex('#b98252') : hex('#c98f63');
  const cap = Math.min(0.2, h * 0.4);
  g.color(earth).box(b.x0, b.y0, Z0, b.x1, b.y1 - (thin ? 0 : cap), Z1, 0, { top: shade(earth, 1.12) });
  if (thin) {
    // Grain.
    const n = Math.max(1, Math.round((w > h ? w : h) / 0.8));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      g.color(shade(earth, 0.84));
      if (w > h)
        g.rectZ(
          b.x0 + w * t - 0.2,
          b.y0 + h * (i % 2 ? 0.3 : 0.62),
          b.x0 + w * t + 0.2,
          b.y0 + h * (i % 2 ? 0.3 : 0.62) + 0.05,
          Z1 + 0.004,
        );
      else
        g.rectZ(
          b.x0 + w * (i % 2 ? 0.3 : 0.6),
          b.y0 + h * t - 0.2,
          b.x0 + w * (i % 2 ? 0.3 : 0.6) + 0.05,
          b.y0 + h * t + 0.2,
          Z1 + 0.004,
        );
    }
    return;
  }
  const grass = hex('#7cc36a');
  g.color(grass).box(b.x0, b.y1 - cap, Z0, b.x1, b.y1, Z1 + 0.05, 0, { top: shade(grass, 1.1) });
  // Grass hanging over the edge, and stones.
  for (let x = b.x0 + 0.15, i = 0; x < b.x1 - 0.1; x += 0.3, i++) {
    const d = 0.1 + ((i * 7) % 5) * 0.03;
    g.color(grass).tri(
      x - 0.15,
      b.y1 - cap + 0.01,
      Z1 + 0.045,
      x,
      b.y1 - cap - d,
      Z1 + 0.045,
      x + 0.15,
      b.y1 - cap + 0.01,
      Z1 + 0.045,
    );
  }
  for (let i = 0; i < Math.floor(w * h * 0.5); i++) {
    const x = b.x0 + 0.4 + ((i * 1.73 + 0.31) % Math.max(0.1, w - 0.8)),
      y = b.y0 + 0.3 + ((i * 1.19 + 0.2) % Math.max(0.1, h - cap - 0.7));
    g.color(shade(earth, i % 2 ? 0.9 : 1.08)).discZ(x, y, Z1 + 0.004, 0.09 + ((i * 3) % 4) * 0.025, 7);
  }
}

/** Hills, a sun and clouds behind the paper. */
export function backdrop(g: Geo): void {
  g.color(hex('#fff0c9')).discZ(3.1, 11.2, -9.8, 1.5, 32);
  const hill = (x: number, y: number, r: number, z: number, c: RGB) => g.color(c).discZ(x, y, z, r, 40);
  hill(-6, -5, 10.5, -9, hex('#a9dcc0'));
  hill(6.5, -6.5, 11, -8.8, hex('#95d1ae'));
  hill(0, -10.5, 12.5, -8.6, hex('#86c89c'));
  for (const [x, y, s] of [
    [-3.4, 9.6, 1],
    [2.2, 8.2, 0.75],
    [-0.6, 12.6, 0.85],
    [5.2, 6.4, 0.6],
    [-6.4, 6.6, 0.7],
  ] as const) {
    g.color([255, 255, 255]);
    for (const [dx, dy, r] of [
      [-0.8, 0, 0.5],
      [0, 0.22, 0.72],
      [0.8, 0, 0.55],
    ] as const)
      g.discZ(x + dx * s, y + dy * s, -9.4, r * s, 22);
    g.rectZ(x - 0.9 * s, y - 0.5 * s, x + 0.95 * s, y, -9.4);
  }
}
/** A capital Z, for the snoring. */
export function zed(g: Geo): void {
  g.color([255, 255, 255]);
  g.rectZ(-0.2, 0.14, 0.2, 0.24, 0).rectZ(-0.2, -0.24, 0.2, -0.14, 0);
  g.quad(-0.2, -0.16, 0, -0.06, -0.16, 0, 0.2, 0.16, 0, 0.06, 0.16, 0);
}
