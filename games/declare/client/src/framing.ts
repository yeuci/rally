/** Where to put a camera so that some points fit between the HUD's margins. Pure. */

export type Point = readonly [x: number, y: number, z: number];

export interface Shot {
  /** Degrees the camera looks down. */
  pitch: number;
  fov: number;
  /** What has to fit: the first list touches the top edge, the second the bottom, all of them the sides. */
  top: readonly Point[];
  bottom: readonly Point[];
  sides: readonly Point[];
}
export interface Frame {
  /** CSS px. */
  w: number;
  h: number;
  marginTop: number;
  marginBottom: number;
}

/** The camera's place, looking down by `pitch` along -z. */
export function frameShot(shot: Shot, frame: Frame): { x: number; y: number; z: number; distance: number } {
  const a = (shot.pitch * Math.PI) / 180;
  const [sin, cos] = [Math.sin(a), Math.cos(a)];
  const tan = Math.tan((shot.fov * Math.PI) / 360);
  const aspect = frame.w / frame.h;
  const all = [...shot.top, ...shot.bottom, ...shot.sides];
  const x = (Math.min(...all.map((p) => p[0])) + Math.max(...all.map((p) => p[0]))) / 2;
  // Along the view: up the screen, and away from the camera, from the origin.
  const up = ([, y, z]: Point) => y * cos - z * sin;
  const away = ([, y, z]: Point) => -y * sin - z * cos;
  const high = 1 - (2 * frame.marginTop) / frame.h;
  const low = -1 + (2 * frame.marginBottom) / frame.h;
  /** With the camera `d` back: how far up it has to sit for the top and for the bottom to touch their edges. */
  const range = (d: number) => {
    const t = Math.max(...shot.top.map((p) => up(p) - high * tan * (d + away(p))));
    const b = Math.min(...shot.bottom.map((p) => up(p) - low * tan * (d + away(p))));
    return [t, b] as const;
  };
  const fits = (d: number) => {
    const [t, b] = range(d);
    return t <= b && all.every((p) => d + away(p) > 0.5 && Math.abs(p[0] - x) <= tan * aspect * (d + away(p)));
  };
  let near = 1;
  let far = 200;
  for (let i = 0; i < 24; i++) {
    const d = (near + far) / 2;
    if (fits(d)) far = d;
    else near = d;
  }
  const [t, b] = range(far);
  const s = (t + b) / 2;
  return { x, y: s * cos + far * sin, z: -s * sin + far * cos, distance: far };
}
