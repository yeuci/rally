import { hexRgb, recolored, setupAnimLayers, toLinear, type Rgb } from '@rally/game-kit';
import {
  type AnimComponentLayer,
  type Application,
  Color,
  Entity,
  type Mat4,
  type Mesh,
  MeshInstance,
  type RenderComponent,
  StandardMaterial,
  Vec3,
} from 'playcanvas';
import { Geo, hex, shade } from './geo.ts';
import { MODELS, type Models } from './models.ts';

/**
 * The kings: a Quaternius character (CC0) per seat, skinned and animated with the pack's shared clips, dressed in the
 * seat colour. Crown, helmet, ermine and cape are their own meshes hanging from the head and torso bones. The scene
 * places them and says how they feel; this is the rig.
 */

/** Animation states: name → clip (and how it plays). */
const STATES = {
  Idle: { clip: 'Idle' },
  /** Whose turn it is: the one-handed shot's arm-out frame, held (see POINT_AT). */
  Point: { clip: 'Shoot_OneHanded', speed: 0 },
  /** Under a gate that is about to go: running on the spot, arms up. */
  Panic: { clip: 'Run_Carry' },
  Flinch: { clip: 'RecieveHit', loop: false },
  Hop: { clip: 'Jump', loop: false },
  Die: { clip: 'Death', loop: false },
  Win: { clip: 'Victory' },
} as const;
export type KingMood = 'Idle' | 'Point' | 'Panic' | 'Win';
/** Where in Shoot_OneHanded (normalised) the arm is out. */
const POINT_AT = 0.32;
/** How long a fallen king lies there before crumbling away, and how long that takes. */
const LIES = 1.3,
  CRUMBLES = 0.5;

/** The pack leaves every character's skin near black, meant to be coloured: one tone per seat. */
const SKIN = ['#f3cba6', '#9a6546', '#ffd2b0', '#e2b083', '#c98f63', '#f6cfae'] as const;
const GOLD = '#ffcf3a';

export interface King {
  root: Entity;
  /** Everything that squashes under a boulder and crumbles away after. */
  body: Entity;
  /** Give the king a mood; one-shots (a flinch, dying) play out first. */
  mood(m: KingMood): void;
  /** The first boulder: the helmet flies off. */
  dent(): void;
  /** The end: lava leaves them charred, a boulder flat. */
  fall(by: 'lava' | 'boulder'): void;
  helmet(on: boolean): void;
  update(dt: number): void;
  destroy(): void;
  readonly fallen: boolean;
}

/** An entity under `bone` whose children sit in the model's bind space (standing upright, y up, facing +z). */
function bindSpace(model: Entity, bone: string): Entity {
  const mi = (model.findComponents('render') as RenderComponent[]).flatMap((r) => r.meshInstances)[0]!;
  const skin = mi.mesh!.skin!;
  const m: Mat4 = skin.inverseBindPose[skin.boneNames.indexOf(bone)]!;
  const e = new Entity(`on-${bone}`);
  e.setLocalPosition(m.getTranslation());
  e.setLocalScale(m.getScale());
  e.setLocalEulerAngles(m.getEulerAngles());
  model.findByName(bone)!.addChild(e);
  return e;
}

/** What every king wears, in the characters' bind space (3.13 units tall). */
function regalia(app: Application, trim: StandardMaterial) {
  const device = app.graphicsDevice;
  const keep = (g: Geo) => {
    const mesh = g.build(device)!;
    mesh.incRefCount();
    return mesh;
  };
  const crown = new Geo();
  const gold = hex(GOLD);
  crown.color(shade(gold, 0.8)).prism(0, 0, 0, 0.1, 0.5, 0.5, 10, {});
  crown.color(gold).prism(0, 0, 0.1, 0.34, 0.49, 0.56, 10, {});
  crown.color(shade(gold, 0.62)).prism(0, 0, 0.02, 0.34, 0.44, 0.5, 10, { inside: true });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    crown
      .push(Math.cos(a) * 0.53, 0.32, Math.sin(a) * 0.53)
      .color(gold)
      .prism(0, 0, 0, 0.36, 0.15, 0.03, 4, {})
      .color(hex(i % 2 ? '#4aa3ff' : '#ff4d5e'))
      .prism(0, 0, 0.33, 0.41, 0.03, 0.08, 6, {})
      .prism(0, 0, 0.41, 0.49, 0.08, 0.01, 6, {})
      .pop();
  }
  const ermine = new Geo();
  const white = hex('#fdf6ea');
  ermine.color(white).prism(0, -0.03, 1.72, 1.9, 0.6, 0.62, 12, { bottom: true });
  ermine.prism(0, -0.03, 1.9, 2.1, 0.62, 0.36, 12, { top: true });
  ermine.color(hex('#3a3346'));
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI * 2;
    ermine
      .push(Math.cos(a) * 0.605, 1.78, Math.sin(a) * 0.605 - 0.03)
      .prism(0, 0, -0.06, 0.06, 0.045, 0.02, 4, { top: true, bottom: true })
      .pop();
  }
  return { crown: keep(crown), ermine: keep(ermine), trim };
}

