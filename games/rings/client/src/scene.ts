import {
  type Application,
  Color,
  Entity,
  GAMMA_SRGB,
  Mesh,
  MeshInstance,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Vec3,
} from 'playcanvas';
import { Geo, type RGB, hex, mix, shade } from './geo.ts';
import { type Puzzle, NOTCHES } from './rings.ts';

const FOV = 22;
/** Radius of a ring's middle line and of the bar it is bent from; rings hang √3 radii apart, so they cross at 30°. */
const R = 1;
const TUBE = 0.105;
export const PITCH = Math.sqrt(3) * R;
/** How far a ring weaves in front of and behind its neighbours. */
const WEAVE = 0.165;
/** Half the gap, in radians: wide enough for a neighbour's bar. */
const HALF_GAP = 0.225;
const NOTCH = (Math.PI * 2) / NOTCHES;
const BOARD_Z = -0.42;

const RING_COLORS = ['#ff6f61', '#ffb52e', '#2ec4a6', '#4d8dff', '#b06cf5', '#ff86c0', '#9ccc3c', '#38c6f4', '#f58a3c'];
const BG = '#efe4d2';
const BOARD: RGB = hex('#ddd6ca');
const CLOSED: RGB = hex('#bdb09b');
const OPEN: RGB = hex('#35c46a');

const color = (h: string) => new Color().fromString(h);

/** One ring's mesh: an open torus whose middle line weaves. The weave stays put while the gap travels. */
class RingMesh {
  static readonly SEGMENTS = 88;
  static readonly SIDES = 12;
  static readonly CAP = 4;
  readonly mesh: Mesh;
  private readonly pos: Float32Array;
  private readonly nor: Float32Array;

  constructor(app: Application, c: RGB) {
    const rows = RingMesh.SEGMENTS + 1 + RingMesh.CAP * 2;
    const side = RingMesh.SIDES + 1;
    this.pos = new Float32Array(rows * side * 3);
    this.nor = new Float32Array(rows * side * 3);
    const colors = new Uint8Array(rows * side * 4);
    const idx: number[] = [];
    const light = mix(c, [255, 255, 255], 0.35);
    for (let i = 0; i < rows; i++) {
      // A lighter band at each notch, so that a turning ring is seen to turn; the ends are light too.
      const t = (i - RingMesh.CAP) / RingMesh.SEGMENTS;
      const angle = HALF_GAP + t * (Math.PI * 2 - HALF_GAP * 2);
      const off = Math.abs(angle / NOTCH - Math.round(angle / NOTCH)) * NOTCH;
      const k = t <= 0.012 || t >= 0.988 ? light : off < 0.036 ? shade(c, 0.72) : c;
      for (let j = 0; j < side; j++) {
        colors.set([k[0], k[1], k[2], 255], (i * side + j) * 4);
        if (i < rows - 1 && j < side - 1) {
          const a = i * side + j;
          idx.push(a, a + 1, a + side, a + 1, a + side + 1, a + side);
        }
      }
    }
    this.mesh = new Mesh(app.graphicsDevice);
    this.mesh.setColors32(colors);
    this.mesh.setIndices(new Uint16Array(idx));
    this.bend(0);
  }

