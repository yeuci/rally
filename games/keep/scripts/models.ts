/**
 * Hold the Keep's models, from CC0 packs by Quaternius (quaternius.com) through the shared pipeline
 * (@rally/model-pipeline): the Ultimate Animated Character Pack (heroes, enemies, the towers' crews), the Toon Shooter
 * Game Kit (trees, crates) and the Survival Pack (weapons, tents, fires, logs).
 *
 *   pnpm --filter @rally/game-keep models          (downloads the packs from the repo's art-source release)
 *   MODELS_SRC=<dir with the zips> pnpm --filter @rally/game-keep models
 *
 * (In the dev container Node's fetch needs NODE_USE_ENV_PROXY=1 to go through the proxy.) Writes into
 * client/src/models/ (gzipped GLBs + meta.gen.ts, read by client/src/models.ts):
 *
 * - hero.glb: the knight every hero is, skinned; clips.glb: the clips it plays.
 * - horde.glb: the enemies, each a flip-book of static meshes (walking, striking) with its weapon in hand and its
 *   helmet on. Seventy are on screen at once, so they are posed here instead of on the phone.
 * - crew.glb: who stands on the towers, one pose each. props.glb: trees, tents, fires and the like, one node each.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, type Document } from '@gltf-transform/core';
import {
  Emitter,
  character,
  clipsOnly,
  entry,
  floats,
  kb,
  loadPack,
  loopPoses,
  modelPack,
  mtlColors,
  objSoup,
  posedSoups,
  readGltf,
  simplifierReady,
  staticModel,
  text,
  triangleCount,
  type Pack,
  type PackEntry,
  type Rgb,
  type Soup,
} from '@rally/model-pipeline';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../client/src/models');
const GENERATOR = 'games/keep/scripts/models.ts';

/** The packs as uploaded to the art-source release (pinned: a different file is refused). */
const PACKS = {
  characters: {
    file: 'ultimate_character_pack.zip',
    sha256: '6975138a87bcf05bf2e1c0830125565c19ed7c8e019cf485f7d49a5df4a59b8d',
  },
  toon: { file: 'toon_shooter_kit.zip', sha256: 'db48d78e0c4040609d8c0f6cfa0730343b96bda559f9acc1578c6d9ea9df8d98' },
  survival: { file: 'survival_pack.zip', sha256: '7543e6c3589f4ac700efea438ed8f06f3e1e568f8cd7ab0b3b3f41831dc81e66' },
};

const HERO_TRIANGLES = 1400;
const HERO_CLIPS = ['Idle', 'Run', 'Shoot_OneHanded', 'Victory'] as const;

/** Something a character holds or wears: a Survival Pack prop on a bone, or parts of another character on the head. */
type Extra =
  | {
      prop: string;
      bone: string;
      t: [number, number, number];
      r: [number, number, number];
      s: number;
      triangles: number;
    }
  | { from: string; materials: string[]; triangles: number };

/** Clip → how many poses of its loop. */
const POSES = { Run: 8, SwordSlash: 6 } as const;
const HORDE: { name: string; file: string; triangles: number; extras: Extra[] }[] = [
  {
    name: 'grunt',
    file: 'Goblin_Male',
    triangles: 420,
    extras: [
      // An iron pot for a helmet.
      { prop: 'Pot', bone: 'Head', t: [0, 1.32, 0.02], r: [180, 20, 0], s: 0.42, triangles: 80 },
      { prop: 'Axe', bone: 'Fist.R', t: [0, 0.15, 0], r: [90, 0, 0], s: 0.42, triangles: 90 },
    ],
  },
  {
    name: 'imp',
    file: 'Goblin_Male',
    triangles: 360,
    extras: [{ from: 'VikingHelmet', materials: ['Horns'], triangles: 60 }],
  },
  {
    name: 'brute',
    file: 'Knight_Golden_Male',
    triangles: 520,
    extras: [{ prop: 'Axe', bone: 'Fist.R', t: [0, 0.15, 0], r: [90, 0, 0], s: 0.6, triangles: 90 }],
  },
  {
    name: 'ogre',
    file: 'Goblin_Male',
    triangles: 620,
    extras: [
      { from: 'VikingHelmet', materials: ['Helmet', 'Horns'], triangles: 140 },
      { prop: 'WoodLog', bone: 'Fist.R', t: [0, 0.2, 0.9], r: [0, 0, 0], s: 0.42, triangles: 80 },
    ],
  },
];
const CREW = [
  { name: 'archer', file: 'Elf', clip: 'Shoot_OneHanded', at: 0.32, triangles: 700 },
  { name: 'wizard', file: 'Wizard', clip: 'Victory', at: 0.4, triangles: 900 },
] as const;

