import { type Burst, Flecks, clayMaterial, makeBlobMaterial, makeSurroundings } from '@rally/game-kit';
import {
  ADDRESS_CLAMP_TO_EDGE,
  type Application,
  Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  Quat,
  type RenderComponent,
  SHADOW_PCF3_32F,
  StandardMaterial,
  TONEMAP_NEUTRAL,
  Texture,
  Vec3,
} from 'playcanvas';
import { X, clamp, lerp, toward } from './maths.ts';
import type { Models, PlaceName, ThingName } from './models.ts';
import type { World } from './part.ts';
import { type Places, makePlaces } from './places.ts';
import { Swarm, rubberMaterial, tintOf, tinted } from './skin.ts';
import { button, crossStitch, eyeball, eyelid, moth } from './shapes.ts';

/** Light, camera, and everything that is shared by the bench and the ring. */

export interface Point {
  x: number;
  y: number;
}
export interface Shot {
  at: Vec3;
  to: Vec3;
}
export const shot = (x: number, y: number, z: number, tx: number, ty: number, tz: number): Shot => ({
  at: new Vec3(x, y, z),
  to: new Vec3(tx, ty, tz),
});
const FOV = 32;
/** Up to this narrow a screen shows all there is to see; a narrower one looks from further away. */
const ASPECT = 0.462;

const linear = (...hex: string[]) => hex.map((h) => new Color(...tintOf(h)));
/** What flies. Sizes are for one monster's worth of room. */
export const BURSTS = {
  fluff: (n: number): Burst => ({
    ...{ count: n, colors: linear('#fffdf5', '#f6efe0'), size: 0.3, spread: [0.14, 0.14, 0.14], speed: 1.5, up: 2 },
    ...{ life: 1, fall: 3.4, drag: 1.4, grow: 0.45 },
  }),
  steam: (n: number): Burst => ({
    ...{ count: n, colors: linear('#fff3df', '#ffffff'), size: 0.45, spread: [0.3, 0.3, 0.2], speed: 0.6, up: 1.3 },
    ...{ life: 0.9, grow: 0.4, drag: 1 },
  }),
  dust: (n: number): Burst => ({
    ...{ count: n, colors: linear('#f0d9a8', '#dcb878'), size: 0.4, spread: [0.5, 0.05, 0.4], speed: 1.5, up: 0.5 },
    ...{ life: 0.7, grow: 0.5, drag: 2 },
  }),
  tea: (): Burst => ({
    ...{ count: 1, colors: linear('#c9812f', '#e0a552'), size: 0.2, spread: [0.05, 0.05, 0.05], speed: 0.4, up: 0.3 },
    ...{ life: 0.55, fall: 4, drag: 1 },
  }),
  spark: (n: number, ...hex: string[]): Burst => ({
    ...{ count: n, colors: linear(...(hex.length ? hex : ['#fff2c8', '#ffd24a'])), size: 0.1, speed: 2, up: 1.3 },
    ...{ spread: [0.1, 0.1, 0.1], life: 0.45, fall: 3, drag: 1.2, solid: true },
  }),
  feathers: (n: number, hex: readonly string[]): Burst => ({
    ...{ count: n, colors: linear(...hex), size: 0.15, spread: [0.15, 0.2, 0.15], speed: 1.4, up: 1.7, life: 1.6 },
    ...{ fall: 1.3, drag: 1.8, solid: true },
  }),
  confetti: (n: number): Burst => ({
    ...{ count: n, colors: linear('#e8432f', '#2f86ff', '#ffc93d', '#1fae6b', '#9a5cf0', '#ffffff'), size: 0.13 },
    ...{ spread: [0.9, 0.4, 0.6], speed: 2, up: 3.6, life: 2.4, fall: 3.4, drag: 1, solid: true },
  }),
};

const LIGHT: Record<PlaceName, { sun: Color; power: number; from: Vec3; fill: number; rim: number; exposure: number }> =
  {
    bench: {
      ...{ sun: new Color(1, 0.86, 0.7), power: 1.15, from: new Vec3(-3.2, 6, 7.5) },
      ...{ fill: 0.4, rim: 0.8, exposure: 1.18 },
    },
    // As it was baked (scripts/sculpt/places.py).
    ring: {
      ...{ sun: new Color(1, 0.88, 0.7), power: 1.5, from: new Vec3(-3.4, 7, 5.6) },
      ...{ fill: 0.34, rim: 0.9, exposure: 1.12 },
    },
  };

export class Stage {
  readonly root = new Entity('stitched up');
  readonly camera = new Entity('camera');
  readonly world: World;
  readonly places: Places;
  readonly buttons: Swarm;
  readonly moths: Swarm;
  /** How far everything may shake; 0 when the player wants none of that. */
  canShake = true;
  private readonly app: Application;
  private readonly flecks: Flecks;
  private readonly sheets: Entity[];
  private readonly sun: Entity;
  private readonly fill: Entity;
  private readonly rim: Entity;
  private readonly at = new Vec3(0, 2.7, 13);
  private readonly to = new Vec3();
  private trembling = 0;
  private time = 0;
  private art: Shot | null = null;

