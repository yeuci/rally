import { bakedMaterial } from '@rally/game-kit';
import {
  BLEND_MULTIPLICATIVE,
  Color,
  type Entity,
  MASK_AFFECT_DYNAMIC,
  MASK_AFFECT_LIGHTMAPPED,
  Quat,
  type RenderComponent,
  StandardMaterial,
  type Texture,
  Vec3,
} from 'playcanvas';
import { euler } from './maths.ts';
import { LIGHT_SCALE, type Models, PLACE_NAMES, type PlaceName, placeMaterials } from './models.ts';
import { type Swarm, type Tint, tintOf } from './skin.ts';

/** The barn and the ring, baked once and for all (scripts/sculpt/places.py), and the hens that came to watch. */

interface Hen {
  at: Vec3;
  yaw: number;
  phase: number;
  size: number;
  tint: Tint;
}
const FEATHERS = ['#ffffff', '#c97b3c', '#f3dcae', '#6b4a3a', '#ffffff', '#e0a052'].map(tintOf);
/** On the bales all round: places.py stacks them by the same sums. */
function audience(): Hen[] {
  const out: Hen[] = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + 0.14;
    const back = -Math.sin(a);
    if (back < -0.45) continue;
    const upper = back > -0.1 && i % 2 === 1;
    for (const side of [-1, 1]) {
      const n = out.length;
      const b = a + side * 0.07 + (upper ? 0.14 : 0);
      const r = upper ? 5.28 : 4.78;
      out.push({
        at: new Vec3(Math.cos(b) * r, upper ? 1.16 : 0.59, Math.sin(b) * r),
        yaw: Math.atan2(-Math.cos(b), -Math.sin(b)),
        phase: (n * 1.7) % 6.28,
        size: 0.82 + ((n * 37) % 10) * 0.035,
        tint: FEATHERS[n % FEATHERS.length]!,
      });
    }
  }
  return out;
}

export interface Places {
  show(name: PlaceName): void;
  readonly shown: PlaceName;
  /** The hens like that: 0 … 1 and more. */
  cheer(k: number): void;
  update(dt: number): void;
  setShadows(on: boolean): void;
}

export function makePlaces(parent: Entity, models: Models, env: Texture, hens: Swarm): Places {
  // Shadows of what moves, on ground whose own light is baked: the same mesh again, multiplied over it.
  const catcher = new StandardMaterial();
  catcher.shadowCatcher = true;
  catcher.blendType = BLEND_MULTIPLICATIVE;
  catcher.useSkybox = false;
  catcher.depthWrite = false;
  catcher.diffuse = new Color(0, 0, 0);
  catcher.specular = new Color(0, 0, 0);
  catcher.depthBias = -1;
  catcher.slopeDepthBias = -1;
  catcher.update();

  const shades: Entity[] = [];
  const build = (name: PlaceName) => {
    const e = models.places[name].instantiateRenderEntity({ castShadows: false });
    const materials = new Map<string, StandardMaterial>();
    const pictures = new Map(models.pictures).set('light', models.pictures.get(`${name}-light`)!);
    const material = (key: string) => {
      let m = materials.get(key);
      if (!m) {
        const options = { materials: placeMaterials(name), lightScale: LIGHT_SCALE, pictures, env, box: null, glow: 2 };
        materials.set(key, (m = bakedMaterial(key, { ...options, twoSided: ['scarlet', 'yellow', 'blue', 'green'] })));
      }
      return m;
    };
    for (const r of e.findComponents('render') as RenderComponent[]) {
      r.receiveShadows = false;
      for (const mi of r.meshInstances) {
        mi.material = material(mi.material!.name);
        mi.mask = MASK_AFFECT_LIGHTMAPPED;
      }
    }
    const shade = e.findByName('ground')!.clone() as Entity;
    for (const r of shade.findComponents('render') as RenderComponent[]) {
      r.receiveShadows = true;
      r.castShadows = false;
      for (const mi of r.meshInstances) {
        mi.material = catcher;
        mi.mask = MASK_AFFECT_DYNAMIC;
      }
    }
    e.addChild(shade);
    shades.push(shade);
    e.enabled = false;
    parent.addChild(e);
    return e;
  };
  const places = Object.fromEntries(PLACE_NAMES.map((n) => [n, build(n)])) as Record<PlaceName, Entity>;

  const flock = audience();
  const at = new Vec3();
  const size = new Vec3();
  const turn = new Quat();
  let shown: PlaceName = 'bench';
  let time = 0;
  let joy = 0;
  const api: Places = {
    get shown() {
      return shown;
    },
    show(name) {
      shown = name;
      for (const n of PLACE_NAMES) places[n].enabled = n === name;
    },
    cheer(k) {
      joy = Math.max(joy, k);
    },
    update(dt) {
      time += dt;
      joy = Math.max(0, joy - dt * 0.55);
      hens.begin();
      if (shown === 'ring') {
        flock.forEach((h, i) => {
          const hop = Math.max(0, Math.sin(time * (9 + (i % 4)) + h.phase)) * (0.03 + joy * 0.34);
          const peck = Math.max(0, Math.sin(time * 0.8 + h.phase * 3) - 0.9) * 5;
          at.copy(h.at);
          at.y += hop;
          const yaw = h.yaw + Math.sin(time * 0.7 + h.phase) * 0.35;
          // First up and down, then round.
          turn
            .setFromEulerAngles(0, yaw * 57.3, 0)
            .mul(euler(new Quat(), peck * 0.6, 0, Math.sin(time * 11 + h.phase) * joy * 0.16));
          hens.add(at, turn, size.set(h.size * (1 + hop * 0.1), h.size * (1 + hop * 0.3), h.size), h.tint);
        });
      }
      hens.end();
    },
    setShadows(on) {
      for (const s of shades) s.enabled = on;
    },
  };
  api.show('bench');
  return api;
}