const TREES = { Tree_1: 260, Tree_2: 220, Tree_3: 300, Tree_4: 260 } as const;
const TOON = { Crate: 150 } as const;
const SURVIVAL = { Tent: 300, Bonfire_Fire: 260, WoodLog: 90, Axe: 120, Shovel: 120, WoodenTorch_Fire: 200 } as const;

/** Canvas instead of the pack's army green (linear, 0–255). */
const REPAINT: Record<string, Rgb> = { Green: [112, 14, 9], LightGreen: [128, 62, 26] };

/** Unit quaternion of Euler angles in degrees (x, then y, then z). */
function quat([x, y, z]: readonly [number, number, number]): [number, number, number, number] {
  const [a, b, c] = [x, y, z].map((d) => (d * Math.PI) / 360) as [number, number, number];
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

/** Hang a soup from a bone as a mesh with one primitive per colour, for `character()` to merge into the body. */
function hang(
  doc: Document,
  bone: string,
  soup: Soup,
  names: ReadonlyMap<string, string>,
  t: readonly number[],
  r: readonly number[],
  s: readonly number[],
): void {
  const root = doc.getRoot();
  const parent = root.listNodes().find((n) => n.getName() === bone);
  if (!parent) throw new Error(`no bone ${bone}`);
  const byColor = new Map<string, number[]>();
  for (let v = 0; v < soup.positions.length / 3; v += 3) {
    const key = Array.from(soup.colors.slice(v * 4, v * 4 + 3)).join();
    const list = byColor.get(key) ?? [];
    list.push(...soup.positions.slice(v * 3, v * 3 + 9));
    byColor.set(key, list);
  }
  const mesh = doc.createMesh(`extra-${bone}`);
  const buffer = root.listBuffers()[0]!;
  for (const [key, positions] of byColor) {
    const c = key.split(',').map((x) => Number(x) / 255) as [number, number, number];
    const material = doc.createMaterial(names.get(key) ?? key).setBaseColorFactor([...c, 1]);
    const accessor = doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(material).setAttribute('POSITION', accessor));
  }
  parent.addChild(
    doc
      .createNode(`extra-${bone}`)
      .setMesh(mesh)
      .setTranslation(t as [number, number, number])
      .setRotation(r as [number, number, number, number])
      .setScale(s as [number, number, number]),
  );
}

