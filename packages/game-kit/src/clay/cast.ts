import {
  type AnimComponentLayer,
  type AnimTrack,
  type BoundingBox,
  CHUNKAPI_1_57,
  type Color,
  type ContainerResource,
  Entity,
  MASK_AFFECT_DYNAMIC,
  type MeshInstance,
  type RenderComponent,
  SHADERLANGUAGE_GLSL,
  StandardMaterial,
  type Texture,
} from 'playcanvas';
import { setupAnimLayers } from '../models.ts';

/**
 * Sculpted models (tooling/clay) on screen. Everything of a kind shares one material and one set of textures; what is in
 * a player's colour is a uniform (`seat_color`, blended in by the mask texture), so six players cost no extra memory.
 */

export interface ClaySkin {
  color: Texture;
  normal: Texture;
  /** R = where the player's colour goes, G = roughness, B = metal. */
  mask: Texture;
}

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

/** The material of a sculpture: `box` is what its reflections are projected on, null as if that were far away. */
export function clayMaterial(name: string, skin: ClaySkin, env: Texture, box: BoundingBox | null): StandardMaterial {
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
  if (box) m.cubeMapProjectionBox = box;
  m.shaderChunksVersion = CHUNKAPI_1_57;
  m.getShaderChunks(SHADERLANGUAGE_GLSL).set('diffusePS', SEAT_DIFFUSE);
  m.setParameter('seat_mask', skin.mask);
  m.setParameter('seat_color', [1, 1, 1]);
  m.update();
  return m;
}

export const meshesOf = (entity: Entity): MeshInstance[] =>
  entity.findComponents('render').flatMap((r) => (r as RenderComponent).meshInstances);

/** Dress it in `color` (linear). */
export function setSeatColor(entity: Entity, color: Color) {
  for (const mi of meshesOf(entity)) mi.setParameter('seat_color', [color.r, color.g, color.b]);
}

export interface Actor<Name extends string = string, Clip extends string = string> {
  name: Name;
  /** Place and lean this; its origin is between the feet. */
  root: Entity;
  /** Turn and stretch this. */
  body: Entity;
  layer: AnimComponentLayer;
  clip: Clip;
}

export interface CastSize<Clip extends string> {
  /** Height on screen, and the model's own. */
  tall: number;
  model: number;
  /** How they stand waiting. */
  idle: Clip;
}

export interface CastOptions<Name extends string, Clip extends string> {
  models: Readonly<Record<Name, ContainerResource>>;
  skins: Readonly<Record<Name, ClaySkin>>;
  sizes: Readonly<Record<Name, CastSize<Clip>>>;
  clips: Map<string, AnimTrack>;
  clipNames: readonly Clip[];
  /** The clips that go on and on. */
  loops: readonly Clip[];
  parent: Entity;
  env: Texture;
  box: BoundingBox | null;
}

/** The people: taken when needed, given back to be taken again. */
export class Cast<Name extends string, Clip extends string> {
  private readonly options: CastOptions<Name, Clip>;
  private readonly materials = new Map<Name, StandardMaterial>();
  private readonly spare = new Map<Name, Actor<Name, Clip>[]>();
  private made = 0;

  constructor(options: CastOptions<Name, Clip>) {
    this.options = options;
    for (const name of Object.keys(options.skins) as Name[])
      this.materials.set(name, clayMaterial(name, options.skins[name], options.env, options.box));
  }

  get count(): number {
    return this.made;
  }

  scaleOf(name: Name): number {
    const { tall, model } = this.options.sizes[name];
    return tall / model;
  }

  /** Someone of that kind, wearing `color` (linear), standing at the parent's origin. */
  take(name: Name, color: Color): Actor<Name, Clip> {
    const actor = this.spare.get(name)?.pop() ?? this.make(name);
    actor.root.enabled = true;
    actor.root.setLocalPosition(0, 0, 0);
    actor.root.setLocalEulerAngles(0, 0, 0);
    actor.body.setLocalEulerAngles(0, 0, 0);
    const s = this.scaleOf(name);
    actor.body.setLocalScale(s, s, s);
    setSeatColor(actor.body, color);
    this.play(actor, this.options.sizes[name].idle, 0, Math.random());
    return actor;
  }

  /** Back to the wings, to be taken again. */
  give(actor: Actor<Name, Clip>) {
    actor.root.enabled = false;
    if (actor.root.parent !== this.options.parent) actor.root.reparent(this.options.parent);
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
  play(actor: Actor<Name, Clip>, clip: Clip, blend = 0.15, at = 0, speed = 1) {
    actor.layer.transition(clip, blend, at);
    actor.clip = clip;
    actor.body.anim!.speed = speed;
  }

  private make(name: Name): Actor<Name, Clip> {
    const { models, clips, clipNames, loops, parent, sizes } = this.options;
    const root = new Entity(name);
    const body = models[name].instantiateRenderEntity({ castShadows: true });
    root.addChild(body);
    parent.addChild(root);
    const material = this.materials.get(name)!;
    for (const mi of meshesOf(body)) {
      mi.material = material;
      mi.mask = MASK_AFFECT_DYNAMIC;
      // A lean or a hop changes little about where someone is: no surprises from skinned bounds.
      mi.cull = false;
    }
    const states = Object.fromEntries(clipNames.map((c) => [c, { clip: c, loop: loops.includes(c) }]));
    const { idle } = sizes[name];
    const layers = setupAnimLayers(body, clips, [{ name: 'Body', initial: idle, states }]);
    this.made++;
    return { name, root, body, layer: layers.Body!, clip: idle };
  }
}