  /** Put the gap at `gap` notches (any real number). */
  bend(gap: number): void {
    const { SEGMENTS, SIDES, CAP } = RingMesh;
    const from = gap * NOTCH + HALF_GAP;
    const span = Math.PI * 2 - HALF_GAP * 2;
    let o = 0;
    for (let i = 0; i <= SEGMENTS + CAP * 2; i++) {
      const s = Math.min(SEGMENTS, Math.max(0, i - CAP));
      // The ends are half spheres: `out` runs from 0 where the bar ends to a quarter turn at the tip.
      const cap = i < CAP ? CAP - i : i > SEGMENTS + CAP ? i - SEGMENTS - CAP : 0;
      const out = ((cap / CAP) * Math.PI) / 2;
      const way = i < CAP ? -1 : 1;
      const a = from + (s / SEGMENTS) * span;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Tangent (with the weave), and the two directions across it.
      const slope = (WEAVE * 4 * Math.cos(4 * a)) / R;
      const l = Math.hypot(1, slope);
      const tx = -sa / l;
      const ty = ca / l;
      const tz = slope / l;
      const ux = ty * 0 - tz * sa;
      const uy = tz * ca - tx * 0;
      const uz = tx * sa - ty * ca;
      const reach = Math.sin(out) * TUBE * way;
      const cx = R * ca + tx * reach;
      const cy = R * sa + ty * reach;
      const cz = WEAVE * Math.sin(4 * a) + tz * reach;
      const r = Math.cos(out) * TUBE;
      for (let j = 0; j <= SIDES; j++) {
        const b = (j / SIDES) * Math.PI * 2;
        const cb = Math.cos(b);
        const sb = Math.sin(b);
        const nx = ca * cb + ux * sb;
        const ny = sa * cb + uy * sb;
        const nz = uz * sb;
        this.pos[o] = cx + nx * r;
        this.pos[o + 1] = cy + ny * r;
        this.pos[o + 2] = cz + nz * r;
        const co = Math.cos(out);
        const so = Math.sin(out) * way;
        this.nor[o] = nx * co + tx * so;
        this.nor[o + 1] = ny * co + ty * so;
        this.nor[o + 2] = nz * co + tz * so;
        o += 3;
      }
    }
    this.mesh.setPositions(this.pos);
    this.mesh.setNormals(this.nor);
    this.mesh.update();
  }
}

export interface RingScene {
  /** Another puzzle, or the same one from the start. */
  show(puzzle: Puzzle): void;
  /** Ring `i` was turned a notch, and `gone` slipped off, wave by wave. */
  turned(i: number, dir: 1 | -1, gone: readonly (readonly number[])[]): void;
  /** How far the finger has turned ring `i` past its notch (in notches). */
  preview(i: number | null, notches: number): void;
  select(i: number | null): void;
  update(dt: number): void;
  /** The ring a finger at CSS px (x, y) means. */
  pick(x: number, y: number): number | null;
  /** CSS px of ring `i`'s middle. */
  at(i: number): { x: number; y: number };
  setMargins(top: number, bottom: number): void;
  setShadows(on: boolean): void;
  /** Dev only (store art): closer and turned. */
  setArtView(v: { zoom: number; pitch?: number; yaw?: number; dy?: number } | null): void;
  /** Rings still on their way off. */
  readonly busy: boolean;
}

interface RingView {
  e: Entity;
  mesh: RingMesh;
  /** The angle shown and the one to reach, in notches; not wrapped, so a ring never turns the long way round. */
  shown: number;
  target: number;
  drawn: number;
  /** Seconds since it came off (negative: not yet), or null while it hangs. */
  gone: number | null;
}

