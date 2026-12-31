import { hexRgb, recolored, setupAnimLayers, toLinear, type Rgb } from '@rally/game-kit';
import {
  type AnimComponentLayer,
  type Application,
  Entity,
  type Mesh,
  MeshInstance,
  type RenderComponent,
  type StandardMaterial,
} from 'playcanvas';
import { Geo, hex, shade } from './geo.ts';
import { bow, cape } from './meshes.ts';
import { MODELS, type Models } from './models.ts';

/**
 * The heroes: one rigged knight (CC0, Quaternius) in each player's colour. The legs stand or run; the arms, a layer of
 * their own, hold the bow up and kick when it shoots.
 */

const SCALE = 0.42;
const SKIN = '#f0c39c';
/** Where in Shoot_OneHanded (normalised) the arm is out. */
const AIM_AT = 0.32;

export interface Hero {
  root: Entity;
  move(moving: boolean): void;
  shoot(): void;
  update(dt: number): void;
}

/** `cloth` draws the packs' (linear) vertex colours, `drawn` the ones of shapes built in code. */
export function createHeroes(app: Application, models: Models, cloth: StandardMaterial, drawn: StandardMaterial) {
  const made = (draw: (g: Geo) => void): Mesh => {
    const g = new Geo();
    draw(g);
    const mesh = g.build(app.graphicsDevice)!;
    mesh.incRefCount();
    return mesh;
  };
  const bowMesh = made(bow);
  const dressed = new Map<string, { knight: Mesh; cape: Mesh }>();
  const clothes = (color: string) => {
    let d = dressed.get(color);
    if (d) return d;
    const c = hexRgb(color);
    const knight = recolored(app, models.heroMesh, MODELS.heroColors, {
      Skin: toLinear(hexRgb(SKIN)),
      // The dome of the helmet is most of what one sees from above.
      Armor_Dark: toLinear(c),
      Armor: toLinear(shade(c, 0.8) as Rgb),
      Detail: toLinear(hexRgb('#ffd257')),
      Red: toLinear(hexRgb('#fff3dc')),
    });
    knight.incRefCount();
    dressed.set(color, (d = { knight, cape: made((g) => cape(g, hex(color))) }));
    return d;
  };

  return (parent: Entity, color: string): Hero => {
    const c = clothes(color);
    const root = new Entity('hero');
    parent.addChild(root);
    const model = models.hero.instantiateRenderEntity();
    model.setLocalScale(SCALE, SCALE, SCALE);
    // The packs' people look along +z, the field's along +x.
    model.setLocalEulerAngles(0, 90, 0);
    for (const r of model.findComponents('render') as RenderComponent[]) {
      for (const mi of r.meshInstances) {
        mi.mesh = c.knight;
        mi.material = cloth;
      }
      r.castShadows = true;
      r.receiveShadows = true;
    }
    root.addChild(model);
    const hang = (to: Entity, mesh: Mesh) => {
      const e = new Entity('gear');
      e.addComponent('render', { meshInstances: [new MeshInstance(mesh, drawn)], castShadows: true });
      to.addChild(e);
      return e;
    };
    // The cape is drawn in the bind pose, so it goes where the torso's inverse bind matrix puts it.
    const skin = c.knight.skin!;
    const bind = skin.inverseBindPose[skin.boneNames.indexOf('Torso')]!;
    const back = hang(model.findByName('Torso') as Entity, c.cape);
    back.setLocalPosition(bind.getTranslation());
    back.setLocalEulerAngles(bind.getEulerAngles());
    back.setLocalScale(bind.getScale());
    const hand = hang(model.findByName('Fist.R') as Entity, bowMesh);
    hand.setLocalPosition(0, 0.18, 0);

    const layers = setupAnimLayers(model, models.clips, [
      { name: 'Legs', initial: 'Idle', states: { Idle: { clip: 'Idle' }, Run: { clip: 'Run', speed: 1.25 } } },
      {
        name: 'Arms',
        initial: 'Aim',
        mask: 'Torso',
        states: { Aim: { clip: 'Shoot_OneHanded', speed: 0 }, Shoot: { clip: 'Shoot_OneHanded', loop: false } },
      },
    ]);
    const legs: AnimComponentLayer = layers.Legs!,
      arms: AnimComponentLayer = layers.Arms!;
    arms.activeStateCurrentTime = AIM_AT * arms.activeStateDuration;
    let running = false;
    let kick = 0;
    return {
      root,
      move(moving) {
        if (moving === running) return;
        running = moving;
        legs.transition(moving ? 'Run' : 'Idle', 0.14);
      },
      shoot() {
        arms.transition('Shoot', 0.03, AIM_AT);
        kick = 0.3;
      },
      update(dt) {
        // Upright whatever the wrist does.
        hand.setRotation(root.getRotation());
        if (kick <= 0) return;
        kick -= dt;
        if (kick <= 0) arms.transition('Aim', 0.12, AIM_AT);
      },
    };
  };
}