  constructor(app: Application, models: Models, options: { shadows?: boolean; effects?: boolean } = {}) {
    this.app = app;
    const { scene } = app;
    scene.ambientLight = new Color(0, 0, 0);
    scene.skyboxIntensity = 1;
    app.root.addChild(this.root);
    const env = makeSurroundings(app, models.reflections);

    const lamp = (color: Color, from: Vec3, shadows = false) => {
      const e = new Entity('light');
      e.addComponent('light', {
        type: 'directional',
        color,
        intensity: 1,
        castShadows: shadows,
        shadowResolution: 2048,
        shadowType: SHADOW_PCF3_32F,
        shadowDistance: 40,
        normalOffsetBias: 0.04,
        shadowBias: 0.2,
        shadowIntensity: 0.62,
        mask: MASK_AFFECT_DYNAMIC,
      });
      this.root.addChild(e);
      this.aim(e, from);
      return e;
    };
    this.sun = lamp(new Color(1, 1, 1), new Vec3(0, 1, 0), options.shadows ?? true);
    this.fill = lamp(new Color(0.78, 0.87, 1), new Vec3(6, 3, 6));
    this.rim = lamp(new Color(1, 0.9, 0.75), new Vec3(3, 5, -7));

    this.camera.addComponent('camera', {
      fov: FOV,
      nearClip: 1,
      farClip: 110,
      clearColor: new Color(0.33, 0.56, 0.84),
    });
    this.camera.camera!.toneMapping = TONEMAP_NEUTRAL;
    this.root.addChild(this.camera);

    // --- sculptures, cut out of their sheets ---
    this.sheets = (['bodies', 'parts'] as const).map((name) => {
      const all = models.sheets[name].instantiateRenderEntity({ castShadows: true });
      const material = rubberMaterial(app, name, models.skins[name], env);
      for (const r of all.findComponents('render') as RenderComponent[])
        for (const mi of r.meshInstances) mi.material = material;
      return all;
    });
    const meshOf = (name: ThingName) =>
      (this.find(name).findComponent('render') as RenderComponent).meshInstances[0]!.mesh!;

    // --- what there is a great deal of ---
    const swarm = (
      ...a: [mesh: ConstructorParameters<typeof Swarm>[2], m: StandardMaterial, max: number, o?: object]
    ) => new Swarm(app, this.root, ...a);
    const plain = (gloss: number, glow = 0) => {
      const m = new StandardMaterial();
      m.useMetalness = true;
      m.metalness = 0;
      m.gloss = gloss;
      m.envAtlas = env;
      m.useSkybox = false;
      if (glow) m.emissive = new Color(glow, glow, glow);
      return m;
    };
    const cloth = () => tinted(clayMaterial('cloth', models.skins.bodies, env, null), 'mask');
    const ball = plain(0.92);
    ball.diffuseMap = iris(app);
    tinted(ball, 'none');
    const white = plain(0.9, 1);
    tinted(white, 'none');
    this.world = {
      thing: (name) => this.find(name).clone() as Entity,
      eyes: swarm(eyeball(app), ball, 96),
      lids: swarm(eyelid(app), tinted(plain(0.55), 'all'), 96),
      gleams: swarm(eyeball(app, 8, 6), white, 96, { cast: false, receive: false }),
      ruffs: swarm(meshOf('collar'), cloth(), 64),
      stitches: swarm(crossStitch(app), tinted(plain(0.4), 'all'), 240),
    };
    this.buttons = swarm(button(app), tinted(plain(0.65), 'all'), 80);
    this.moths = swarm(moth(app), tinted(plain(0.1, 0.12), 'all'), 44, { receive: false });
    this.places = makePlaces(this.root, models, env, swarm(meshOf('hen'), cloth(), 64));
    this.flecks = new Flecks(app, this.root);
    this.flecks.enabled = options.effects ?? true;
    this.light('bench');
  }
  private find(name: ThingName): Entity {
    for (const s of this.sheets) {
      const e = s.findByName(name);
      if (e) return e as Entity;
    }
    throw new Error(`no sculpture of ${name}`);
  }
  private aim(e: Entity, from: Vec3) {
    e.setPosition(from);
    e.lookAt(Vec3.ZERO);
    // A light shines along its −y.
    e.rotateLocal(90, 0, 0);
  }
  private light(name: PlaceName) {
    const l = LIGHT[name];
    this.sun.light!.color = l.sun;
    this.sun.light!.intensity = l.power;
    this.aim(this.sun, l.from);
    this.fill.light!.intensity = l.fill;
    this.rim.light!.intensity = l.rim;
    this.app.scene.exposure = l.exposure;
  }
  go(name: PlaceName) {
    if (this.places.shown === name) return;
    this.places.show(name);
    this.light(name);
    this.flecks.clear();
  }