/** The cape: from the shoulders to the heels, wide enough to show on both sides of the king. */
function cape(app: Application, seat: string): Mesh {
  const g = new Geo();
  const out = hex(seat);
  const n = 6;
  const at = (i: number, low: boolean): [number, number, number] => {
    const u = (i / n) * 2 - 1;
    const fold = i % 2 ? 0.09 : 0;
    return low ? [u * 1.0, 0.16, -0.62 - fold + Math.abs(u) * 0.3] : [u * 0.56, 1.95, -0.34 + Math.abs(u) * 0.2];
  };
  const lerp = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  for (let i = 0; i < n; i++) {
    const a = at(i, false),
      b = at(i + 1, false),
      c = at(i, true),
      d = at(i + 1, true);
    for (const [from, to, inside, outside] of [
      [0, 0.92, shade(out, 0.62), out],
      [0.92, 1, hex('#fdf6ea'), hex('#fdf6ea')],
    ] as const) {
      const p = lerp(a, c, from),
        q = lerp(b, d, from),
        r = lerp(b, d, to),
        s = lerp(a, c, to);
      g.color(inside).quad(...s, ...r, ...q, ...p);
      g.color(outside).quad(...r, ...s, ...p, ...q);
    }
  }
  const mesh = g.build(app.graphicsDevice)!;
  mesh.incRefCount();
  return mesh;
}