async function main() {
  await simplifierReady;
  const io = new NodeIO();
  const out = new Emitter(OUT);
  const [characters, toon, survival] = [
    await loadPack(PACKS.characters),
    await loadPack(PACKS.toon),
    await loadPack(PACKS.survival),
  ];
  const gltf = (name: string) => readGltf(io, entry(characters, `/${name}.gltf`));
  const obj = (pack: Pack, name: string, triangles: number, scale = 1) =>
    objSoup(text(entry(pack, `/${name}.obj`)), text(entry(pack, `/${name}.mtl`)), triangles, scale);
  const meta: Record<string, unknown> = {};

  // The hero and their clips.
  const hero = character(await gltf('Knight_Male'), { triangles: HERO_TRIANGLES });
  const heroSize = out.file('hero.glb', await io.writeBinary(hero.doc));
  const clipSize = out.file(
    'clips.glb',
    await io.writeBinary(clipsOnly(await gltf('Knight_Male'), HERO_CLIPS, ['Idle', 'Run', 'Victory'])),
  );
  console.log(`  hero.glb.gz ${hero.triangles} triangles, ${kb(heroSize)}; clips.glb.gz ${kb(clipSize)}`);
  meta.heroColors = hero.colors;

  // The horde.
  const horde: PackEntry[] = [];
  const kinds: { name: string; first: number; triangles: number; colors: Record<string, Rgb> }[] = [];
  const clips: Record<string, { at: number; count: number }> = {};
  for (const k of HORDE) {
    const doc = await gltf(k.file);
    for (const x of k.extras) {
      if ('prop' in x) {
        const names = new Map(
          [...mtlColors(text(entry(survival, `/${x.prop}.mtl`)))].map(([name, c]) => [c.join(), `${x.prop}:${name}`]),
        );
        hang(doc, x.bone, obj(survival, x.prop, x.triangles), names, x.t, quat(x.r), [x.s, x.s, x.s]);
      } else {
        // Skinned to the head in the other character: in the head's own space it hangs from the bone as it is.
        const other = await gltf(x.from);
        const skin = other.getRoot().listSkins()[0]!;
        const j = skin.listJoints().findIndex((n) => n.getName() === 'Head');
        const m = floats(skin.getInverseBindMatrices()).slice(j * 16, j * 16 + 16);
        for (const mesh of other.getRoot().listMeshes())
          for (const p of mesh.listPrimitives()) if (!x.materials.includes(p.getMaterial()!.getName())) p.dispose();
        for (const n of other.getRoot().listNodes()) n.setSkin(null);
        const part = staticModel(other, { triangles: x.triangles, error: 0.06 });
        const names = new Map(Object.entries(part.colors).map(([name, c]) => [c.join(), name]));
        const holder = doc
          .createNode('worn')
          .setMatrix(m as Parameters<ReturnType<Document['createNode']>['setMatrix']>[0]);
        hang(doc, 'Head', part.soup, names, holder.getTranslation(), holder.getRotation(), holder.getScale());
        holder.dispose();
      }
    }
    const ch = character(doc, { triangles: k.triangles, keepClips: Object.keys(POSES), error: 0.06 });
    kinds.push({ name: k.name, first: horde.length, triangles: ch.triangles, colors: ch.colors });
    let at = 0;
    for (const [clip, count] of Object.entries(POSES)) {
      clips[clip] = { at, count };
      at += count;
      posedSoups(doc, loopPoses(doc, clip, count), { grid: 1 / 256 }).forEach((s, i) =>
        horde.push({ name: `${k.name}:${clip}${i}`, soups: [s] }),
      );
    }
  }
  const hordeSize = out.file('horde.glb', await io.writeBinary(modelPack(horde)));
  console.log(`  horde.glb.gz  ${kinds.map((k) => `${k.name} ${k.triangles}`).join(', ')} triangles, ${kb(hordeSize)}`);
  meta.horde = kinds;
  meta.clips = clips;

  // The towers' crews: one pose each.
  const crew: PackEntry[] = [];
  const crewMeta: Record<string, { index: number; colors: Record<string, Rgb> }> = {};
  for (const c of CREW) {
    const doc = await gltf(c.file);
    const ch = character(doc, { triangles: c.triangles, keepClips: [c.clip] });
    const seconds = loopPoses(doc, c.clip, 1000)[Math.round(c.at * 1000)]!;
    crewMeta[c.name] = { index: crew.length, colors: ch.colors };
    crew.push({ name: c.name, soups: posedSoups(doc, [seconds], { grid: 1 / 256 }) });
  }
  const crewSize = out.file('crew.glb', await io.writeBinary(modelPack(crew)));
  console.log(`  crew.glb.gz  ${CREW.map((c) => c.name).join(', ')}, ${kb(crewSize)}`);
  meta.crew = crewMeta;

  // Props, each standing on y = 0.
  const props: PackEntry[] = [];
  let triangles = 0;
  const add = (name: string, s: Soup) => {
    let low = Infinity;
    for (let i = 1; i < s.positions.length; i += 3) low = Math.min(low, s.positions[i]!);
    for (let i = 1; i < s.positions.length; i += 3) s.positions[i]! -= low;
    props.push({ name, soups: [s] });
    triangles += triangleCount(s);
  };
  for (const [name, budget] of Object.entries({ ...TREES, ...TOON })) {
    const doc = await readGltf(io, entry(toon, `/${name}.gltf`));
    add(name, staticModel(doc, { triangles: budget, bakeTexture: true, error: 0.05 }).soup);
  }
  for (const [name, budget] of Object.entries(SURVIVAL)) {
    const soup = obj(survival, name, budget);
    if (name === 'Tent')
      for (const [material, from] of mtlColors(text(entry(survival, '/Tent.mtl')))) {
        const to = REPAINT[material];
        for (let i = 0; to && i < soup.colors.length; i += 4)
          if (from.every((c, k) => soup.colors[i + k] === c)) soup.colors.set(to, i);
      }
    add(name, soup);
  }
  const propSize = out.file('props.glb', await io.writeBinary(modelPack(props)));
  console.log(`  props.glb.gz  ${props.length} models, ${triangles} triangles, ${kb(propSize)}`);
  meta.props = Object.fromEntries(props.map((p, i) => [p.name, i]));

  out.meta('meta.gen.ts', 'MODELS', meta, GENERATOR);
  console.log(`wrote ${OUT} (${kb(out.total)} gzipped in all)`);
}

await main();
