import { setupAnimLayers } from '@rally/game-kit';
import {
  type AnimComponentLayer,
  type BoundingBox,
  CHUNKAPI_1_57,
  type Color,
  Entity,
  MASK_AFFECT_DYNAMIC,
  type MeshInstance,
  type RenderComponent,
  SHADERLANGUAGE_GLSL,
  StandardMaterial,
  type Texture,
} from 'playcanvas';
import { type CastName, type ClipName, MODELS, type Models } from './models.ts';

/**
 * The sculpted cast on screen. Everyone of a kind shares one material and one set of textures; what is worn in a
 * player's colour is a uniform (`seat_color`, blended in by the mask texture), so six players cost no extra memory.
 */

/** Height on screen (a grown-up is about 1.9), how wide they are in the pile, and how they stand waiting. */
export const SIZES: Readonly<Record<CastName, { tall: number; model: number; radius: number; idle: ClipName }>> = {
  ninja: { tall: 1.28, model: 2.16, radius: 0.3, idle: 'Unarmed_Idle' },
  kid: { tall: 1.46, model: 2.33, radius: 0.33, idle: 'Idle' },
  chef: { tall: 1.86, model: 2.48, radius: 0.42, idle: 'Idle' },
  knight: { tall: 1.94, model: 2.36, radius: 0.46, idle: 'Unarmed_Idle' },
  bear: { tall: 2.32, model: 2.26, radius: 0.6, idle: 'Idle' },
  bellhop: { tall: 1.75, model: 2.35, radius: 0.4, idle: 'Idle' },
};
export const scaleOf = (name: CastName) => SIZES[name].tall / SIZES[name].model;

const SEAT_DIFFUSE = `
uniform vec3 material_diffuse;
uniform vec3 seat_color;
uniform sampler2D seat_mask;
void getAlbedo() {
  vec3 paint = {STD_DIFFUSE_TEXTURE_DECODE}(texture2DBias({STD_DIFFUSE_TEXTURE_NAME}, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS})).{STD_DIFFUSE_TEXTURE_CHANNEL};
  float seat = texture2DBias(seat_mask, {STD_DIFFUSE_TEXTURE_UV}, {STD_TEXTURE_BIAS}).r;
  dAlbedo = material_diffuse.rgb * paint * mix(vec3(1.0), seat_color, seat);
}
`;

export interface Actor {
  name: CastName;
  /** Place and lean this; its origin is between the feet. */
  root: Entity;
  /** Turn and stretch this. */
  body: Entity;
  layer: AnimComponentLayer;
  clip: ClipName;
}

export class Cast {
  private readonly models: Models;
  private readonly materials = new Map<CastName, StandardMaterial>();
  private readonly spare = new Map<CastName, Actor[]>();
  private readonly parent: Entity;
  private made = 0;

  constructor(models: Models, parent: Entity, env: Texture, box: BoundingBox) {
    this.models = models;
    this.parent = parent;
    for (const name of MODELS.cast) {
      const skin = models.skins[name];
      const m = new StandardMaterial();
      m.name = name;
      m.diffuseMap = skin.color;
      m.normalMap = skin.normal;
      m.useMetalness = true;
      m.metalness = 1;
      m.metalnessMap = skin.mask;
      m.metalnessMapChannel = 'b';
      m.gloss = 1;
      m.glossMap = skin.mask;
      m.glossMapChannel = 'g';
      m.glossInvert = true;
      m.envAtlas = env;
      m.useSkybox = false;
      m.cubeMapProjectionBox = box;
      m.shaderChunksVersion = CHUNKAPI_1_57;
      m.getShaderChunks(SHADERLANGUAGE_GLSL).set('diffusePS', SEAT_DIFFUSE);
      m.setParameter('seat_mask', skin.mask);
      m.setParameter('seat_color', [1, 1, 1]);
      m.update();
      this.materials.set(name, m);
    }
  }

  get count(): number {
    return this.made;
  }

  /** Someone of that kind, wearing `color` (linear), standing at the parent's origin. */
  take(name: CastName, color: Color): Actor {
    const actor = this.spare.get(name)?.pop() ?? this.make(name);
    actor.root.enabled = true;
    actor.root.setLocalPosition(0, 0, 0);
    actor.root.setLocalEulerAngles(0, 0, 0);
    actor.body.setLocalEulerAngles(0, 0, 0);
    const s = scaleOf(name);
    actor.body.setLocalScale(s, s, s);
    for (const mi of meshes(actor)) mi.setParameter('seat_color', [color.r, color.g, color.b]);
    this.play(actor, SIZES[name].idle, 0, Math.random());
    return actor;
  }

  /** Back to the wings, to be taken again. */
  give(actor: Actor) {
    actor.root.enabled = false;
    if (actor.root.parent !== this.parent) actor.root.reparent(this.parent);
    const list = this.spare.get(actor.name) ?? [];
    list.push(actor);
    this.spare.set(actor.name, list);
  }

  /** Destroy everyone who is waiting in the wings (low memory). */
  trim() {
    for (const list of this.spare.values()) {
      for (const a of list) a.root.destroy();
      this.made -= list.length;
      list.length = 0;
    }
  }

  /** Blend to `clip`, started `at` (0…1) of its length, at `speed`. */
  play(actor: Actor, clip: ClipName, blend = 0.15, at = 0, speed = 1) {
    actor.layer.transition(clip, blend, at);
    actor.clip = clip;
    actor.body.anim!.speed = speed;
  }

  private make(name: CastName): Actor {
    const root = new Entity(name);
    const body = this.models.cast[name].instantiateRenderEntity({ castShadows: true });
    root.addChild(body);
    this.parent.addChild(root);
    const material = this.materials.get(name)!;
    for (const mi of body.findComponents('render').flatMap((r) => (r as RenderComponent).meshInstances)) {
      mi.material = material;
      mi.mask = MASK_AFFECT_DYNAMIC;
      // A lean or a hop changes little about where someone is: no surprises from skinned bounds.
      mi.cull = false;
    }
    const states = Object.fromEntries(Object.keys(MODELS.clips).map((c) => [c, { clip: c, loop: LOOPS.has(c) }]));
    const layers = setupAnimLayers(body, this.models.clips, [{ name: 'Body', initial: 'Idle', states }]);
    this.made++;
    return { name, root, body, layer: layers.Body!, clip: 'Idle' };
  }
}

const LOOPS = new Set<string>([
  'Idle',
  'Unarmed_Idle',
  'Walking_A',
  'Running_A',
  'Cheer',
  'Jump_Idle',
  'Block',
  'Sit_Floor_Idle',
] satisfies ClipName[]);

const meshes = (actor: Actor): MeshInstance[] =>
  actor.body.findComponents('render').flatMap((r) => (r as RenderComponent).meshInstances);