  // --- camera ---
  /** How much further away to look from on a narrow screen. */
  get wide() {
    return Math.max(1, ASPECT / this.camera.camera!.aspectRatio);
  }
  /** Glide there, or `cut`. */
  look(s: Shot, dt: number, rate: number, cut = false) {
    const k = cut ? 1 : toward(dt, rate);
    this.at.lerp(this.at, s.at, k);
    this.to.lerp(this.to, s.to, k);
  }
  shake(k: number) {
    if (this.canShake) this.trembling = Math.max(this.trembling, k);
  }
  setArtView(s: Shot | null) {
    this.art = s;
  }
  /** CSS point of a place in the world. */
  project(p: Vec3, out: Point = { x: 0, y: 0 }): Point {
    const s = this.camera.camera!.worldToScreen(p);
    out.x = s.x;
    out.y = s.y;
    return out;
  }
  /** What lies under a CSS point, on the plane through `through` that faces the camera. */
  under(x: number, y: number, through: Vec3, out = new Vec3()): Vec3 {
    const cam = this.camera.camera!;
    const from = this.camera.getPosition();
    const ahead = this.camera.forward;
    const ray = cam.screenToWorld(x, y, 10).sub(from).normalize();
    const far = new Vec3().sub2(through, from).dot(ahead) / Math.max(0.01, ray.dot(ahead));
    return out.copy(ray).mulScalar(far).add(from);
  }

  burst(at: Vec3, b: Burst) {
    this.flecks.burst(at, b);
  }
  /** Start to draw: everybody adds their eyes and stitches after this. */
  begin() {
    const { eyes, lids, gleams, ruffs, stitches } = this.world;
    for (const s of [eyes, lids, gleams, ruffs, stitches, this.buttons, this.moths]) s.begin();
  }
  end(dt: number) {
    const { eyes, lids, gleams, ruffs, stitches } = this.world;
    for (const s of [eyes, lids, gleams, ruffs, stitches, this.buttons, this.moths]) s.end();
    this.time += dt;
    this.places.update(dt);
    this.flecks.update(dt);
    this.trembling = Math.max(0, this.trembling - dt * 1.3);
    const k = this.trembling * this.trembling * 1.6;
    const { at, to } = this.art ?? { at: this.at, to: this.to };
    this.camera.setPosition(at.x + Math.sin(this.time * 61) * k, at.y + Math.sin(this.time * 53 + 1) * k, at.z);
    this.camera.lookAt(to.x + Math.sin(this.time * 47) * k * 0.4, to.y, to.z);
  }
  setQuality(q: { shadows: boolean; effects: boolean }) {
    this.sun.light!.castShadows = q.shadows;
    this.places.setShadows(q.shadows);
    this.flecks.enabled = q.effects;
    if (!q.effects) this.flecks.clear();
  }
}

/** What an eyeball wears: all round the same, so a strip will do. */
function iris(app: Application): Texture {
  const [w, h] = [4, 256];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0.3, '#fdfcf8');
  back.addColorStop(1, '#cfc8c4');
  for (const [style, to] of [
    [back, h],
    ['#5b3a22', 66],
    ['#17121c', 56],
  ] as const) {
    g.fillStyle = style;
    g.fillRect(0, 0, w, to);
  }
  const t = new Texture(app.graphicsDevice, {
    ...{ name: 'iris', width: w, height: h, mipmaps: true, anisotropy: 4 },
    ...{ addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE, flipY: false },
  });
  t.setSource(canvas);
  return t;
}

/** Rings of sound, spreading from where somebody made a noise. */
export class Waves {
  private readonly pool: { entity: Entity; material: StandardMaterial; t: number; size: number; delay: number }[] = [];
  private readonly stage: Stage;
  constructor(app: Application, stage: Stage) {
    this.stage = stage;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d')!;
    g.strokeStyle = '#fff';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(64, 64, 56, 0, 7);
    g.stroke();
    const picture = new Texture(app.graphicsDevice, { name: 'wave', width: 128, height: 128, mipmaps: true });
    picture.setSource(canvas);
    for (let i = 0; i < 6; i++) {
      const material = makeBlobMaterial(app);
      material.opacityMap = picture;
      material.emissive = new Color(1, 0.88, 0.5);
      material.update();
      const entity = new Entity('wave');
      entity.addComponent('render', { type: 'plane', castShadows: false, receiveShadows: false });
      entity.render!.material = material;
      entity.enabled = false;
      stage.root.addChild(entity);
      this.pool.push({ entity, material, t: 1, size: 1, delay: 0 });
    }
  }
  ring(at: Vec3, size = 1, delay = 0) {
    const w = this.pool.reduce((a, b) => (b.t > a.t ? b : a));
    Object.assign(w, { t: 0, size, delay });
    w.entity.setPosition(at);
  }
  update(dt: number) {
    const facing = new Quat().copy(this.stage.camera.getRotation()).mul(new Quat().setFromAxisAngle(X, 90));
    for (const w of this.pool) {
      if (w.delay > 0) {
        w.delay -= dt;
        continue;
      }
      w.t = Math.min(1, w.t + dt / 0.55);
      w.entity.enabled = w.t < 1;
      if (!w.entity.enabled) continue;
      const k = lerp(0.3, 2.3, w.t) * w.size;
      w.entity.setLocalScale(k, 1, k);
      w.entity.setRotation(facing);
      w.material.opacity = clamp(1 - w.t) * 0.8;
      w.material.update();
    }
  }
}