/** The rig's workshop: meshes shared by every king of a seat, built once. */
export function createKings(app: Application, models: Models, trim: StandardMaterial) {
  const wear = regalia(app, trim);
  const dressed = new Map<number, { mesh: Mesh; cape: Mesh; helmet: Mesh }>();
  const clothes = (seat: number, color: string) => {
    let d = dressed.get(seat);
    if (d) return d;
    const look = MODELS.looks[MODELS.kings[seat]!];
    const replace: Record<string, Rgb> = {
      Skin: toLinear(hexRgb(SKIN[seat]!)),
      Belt: toLinear(hexRgb('#8a5a34')),
      Gold: toLinear(hexRgb(GOLD)),
    };
    for (const m of look.robe) replace[m] = toLinear(shade(hexRgb(color), m === 'Pants' ? 0.72 : 1) as Rgb);
    const source = (models.kings[seat]!.renders[0]!.resource as { meshes: Mesh[] }).meshes[0]!;
    const mesh = recolored(app, source, look.colors, replace);
    const helmet = recolored(app, models.props.helmet, MODELS.helmetColors, {
      Helmet: toLinear(hexRgb('#aeb6cc')),
      Horns: toLinear(hexRgb('#fff0d0')),
    });
    mesh.incRefCount();
    helmet.incRefCount();
    dressed.set(seat, (d = { mesh, helmet, cape: cape(app, color) }));
    return d;
  };

  function make(parent: Entity, seat: number, color: string): King {
    const c = clothes(seat, color);
    // A material each: a king the lava got turns to charcoal.
    const cloth = new StandardMaterial();
    cloth.diffuseVertexColor = true;
    cloth.useMetalness = false;
    cloth.specular = new Color(0.04, 0.04, 0.04);
    cloth.gloss = 0.2;
    cloth.update();
    const root = new Entity('king');
    parent.addChild(root);
    const body = new Entity('body');
    root.addChild(body);
    const model = models.kings[seat]!.instantiateRenderEntity();
    const s = MODELS.kingScale;
    model.setLocalScale(s, s, s);
    for (const r of model.findComponents('render') as RenderComponent[]) {
      for (const mi of r.meshInstances) {
        mi.mesh = c.mesh;
        mi.material = cloth;
      }
      r.castShadows = true;
      r.receiveShadows = true;
    }
    body.addChild(model);
    const hang = (to: Entity, mesh: Mesh, material: StandardMaterial): Entity => {
      const e = new Entity('regalia');
      e.addComponent('render', {
        meshInstances: [new MeshInstance(mesh, material)],
        castShadows: true,
        receiveShadows: true,
      });
      to.addChild(e);
      return e;
    };
    const head = bindSpace(model, 'Head');
    const torso = bindSpace(model, 'Torso');
    hang(torso, wear.ermine, trim);
    hang(torso, c.cape, trim);
    const pot = hang(head, c.helmet, cloth);
    const crown = hang(head, wear.crown, trim);
    const layer: AnimComponentLayer = setupAnimLayers(model, models.clips, [
      { name: 'Body', initial: 'Idle', states: STATES },
    ]).Body!;

    let state: keyof typeof STATES = 'Idle';
    let busy = 0;
    let fate: 'lava' | 'boulder' | null = null;
    let since = 0;
    let crownFall = 0;
    let spin = 0;
    const at = new Vec3();
    const seatCrown = (helmet: boolean) => {
      head.addChild(crown);
      crown.setLocalPosition(0, helmet ? 3.0 : 2.92, 0);
      crown.setLocalEulerAngles(0, 0, 0);
      crown.setLocalScale(1, 1, 1);
    };
    const play = (to: keyof typeof STATES, blend = 0.18, from = 0) => {
      state = to;
      layer.transition(to, blend, from);
    };
    seatCrown(true);

    return {
      root,
      body,
      get fallen() {
        return fate !== null;
      },
      mood(m) {
        if (fate || busy > 0 || m === state) return;
        play(m, 0.18, m === 'Point' ? POINT_AT : 0);
      },
      dent() {
        if (fate) return;
        play('Flinch', 0.05);
        busy = 0.6;
      },
      helmet(on) {
        if (pot.enabled === on) return;
        pot.enabled = on;
        if (!fate) seatCrown(on);
      },
      fall(by) {
        if (fate) return;
        fate = by;
        since = 0;
        play('Die', 0.08);
        if (by === 'lava') {
          cloth.diffuse = new Color(0.1, 0.08, 0.08);
          cloth.update();
        }
        // The crown outlives its king: it drops in front of them and stays.
        at.copy(crown.getPosition());
        root.addChild(crown);
        const w = root.getPosition();
        crown.setLocalPosition(at.x - w.x - 0.22, at.y - w.y, 0.34);
        crown.setLocalScale(s, s, s);
        crownFall = 1.4;
        spin = 0;
      },
      update(dt) {
        busy = Math.max(0, busy - dt);
        if (!fate) return;
        since += dt;
        const p = crown.getLocalPosition();
        if (p.y > 0.012 || crownFall > 0) {
          crownFall -= dt * 9;
          let y = p.y + crownFall * dt;
          spin += dt * 300;
          if (y <= 0.01) {
            y = 0.01;
            // One small bounce, then it lies there, tilted.
            crownFall = crownFall < -1.2 ? -crownFall * 0.35 : 0;
          }
          crown.setLocalPosition(p.x, y, p.z);
          crown.setLocalEulerAngles(crownFall === 0 && y <= 0.011 ? 0 : 14, spin, 0);
        }
        const flat = fate === 'boulder' ? Math.max(0.12, 1 - since * 9) : 1;
        const gone = Math.max(0, Math.min(1, (since - LIES) / CRUMBLES));
        const wide = (1 + (1 - flat) * 0.35) * (1 - gone);
        body.setLocalScale(wide, flat * (1 - gone), wide);
        // They topple towards the camera: across the vault and from further back, so they land on the floor.
        const t = Math.min(1, since * 3);
        body.setLocalEulerAngles(0, 42 * t, 0);
        body.setLocalPosition(-0.2 * t, 0, -0.26 * t);
        body.enabled = gone < 1;
      },
      destroy() {
        root.destroy();
        cloth.destroy();
      },
    };
  }
  return { make };
}