export function createRingScene(app: Application, opts: { shadows?: boolean } = {}): RingScene {
  const device = app.graphicsDevice;
  app.scene.ambientLight = new Color(0.62, 0.6, 0.64);

  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: color(BG),
    fov: FOV,
    nearClip: 1,
    farClip: 120,
    gammaCorrection: GAMMA_SRGB,
    toneMapping: TONEMAP_NEUTRAL,
  });
  app.root.addChild(camera);
  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.96, 0.9),
    intensity: 1.15,
    castShadows: opts.shadows ?? true,
    shadowType: SHADOW_PCF3_32F,
    shadowBias: 0.12,
    normalOffsetBias: 0.03,
    shadowResolution: 2048,
    shadowDistance: 90,
    shadowIntensity: 0.4,
  });
  sun.setEulerAngles(52, 28, 0);
  app.root.addChild(sun);

  const ringMat = new StandardMaterial();
  ringMat.diffuseVertexColor = true;
  // Read by the shader generator, missing from the engine's typings (as in games/fold).
  (ringMat as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
  ringMat.useMetalness = false;
  ringMat.specular = new Color(0.32, 0.32, 0.32);
  ringMat.gloss = 0.62;
  ringMat.update();
  const boardMat = new StandardMaterial();
  boardMat.diffuseVertexColor = true;
  (boardMat as unknown as { vertexColorGamma: boolean }).vertexColorGamma = true;
  boardMat.useMetalness = false;
  boardMat.specular = new Color(0.02, 0.02, 0.02);
  boardMat.gloss = 0.1;
  boardMat.update();
  const lampMat = (c: RGB, glow: number) => {
    const m = new StandardMaterial();
    m.diffuse = new Color(c[0] / 255, c[1] / 255, c[2] / 255);
    m.emissive = new Color((c[0] / 255) * glow, (c[1] / 255) * glow, (c[2] / 255) * glow);
    m.useMetalness = false;
    m.specular = new Color(0.1, 0.1, 0.1);
    m.gloss = 0.4;
    m.update();
    return m;
  };
  const closedMat = lampMat(CLOSED, 0);
  const openMat = lampMat(OPEN, 0.55);
  const pegMat = lampMat(hex('#a8977c'), 0);
  const chosenMat = lampMat(hex('#2f2a3a'), 0);

  // The board everything hangs on fills the view, whatever its shape.
  const board = new Entity('board');
  board.addComponent('render', { castShadows: false, receiveShadows: true });
  const boardMesh = new Geo().color(BOARD).rectZ(-40, -40, 40, 40, BOARD_Z).build(device)!;
  board.render!.meshInstances = [new MeshInstance(boardMesh, boardMat)];
  board.render!.castShadows = false;
  app.root.addChild(board);

  const world = new Entity('puzzle');
  app.root.addChild(world);
  let puzzle: Puzzle | null = null;
  let rings: RingView[] = [];
  let pegs: Entity[] = [];
  let lamps: { e: Entity; open: boolean | null }[] = [];
  let selected: number | null = null;
  let held: { i: number; notches: number } | null = null;
  let size = { x: 1, y: 1 };
  let margins = { top: 90, bottom: 150 };
  let art: { zoom: number; pitch?: number; yaw?: number; dy?: number } | null = null;
  let ppu = 60;
  let camY = 0;

  const middle = (i: number) => {
    const r = puzzle!.start[i]!;
    return { x: (r.x - size.x / 2) * PITCH, y: (r.y - size.y / 2) * PITCH };
  };
  const css = () => ({ w: app.graphicsDevice.canvas.clientWidth || 1, h: app.graphicsDevice.canvas.clientHeight || 1 });

  function disc(m: StandardMaterial, x: number, y: number, r: number, parent: Entity): Entity {
    const e = new Entity('disc');
    e.addComponent('render', { type: 'sphere', material: m, castShadows: false, receiveShadows: true });
    e.setLocalPosition(x, y, BOARD_Z);
    e.setLocalScale(r * 2, r * 2, r);
    parent.addChild(e);
    return e;
  }

  function frame() {
    const { w, h } = css();
    const wide = (size.x * PITCH + 2 * R + 0.55) / (art?.zoom ?? 1);
    const high = (size.y * PITCH + 2 * R + 0.4) / (art?.zoom ?? 1);
    // A small puzzle does not fill the screen: the bars would look like pipes.
    ppu = Math.min(w / Math.max(art ? 0 : 4.4, wide), (h - margins.top - margins.bottom) / high);
    camY = (margins.top + (h - margins.top - margins.bottom) / 2 - h / 2) / ppu + (art?.dy ?? 0);
    const dist = h / ppu / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.setPosition(0, camY, dist);
    camera.setEulerAngles(0, 0, 0);
    world.setEulerAngles(art?.pitch ?? 0, art?.yaw ?? 0, 0);
    board.setEulerAngles(art?.pitch ?? 0, art?.yaw ?? 0, 0);
  }

  const tint = (e: Entity, m: StandardMaterial) => {
    for (const mi of e.render!.meshInstances) mi.material = m;
  };
  const v = new Vec3();

  return {
    get busy() {
      return rings.some((r) => r.gone !== null && r.e.enabled);
    },
    show(p) {
      puzzle = p;
      held = null;
      size = { x: Math.max(...p.start.map((r) => r.x)), y: Math.max(...p.start.map((r) => r.y)) };
      for (const r of rings) {
        r.e.destroy();
        r.mesh.mesh.destroy();
      }
      for (const e of [...pegs, ...lamps.map((l) => l.e)]) e.destroy();
      rings = p.start.map((_, i) => {
        const mesh = new RingMesh(app, hex(RING_COLORS[i % RING_COLORS.length]!));
        const e = new Entity(`ring-${i}`);
        e.addComponent('render', { castShadows: true, receiveShadows: true });
        const mi = new MeshInstance(mesh.mesh, ringMat);
        // It is bent anew all the time; the box around it never changes much.
        e.render!.meshInstances = [mi];
        e.render!.castShadows = true;
        const m = middle(i);
        e.setLocalPosition(m.x, m.y, 0);
        world.addChild(e);
        e.enabled = p.on[i]!;
        return { e, mesh, shown: p.gaps[i]!, target: p.gaps[i]!, drawn: NaN, gone: p.on[i] ? null : 9 };
      });
      pegs = p.start.map((_, i) => disc(pegMat, middle(i).x, middle(i).y, 0.13, world));
      lamps = p.links.map((l) => {
        // A bar between the two pegs, seen inside both rings.
        const a = middle(l.a);
        const b = middle(l.b);
        const e = new Entity('link');
        e.addComponent('render', { type: 'box', material: closedMat, castShadows: false, receiveShadows: true });
        e.setLocalPosition((a.x + b.x) / 2, (a.y + b.y) / 2, BOARD_Z);
        e.setLocalScale(l.dir ? 0.1 : PITCH, l.dir ? PITCH : 0.1, 0.06);
        world.addChild(e);
        return { e, open: null };
      });
      this.select(null);
    },
    turned(i, dir, gone) {
      if (!puzzle) return;
      const loose = new Set(gone.flat());
      const linked = puzzle.byRing[i]!.map((l) => (l.a === i ? l.b : l.a));
      rings[i]!.target += dir;
      for (const j of linked) if (puzzle.on[j] || loose.has(j)) rings[j]!.target -= dir;
      gone.forEach((wave, w) => wave.forEach((j) => (rings[j]!.gone = -0.16 - w * 0.2)));
    },
    preview(i, notches) {
      held = i === null ? null : { i, notches };
    },
    select(i) {
      selected = i;
      pegs.forEach((e, j) => {
        tint(e, j === selected ? chosenMat : pegMat);
        const r = j === selected ? 0.19 : 0.13;
        e.setLocalScale(r * 2, r * 2, r);
      });
    },
    update(dt) {
      if (!puzzle) return;
      frame();
      const near = held ? new Set(puzzle.neighbours(held.i)) : null;
      rings.forEach((r, i) => {
        if (!r.e.enabled) return;
        const pull = held && r.gone === null ? (i === held.i ? held.notches : near!.has(i) ? -held.notches : 0) : 0;
        r.shown += (r.target + pull - r.shown) * (1 - Math.exp(-dt * 26));
        if (Math.abs(r.target + pull - r.shown) < 0.002) r.shown = r.target + pull;
        if (r.shown !== r.drawn) {
          r.mesh.bend(r.shown);
          r.drawn = r.shown;
        }
        if (r.gone === null) return;
        r.gone += dt;
        if (r.gone <= 0) return;
        const m = middle(i);
        const t = r.gone;
        // Towards you first, clear of its neighbours, then up and away.
        r.e.setLocalPosition(m.x + m.x * t * t * 0.8, m.y + Math.max(0, t - 0.12) ** 2 * 26, Math.min(2.2, t * 9));
        r.e.setLocalEulerAngles(t * 50, t * (i % 2 ? 90 : -90), 0);
        if (t > 0.95) r.e.enabled = false;
      });
      lamps.forEach((l, k) => {
        const link = puzzle!.links[k]!;
        const on = puzzle!.on[link.a]! && puzzle!.on[link.b]!;
        l.e.enabled = on;
        const open = on && puzzle!.isOpen(link);
        if (open !== l.open) tint(l.e, open ? openMat : closedMat);
        l.open = open;
      });
    },
    pick(x, y) {
      if (!puzzle) return null;
      const { w, h } = css();
      const wx = (x - w / 2) / ppu;
      const wy = (h / 2 - y) / ppu + camY;
      let best: number | null = null;
      let d = R + 0.35;
      puzzle.start.forEach((_, i) => {
        if (!puzzle!.on[i]) return;
        const m = middle(i);
        const at = Math.hypot(m.x - wx, m.y - wy);
        if (at < d) {
          d = at;
          best = i;
        }
      });
      return best;
    },
    at(i) {
      const m = middle(i);
      const { w, h } = css();
      v.set(m.x, m.y, 0);
      return { x: w / 2 + v.x * ppu, y: h / 2 - (v.y - camY) * ppu };
    },
    setMargins(top, bottom) {
      margins = { top, bottom };
    },
    setShadows(on) {
      sun.light!.castShadows = on;
    },
    setArtView(a) {
      art = a;
      if (a) margins = { top: 0, bottom: 0 };
    },
  };
}
